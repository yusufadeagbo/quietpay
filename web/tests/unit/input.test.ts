import { describe, expect, it } from "vitest";

import { explain } from "../../src/lib/chain.ts";
import { formatPayCode, payCode } from "../../src/lib/field.ts";
import { formatAmount, parseAmount } from "../../src/lib/format.ts";
import { mapLimited } from "../../src/lib/inbox.ts";
import { readPayList } from "../../src/lib/pay-list.ts";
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
    expect(failure(105)).toMatchObject({ code: 105, message: expect.stringMatching(/already used/) });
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
