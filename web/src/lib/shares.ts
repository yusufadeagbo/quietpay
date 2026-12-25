import { poseidon3 } from "poseidon-lite";

import {
  merklePath,
  type MerklePath,
  merkleRoot,
  payCode,
  payoutInput,
  recipientInput,
  toBytes32
} from "./field.ts";
import type { CircuitFiles } from "./circuit.ts";
import { type Proof, runCircuit, type SharesProof } from "./prove.ts";

/**
 * People are paid different amounts in equal shares. Someone owed 3,200 gets 32
 * shares of 100, and can collect them in several goes and to several wallets.
 * Every share looks the same, so an unusual amount doesn't give anyone away.
 */
export interface Entry {
  code: bigint;
  shares: number;
}

/** These match `Shares(7, 8, 10)` in the circuit and the limits in the contract. */
export const MAX_ENTRIES = 128;
export const MAX_SHARES = 1023;
export const MAX_TAKE = 8;

/** Lowest code first, as the contract requires. */
export function sortEntries(entries: Entry[]): Entry[] {
  return [...entries].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
}

/** Each code sits next to its number of shares at the bottom of the tree. */
const flatten = (entries: Entry[]) =>
  entries.flatMap(({ code, shares }) => [code, BigInt(shares)]);

export const entriesRoot = (entries: Entry[]) => merkleRoot(flatten(entries));

/** The path from someone's leaf to the root, or undefined if they aren't listed. */
export function entryPath(entries: Entry[], code: bigint): MerklePath | undefined {
  const path = merklePath(flatten(entries), code);
  // The first step joins a code to its shares, which the circuit does itself.
  return path && { ...path, siblings: path.siblings.slice(1), sides: path.sides.slice(1) };
}

/** The value that marks one share as claimed. Only its owner can work it out. */
export const shareNullifier = (secret: bigint, payout: bigint, index: number) =>
  poseidon3([secret, payout, BigInt(index)]);

export interface SharesRequest {
  secret: bigint;
  entries: Entry[];
  /** The root stored in the contract. */
  root: bigint;
  contractId: string;
  payoutId: number;
  recipient: string;
  /** The first share to take, counting from 0. */
  start: number;
  take: number;
}

/** Proves a claim to some of a person's shares, on this device. */
export async function proveShares(
  request: SharesRequest,
  files: CircuitFiles
): Promise<SharesProof> {
  const { secret, entries, start, take } = request;
  const code = payCode(secret);
  const path = entryPath(entries, code);
  const shares = entries.find((entry) => entry.code === code)?.shares;
  if (!path || shares === undefined) throw new Error("Your pay code isn't in this payout.");
  if (path.root !== request.root) {
    throw new Error("This payout was set up incorrectly, so nobody can claim from it.");
  }
  if (take < 1 || take > MAX_TAKE || start < 0 || start + take > shares) {
    throw new Error("You don't have that many shares left to claim.");
  }
  const payout = await payoutInput(request.contractId, request.payoutId);
  const recipient = await recipientInput(request.recipient);
  const nullifiers = Array.from({ length: take }, (_, i) =>
    shareNullifier(secret, payout, start + i)
  );
  const proof = await proveSharesInputs(
    { secret, shares, path, payout, recipient, start, take, receipt: false, nullifiers },
    files
  );
  return { nullifiers: nullifiers.map(toBytes32), ...proof };
}

export interface SharesInputs {
  secret: bigint;
  shares: number;
  path: MerklePath;
  payout: bigint;
  recipient: bigint;
  start: number;
  take: number;
  receipt: boolean;
  nullifiers: bigint[];
}

/** The nullifiers as the circuit takes them, with zeros in the unused places. */
export const padNullifiers = (nullifiers: bigint[]) =>
  Array.from({ length: MAX_TAKE }, (_, i) => String(nullifiers[i] ?? 0n));

/** Claims and receipts give `payout` and `recipient` different meanings. */
export function proveSharesInputs(inputs: SharesInputs, files: CircuitFiles): Promise<Proof> {
  const { path } = inputs;
  return runCircuit(
    {
      secret: String(inputs.secret),
      shares: String(inputs.shares),
      start: String(inputs.start),
      siblings: path.siblings.map(String),
      sides: path.sides.map(String),
      root: String(path.root),
      payout: String(inputs.payout),
      recipient: String(inputs.recipient),
      take: String(inputs.take),
      receipt: inputs.receipt ? "1" : "0",
      nullifiers: padNullifiers(inputs.nullifiers)
    },
    files
  );
}

/**
 * How many people could own a wallet that has collected `taken` shares. Only
 * those with at least that many could, so taking everything to one wallet is
 * what gives the best paid away.
 */
export const crowdSize = (entries: Entry[], taken: number) =>
  entries.filter(({ shares }) => shares >= taken).length;

/** The most shares one wallet can take while at least `crowd` people could own it. */
export function safeTake(entries: Entry[], crowd: number): number {
  const highestFirst = entries.map(({ shares }) => shares).sort((a, b) => b - a);
  return highestFirst[crowd - 1] ?? 0;
}

/** The largest share that divides every amount exactly, if it's large enough to use. */
export function splitIntoShares(
  amounts: bigint[]
): { share: bigint; shares: number[] } | undefined {
  if (amounts.length === 0 || amounts.some((amount) => amount <= 0n)) return undefined;
  const divisor = (a: bigint, b: bigint): bigint => (b === 0n ? a : divisor(b, a % b));
  const share = amounts.reduce(divisor);
  const shares = amounts.map((amount) => Number(amount / share));
  return Math.max(...shares) <= MAX_SHARES ? { share, shares } : undefined;
}
