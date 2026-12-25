import { describe, expect, it } from "vitest";

import { explain } from "../../src/lib/chain.ts";
import { formatPayCode, payCode } from "../../src/lib/field.ts";
import { formatAmount, parseAmount } from "../../src/lib/format.ts";
import { mapLimited } from "../../src/lib/inbox.ts";
import {
  findAmount,
  groupByAmount,
  MOST_SHARES,
  readAmounts,
  readPayList,
  roundingFor,
  roundList,
  roundTo,
  split
} from "../../src/lib/pay-list.ts";
import { WalletError } from "../../src/lib/signer.ts";
import { formatSecret, parseSecret } from "../../src/lib/store.ts";

const code = (secret: bigint) => formatPayCode(payCode(secret));

describe("pay list", () => {
  it("sorts codes and skips empty lines", () => {
    const { codes, problems } = readPayList(`${code(3n)}\n\n${code(1n)}\n${code(2n)}\n`);
    expect(problems).toEqual([]);
    expect(codes).toHaveLength(3);
    expect(codes[0] < codes[1] && codes[1] < codes[2]).toBe(true);
  });

  it("reads codes out of spreadsheets and chats", () => {
    const text = `Name,Code\r\nAmara,"${code(1n)}"\r\nDiego;${code(2n).toUpperCase()}\rMei: ${code(3n)} thanks!\n${code(4n)} ${code(5n)}`;
    const { codes, problems } = readPayList(text);
    expect(codes).toHaveLength(5);
    expect(problems).toEqual([expect.stringMatching(/^Line 1: Not a pay code/)]);
  });

  it("warns when someone sent their secret key", () => {
    expect(readPayList(`${formatSecret(5n)}`).problems[0]).toMatch(/secret key, not their pay code/);
  });

  it("says which lines are wrong", () => {
    const { problems } = readPayList(`${code(1n)}\noops\n${code(1n)}`);
    expect(problems[0]).toMatch(/^Line 2: Not a pay code/);
    expect(problems[1]).toBe("Line 3 is the same code as line 1.");
  });
});

describe("a list with amounts", () => {
  const UNIT = 10_000_000n;

  it("reads an amount on either side of the code", () => {
    const text = `Amara,${code(1n)},3200\n1,200.50 USDC ${code(2n)}\r\n${code(3n)}\t$500 for Mei\nroom4b 7 ${code(4n)}`;
    const { pay, problems } = readAmounts(text);
    expect(problems).toEqual([]);
    expect(pay.map((it) => it.amount)).toEqual([3200n, 1200n, 500n, 7n].map((n, i) => n * UNIT + (i === 1 ? UNIT / 2n : 0n)));
    expect(pay[0].code).toBe(payCode(1n));
  });

  it("refuses anything that could be read two ways", () => {
    for (const text of ["1,5", "1.234", "1.234,50", "12,34", "-5", "0", "1.2.3", "0.00000001", "1,2345", "\u22125"]) {
      expect(findAmount(text), text).toMatch(/unclear amount/);
    }
    expect(findAmount("Ana 7 3200")).toMatch(/more than one number/);
    for (const text of ["3 200", "1'200", "12/25", "3-5 10"]) expect(findAmount(text), text).toMatch(/more than one/);
    for (const text of ["Ana, thanks", ".5", "3.5k", "1,000k", "5%", "Team-5", "1e5", "room4b"]) {
      expect(findAmount(text), text).toMatch(/needs an amount/);
    }
    expect(findAmount("0.125")).toBe(1_250_000n);
  });

  it("says which lines are wrong", () => {
    const { problems } = readAmounts(`${code(1n)}\n${code(2n)} ${code(3n)} 5\n${code(4n)} 1 2`);
    expect(problems).toEqual([
      expect.stringMatching(/^Line 1 needs an amount/),
      expect.stringMatching(/^Line 2 has two codes/),
      expect.stringMatching(/^Line 3 has more than one number/)
    ]);
  });

  const pay = (...amounts: bigint[]) => amounts.map((amount, i) => ({ code: BigInt(i + 1), amount }));

  it("splits amounts exactly, never paying more or less than written", () => {
    const list = pay(3200n * UNIT, 500n * UNIT, 1000n * UNIT);
    const { share, entries } = split(list)!;
    expect(entries.map((it, i) => share * BigInt(it.shares) === list[i].amount)).toEqual([true, true, true]);
    expect(split(pay(5n, 5n))).toMatchObject({ share: 5n, entries: [{ shares: 1 }, { shares: 1 }] });
  });

  it("offers a rounding that works when amounts are too uneven", () => {
    for (const list of [pay(32_174_300_000n, 5_000_000_000n), pay(1n, 10_000n * UNIT), pay(999_999_999n, 7n)]) {
      expect(split(list)).toBeUndefined();
      const step = roundingFor(list);
      const rounded = list.map((it) => ({ ...it, amount: roundTo(it.amount, step) }));
      expect(rounded.every((it) => it.amount > 0n)).toBe(true);
      expect(Math.max(...split(rounded)!.entries.map((it) => it.shares))).toBeLessThanOrEqual(MOST_SHARES);
    }
    expect(roundingFor(pay(32_174_300_000n, 5_000_000_000n))).toBe(50n * UNIT);
  });

  it("rounds the text without touching codes or names", () => {
    const text = `Team-7,${code(1n)},"3,217.43"\r\n480 ${code(2n)}\n${code(3n)}\tMei 20`;
    const rounded = roundList(text, 50n * UNIT);
    expect(rounded).toBe(`Team-7,${code(1n)},"3200"\r\n500 ${code(2n)}\n${code(3n)}\tMei 50`);
    expect(split(readAmounts(rounded).pay)).toMatchObject({ share: 50n * UNIT });
  });

  it("groups people by amount", () => {
    expect(groupByAmount(pay(3n, 9n, 3n))).toEqual([{ amount: 9n, people: 1 }, { amount: 3n, people: 2 }]);
  });
});

describe("amounts", () => {
  it("reads them exactly", () => {
    expect(parseAmount("25")).toBe(250_000_000n);
    expect(parseAmount(" 0.0000001 ")).toBe(1n);
    expect(parseAmount("1.5")).toBe(15_000_000n);
  });

  it("rejects anything unclear", () => {
    for (const text of ["", "0", "-1", "1e5", "1,000", "0.00000001", "abc"]) {
      expect(parseAmount(text)).toBeUndefined();
    }
  });

  it("shows them without trailing zeros", () => {
    expect(formatAmount(12_345_000_000n)).toBe("1,234.5");
    expect(formatAmount(10_000_000n)).toBe("1");
  });
});

it("round-trips a backup key and rejects others", () => {
  expect(parseSecret(formatSecret(123n))).toBe(123n);
  expect(() => parseSecret(code(1n))).toThrow(/Not a backup key/);
  expect(() => parseSecret(formatSecret(0n))).toThrow(/Not a backup key/);
});

describe("errors", () => {
  const failure = (code: number) => explain(new Error(`HostError: Error(Contract, #${code})`));

  it("explains ours", () => {
    expect(failure(105)).toMatchObject({ code: 105, message: expect.stringMatching(/already claimed/) });
  });

  it("doesn't confuse the token's errors with ours", () => {
    expect(failure(10).message).toMatch(/enough money/);
    expect(failure(13).message).toMatch(/set up to hold/);
  });

  it("keeps a wallet's own message", () => {
    expect(explain(new WalletError("Not approved.")).message).toBe("Not approved.");
  });
});

it("runs a limited number of tasks at once, in order", async () => {
  let running = 0;
  let most = 0;
  const result = await mapLimited([...Array(20).keys()], async (n) => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, 1));
    running--;
    return n * 2;
  });
  expect(result).toEqual([...Array(20).keys()].map((n) => n * 2));
  expect(most).toBeLessThanOrEqual(6);
});
