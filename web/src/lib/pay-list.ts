import { MAX_PEOPLE, parsePayCode, sortCodes } from "./field.ts";

export interface PayList {
  codes: bigint[];
  /** What to fix, with line numbers. */
  problems: string[];
}

/**
 * Reads a pasted list. Each line can hold other things next to the code, like a
 * name, because lists usually come from a spreadsheet or a chat.
 */
export function readPayList(text: string): PayList {
  const firstLine = new Map<bigint, number>();
  const problems: string[] = [];
  text.split(/\r\n|\r|\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const found = line.match(/(?<![a-z0-9])qp1[a-z0-9]*/gi) ?? [line];
    for (const item of found) {
      try {
        const code = parsePayCode(item);
        const earlier = firstLine.get(code);
        if (earlier === undefined) firstLine.set(code, index + 1);
        else problems.push(`Line ${index + 1} is the same code as line ${earlier}.`);
      } catch (error) {
        problems.push(`Line ${index + 1}: ${(error as Error).message}`);
      }
    }
  });
  if (firstLine.size > MAX_PEOPLE) {
    problems.push(`This is ${firstLine.size} people. A payout can have at most ${MAX_PEOPLE}.`);
  }
  return { codes: sortCodes([...firstLine.keys()]), problems };
}
