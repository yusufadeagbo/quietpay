import { beforeEach, describe, expect, it, vi } from "vitest";

import { USDC, XLM } from "../../src/lib/assets.ts";
import type { Payout } from "../../src/lib/chain.ts";
import * as chain from "../../src/lib/chain.ts";
import { payCode, payoutInput } from "../../src/lib/field.ts";
import { countClaimed } from "../../src/lib/claim.ts";
import { CONTRACT_ID } from "../../src/lib/deployment.ts";
import { entriesRoot, type Entry, shareNullifier, sortEntries } from "../../src/lib/shares.ts";
import { saveProgress } from "../../src/lib/store.ts";
import { findPayouts, SCAN_LIMIT } from "../../src/lib/inbox.ts";

vi.mock("../../src/lib/chain.ts", { spy: true });

const CONTRACT = CONTRACT_ID;
const UNKNOWN_TOKEN = "CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526";
const ME = 1n;
const list = (...secrets: bigint[]) =>
  sortEntries(secrets.map((it) => ({ code: payCode(it), shares: 5 })));
const withMe = list(1n, 2n, 3n);
const withoutMe = list(2n, 3n);

interface Fake extends Partial<Payout> {
  entries?: Entry[];
  /** How many of my shares are claimed. */
  used?: number;
}

/** Ids count up from 1, in the order given. */
function onChain(...payouts: Fake[]) {
  const at = (id: number) => payouts[id - 1];
  vi.mocked(chain.getLatestId).mockResolvedValue(payouts.length);
  vi.mocked(chain.getEntries).mockImplementation(async (_, id) => at(id).entries ?? withMe);
  vi.mocked(chain.isClaimed).mockImplementation(async (_, id, nullifier) => {
    const input = await payoutInput(CONTRACT, id);
    const used = Array.from({ length: at(id).used ?? 0 }, (_, i) => shareNullifier(ME, input, i));
    return used.includes(nullifier);
  });
  vi.mocked(chain.getPayout).mockImplementation(async (_, id) => ({
    id,
    sender: "",
    token: XLM.contract,
    share: 1n,
    people: 3,
    shares: 15,
    claimed: 0,
    root: entriesRoot(at(id).entries ?? withMe),
    deadline: Date.now() / 1000 + 1000,
    refunded: false,
    note: "",
    ...at(id)
  }));
}

const search = (secrets = [ME]) => findPayouts([CONTRACT], secrets);
const find = async () => (await search()).found.map(({ payout }) => payout.id);

const saved = new Map<string, string>();
beforeEach(() => {
  vi.clearAllMocks();
  saved.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key)
  });
});

it("finds open payouts with my code, newest first", async () => {
  saveProgress({ contract: CONTRACT, id: 4 }, ME, 5);
  onChain({}, { entries: withoutMe }, { token: USDC.contract }, { used: 5 }, { deadline: 1 });
  expect(await find()).toEqual([3, 1]);
});

it("hides unknown tokens and payouts nobody can claim", async () => {
  onChain({ token: UNKNOWN_TOKEN }, { root: 5n }, {});
  expect(await find()).toEqual([3]);
});

it("asks the same things about every open payout", async () => {
  onChain({}, { entries: withoutMe }, { token: UNKNOWN_TOKEN });
  await find();
  expect(chain.getEntries).toHaveBeenCalledTimes(3);
  expect(chain.isClaimed).toHaveBeenCalledTimes(3);
});

it("looks through older payouts on request, without gaps", async () => {
  onChain(...Array.from({ length: SCAN_LIMIT + 5 }, () => ({})));
  const first = await search();
  expect(first.found).toHaveLength(SCAN_LIMIT);
  const second = await first.older!();
  expect(second.found.map(({ payout }) => payout.id)).toEqual([5, 4, 3, 2, 1]);
  expect(second.older).toBeUndefined();
});

it("also finds payouts for the key that was replaced", async () => {
  onChain({}, { entries: withoutMe });
  const { found } = await search([ME, 2n]);
  expect(found.map(({ payout, secret }) => [payout.id, secret])).toEqual([
    [2, 2n],
    [1, ME]
  ]);
});

it("shows what's left after claiming part of it", async () => {
  onChain({ used: 3 }, { used: 3 });
  saveProgress({ contract: CONTRACT, id: 1 }, ME, 3);
  const { found } = await search();
  // The second was claimed on another device, so how much is left isn't known yet.
  expect(found.map(({ payout, left }) => [payout.id, left])).toEqual([
    [2, undefined],
    [1, 2]
  ]);
});

describe("counting claimed shares", () => {
  const count = (shares: number) => countClaimed(CONTRACT, 1, ME, shares);

  it("asks about a single share when the browser remembers the rest", async () => {
    onChain({ used: 7 });
    saveProgress({ contract: CONTRACT, id: 1 }, ME, 7);
    expect(await count(64)).toBe(7);
    expect(chain.isClaimed).toHaveBeenCalledTimes(1);
  });

  it("finds the right number for a key from another device", async () => {
    for (const shares of [1, 2, 7, 8, 64]) {
      for (let used = 0; used <= shares; used++) {
        saved.clear();
        onChain({ used });
        expect(await count(shares), `${used} of ${shares}`).toBe(used);
        // And remembers it.
        vi.mocked(chain.isClaimed).mockClear();
        expect(await count(shares)).toBe(used);
        expect(vi.mocked(chain.isClaimed).mock.calls.length).toBeLessThanOrEqual(1);
      }
    }
  });
});
