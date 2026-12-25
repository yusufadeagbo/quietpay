import { readFileSync } from "node:fs";

import { beforeAll, describe, expect, it, vi } from "vitest";

import type { Payout } from "../../src/lib/chain.ts";
import * as chain from "../../src/lib/chain.ts";
import { CONTRACT_ID } from "../../src/lib/deployment.ts";
import { fromBytes, merkleRoot, payCode, payoutInput, sortCodes } from "../../src/lib/field.ts";
import { proveClaim } from "../../src/lib/prove.ts";
import {
  checkReceipt,
  makeReceipt,
  parseReceipt,
  type Receipt,
  receiptPath
} from "../../src/lib/receipt.ts";
import { EARLIER_CONTRACTS } from "../../src/lib/route.ts";

vi.mock("../../src/lib/chain.ts", { spy: true });

const file = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../circuits/setup/${name}`, import.meta.url)));
const files = { wasm: file("claim.wasm"), zkey: file("claim.zkey") };
const codes = sortCodes([1n, 2n, 3n].map(payCode));
const payout = { id: 7, root: merkleRoot(codes) } as Payout;

const make = (secret: bigint, audience = "Acme Rentals") =>
  makeReceipt(secret, payout, codes, CONTRACT_ID, audience, files);
const state = async (receipt: Receipt) => (await checkReceipt(receipt)).state;

let receipt: Receipt;
beforeAll(async () => {
  vi.mocked(chain.getPayout).mockResolvedValue(payout);
  vi.mocked(chain.getCodes).mockResolvedValue(codes);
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

it("can't be made by someone who isn't on the list", async () => {
  await expect(make(4n)).rejects.toThrow(/isn't in this payout/);
});

it("can't be linked to the claim or between audiences, but shows repeats to one", async () => {
  const again = await make(1n);
  const elsewhere = await make(1n, "Another Bank");
  const colleague = await make(2n);
  const claim = await proveClaim(
    { secret: 1n, codes, root: payout.root, contractId: CONTRACT_ID, payoutId: 7, recipient: CONTRACT_ID },
    files
  );
  expect(again.personId).toBe(receipt.personId);
  const ids = [receipt.personId, elsewhere.personId, colleague.personId, fromBytes(claim.nullifier)];
  expect(new Set(ids).size).toBe(4);
});

it("can't be used to claim money", async () => {
  // The contract checks its own payout value, which a receipt never contains.
  const { groth16 } = await import("snarkjs");
  const key = JSON.parse(
    readFileSync(new URL("../../../circuits/setup/verification_key.json", import.meta.url), "utf8")
  );
  const at = (i: number) => fromBytes(receipt.proof.slice(i * 32, (i + 1) * 32)).toString();
  const proof = {
    pi_a: [at(0), at(1), "1"],
    pi_b: [[at(3), at(2)], [at(5), at(4)], ["1", "0"]],
    pi_c: [at(6), at(7), "1"],
    protocol: "groth16",
    curve: "bn128"
  };
  const signals = [payout.root, receipt.personId, await payoutInput(CONTRACT_ID, 7), 5n].map(String);
  expect(await groth16.verify(key, signals, proof)).toBe(false);
});

it("refuses links that are cut off or altered to mislead", () => {
  const text = receiptPath(receipt).replace("#/receipt/", "");
  const parts = text.split(".");
  const swap = (i: number, value: string) => parts.map((it, j) => (i === j ? value : it)).join(".");
  for (const bad of ["", "x", text.slice(0, -5), `${text}.x`, swap(0, "CZZZZZZ"), swap(1, "-1"), swap(3, ""), swap(3, btoa("Acme \u0007")), swap(5, "!!")]) {
    expect(parseReceipt(bad)).toBeUndefined();
  }
});
