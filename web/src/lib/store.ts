import { Keypair } from "@stellar/stellar-sdk";

import { newFundedAccount } from "./chain.ts";
import { FIELD, newSecret } from "./field.ts";

const SECRET_KEY = "quietpay.secret";
const SENDER_KEY = "quietpay.testnet-sender";

const SECRET_FORMAT = /^qps1[0-9a-f]{64}$/;

export function formatSecret(secret: bigint): string {
  return `qps1${secret.toString(16).padStart(64, "0")}`;
}

export function parseSecret(text: string): bigint {
  const value = text.trim().toLowerCase();
  const secret = SECRET_FORMAT.test(value) ? BigInt(`0x${value.slice(4)}`) : 0n;
  if (secret === 0n || secret >= FIELD) {
    throw new Error("Not a backup key. They start with qps1 and are 68 characters long.");
  }
  return secret;
}

export function loadSecret(): bigint | undefined {
  const saved = localStorage.getItem(SECRET_KEY);
  return saved ? parseSecret(saved) : undefined;
}

export function saveSecret(secret: bigint): void {
  localStorage.setItem(SECRET_KEY, formatSecret(secret));
}

export function loadOrCreateSecret(): bigint {
  const existing = loadSecret();
  if (existing !== undefined) return existing;
  const secret = newSecret();
  saveSecret(secret);
  return secret;
}

/** The Testnet account this browser pays from. It only ever holds test money. */
export async function senderAccount(): Promise<Keypair> {
  const saved = localStorage.getItem(SENDER_KEY);
  if (saved) return Keypair.fromSecret(saved);
  const keypair = await newFundedAccount();
  localStorage.setItem(SENDER_KEY, keypair.secret());
  return keypair;
}
