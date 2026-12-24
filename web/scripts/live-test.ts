// The whole flow against the deployed Testnet contract, including the ways
// someone might try to cheat: npm run test:live
import { fileURLToPath } from "node:url";

import {
  ChainError,
  createPayout,
  getBalance,
  getCodes,
  getPayout,
  newFundedAccount,
  refundPayout,
  STROOPS,
  submitClaim
} from "../src/lib/chain.ts";
import { CONTRACT_ID } from "../src/lib/deployment.ts";
import { merkleRoot, newSecret, payCode, sortCodes } from "../src/lib/field.ts";
import { proveClaim } from "../src/lib/prove.ts";

const file = (name: string) =>
  fileURLToPath(new URL(`../../circuits/setup/${name}`, import.meta.url));
const files = { wasm: file("claim.wasm"), zkey: file("claim.zkey") };
let failed = false;

function check(name: string, ok: boolean, detail = ""): void {
  if (!ok) failed = true;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail && `  ${detail}`}`);
}

async function errorCode(action: Promise<unknown>): Promise<number | string | undefined> {
  try {
    await action;
    return "accepted";
  } catch (error) {
    return error instanceof ChainError ? (error.code ?? error.message) : String(error);
  }
}

console.log(`Contract ${CONTRACT_ID}`);
const [sender, relayer, alice, bob, thief] = await Promise.all(
  Array.from({ length: 5 }, newFundedAccount)
);

const secrets = [newSecret(), newSecret(), newSecret()];
const codes = sortCodes(secrets.map(payCode));
const root = merkleRoot(codes);
const amount = 25n * STROOPS;
// Leaves time for the claims below even on a slow connection.
const deadline = Math.floor(Date.now() / 1000) + 240;

const created = await createPayout(sender, CONTRACT_ID, { amount, codes, root, deadline });
const id = created.id;
check("sender locks 3 x 25 XLM", id > 0, `payout ${id}, tx ${created.hash}`);

const published = await getCodes(CONTRACT_ID, id);
const payout = await getPayout(CONTRACT_ID, id);
check("published list matches the root", merkleRoot(published) === payout.root);

const prove = (secret: bigint, recipient: string) =>
  proveClaim(
    { secret, codes: published, root: payout.root, contractId: CONTRACT_ID, payoutId: id, recipient },
    files
  );

const proof = await prove(secrets[0], alice.publicKey());
const stolen = submitClaim(thief, CONTRACT_ID, id, thief.publicKey(), proof);
check("a thief can't redirect a copied proof", (await errorCode(stolen)) === 6);

const before = await getBalance(alice.publicKey());
const paid = await submitClaim(relayer, CONTRACT_ID, id, alice.publicKey(), proof);
const after = await getBalance(alice.publicKey());
check("alice gets 25 XLM and pays no fee", after - before === amount, `tx ${paid.hash}`);

const replay = submitClaim(relayer, CONTRACT_ID, id, alice.publicKey(), proof);
check("the same proof can't be used twice", (await errorCode(replay)) === 5);

const again = submitClaim(
  relayer,
  CONTRACT_ID,
  id,
  bob.publicKey(),
  await prove(secrets[0], bob.publicKey())
);
check("alice can't claim again to another wallet", (await errorCode(again)) === 5);

const second = await submitClaim(
  relayer,
  CONTRACT_ID,
  id,
  bob.publicKey(),
  await prove(secrets[1], bob.publicKey())
);
check("bob claims too", (await getPayout(CONTRACT_ID, id)).claimed === 2, `tx ${second.hash}`);

check("no early refund", (await errorCode(refundPayout(relayer, CONTRACT_ID, id))) === 8);

const left = Math.max(0, deadline * 1000 - Date.now()) + 12_000;
console.log(`Waiting ${Math.round(left / 1000)}s for the deadline...`);
await new Promise((resolve) => setTimeout(resolve, left));

const late = submitClaim(
  relayer,
  CONTRACT_ID,
  id,
  thief.publicKey(),
  await prove(secrets[2], thief.publicKey())
);
check("no claims after the deadline", (await errorCode(late)) === 7);

const refund = await refundPayout(relayer, CONTRACT_ID, id);
check("the unclaimed share goes back to the sender", refund.value === amount, `tx ${refund.hash}`);

process.exit(failed ? 1 : 0); // snarkjs keeps its worker threads open
