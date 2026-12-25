import verificationKey from "../../../circuits/setup/verification_key.json" with { type: "json" };
import { getCodes, getPayout, now, type Payout } from "./chain.ts";
import type { CircuitFiles } from "./circuit.ts";
import {
  FIELD,
  fromBytes,
  joinBytes32,
  merklePath,
  merkleRoot,
  nullifierFor,
  payCode,
  sha256ToField
} from "./field.ts";
import { proveInputs } from "./prove.ts";
import { CONTRACTS, contractFromTag, contractTag } from "./route.ts";

/**
 * A receipt proves that someone is on a payout's list, without saying which
 * person they are or which wallet they used. It uses the same circuit as a
 * claim, but with inputs that no contract would accept, so a receipt can never
 * be used to take money.
 */
export interface Receipt {
  contract: string;
  payoutId: number;
  /** Who it was made for. A receipt shown to anyone else is second-hand. */
  audience: string;
  /** Unix seconds. */
  made: number;
  /** The same for one person, payout and audience, and unlinkable otherwise. */
  personId: bigint;
  proof: Uint8Array;
}

export const MAX_AUDIENCE = 80;
export const VALID_DAYS = 30;
const PROOF_BYTES = 256;

/** Tidies a name so that looks-the-same text is the same text. */
export function cleanAudience(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/gu, "")
    .trim();
}

// JSON keeps the parts apart, so no two statements can be written the same way.
const encode = (...parts: (string | number)[]) =>
  new TextEncoder().encode(JSON.stringify(["quietpay receipt 1", ...parts]));

/** What takes the place of the payout and recipient in a claim. */
async function receiptInputs(receipt: Omit<Receipt, "personId" | "proof">) {
  const { contract, payoutId, audience, made } = receipt;
  const [scope, statement] = await Promise.all([
    sha256ToField(encode("scope", contract, payoutId, audience)),
    sha256ToField(encode("statement", contract, payoutId, audience, made))
  ]);
  return { scope, statement };
}

export async function makeReceipt(
  secret: bigint,
  payout: Pick<Payout, "id" | "root">,
  codes: bigint[],
  contract: string,
  audience: string,
  files: CircuitFiles
): Promise<Receipt> {
  const path = merklePath(codes, payCode(secret));
  if (!path || path.root !== payout.root) throw new Error("Your pay code isn't in this payout.");
  const details = {
    contract,
    payoutId: payout.id,
    audience: cleanAudience(audience),
    made: Math.floor(now())
  };
  const { scope, statement } = await receiptInputs(details);
  const personId = nullifierFor(secret, scope);
  const { a, b, c } = await proveInputs(
    secret,
    path,
    { nullifier: personId, payout: scope, recipient: statement },
    files
  );
  const proof = new Uint8Array(PROOF_BYTES);
  proof.set(a, 0);
  proof.set(b, 64);
  proof.set(c, 192);
  return { ...details, personId, proof };
}

export type Verdict =
  | { state: "genuine"; payout: Payout; old: boolean }
  | { state: "false"; reason: string };

/** Checks a receipt against Stellar's own record, trusting nothing in the link. */
export async function checkReceipt(receipt: Receipt): Promise<Verdict> {
  if (!CONTRACTS.includes(receipt.contract)) {
    return { state: "false", reason: "It names a payout that Quietpay doesn't know." };
  }
  if (receipt.made > now() + 600) {
    return { state: "false", reason: "It's dated in the future." };
  }
  const [payout, codes] = await Promise.all([
    getPayout(receipt.contract, receipt.payoutId),
    getCodes(receipt.contract, receipt.payoutId)
  ]);
  const { scope, statement } = await receiptInputs(receipt);
  const { groth16 } = await import("snarkjs");
  const valid =
    merkleRoot(codes) === payout.root &&
    (await groth16
      .verify(
        verificationKey,
        [payout.root, receipt.personId, scope, statement].map(String),
        decodeProof(receipt.proof)
      )
      // Points that aren't on the curve make it throw.
      .catch(() => false));
  if (!valid) {
    return {
      state: "false",
      reason: "The proof doesn't match. Something was changed, or it was never real."
    };
  }
  return { state: "genuine", payout, old: now() - receipt.made > VALID_DAYS * 86_400 };
}

function decodeProof(bytes: Uint8Array) {
  const at = (i: number) => fromBytes(bytes.slice(i * 32, (i + 1) * 32)).toString();
  return {
    pi_a: [at(0), at(1), "1"],
    // Stellar's byte order puts the second half of each pair first.
    pi_b: [
      [at(3), at(2)],
      [at(5), at(4)],
      ["1", "0"]
    ],
    pi_c: [at(6), at(7), "1"],
    protocol: "groth16",
    curve: "bn128"
  };
}

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** The whole receipt as a link. Browsers don't send the part after # to anyone. */
export function receiptPath(receipt: Receipt): string {
  const parts = [
    contractTag(receipt.contract),
    receipt.payoutId,
    receipt.made,
    toBase64Url(new TextEncoder().encode(receipt.audience)),
    toBase64Url(joinBytes32(receipt.personId.toString())),
    toBase64Url(receipt.proof)
  ];
  return `#/receipt/${parts.join(".")}`;
}

/** Reads a receipt link. Undefined if it's cut off or isn't one. */
export function parseReceipt(text: string): Receipt | undefined {
  try {
    const [tag, id, made, audience, person, proof, ...rest] = text.split(".");
    const contract = contractFromTag(tag);
    const receipt = {
      contract: contract ?? "",
      payoutId: Number(id),
      made: Number(made),
      audience: new TextDecoder("utf-8", { fatal: true }).decode(fromBase64Url(audience)),
      personId: fromBytes(fromBase64Url(person)),
      proof: fromBase64Url(proof)
    };
    const ok =
      contract !== undefined &&
      rest.length === 0 &&
      Number.isSafeInteger(receipt.payoutId) &&
      receipt.payoutId > 0 &&
      Number.isSafeInteger(receipt.made) &&
      receipt.audience !== "" &&
      // Anything the app wouldn't have written could be an attempt to mislead.
      receipt.audience === cleanAudience(receipt.audience) &&
      receipt.audience.length <= MAX_AUDIENCE &&
      receipt.personId < FIELD &&
      receipt.proof.length === PROOF_BYTES;
    return ok ? receipt : undefined;
  } catch {
    return undefined;
  }
}
