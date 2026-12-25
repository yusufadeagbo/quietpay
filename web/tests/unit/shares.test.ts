import { readFileSync } from "node:fs";

import { StrKey } from "@stellar/stellar-sdk";
import { groth16 } from "snarkjs";
import { describe, expect, it } from "vitest";

import { newSecret, payCode, payoutInput, recipientInput } from "../../src/lib/field.ts";
import {
  crowdSize,
  entriesRoot,
  type Entry,
  entryPath,
  MAX_ENTRIES,
  MAX_SHARES,
  proveShares,
  safeTake,
  shareNullifier,
  sortEntries,
  splitIntoShares
} from "../../src/lib/shares.ts";

const file = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../circuits/setup/${name}`, import.meta.url)));
const files = { wasm: file("shares.wasm"), zkey: file("shares.zkey") };
const key = JSON.parse(new TextDecoder().decode(file("shares_verification_key.json")));

const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 1));
const WALLET = StrKey.encodeContract(Buffer.alloc(32, 2));
const secret = newSecret();
const entries = sortEntries([
  { code: payCode(secret), shares: 10 },
  { code: payCode(newSecret()), shares: 3 },
  { code: payCode(newSecret()), shares: MAX_SHARES }
]);

/** Honest inputs for shares 2, 3 and 4 of 10, to spoil one at a time. */
async function honest() {
  const path = entryPath(entries, payCode(secret))!;
  const payout = await payoutInput(CONTRACT, 1);
  const spent = [2, 3, 4].map((i) => String(shareNullifier(secret, payout, i)));
  return {
    secret: String(secret),
    shares: "10",
    start: "2",
    siblings: path.siblings.map(String),
    sides: path.sides.map(String),
    root: String(path.root),
    payout: String(payout),
    recipient: String(await recipientInput(WALLET)),
    take: "3",
    receipt: "0",
    nullifiers: [...spent, "0", "0", "0", "0", "0"]
  };
}
type Inputs = Awaited<ReturnType<typeof honest>>;

const accepts = (inputs: Inputs) =>
  groth16.fullProve(inputs, files.wasm, files.zkey).then(
    ({ proof, publicSignals }) => groth16.verify(key, publicSignals, proof),
    () => false
  );

describe("the shares circuit", () => {
  it("accepts an honest claim, up to the very last share", async () => {
    expect(await accepts(await honest())).toBe(true);
    const payout = await payoutInput(CONTRACT, 1);
    const last = { ...(await honest()), start: "9", take: "1" };
    last.nullifiers = [String(shareNullifier(secret, payout, 9)), ...Array(7).fill("0")];
    expect(await accepts(last)).toBe(true);
  });

  it("refuses every way of taking more than your own", async () => {
    const payout = await payoutInput(CONTRACT, 1);
    const spent = (from: number, count: number) =>
      Array.from({ length: 8 }, (_, i) =>
        i < count ? String(shareNullifier(secret, payout, from + i)) : "0"
      );
    const lies: Record<string, Partial<Inputs>> = {
      "past the end": { start: "8", nullifiers: spent(8, 3) },
      "more shares than listed": { shares: "11" },
      "a negative start": { start: "-1", nullifiers: spent(-1, 3) },
      "a huge start": { start: String(1n << 200n) },
      "take larger than shown": { take: "4" },
      "take smaller than shown": { take: "2" },
      "a hidden extra share": { nullifiers: [...spent(2, 4)] },
      "the same share twice": {
        nullifiers: [spent(2, 1)[0], spent(2, 1)[0], spent(4, 1)[0], ...Array(5).fill("0")]
      },
      "someone else's secret": { secret: String(newSecret()) },
      "a receipt that doesn't start at the first": { receipt: "1" },
      "a receipt setting that is neither yes nor no": { receipt: "2" }
    };
    for (const [name, lie] of Object.entries(lies)) {
      expect(await accepts({ ...(await honest()), ...lie }), name).toBe(false);
    }
  });

  it("stays the same tree when the list is full", async () => {
    const full = sortEntries([
      ...Array.from({ length: MAX_ENTRIES - 1 }, () => ({ code: payCode(newSecret()), shares: 1 })),
      { code: payCode(secret), shares: 1 }
    ]);
    const request = { secret, contractId: CONTRACT, payoutId: 1, recipient: WALLET, start: 0 };
    const proof = await proveShares(
      { ...request, entries: full, root: entriesRoot(full), take: 1 },
      files
    );
    expect(proof.nullifiers).toHaveLength(1);
    await expect(
      proveShares({ ...request, entries: full, root: entriesRoot(full), take: 2 }, files)
    ).rejects.toThrow(/that many shares/);
    await expect(
      proveShares({ ...request, entries: full, root: 1n, take: 1 }, files)
    ).rejects.toThrow(/set up incorrectly/);
  });
});

describe("staying hidden", () => {
  const list: Entry[] = [32, 5, 10, 10, 12].map((shares, i) => ({ code: BigInt(i + 1), shares }));

  it("counts who could own a wallet", () => {
    expect(crowdSize(list, 5)).toBe(5);
    expect(crowdSize(list, 10)).toBe(4);
    expect(crowdSize(list, 13)).toBe(1);
    expect(crowdSize(list, 33)).toBe(0);
  });

  it("says how much one wallet can take safely", () => {
    for (let crowd = 1; crowd <= list.length; crowd++) {
      const take = safeTake(list, crowd);
      expect(crowdSize(list, take)).toBeGreaterThanOrEqual(crowd);
      expect(crowdSize(list, take + 1)).toBeLessThan(crowd);
    }
    expect(safeTake(list, 6)).toBe(0);
  });
});

describe("splitting amounts into shares", () => {
  it("finds the largest share that fits everyone", () => {
    expect(splitIntoShares([3200n, 500n, 1000n])).toEqual({ share: 100n, shares: [32, 5, 10] });
    expect(splitIntoShares([7n, 7n])).toEqual({ share: 7n, shares: [1, 1] });
  });

  it("gives up when the shares would be too small or there's nothing to split", () => {
    expect(splitIntoShares([1023n, 1n])?.share).toBe(1n);
    expect(splitIntoShares([1024n, 1n])).toBeUndefined();
    expect(splitIntoShares([])).toBeUndefined();
    expect(splitIntoShares([0n, 5n])).toBeUndefined();
  });
});
