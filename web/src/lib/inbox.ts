import { currencyOf } from "./assets.ts";
import { getEntries, getLatestId, getPayout, isClaimed, now, type Payout } from "./chain.ts";
import { markerOf, rootOf, sharesOf } from "./claim.ts";
import { progressOf } from "./store.ts";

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
  /** How many shares it can still claim. Missing if some were claimed on another device. */
  left?: number;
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
    const [entries, mine] = await Promise.all([
      getEntries(contract, id),
      Promise.all(
        secrets.map(async (secret) => {
          // Whatever was claimed here is known. This asks about the share after it.
          const known = progressOf({ contract, id }, secret);
          const next = await markerOf(contract, id, secret, known);
          return { secret, known, claimed: await isClaimed(contract, id, next) };
        })
      )
    ]);
    const genuine = currencyOf(payout.token) && rootOf(contract, entries) === payout.root;
    if (!genuine) return [];
    for (const { secret, known, claimed } of mine) {
      const left = sharesOf(entries, secret) - known;
      // If the next one is gone, some were claimed on another device. Counting them
      // here would show the server which payout is ours, so that waits until it's
      // opened.
      if (claimed && left > 1) return [{ contract, payout, secret }];
      if (!claimed && left > 0) return [{ contract, payout, secret, left }];
    }
    return [];
  });
  return {
    found: results.flat(),
    older: end < all.length ? () => searchFrom(all, secrets, end) : undefined
  };
}
