// The whole flow against the deployed Testnet contract, including the ways
// someone might try to cheat: npm run test:live
import { readFileSync } from "node:fs";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";

import { type Currency, USDC, XLM } from "../src/lib/assets.ts";
import {
  acceptCurrency,
  ChainError,
  checkRecipient,
  createPayout,
  getBalance,
  getEntries,
  getPayout,
  newFundedAccount,
  refundPayout,
  submitClaim,
  topUp,
  UNIT
} from "../src/lib/chain.ts";
import { CONTRACT_ID } from "../src/lib/deployment.ts";
import { newSecret, payCode, payoutInput, toBytes32 } from "../src/lib/field.ts";
import { findPayouts } from "../src/lib/inbox.ts";
import { entriesRoot, MAX_ENTRIES, proveShares, shareNullifier } from "../src/lib/shares.ts";
import { keypairSigner, type Signer } from "../src/lib/signer.ts";

// Node gives up on a connection after a quarter of a second, which slow lines need more of.
setDefaultAutoSelectFamilyAttemptTimeout(5000);

const file = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../circuits/setup/${name}`, import.meta.url)));
const files = { wasm: file("shares.wasm"), zkey: file("shares.zkey") };
const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1000);
let failed = false;

function check(name: string, ok: boolean, detail = ""): void {
  if (!ok) failed = true;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail && `  ${detail}`}`);
}

/** The contract's error code, or what happened instead. */
async function outcome(action: Promise<unknown>): Promise<number | string | undefined> {
  try {
    await action;
    return "accepted";
  } catch (error) {
    return error instanceof ChainError ? (error.code ?? error.message) : String(error);
  }
}

async function lock(
  sender: Signer,
  people: bigint[],
  currency: Currency,
  share: bigint,
  deadline: number,
  shares: (index: number) => number = () => 1
) {
  const entries = people.map((it, i) => ({ code: payCode(it), shares: shares(i) }));
  const { id, hash } = await createPayout(sender, CONTRACT_ID, {
    currency,
    share,
    entries,
    deadline,
    note: "Live test"
  });
  // Read back, so the rest uses only what a claimer would have.
  const [payout, published] = await Promise.all([
    getPayout(CONTRACT_ID, id),
    getEntries(CONTRACT_ID, id)
  ]);
  const prove = (secret: bigint, recipient: string, start = 0, take = 1) => {
    const request = { secret, entries: published, root: payout.root, contractId: CONTRACT_ID };
    return proveShares({ ...request, payoutId: id, recipient, start, take }, files);
  };
  return { id, hash, payout, published, prove };
}

console.log(`Contract ${CONTRACT_ID}`);
const keys = await Promise.all(Array.from({ length: 5 }, newFundedAccount));
const [senderKey, , alice, bob, thief] = keys;
const [sender, relayer] = keys.map(keypairSigner);

console.log("\nXLM, three people");
const people = [newSecret(), newSecret(), newSecret()];
const amount = 25n * UNIT;
// Leaves time for the claims below even on a slow connection.
const deadline = now() + 240;
const xlm = await lock(sender, people, XLM, amount, deadline);
check("sender locks 3 x 25 XLM", xlm.payout.people === 3, `payout ${xlm.id}, tx ${xlm.hash}`);
check("the contract built the right tree", entriesRoot(xlm.published) === xlm.payout.root);
const { found } = await findPayouts([CONTRACT_ID], [people[0]]);
check("alice finds it without a link", found.length === 1 && found[0].payout.id === xlm.id);

const proof = await xlm.prove(people[0], alice.publicKey());
const stolen = submitClaim(relayer, CONTRACT_ID, xlm.id, thief.publicKey(), proof);
check("a thief can't redirect a copied proof", (await outcome(stolen)) === 106);

const stuck = submitClaim(relayer, CONTRACT_ID, xlm.id, CONTRACT_ID, proof);
check("money can't be claimed into the contract", (await outcome(stuck)) === 113);

const before = await getBalance(alice.publicKey(), XLM);
const paid = await submitClaim(relayer, CONTRACT_ID, xlm.id, alice.publicKey(), proof);
const after = await getBalance(alice.publicKey(), XLM);
check("alice gets 25 XLM and pays no fee", after! - before! === amount, `tx ${paid.hash}`);

const replay = submitClaim(relayer, CONTRACT_ID, xlm.id, alice.publicKey(), proof);
check("the same proof can't be used twice", (await outcome(replay)) === 105);
const newProof = await xlm.prove(people[0], bob.publicKey());
const again = submitClaim(relayer, CONTRACT_ID, xlm.id, bob.publicKey(), newProof);
check("alice can't claim again to another wallet", (await outcome(again)) === 105);

const bobProof = await xlm.prove(people[1], bob.publicKey());
const second = await submitClaim(relayer, CONTRACT_ID, xlm.id, bob.publicKey(), bobProof);
check("bob claims too", (await getPayout(CONTRACT_ID, xlm.id)).claimed === 2, `tx ${second.hash}`);
check("no early refund", (await outcome(refundPayout(relayer, CONTRACT_ID, xlm.id))) === 108);

const broke = lock(sender, people, XLM, 9_000n * UNIT, now() + DAY);
check("running out of money is explained", (await outcome(broke)) === 10);

console.log("\nUSDC");
await topUp(senderKey, USDC, 15n * UNIT);
const usdc = await lock(sender, people, USDC, 5n * UNIT, now() + DAY);
check("sender locks 3 x 5 USDC", usdc.payout.token === USDC.contract, `tx ${usdc.hash}`);
const refused = await outcome(checkRecipient(alice.publicKey(), USDC, UNIT));
check("a wallet without USDC is told so", /can't receive USDC/.test(String(refused)));
const usdcProof = await usdc.prove(people[0], alice.publicKey());
const early = submitClaim(relayer, CONTRACT_ID, usdc.id, alice.publicKey(), usdcProof);
check("claiming to it anyway fails safely", (await outcome(early)) === 13);
await acceptCurrency(alice, USDC);
const usdcPaid = await submitClaim(relayer, CONTRACT_ID, usdc.id, alice.publicKey(), usdcProof);
check(
  "the same proof works once the wallet accepts USDC",
  (await getBalance(alice.publicKey(), USDC)) === 5n * UNIT,
  `tx ${usdcPaid.hash}`
);

console.log("\nDifferent amounts: 12, 3 and 3 shares of 10 XLM");
const uneven = await lock(sender, people, XLM, 10n * UNIT, now() + DAY, (i) => (i === 0 ? 12 : 3));
check("the total is locked", uneven.payout.shares === 18, `tx ${uneven.hash}`);
const eight = await uneven.prove(people[0], alice.publicKey(), 0, 8);
const cut = { ...eight, nullifiers: eight.nullifiers.slice(0, 7) };
const shorter = submitClaim(relayer, CONTRACT_ID, uneven.id, alice.publicKey(), cut);
check("a claim can't be cut short", (await outcome(shorter)) === 106);
// Bob's fourth share doesn't exist, so he borrows a proof for something else.
const input = await payoutInput(CONTRACT_ID, uneven.id);
const fourth = toBytes32(shareNullifier(people[1], input, 3));
const honest = await uneven.prove(people[1], bob.publicKey(), 0, 3);
const invented = { ...honest, nullifiers: [...honest.nullifiers, fourth] };
const more = submitClaim(relayer, CONTRACT_ID, uneven.id, bob.publicKey(), invented);
check("nobody gets more shares than they were given", (await outcome(more)) === 106);
const beforeShares = await getBalance(alice.publicKey(), XLM);
const firstPart = await submitClaim(relayer, CONTRACT_ID, uneven.id, alice.publicKey(), eight);
const afterShares = await getBalance(alice.publicKey(), XLM);
check("alice takes 8 of her 12", afterShares! - beforeShares! === 80n * UNIT, `tx ${firstPart.hash}`);
const overlap = await uneven.prove(people[0], bob.publicKey(), 7, 5);
const overlapping = submitClaim(relayer, CONTRACT_ID, uneven.id, bob.publicKey(), overlap);
check("shares can't be claimed twice in an overlap", (await outcome(overlapping)) === 105);
const rest = await uneven.prove(people[0], bob.publicKey(), 8, 4);
const lastPart = await submitClaim(relayer, CONTRACT_ID, uneven.id, bob.publicKey(), rest);
check("the rest goes to another wallet", true, `tx ${lastPart.hash}`);

console.log("\nFive people paying at the same moment");
const crowded = await Promise.allSettled(
  keys.map((key) => lock(keypairSigner(key), people, XLM, UNIT, now() + DAY))
);
const made = crowded.flatMap((it) => (it.status === "fulfilled" ? [it.value.id] : []));
check("all of them succeed", new Set(made).size === keys.length, `payouts ${made.join(", ")}`);
for (const it of crowded) if (it.status === "rejected") console.log(`      ${it.reason}`);

console.log(`\n${MAX_ENTRIES} people`);
const crowd = Array.from({ length: MAX_ENTRIES }, newSecret);
const big = await lock(sender, crowd, XLM, UNIT / 100n, now() + DAY, (i) => 1 + (i % 64));
const last = await big.prove(crowd[MAX_ENTRIES - 1], bob.publicKey());
const bigPaid = await submitClaim(relayer, CONTRACT_ID, big.id, bob.publicKey(), last);
check("a full list can be paid and claimed", true, `tx ${big.hash}, claim ${bigPaid.hash}`);

const left = Math.max(0, deadline * 1000 - Date.now()) + 12_000;
console.log(`\nWaiting ${Math.round(left / 1000)}s for the first deadline`);
await new Promise((resolve) => setTimeout(resolve, left));

const lateProof = await xlm.prove(people[2], thief.publicKey());
const late = submitClaim(relayer, CONTRACT_ID, xlm.id, thief.publicKey(), lateProof);
check("no claims after the deadline", (await outcome(late)) === 107);
const refund = await refundPayout(relayer, CONTRACT_ID, xlm.id);
check("the unclaimed share goes back", refund.value === amount, `tx ${refund.hash}`);

process.exit(failed ? 1 : 0); // snarkjs keeps its worker threads open
