import { isClaimed, type Payout } from "./chain.ts";
import { loadCircuit } from "./circuit.ts";
import { merkleRoot, nullifierFor, payCode, payoutInput } from "./field.ts";
import { type AnyProof, proveClaim } from "./prove.ts";
import { sameForAll } from "./route.ts";
import {
  entriesRoot,
  type Entry,
  MAX_TAKE,
  proveShares,
  safeTake,
  shareNullifier
} from "./shares.ts";
import { progressOf, saveProgress } from "./store.ts";

// Claiming works the same for both kinds of contract. In the earlier ones,
// everyone has a single share.

export const rootOf = (contract: string, entries: Entry[]) =>
  sameForAll(contract) ? merkleRoot(entries.map(({ code }) => code)) : entriesRoot(entries);

export const sharesOf = (entries: Entry[], secret: bigint) =>
  entries.find(({ code }) => code === payCode(secret))?.shares ?? 0;

/** The value that marks someone's share number `index` as claimed. */
export async function markerOf(
  contract: string,
  id: number,
  secret: bigint,
  index: number
): Promise<bigint> {
  const payout = await payoutInput(contract, id);
  return sameForAll(contract) ? nullifierFor(secret, payout) : shareNullifier(secret, payout, index);
}

/**
 * How many of someone's shares have been claimed. They're always claimed in
 * order, so this looks for the first one that hasn't.
 *
 * Asking the server about several shares would show it that they belong
 * together. So this starts from what the browser remembers, and normally asks
 * about one. It searches only if the shares were claimed somewhere else.
 */
export async function countClaimed(
  contract: string,
  id: number,
  secret: bigint,
  shares: number
): Promise<number> {
  const payout = { contract, id };
  const known = Math.min(progressOf(payout, secret), shares);
  const taken = async (index: number) =>
    index < shares && isClaimed(contract, id, await markerOf(contract, id, secret, index));

  if (!(await taken(known))) return known;
  // Everything up to `low` is claimed, and `high` isn't.
  let low = known;
  let step = 1;
  while (await taken(low + step)) {
    low += step;
    step *= 2;
  }
  let high = Math.min(low + step, shares);
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (await taken(middle)) low = middle;
    else high = middle;
  }
  saveProgress(payout, secret, high);
  return high;
}

export interface Part {
  contract: string;
  payout: Pick<Payout, "id" | "root">;
  entries: Entry[];
  secret: bigint;
  recipient: string;
  /** The first share to take, counting from 0. */
  start: number;
  take: number;
}

/** Proves one claim on this device, for up to MAX_TAKE shares. */
export async function provePart(part: Part): Promise<AnyProof> {
  const { contract, payout, entries, secret, recipient, start, take } = part;
  const request = { secret, root: payout.root, contractId: contract, payoutId: payout.id, recipient };
  if (sameForAll(contract)) {
    const codes = entries.map(({ code }) => code);
    return proveClaim({ ...request, codes }, await loadCircuit("claim"));
  }
  return proveShares({ ...request, entries, start, take }, await loadCircuit("shares"));
}

/** Cuts a claim into parts that one proof can cover. */
export function partsOf(start: number, take: number): { start: number; take: number }[] {
  const parts = [];
  for (let done = 0; done < take; done += MAX_TAKE) {
    parts.push({ start: start + done, take: Math.min(MAX_TAKE, take - done) });
  }
  return parts;
}

/**
 * How many shares to suggest for a wallet that already has `before` of them:
 * the most that still lets it belong to at least half of the people.
 */
export function suggestedTake(entries: Entry[], left: number, before = 0): number {
  const crowd = Math.min(entries.length, Math.max(3, Math.ceil(entries.length / 2)));
  return Math.min(Math.max(safeTake(entries, crowd) - before, 1), left);
}

