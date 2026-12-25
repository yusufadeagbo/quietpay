import { Keypair } from "@stellar/stellar-sdk";

import { newFundedAccount } from "./chain.ts";
import { FIELD, newSecret, payCode } from "./field.ts";
import { read, readJson, remove, write } from "./storage.ts";

const SECRET_KEY = "quietpay.secret";
const OLD_SECRET_KEY = "quietpay.previous-secret";
const SENDER_KEY = "quietpay.testnet-sender";
const SENT_KEY = "quietpay.sent";
const WALLETS_KEY = "quietpay.wallets";
const CLAIMS_KEY = "quietpay.claims";
const PENDING_KEY = "quietpay.pending";
const PROGRESS_KEY = "quietpay.progress";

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

/** How many shares of a payout went to each wallet from this browser. */
export function claimedTo(payout: PayoutRef): Map<string, number> {
  const saved = readJson(CLAIMS_KEY, isRecord)?.[refKey(payout)];
  // Just the wallet, from before shares.
  if (typeof saved === "string") return new Map([[saved, 1]]);
  if (!isRecord(saved)) return new Map();
  return new Map(
    Object.entries(saved).filter((it): it is [string, number] => Number.isInteger(it[1]))
  );
}

/**
 * Notes where shares are going, before they're sent. Returns a function that
 * takes it back, for when they certainly weren't.
 */
export function rememberClaim(payout: PayoutRef, wallet: string, shares: number): () => void {
  const change = (by: number) => {
    const saved = readJson(CLAIMS_KEY, isRecord) ?? {};
    const wallets = claimedTo(payout);
    const total = (wallets.get(wallet) ?? 0) + by;
    if (total > 0) wallets.set(wallet, total);
    else wallets.delete(wallet);
    write(
      CLAIMS_KEY,
      JSON.stringify({ ...saved, [refKey(payout)]: Object.fromEntries(wallets) })
    );
  };
  change(shares);
  return () => change(-shares);
}

// Another key has its own shares, so its progress is kept apart.
const progressKey = (payout: PayoutRef, secret: bigint) =>
  `${refKey(payout)}/${payCode(secret).toString(16).slice(0, 12)}`;

/** How many of this key's shares are known to be claimed. There may be more. */
export function progressOf(payout: PayoutRef, secret: bigint): number {
  const count = readJson(PROGRESS_KEY, isRecord)?.[progressKey(payout, secret)];
  return typeof count === "number" && Number.isInteger(count) && count > 0 ? count : 0;
}

/** Only call this once Stellar has confirmed it. Too high would hide money. */
export function saveProgress(payout: PayoutRef, secret: bigint, claimed: number): void {
  const saved = readJson(PROGRESS_KEY, isRecord) ?? {};
  write(PROGRESS_KEY, JSON.stringify({ ...saved, [progressKey(payout, secret)]: claimed }));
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
