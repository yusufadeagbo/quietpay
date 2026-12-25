import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CIRCUIT_HASHES } from "../../src/lib/circuit.ts";
import { CONTRACT_ID } from "../../src/lib/deployment.ts";
import { payoutTitle } from "../../src/lib/format.ts";
import { CONTRACTS, EARLIER_CONTRACTS, parseRoute, payoutPath } from "../../src/lib/route.ts";

class FakeStorage {
  items = new Map<string, string>();
  blocked = false;
  getItem = (key: string) => this.items.get(key) ?? null;
  removeItem = (key: string) => void this.items.delete(key);
  setItem = (key: string, value: string) => {
    if (this.blocked) throw new DOMException("no", "QuotaExceededError");
    this.items.set(key, value);
  };
}

let storage: FakeStorage;
beforeEach(() => {
  storage = new FakeStorage();
  vi.stubGlobal("localStorage", storage);
  vi.resetModules();
});
afterEach(() => vi.unstubAllGlobals());

const load = async () => ({
  ...(await import("../../src/lib/store.ts")),
  ...(await import("../../src/lib/storage.ts"))
});

it("uses circuit files that match their pinned hashes", () => {
  for (const [name, hash] of Object.entries(CIRCUIT_HASHES)) {
    const file = readFileSync(new URL(`../../../circuits/setup/${name}`, import.meta.url));
    expect(createHash("sha256").update(file).digest("hex")).toBe(hash);
  }
});

describe("links", () => {
  it("open the same payout for every contract", () => {
    for (const contract of CONTRACTS) {
      expect(parseRoute(payoutPath(contract, 12))).toEqual({ page: "payout", contract, id: 12 });
    }
  });

  it("don't mix up contracts", () => {
    expect(new Set(CONTRACTS.map((it) => payoutPath(it, 1))).size).toBe(CONTRACTS.length);
    expect(CONTRACTS[0]).toBe(CONTRACT_ID);
    expect(parseRoute("#/payout/5")).toMatchObject({ contract: EARLIER_CONTRACTS.at(-1) });
  });

  it("say so when they aren't for this version", () => {
    for (const hash of ["#/payout/CZZZZZZ-1", "#/payout/", "#/payout/abc", "#/payout/1x", "#/prove/x"]) {
      expect(parseRoute(hash)).toEqual({ page: "unknown-payout" });
    }
  });
});

describe("saved data", () => {
  it("keeps the replaced key, so a mistake can be undone", async () => {
    const store = await load();
    store.saveSecret(1n);
    store.saveSecret(2n);
    store.saveSecret(2n);
    expect([store.loadSecret(), store.previousSecret()]).toEqual([2n, 1n]);
  });

  it("works from memory when the browser refuses to save", async () => {
    storage.blocked = true;
    const store = await load();
    const secret = store.loadOrCreateSecret();
    expect(store.loadOrCreateSecret()).toBe(secret);
    expect(store.storageWorks()).toBe(false);
  });

  it("survives damaged data", async () => {
    for (const key of ["secret", "sent", "wallets", "claims", "pending", "progress", "testnet-sender"]) {
      storage.items.set(`quietpay.${key}`, '{"broken');
    }
    const store = await load();
    expect(store.loadSecret()).toBeUndefined();
    expect(store.sentPayouts(CONTRACTS)).toEqual([]);
    expect(store.madeWallets()).toEqual([]);
    expect(store.pendingPayment()).toBeUndefined();
    expect(store.claimedTo({ contract: CONTRACT_ID, id: 3 }).size).toBe(0);
    expect(store.progressOf({ contract: CONTRACT_ID, id: 3 }, 1n)).toBe(0);
    store.rememberSent({ contract: CONTRACT_ID, id: 3 });
    expect(store.sentPayouts(CONTRACTS)).toEqual([{ contract: CONTRACT_ID, id: 3 }]);
  });

  it("keeps every wallet it makes, and where claims went", async () => {
    const store = await load();
    const wallets = [Keypair.random(), Keypair.random()];
    wallets.forEach(store.saveWallet);
    expect(store.madeWallets().map((it) => it.secret())).toEqual(
      wallets.map((it) => it.secret()).reverse()
    );
    const payout = { contract: CONTRACT_ID, id: 1 };
    store.rememberClaim(payout, "GA", 8);
    store.rememberClaim(payout, "GA", 2);
    store.rememberClaim(payout, "GB", 1);
    store.rememberClaim({ ...payout, id: 2 }, "GC", 1);
    const takeBack = store.rememberClaim(payout, "GD", 3);
    takeBack();
    expect([...store.claimedTo(payout)]).toEqual([["GA", 10], ["GB", 1]]);
    expect(store.claimedTo({ contract: EARLIER_CONTRACTS[0], id: 1 }).size).toBe(0);
  });

  it("still reads claims saved before shares", async () => {
    storage.items.set("quietpay.claims", JSON.stringify({ [`${CONTRACT_ID}/1`]: "GA" }));
    const store = await load();
    expect([...store.claimedTo({ contract: CONTRACT_ID, id: 1 })]).toEqual([["GA", 1]]);
  });

  it("keeps each key's progress apart", async () => {
    const store = await load();
    const payout = { contract: CONTRACT_ID, id: 1 };
    store.saveProgress(payout, 1n, 5);
    expect(store.progressOf(payout, 1n)).toBe(5);
    expect(store.progressOf(payout, 2n)).toBe(0);
    expect(store.progressOf({ ...payout, id: 2 }, 1n)).toBe(0);
  });
});

it("cleans up payout labels that try to disguise themselves", () => {
  expect(payoutTitle({ id: 1, note: "Pay\u202Eslaitini\u202C \u200B now\n\n!" })).toMatch(/^Payslaitini +now !$/);
  expect(payoutTitle({ id: 4, note: " \u200B\u2060 " })).toBe("Payout 4");
  expect(payoutTitle({ id: 1, note: "Prêmios 👩‍👧 12月" })).toBe("Prêmios 👩‍👧 12月");
});
