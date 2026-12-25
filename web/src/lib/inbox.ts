import { currencyOf } from "./assets.ts";
import { getCodes, getLatestId, getPayout, isClaimed, type Payout } from "./chain.ts";
import { merkleRoot, nullifierFor, payCode, payoutInput } from "./field.ts";

/** How many recent payouts to look through. */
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

/**
 * Finds open payouts this person can still claim, newest first. It downloads
 * the public lists and compares them here. Every open payout gets the same
 * requests, so the server can't tell which ones matched.
 *
 * Anyone can make a payout with someone's code in it, so ones in unknown tokens
 * or with a root that doesn't fit the list are left out.
 */
export async function findMyPayouts(contractId: string, secret: bigint): Promise<Payout[]> {
  const latest = await getLatestId(contractId);
  const ids = Array.from({ length: Math.min(latest, SCAN_LIMIT) }, (_, i) => latest - i);
  const code = payCode(secret);

  const found = await mapLimited(ids, async (id) => {
    const payout = await getPayout(contractId, id);
    if (Date.now() / 1000 >= payout.deadline) return undefined;
    const nullifier = nullifierFor(secret, await payoutInput(contractId, id));
    const [codes, claimed] = await Promise.all([
      getCodes(contractId, id),
      isClaimed(contractId, id, nullifier)
    ]);
    if (!codes.includes(code) || claimed) return undefined;
    const genuine = currencyOf(payout.token) && merkleRoot(codes) === payout.root;
    return genuine ? payout : undefined;
  });
  return found.filter((payout) => payout !== undefined);
}
