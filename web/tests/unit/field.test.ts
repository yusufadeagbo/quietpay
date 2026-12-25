import { describe, expect, it } from "vitest";

import {
  FIELD,
  formatPayCode,
  fromBytes,
  MAX_PEOPLE,
  merklePath,
  merkleRoot,
  newSecret,
  nullifierFor,
  parsePayCode,
  payCode,
  payoutInput,
  sortCodes,
  toBytes32
} from "../../src/lib/field.ts";

const CONTRACT = "CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526";

describe("pay codes", () => {
  it("round-trips, ignoring case and spaces", () => {
    const code = payCode(newSecret());
    expect(parsePayCode(` ${formatPayCode(code).toUpperCase()} `)).toBe(code);
  });

  it("catches a typo anywhere in the code", () => {
    const text = formatPayCode(payCode(5n));
    for (let i = 3; i < text.length; i++) {
      const typo = text.slice(0, i) + (text[i] === "0" ? "1" : "0") + text.slice(i + 1);
      expect(() => parsePayCode(typo)).toThrow(/typo/);
    }
  });

  it("rejects things that aren't pay codes", () => {
    for (const text of ["", "hello", "qp1123", `G${"A".repeat(55)}`]) {
      expect(() => parsePayCode(text)).toThrow(/Not a pay code/);
    }
  });
});

describe("merkle tree", () => {
  it("gives every person a path that leads to the root", async () => {
    const { poseidon2 } = await import("poseidon-lite");
    const codes = sortCodes([1n, 2n, 3n, 4n, 5n].map(payCode));
    for (const code of codes) {
      const path = merklePath(codes, code)!;
      let node = code;
      path.siblings.forEach((sibling, i) => {
        node = path.sides[i] ? poseidon2([sibling, node]) : poseidon2([node, sibling]);
      });
      expect(node).toBe(merkleRoot(codes));
    }
  });

  it("treats missing people as zeros", async () => {
    const { poseidon2 } = await import("poseidon-lite");
    for (const count of [1, 2, 3, 100, MAX_PEOPLE]) {
      const codes = Array.from({ length: count }, (_, i) => BigInt(i + 1));
      let row = [...codes, ...Array<bigint>(MAX_PEOPLE - count).fill(0n)];
      while (row.length > 1) {
        row = row.flatMap((left, i) => (i % 2 ? [] : [poseidon2([left, row[i + 1]])]));
      }
      expect(merkleRoot(codes)).toBe(row[0]);
    }
  });

  it("has no path for someone who isn't on the list", () => {
    expect(merklePath([payCode(1n), payCode(2n)], payCode(3n))).toBeUndefined();
  });

  it("refuses a list that is too long", () => {
    expect(() => merkleRoot(Array<bigint>(MAX_PEOPLE + 1).fill(1n))).toThrow(/At most 256/);
  });
});

describe("nullifiers", () => {
  it("differ between people, payouts and contracts", async () => {
    const one = await payoutInput(CONTRACT, 1);
    const two = await payoutInput(CONTRACT, 2);
    const values = [nullifierFor(1n, one), nullifierFor(2n, one), nullifierFor(1n, two)];
    expect(new Set(values).size).toBe(3);
  });
});

it("encodes field elements as 32 big-endian bytes", () => {
  expect(toBytes32(258n).slice(30)).toEqual(new Uint8Array([1, 2]));
  expect(fromBytes(toBytes32(FIELD - 1n))).toBe(FIELD - 1n);
});
