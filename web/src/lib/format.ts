import { currencyOf } from "./assets.ts";
import { type Payout, UNIT } from "./chain.ts";

/** An amount without trailing zeros, like "1,234.5". */
export function formatAmount(amount: bigint): string {
  const whole = (amount / UNIT).toLocaleString("en-US");
  const rest = (amount % UNIT).toString().padStart(7, "0").replace(/0+$/, "");
  return rest ? `${whole}.${rest}` : whole;
}

/** An amount with its currency. Unknown tokens may use different decimals. */
export function formatMoney(amount: bigint, token: string): string {
  const currency = currencyOf(token);
  return currency ? `${formatAmount(amount)} ${currency.code}` : `${amount} units of ${token}`;
}

/** Like "1 of 5 claimed", counting people if everyone has one share. */
export function claimedText(payout: Pick<Payout, "people" | "shares" | "claimed">): string {
  const { people, shares, claimed } = payout;
  return `${claimed} of ${shares} ${shares === people ? "" : "shares "}claimed.`;
}

/** Reads an amount exactly, without rounding. */
export function parseAmount(text: string): bigint | undefined {
  const match = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(text.trim());
  if (!match) return undefined;
  const amount = BigInt(match[1]) * UNIT + BigInt((match[2] ?? "").padEnd(7, "0"));
  return amount > 0n ? amount : undefined;
}

/** What the payer called it, without characters that could disguise the text. */
export function payoutTitle(payout: { note: string; id: number }): string {
  // Control characters, invisible ones, and ones that reverse the text. The one
  // that joins emoji stays.
  const text = payout.note
    .replace(/\s+/g, " ")
    .replace(/(?!\u200D)[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/gu, "")
    .trim();
  return text || `Payout ${payout.id}`;
}

export function formatTime(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

export function formatDate(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleDateString(undefined, { dateStyle: "long" });
}

export const transactionUrl = (hash: string) =>
  `https://stellar.expert/explorer/testnet/tx/${hash}`;

export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
