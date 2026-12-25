import { CONTRACT_ID } from "./deployment.ts";

/**
 * Contracts from earlier versions that the app still works with, newest first.
 * Their payouts can be claimed and refunded, but new ones go to CONTRACT_ID.
 */
export const EARLIER_CONTRACTS = ["CBPOCSU37USYJGYFK55OI7YMQCTU6XLYUXAUERO5JXC4OBR6BACPQ4VI"];
export const CONTRACTS = [CONTRACT_ID, ...EARLIER_CONTRACTS];

const TAG_LENGTH = 7;
export const contractTag = (contract: string) => contract.slice(0, TAG_LENGTH);
export const contractFromTag = (tag: string) => CONTRACTS.find((it) => contractTag(it) === tag);

export type Route =
  | { page: "home" | "pay" | "get-paid" }
  | { page: "payout" | "prove"; contract: string; id: number }
  | { page: "receipt"; data: string }
  | { page: "unknown-payout" };

/**
 * A payout's link names its contract too. Numbers start again with each new
 * contract, so a number alone could open someone else's payout.
 */
export function payoutPath(contract: string, id: number): string {
  return `#/payout/${contractTag(contract)}-${id}`;
}

/** Where someone on the list can make a receipt. */
export function provePath(contract: string, id: number): string {
  return `#/prove/${contractTag(contract)}-${id}`;
}

export function parseRoute(hash: string): Route {
  if (hash === "#/pay") return { page: "pay" };
  if (hash === "#/get-paid") return { page: "get-paid" };
  if (hash.startsWith("#/receipt/")) return { page: "receipt", data: hash.slice(10) };
  const match = /^#\/(payout|prove)\/(?:([A-Z2-7]+)-)?(\d{1,9})$/.exec(hash);
  if (!match) return { page: /^#\/(payout|prove)\//.test(hash) ? "unknown-payout" : "home" };
  const page = match[1] === "prove" ? "prove" : "payout";
  // Links had only a number before the contract that is now the newest earlier one.
  const contract = match[2] ? contractFromTag(match[2]) : EARLIER_CONTRACTS[0];
  return contract ? { page, contract, id: Number(match[3]) } : { page: "unknown-payout" };
}
