import { STROOPS } from "./chain.ts";

/** Stroops as XLM, without trailing zeros. */
export function formatXlm(stroops: bigint): string {
  const whole = (stroops / STROOPS).toLocaleString("en-US");
  const rest = (stroops % STROOPS).toString().padStart(7, "0").replace(/0+$/, "");
  return rest ? `${whole}.${rest}` : whole;
}

/** Reads an amount of XLM exactly, without rounding. */
export function parseXlm(text: string): bigint | undefined {
  const match = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(text.trim());
  if (!match) return undefined;
  const stroops = BigInt(match[1]) * STROOPS + BigInt((match[2] ?? "").padEnd(7, "0"));
  return stroops > 0n ? stroops : undefined;
}

export function formatTime(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

export const transactionUrl = (hash: string) =>
  `https://stellar.expert/explorer/testnet/tx/${hash}`;

export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
