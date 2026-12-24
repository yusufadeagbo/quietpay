import { MAX_PEOPLE, parsePayCode, sortCodes } from "./field.ts";

export interface PayList {
  codes: bigint[];
  /** What to fix, with line numbers. */
  problems: string[];
}

/** Reads a pasted list with one pay code per line. */
export function readPayList(text: string): PayList {
  const firstLine = new Map<bigint, number>();
  const problems: string[] = [];
  text.split("\n").forEach((line, index) => {
    if (!line.trim()) return;
    try {
      const code = parsePayCode(line);
      const earlier = firstLine.get(code);
      if (earlier === undefined) firstLine.set(code, index + 1);
      else problems.push(`Line ${index + 1} is the same code as line ${earlier}.`);
    } catch (error) {
      problems.push(`Line ${index + 1}: ${(error as Error).message}`);
    }
  });
  if (firstLine.size > MAX_PEOPLE) problems.push(`A payout can have at most ${MAX_PEOPLE} people.`);
  return { codes: sortCodes([...firstLine.keys()]), problems };
}
