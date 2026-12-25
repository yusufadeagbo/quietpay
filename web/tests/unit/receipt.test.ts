import { readFileSync } from "node:fs";

import { beforeAll, describe, expect, it, vi } from "vitest";

import type { Payout } from "../../src/lib/chain.ts";
import * as chain from "../../src/lib/chain.ts";
import { CONTRACT_ID } from "../../src/lib/deployment.ts";
import { fromBytes, merkleRoot, payCode, payoutInput } from "../../src/lib/field.ts";
import {
  checkReceipt,
  makeReceipt,
  parseReceipt,
  type Receipt,
  receiptPath
} from "../../src/lib/receipt.ts";
import { EARLIER_CONTRACTS } from "../../src/lib/route.ts";
import { entriesRoot, padNullifiers, proveShares, sortEntries } from "../../src/lib/shares.ts";

vi.mock("../../src/lib/chain.ts", { spy: true });

const file = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../circuits/setup/${name}`, import.meta.url)));
const circuit = (name: string) => ({ wasm: file(`${name}.wasm`), zkey: file(`${name}.zkey`) });
const files = circuit("shares");
const entries = sortEntries([
  { code: payCode(1n), shares: 30 },
  { code: payCode(2n), shares: 12 },
  { code: payCode(3n), shares: 2 }
]);
const payout = { id: 7, root: entriesRoot(entries) } as Payout;

const make = (secret: bigint, audience = "Acme Rentals", shares = 12) =>
  makeReceipt(secret, payout, entries, CONTRACT_ID, audience, shares, files);
const state = async (receipt: Receipt) => (await checkReceipt(receipt)).state;

let receipt: Receipt;
beforeAll(async () => {
  vi.mocked(chain.getPayout).mockResolvedValue(payout);
  vi.mocked(chain.getEntries).mockResolvedValue(entries);
  receipt = await make(1n, "  Acme\u200B   Rentals ");
});

it("survives being sent as a link", async () => {
  const link = receiptPath(receipt);
  const parsed = parseReceipt(link.replace("#/receipt/", ""))!;
  expect(parsed).toEqual(receipt);
  expect(parsed.audience).toBe("Acme Rentals");
  expect(await state(parsed)).toBe("genuine");
  // Short enough for any messaging app.
  expect(link.length).toBeLessThan(600);
});

describe("a changed receipt is refused", () => {
  const changes: Record<string, (it: Receipt) => Partial<Receipt>> = {
    audience: () => ({ audience: "Someone Else" }),
    date: (it) => ({ made: it.made - 86_400 }),
    payout: () => ({ payoutId: 8 }),
    contract: () => ({ contract: EARLIER_CONTRACTS[0] }),
    "a higher amount": () => ({ shares: 13 }),
    "a lower amount": () => ({ shares: 11 }),
    "no amount": () => ({ shares: 0 }),
    person: (it) => ({ personId: it.personId + 1n }),
    proof: (it) => ({ proof: it.proof.map((byte, i) => (i === 40 ? byte ^ 1 : byte)) }),
    everything: () => ({ proof: new Uint8Array(256) })
  };
  for (const [name, change] of Object.entries(changes)) {
    it(name, async () => {
      expect(await state({ ...receipt, ...change(receipt) })).toBe("false");
    });
  }

  it("a date in the future", async () => {
    expect(await state({ ...receipt, made: receipt.made + 86_400 })).toBe("false");
  });
});

it("says how many people get at least that much, and works above one claim's limit", async () => {
  expect(await checkReceipt(receipt)).toMatchObject({ state: "genuine", crowd: 2 });
  expect(await checkReceipt(await make(1n, "Acme Rentals", 30))).toMatchObject({ crowd: 1 });
  expect(await checkReceipt(await make(3n, "Acme Rentals", 1))).toMatchObject({ crowd: 3 });
});

it("can't show more than the person was given", async () => {
  await expect(make(2n, "Acme Rentals", 13)).rejects.toThrow(/more than you were given/);
  // Not even by lying to the app about the list.
  const lie = entries.map((it) => ({ ...it, shares: 100 }));
  const forged = await makeReceipt(2n, { id: 7, root: entriesRoot(lie) }, lie, CONTRACT_ID, "Acme Rentals", 50, files);
  expect(await state(forged)).toBe("false");
});

it("still works for payouts from before shares", async () => {
  const contract = EARLIER_CONTRACTS[0];
  const same = entries.map((it) => ({ ...it, shares: 1 }));
  const old = { id: 7, root: merkleRoot(same.map((it) => it.code)) } as Payout;
  vi.mocked(chain.getPayout).mockResolvedValueOnce(old);
  vi.mocked(chain.getEntries).mockResolvedValueOnce(same);
  const made = await makeReceipt(1n, old, same, contract, "Acme Rentals", 1, circuit("claim"));
  const parsed = parseReceipt(receiptPath(made).replace("#/receipt/", ""))!;
  expect(parsed).toEqual(made);
  expect(await checkReceipt(parsed)).toMatchObject({ state: "genuine", crowd: 3 });
});

it("can't be made by someone who isn't on the list", async () => {
  await expect(make(4n)).rejects.toThrow(/isn't in this payout/);
});

it("can't be linked to the claim or between audiences, but shows repeats to one", async () => {
  const again = await make(1n);
  const elsewhere = await make(1n, "Another Bank");
  const colleague = await make(2n);
  const less = await make(1n, "Acme Rentals", 3);
  const claim = await proveShares(
    { secret: 1n, entries, root: payout.root, contractId: CONTRACT_ID, payoutId: 7, recipient: CONTRACT_ID, start: 0, take: 2 },
    files
  );
  expect(again.personId).toBe(receipt.personId);
  expect(less.personId).toBe(receipt.personId);
  const ids = [receipt.personId, elsewhere.personId, colleague.personId, ...claim.nullifiers.map(fromBytes)];
  expect(new Set(ids).size).toBe(5);
});

it("can't be used to claim money", async () => {
  // The contract checks its own payout value, which a receipt never contains.
  const { groth16 } = await import("snarkjs");
  const key = JSON.parse(
    readFileSync(new URL("../../../circuits/setup/shares_verification_key.json", import.meta.url), "utf8")
  );
  const at = (i: number) => fromBytes(receipt.proof.slice(i * 32, (i + 1) * 32)).toString();
  const proof = {
    pi_a: [at(0), at(1), "1"],
    pi_b: [[at(3), at(2)], [at(5), at(4)], ["1", "0"]],
    pi_c: [at(6), at(7), "1"],
    protocol: "groth16",
    curve: "bn128"
  };
  // What the contract would check: its own payout, and that this isn't a receipt.
  const signals = [payout.root, await payoutInput(CONTRACT_ID, 7), 5n, 1, 0, ...padNullifiers([receipt.personId])];
  expect(await groth16.verify(key, signals.map(String), proof)).toBe(false);
});

it("refuses links that are cut off or altered to mislead", () => {
  const text = receiptPath(receipt).replace("#/receipt/", "");
  const parts = text.split(".");
  const swap = (i: number, value: string) => parts.map((it, j) => (i === j ? value : it)).join(".");
  for (const bad of ["", "x", text.slice(0, -5), `${text}.x`, swap(0, "CZZZZZZ"), swap(1, "-1"), swap(3, ""), swap(3, btoa("Acme \u0007")), swap(5, "!!"), swap(6, "0"), swap(6, "1.5"), swap(6, "9999"), parts.slice(0, 6).join(".")]) {
    expect(parseReceipt(bad)).toBeUndefined();
  }
});
