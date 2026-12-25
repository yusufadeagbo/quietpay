import { Keypair } from "@stellar/stellar-sdk";

import { newFundedAccount } from "./chain.ts";
import { FIELD, newSecret } from "./field.ts";
import { read, readJson, remove, write } from "./storage.ts";

const SECRET_KEY = "quietpay.secret";
const OLD_SECRET_KEY = "quietpay.previous-secret";
const SENDER_KEY = "quietpay.testnet-sender";
const SENT_KEY = "quietpay.sent";
const WALLETS_KEY = "quietpay.wallets";
const CLAIMS_KEY = "quietpay.claims";
const PENDING_KEY = "quietpay.pending";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// The key behind this browser's pay code.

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

function savedSecret(key: string): bigint | undefined {
  try {
    return parseSecret(read(key) ?? "");
  } catch {
    return undefined;
  }
}

export const loadSecret = () => savedSecret(SECRET_KEY);
export const previousSecret = () => savedSecret(OLD_SECRET_KEY);

/** Replaces the key, keeping the old one so a mistake can be undone. */
export function saveSecret(secret: bigint): void {
  const current = loadSecret();
  if (current === secret) return;
  if (current !== undefined) write(OLD_SECRET_KEY, formatSecret(current));
  write(SECRET_KEY, formatSecret(secret));
}

export function loadOrCreateSecret(): bigint {
  const existing = loadSecret();
  if (existing !== undefined) return existing;
  const secret = newSecret();
  saveSecret(secret);
  return secret;
}

// Accounts.

/** The Testnet account this browser can pay from. It only ever holds test money. */
export async function testAccount(): Promise<Keypair> {
  try {
    return Keypair.fromSecret(read(SENDER_KEY) ?? "");
  } catch {
    const keypair = await newFundedAccount();
    write(SENDER_KEY, keypair.secret());
    return keypair;
  }
}

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

/** Secret keys of the wallets made here, newest first. */
export function madeWallets(): Keypair[] {
  return (readJson(WALLETS_KEY, isStringList) ?? []).flatMap((secret) => {
    try {
      return [Keypair.fromSecret(secret)];
    } catch {
      return [];
    }
  });
}

/** Saved before any money is sent to it, so closing the page can't lose it. */
export function saveWallet(wallet: Keypair): void {
  write(WALLETS_KEY, JSON.stringify([wallet, ...madeWallets()].map((it) => it.secret())));
}

// What this browser has done.

export interface PayoutRef {
  contract: string;
  id: number;
}

const refKey = ({ contract, id }: PayoutRef) => `${contract}/${id}`;

/** Payouts made in this browser, newest first. */
export function sentPayouts(contracts: string[]): PayoutRef[] {
  const saved = readJson(SENT_KEY, isRecord) ?? {};
  return contracts.flatMap((contract) => {
    const ids = saved[contract];
    if (!Array.isArray(ids)) return [];
    return ids.filter((id) => Number.isInteger(id)).map((id: number) => ({ contract, id }));
  });
}

export function rememberSent({ contract, id }: PayoutRef): void {
  const saved = readJson(SENT_KEY, isRecord) ?? {};
  const ids = sentPayouts([contract]).map((it) => it.id);
  saved[contract] = [...new Set([id, ...ids])].slice(0, 50);
  write(SENT_KEY, JSON.stringify(saved));
}

/** Notes where a claim is going, before it's sent. */
export function rememberClaim(payout: PayoutRef, wallet: string): void {
  const saved = readJson(CLAIMS_KEY, isRecord) ?? {};
  write(CLAIMS_KEY, JSON.stringify({ ...saved, [refKey(payout)]: wallet }));
}

export function claimedTo(payout: PayoutRef): string | undefined {
  const wallet = readJson(CLAIMS_KEY, isRecord)?.[refKey(payout)];
  return typeof wallet === "string" ? wallet : undefined;
}

/** A payment that was sent, but whose result isn't known yet. */
export interface PendingPayment {
  contract: string;
  hash: string;
  /** Unix seconds after which the network can no longer accept it. */
  expires: number;
  /** For people, like "125 XLM for 5 people". */
  summary: string;
}

const isPending = (value: unknown): value is PendingPayment =>
  isRecord(value) &&
  typeof value.contract === "string" &&
  typeof value.hash === "string" &&
  typeof value.expires === "number" &&
  typeof value.summary === "string";

export const pendingPayment = () => readJson(PENDING_KEY, isPending);
export const savePending = (payment: PendingPayment) =>
  write(PENDING_KEY, JSON.stringify(payment));
export const clearPending = () => remove(PENDING_KEY);
