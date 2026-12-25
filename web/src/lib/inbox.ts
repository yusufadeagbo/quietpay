import { currencyOf } from "./assets.ts";
import { getCodes, getLatestId, getPayout, isClaimed, now, type Payout } from "./chain.ts";
import { merkleRoot, nullifierFor, payCode, payoutInput } from "./field.ts";

/** How many payouts to look through at a time. */
export const SCAN_LIMIT = 40;
const AT_ONCE = 6;

/** Runs `task` for every item, a few at a time, keeping the order. */
export async function mapLimited<T, R>(items: T[], task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return results;
}

export interface Found {
  contract: string;
  payout: Payout;
  /** The key that can claim it. */
  secret: bigint;
}

export interface Search {
  found: Found[];
  /** Call for the next, older payouts. Missing when everything was checked. */
  older?: () => Promise<Search>;
}

/**
 * Finds open payouts these keys can still claim, newest first. It downloads the
 * public lists and compares them here. Every open payout gets the same requests,
 * so the server can't tell which ones matched.
 *
 * Anyone can make a payout with someone's code in it, so ones in unknown tokens
 * or with a root that doesn't fit the list are left out.
 */
export async function findPayouts(contracts: string[], secrets: bigint[]): Promise<Search> {
  const latest = await Promise.all(contracts.map(getLatestId));
  const all = contracts.flatMap((contract, i) =>
    Array.from({ length: latest[i] }, (_, back) => ({ contract, id: latest[i] - back }))
  );
  return searchFrom(all, secrets, 0);
}

async function searchFrom(
  all: { contract: string; id: number }[],
  secrets: bigint[],
  start: number
): Promise<Search> {
  const end = start + SCAN_LIMIT;
  const results = await mapLimited(all.slice(start, end), async ({ contract, id }) => {
    const payout = await getPayout(contract, id);
    if (now() >= payout.deadline) return [];
    const input = await payoutInput(contract, id);
    const [codes, claimed] = await Promise.all([
      getCodes(contract, id),
      Promise.all(secrets.map((secret) => isClaimed(contract, id, nullifierFor(secret, input))))
    ]);
    const secret = secrets.find((it, i) => !claimed[i] && codes.includes(payCode(it)));
    if (secret === undefined) return [];
    const genuine = currencyOf(payout.token) && merkleRoot(codes) === payout.root;
    return genuine ? [{ contract, payout, secret }] : [];
  });
  return {
    found: results.flat(),
    older: end < all.length ? () => searchFrom(all, secrets, end) : undefined
  };
}
