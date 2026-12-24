import { describe, expect, it } from "vitest";

import { explain } from "../../src/lib/chain.ts";
import { formatPayCode, payCode } from "../../src/lib/field.ts";
import { formatXlm, parseXlm } from "../../src/lib/format.ts";
import { readPayList } from "../../src/lib/pay-list.ts";
import { formatSecret, parseSecret } from "../../src/lib/store.ts";

const code = (secret: bigint) => formatPayCode(payCode(secret));

describe("pay list", () => {
  it("sorts codes and skips empty lines", () => {
    const { codes, problems } = readPayList(`${code(3n)}\n\n${code(1n)}\n${code(2n)}\n`);
    expect(problems).toEqual([]);
    expect(codes).toHaveLength(3);
    expect(codes[0] < codes[1] && codes[1] < codes[2]).toBe(true);
  });

  it("says which lines are wrong", () => {
    const { problems } = readPayList(`${code(1n)}\noops\n${code(1n)}`);
    expect(problems[0]).toMatch(/^Line 2: Not a pay code/);
    expect(problems[1]).toBe("Line 3 is the same code as line 1.");
  });
});

describe("amounts", () => {
  it("reads them exactly", () => {
    expect(parseXlm("25")).toBe(250_000_000n);
    expect(parseXlm(" 0.0000001 ")).toBe(1n);
    expect(parseXlm("1.5")).toBe(15_000_000n);
  });

  it("rejects anything unclear", () => {
    for (const text of ["", "0", "-1", "1e5", "1,000", "0.00000001", "abc"]) {
      expect(parseXlm(text)).toBeUndefined();
    }
  });

  it("shows them without trailing zeros", () => {
    expect(formatXlm(12_345_000_000n)).toBe("1,234.5");
    expect(formatXlm(10_000_000n)).toBe("1");
  });
});

it("round-trips a backup key and rejects others", () => {
  expect(parseSecret(formatSecret(123n))).toBe(123n);
  expect(() => parseSecret(code(1n))).toThrow(/Not a backup key/);
  expect(() => parseSecret(formatSecret(0n))).toThrow(/Not a backup key/);
});

it("explains contract errors", () => {
  const error = explain(new Error("HostError: Error(Contract, #5)"));
  expect(error.code).toBe(5);
  expect(error.message).toMatch(/already used/);
});
