import { beforeEach, expect, it, vi } from "vitest";

import { USDC, XLM } from "../../src/lib/assets.ts";
import type { Payout } from "../../src/lib/chain.ts";
import * as chain from "../../src/lib/chain.ts";
import { merkleRoot, payCode, sortCodes } from "../../src/lib/field.ts";
import { findMyPayouts, SCAN_LIMIT } from "../../src/lib/inbox.ts";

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

const find = async () => (await findMyPayouts(CONTRACT, ME)).map(({ id }) => id);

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

it("only looks at recent payouts", async () => {
  onChain(...Array.from({ length: SCAN_LIMIT + 5 }, () => ({})));
  expect(await find()).toHaveLength(SCAN_LIMIT);
});
