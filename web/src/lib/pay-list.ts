import type { Entry } from "./shares.ts";
import { MAX_ENTRIES, splitIntoShares } from "./shares.ts";
import { parsePayCode, sortCodes } from "./field.ts";
import { toDecimal } from "./chain.ts";
import { parseAmount } from "./format.ts";

interface Line {
  /** Counting from 1, as people do. */
  number: number;
  code: bigint;
  /** What's on the line besides the code. */
  rest: string;
}

/**
 * Reads a pasted list. Each line can hold other things next to the code, like a
 * name, because lists usually come from a spreadsheet or a chat.
 */
function readLines(text: string): { lines: Line[]; problems: string[] } {
  const firstLine = new Map<bigint, number>();
  const lines: Line[] = [];
  const problems: string[] = [];
  text.split(/\r\n|\r|\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const number = index + 1;
    const found = line.match(CODE) ?? [line];
    for (const item of found) {
      try {
        const code = parsePayCode(item);
        const earlier = firstLine.get(code);
        if (earlier === undefined) {
          firstLine.set(code, number);
          lines.push({ number, code, rest: line.replace(CODE, "\t") });
        } else problems.push(`Line ${number} is the same code as line ${earlier}.`);
      } catch (error) {
        problems.push(`Line ${number}: ${(error as Error).message}`);
      }
    }
  });
  if (lines.length > MAX_ENTRIES) {
    problems.push(`This is ${lines.length} people. A payout can have at most ${MAX_ENTRIES}.`);
  }
  return { lines, problems };
}

const CODE = /(?<![a-z0-9])qp1[a-z0-9]*/gi;

export interface PayList {
  codes: bigint[];
  /** What to fix, with line numbers. */
  problems: string[];
}

export function readPayList(text: string): PayList {
  const { lines, problems } = readLines(text);
  return { codes: sortCodes(lines.map(({ code }) => code)), problems };
}

export interface Pay {
  code: bigint;
  amount: bigint;
}

/**
 * Numbers with their separators and signs. Ones that belong to something else
 * don't count: "room4b", "Team-5", ".5", "3.5k" or "5%".
 */
const NUMBER =
  /(?<![\p{L}\p{N}.\-\u2212\u2013])[-\u2212\u2013]?\d+(?:[.,]\d+)*(?![\p{L}\p{N}%]|[.,]\d)/gu;

/**
 * The only amount in some text, or why there isn't one. Money is at stake, so
 * anything that could be read two ways is refused instead of guessed.
 */
export function findAmount(text: string): bigint | string {
  const numbers: string[] = text.match(NUMBER) ?? [];
  if (numbers.length === 0) return "needs an amount next to the code.";
  if (numbers.length > 1) return "has more than one number, so it isn't clear which is the amount.";
  const [number] = numbers;
  // 1,234.50 is clear. 1.234 and 1,5 mean different things in different countries.
  const plain = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(number) ? number.replaceAll(",", "") : number;
  const unclear = /^[1-9]\d{0,2}(\.\d{3})+$/.test(plain);
  const amount = unclear ? undefined : parseAmount(plain);
  return amount ?? `has an unclear amount, ${number}. Write it like 1234 or 1234.50.`;
}

/** Reads a list with an amount on each line. */
export function readAmounts(text: string): { pay: Pay[]; problems: string[] } {
  const { lines, problems } = readLines(text);
  const pay: Pay[] = [];
  const seen = new Set<number>();
  for (const { number, code, rest } of lines) {
    if (seen.has(number)) {
      problems.push(`Line ${number} has two codes. Put each person on their own line.`);
      continue;
    }
    seen.add(number);
    const amount = findAmount(rest);
    if (typeof amount === "string") problems.push(`Line ${number} ${amount}`);
    else pay.push({ code, amount });
  }
  return { pay, problems };
}

/** More would mean too many claims for the best paid. This is 8 of them. */
export const MOST_SHARES = 64;

export interface Split {
  /** What one share is worth. */
  share: bigint;
  entries: Entry[];
}

/** Turns amounts into equal shares, unless that takes too many of them. */
export function split(pay: Pay[]): Split | undefined {
  const result = splitIntoShares(pay.map(({ amount }) => amount));
  if (!result || Math.max(...result.shares) > MOST_SHARES) return undefined;
  return {
    share: result.share,
    entries: pay.map(({ code }, i) => ({ code, shares: result.shares[i] }))
  };
}

/** The smallest round number that every amount can be rounded to. */
export function roundingFor(pay: Pay[]): bigint {
  const highest = pay.reduce((most, { amount }) => (amount > most ? amount : most), 0n);
  for (let power = 1n; ; power *= 10n) {
    for (const step of [power, 2n * power, 5n * power]) {
      if (roundTo(highest, step) / step <= BigInt(MOST_SHARES)) return step;
    }
  }
}

/** To the nearest step, but never down to nothing. */
export function roundTo(amount: bigint, step: bigint): bigint {
  const steps = (amount + step / 2n) / step;
  return (steps > 0n ? steps : 1n) * step;
}

/** Rounds the amounts in the text itself, so it always shows what will be paid. */
export function roundList(text: string, step: bigint): string {
  return text.replace(/[^\r\n]+/g, (line) => {
    const codes = line.match(CODE) ?? [];
    const amount = findAmount(line.replace(CODE, "\t"));
    if (codes.length !== 1 || typeof amount === "string") return line;
    const rounded = toDecimal(roundTo(amount, step)).replace(/\.?0+$/, "");
    // Each side by itself, because the code has digits too.
    return line
      .split(codes[0])
      .map((side) => side.replace(NUMBER, rounded))
      .join(codes[0]);
  });
}

/** How many people get each amount, highest first. */
export function groupByAmount(pay: Pay[]): { amount: bigint; people: number }[] {
  const groups = new Map<bigint, number>();
  for (const { amount } of pay) groups.set(amount, (groups.get(amount) ?? 0) + 1);
  return [...groups]
    .map(([amount, people]) => ({ amount, people }))
    .sort((a, b) => (a.amount > b.amount ? -1 : 1));
}
