import { beforeEach, expect, it, vi } from "vitest";

import { USDC, XLM } from "../../src/lib/assets.ts";
import type { Payout } from "../../src/lib/chain.ts";
import * as chain from "../../src/lib/chain.ts";
import { merkleRoot, payCode, sortCodes } from "../../src/lib/field.ts";
import { findPayouts, SCAN_LIMIT } from "../../src/lib/inbox.ts";

vi.mock("../../src/lib/chain.ts", { spy: true });

const CONTRACT = "CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526";
const ME = 1n;
const withMe = sortCodes([1n, 2n, 3n].map(payCode));
const withoutMe = sortCodes([2n, 3n].map(payCode));

interface Fake extends Partial<Payout> {
  codes?: bigint[];
  used?: boolean;
}

/** Ids count up from 1, in the order given. */
function onChain(...payouts: Fake[]) {
  const at = (id: number) => payouts[id - 1];
  vi.mocked(chain.getLatestId).mockResolvedValue(payouts.length);
  vi.mocked(chain.getCodes).mockImplementation(async (_, id) => at(id).codes ?? withMe);
  vi.mocked(chain.isClaimed).mockImplementation(async (_, id) => at(id).used ?? false);
  vi.mocked(chain.getPayout).mockImplementation(async (_, id) => ({
    id,
    sender: "",
    token: XLM.contract,
    amount: 1n,
    people: 3,
    claimed: 0,
    root: merkleRoot(at(id).codes ?? withMe),
    deadline: Date.now() / 1000 + 1000,
    refunded: false,
    note: "",
    ...at(id)
  }));
}

const search = (secrets = [ME]) => findPayouts([CONTRACT], secrets);
const find = async () => (await search()).found.map(({ payout }) => payout.id);

beforeEach(() => vi.clearAllMocks());

it("finds open payouts with my code, newest first", async () => {
  onChain({}, { codes: withoutMe }, { token: USDC.contract }, { used: true }, { deadline: 1 });
  expect(await find()).toEqual([3, 1]);
});

it("hides unknown tokens and payouts nobody can claim", async () => {
  onChain({ token: CONTRACT }, { root: 5n }, {});
  expect(await find()).toEqual([3]);
});

it("asks the same things about every open payout", async () => {
  onChain({}, { codes: withoutMe }, { token: CONTRACT });
  await find();
  expect(chain.getCodes).toHaveBeenCalledTimes(3);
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
  onChain({}, { codes: withoutMe });
  const { found } = await search([ME, 2n]);
  expect(found.map(({ payout, secret }) => [payout.id, secret])).toEqual([
    [2, 2n],
    [1, ME]
  ]);
});
