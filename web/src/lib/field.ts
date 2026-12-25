import { Address } from "@stellar/stellar-sdk";
import { poseidon1, poseidon2 } from "poseidon-lite";

/** Size of the BN254 scalar field, which every circuit value must be below. */
export const FIELD =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;

/** Levels in the circuit's tree, so up to 256 people per payout. */
export const DEPTH = 8;
export const MAX_PEOPLE = 2 ** DEPTH;

export function toBytes32(value: bigint): Uint8Array {
  const out = new Uint8Array(32);
  let rest = value;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return out;
}

export function fromBytes(bytes: Uint8Array): bigint {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  return value;
}

/** Field elements one after another, 32 bytes each. */
export function joinBytes32(...values: string[]): Uint8Array {
  const out = new Uint8Array(values.length * 32);
  values.forEach((value, i) => out.set(toBytes32(BigInt(value)), i * 32));
  return out;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** 248 random bits, which always fits the field. */
export function newSecret(): bigint {
  return fromBytes(crypto.getRandomValues(new Uint8Array(31)));
}

/** The value a person gives to whoever is paying them. */
export function payCode(secret: bigint): bigint {
  return poseidon1([secret]);
}

/** Must match `to_field` in the contract. */
export async function sha256ToField(bytes: Uint8Array): Promise<bigint> {
  const copy = new Uint8Array(bytes);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", copy));
  hash[0] &= 0x1f;
  return fromBytes(hash);
}

function addressXdr(address: string): Uint8Array {
  return new Uint8Array(new Address(address).toScVal().toXDR());
}

export function recipientInput(address: string): Promise<bigint> {
  return sha256ToField(addressXdr(address));
}

/** Must match `payout_input` in the contract. */
export function payoutInput(contractId: string, payoutId: number): Promise<bigint> {
  const address = addressXdr(contractId);
  const bytes = new Uint8Array(address.length + 4);
  bytes.set(address);
  new DataView(bytes.buffer).setUint32(address.length, payoutId);
  return sha256ToField(bytes);
}

/** The value that marks one person's claim in one payout as used. */
export function nullifierFor(secret: bigint, payout: bigint): bigint {
  return poseidon2([secret, payout]);
}

/** Lowest first, as the contract requires. */
export function sortCodes(codes: bigint[]): bigint[] {
  return [...codes].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The hash of an empty subtree at each level, worked out once when needed. */
let emptyHashes: bigint[] | undefined;

function emptyAt(level: number): bigint {
  if (!emptyHashes) {
    emptyHashes = [0n];
    for (let i = 0; i < DEPTH; i++) emptyHashes.push(poseidon2([emptyHashes[i], emptyHashes[i]]));
  }
  return emptyHashes[level];
}

/** Each level of the tree, without the empty part on the right. */
function levels(codes: bigint[]): bigint[][] {
  if (codes.length > MAX_PEOPLE) throw new Error(`At most ${MAX_PEOPLE} people per payout`);
  const rows = [codes];
  for (let level = 0; level < DEPTH; level++) {
    const row = rows[level];
    const next: bigint[] = [];
    for (let i = 0; i < row.length; i += 2) {
      next.push(poseidon2([row[i], row[i + 1] ?? emptyAt(level)]));
    }
    rows.push(next);
  }
  return rows;
}

export function merkleRoot(codes: bigint[]): bigint {
  return levels(codes)[DEPTH][0];
}

export interface MerklePath {
  root: bigint;
  siblings: bigint[];
  sides: number[];
}

/** The path from `code` to the root, or undefined if it isn't in the list. */
export function merklePath(codes: bigint[], code: bigint): MerklePath | undefined {
  let index = codes.indexOf(code);
  if (index < 0) return undefined;
  const rows = levels(codes);
  const siblings: bigint[] = [];
  const sides: number[] = [];
  for (let depth = 0; depth < DEPTH; depth++) {
    siblings.push(rows[depth][index ^ 1] ?? emptyAt(depth));
    sides.push(index & 1);
    index >>= 1;
  }
  return { root: rows[DEPTH][0], siblings, sides };
}

const CODE_PREFIX = "qp1";
const CHECK_LENGTH = 6;

/** Six characters that catch typos, since a wrong code would lock money. */
function checksum(hex: string): string {
  return toHex(toBytes32(poseidon1([BigInt(`0x${hex}`) + 1n]))).slice(-CHECK_LENGTH);
}

export function formatPayCode(code: bigint): string {
  const hex = toHex(toBytes32(code));
  return CODE_PREFIX + hex + checksum(hex);
}

/** Reads a pay code, or explains what is wrong with it. */
export function parsePayCode(text: string): bigint {
  const value = text.trim().toLowerCase();
  // The likeliest accident, and a costly one to miss.
  if (value.startsWith("qps1")) {
    throw new Error("This is someone's secret key, not their pay code. Tell them to make a new one.");
  }
  if (!/^qp1[0-9a-f]{70}$/.test(value)) {
    throw new Error("Not a pay code. They start with qp1 and are 73 characters long.");
  }
  const hex = value.slice(3, 67);
  const code = BigInt(`0x${hex}`);
  if (code === 0n || code >= FIELD - 1n || checksum(hex) !== value.slice(67)) {
    throw new Error("This pay code has a typo in it.");
  }
  return code;
}
