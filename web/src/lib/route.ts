import { CONTRACT_ID } from "./deployment.ts";

/**
 * Contracts from earlier versions that the app still works with, newest first.
 * Their payouts can be claimed and refunded, but new ones go to CONTRACT_ID.
 */
export const EARLIER_CONTRACTS = ["CBPOCSU37USYJGYFK55OI7YMQCTU6XLYUXAUERO5JXC4OBR6BACPQ4VI"];
export const CONTRACTS = [CONTRACT_ID, ...EARLIER_CONTRACTS];

const TAG_LENGTH = 7;
const tag = (contract: string) => contract.slice(0, TAG_LENGTH);

export type Route =
  | { page: "home" | "pay" | "get-paid" }
  | { page: "payout"; contract: string; id: number }
  | { page: "unknown-payout" };

/**
 * A payout's link names its contract too. Numbers start again with each new
 * contract, so a number alone could open someone else's payout.
 */
export function payoutPath(contract: string, id: number): string {
  return `#/payout/${tag(contract)}-${id}`;
}

export function parseRoute(hash: string): Route {
  if (hash === "#/pay") return { page: "pay" };
  if (hash === "#/get-paid") return { page: "get-paid" };
  const match = /^#\/payout\/(?:([A-Z2-7]+)-)?(\d{1,9})$/.exec(hash);
  if (!match) return { page: hash.startsWith("#/payout/") ? "unknown-payout" : "home" };
  // Links had only a number before the contract that is now the newest earlier one.
  const contract = match[1] ? CONTRACTS.find((it) => tag(it) === match[1]) : EARLIER_CONTRACTS[0];
  return contract ? { page: "payout", contract, id: Number(match[2]) } : { page: "unknown-payout" };
}
