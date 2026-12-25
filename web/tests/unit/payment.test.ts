import {
  Account,
  Keypair,
  rpc,
  SorobanDataBuilder,
  TransactionBuilder,
  xdr
} from "@stellar/stellar-sdk";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { XLM } from "../../src/lib/assets.ts";
import { ChainError, createPayout, type Sent, UncertainError } from "../../src/lib/chain.ts";
import { CONTRACT_ID } from "../../src/lib/deployment.ts";
import { keypairSigner } from "../../src/lib/signer.ts";

// What can go wrong between pressing the button and knowing the result. The
// network is replaced, because these failures can't be caused on purpose.

type Answer = object | Error;
const { GetTransactionStatus } = rpc.Api;
const NOT_FOUND = (closed = 0) => ({
  status: GetTransactionStatus.NOT_FOUND,
  latestLedgerCloseTime: String(closed)
});
const SUCCESS = { status: GetTransactionStatus.SUCCESS };
const REFUSED = (type: string) => ({ status: "ERROR", errorResult: { result: { type } } });
const OFFLINE = new Error("fetch failed");

const keypair = Keypair.random();
let signed = 0;
const signer = {
  address: keypair.publicKey(),
  sign: (transaction: Parameters<ReturnType<typeof keypairSigner>["sign"]>[0]) => {
    signed++;
    return keypairSigner(keypair).sign(transaction);
  }
};

/** Gives each answer in turn, then repeats the last one. */
function answers(method: "sendTransaction" | "getTransaction", ...list: Answer[]) {
  let next = 0;
  return vi.spyOn(rpc.Server.prototype, method).mockImplementation(async () => {
    const answer = list[Math.min(next++, list.length - 1)];
    if (answer instanceof Error) throw answer;
    return answer as never;
  });
}

const saved: Sent[] = [];

async function pay() {
  const result = createPayout(
    signer,
    CONTRACT_ID,
    { currency: XLM, share: 1n, entries: [{ code: 1n, shares: 1 }, { code: 2n, shares: 3 }], deadline: 1, note: "" },
    (sent) => saved.push(sent)
  ).then(
    (receipt) => receipt.hash,
    (error: unknown) => error as Error
  );
  await vi.runAllTimersAsync();
  return result;
}

beforeEach(() => {
  vi.useFakeTimers();
  signed = 0;
  saved.length = 0;
  let sequence = 0;
  vi.spyOn(rpc.Server.prototype, "getAccount").mockImplementation(
    async (id) => new Account(id, String(++sequence))
  );
  vi.spyOn(rpc.Server.prototype, "prepareTransaction").mockImplementation(async (it) =>
    TransactionBuilder.cloneFrom(it as never, {
      sorobanData: new SorobanDataBuilder().setResourceFee("1000").build()
    }).build()
  );
  // The newest payout is number 4.
  vi.spyOn(rpc.Server.prototype, "simulateTransaction").mockResolvedValue({
    result: { retval: xdr.ScVal.scvU32(4) },
    transactionData: new SorobanDataBuilder()
  } as never);
  vi.spyOn(rpc.Server.prototype, "getFeeStats").mockRejectedValue(OFFLINE);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("saves the payment before sending it", async () => {
  answers("getTransaction", SUCCESS);
  const send = vi.spyOn(rpc.Server.prototype, "sendTransaction").mockImplementation(async () => {
    expect(saved).toHaveLength(1);
    return { status: "PENDING" } as never;
  });
  expect(await pay()).toBe(saved[0].hash);
  expect(send).toHaveBeenCalledTimes(1);
});

it("finds a payment that went through although the reply was lost", async () => {
  answers("sendTransaction", OFFLINE, { status: "DUPLICATE" });
  answers("getTransaction", OFFLINE, NOT_FOUND(), SUCCESS);
  expect(await pay()).toBe(saved[0].hash);
  expect(signed).toBe(1);
});

it("never signs a second payment when the first may have gone through", async () => {
  // The lost first try succeeded, so the same transaction is now refused.
  answers("sendTransaction", OFFLINE, REFUSED("txBadSeq"));
  answers("getTransaction", NOT_FOUND(), NOT_FOUND(), NOT_FOUND(), SUCCESS);
  expect(await pay()).toBe(saved[0].hash);
  expect(signed).toBe(1);
});

it("starts over when the very first try had an outdated account", async () => {
  answers("sendTransaction", REFUSED("txBadSeq"), { status: "PENDING" });
  answers("getTransaction", SUCCESS);
  expect(await pay()).toBe(saved[1].hash);
  expect(signed).toBe(2);
});

it("keeps trying while the network is too busy", async () => {
  const send = answers("sendTransaction", { status: "TRY_AGAIN_LATER" }, { status: "PENDING" });
  answers("getTransaction", NOT_FOUND(), SUCCESS);
  expect(await pay()).toBe(saved[0].hash);
  expect(send).toHaveBeenCalledTimes(2);
});

it("only calls a retry safe once the payment can't happen any more", async () => {
  answers("sendTransaction", { status: "PENDING" });
  const far = Date.now() / 1000 + 10_000;
  answers("getTransaction", NOT_FOUND(), NOT_FOUND(), NOT_FOUND(far));
  const error = await pay();
  expect(error).toBeInstanceOf(ChainError);
  expect((error as Error).message).toMatch(/safe to retry/);
});

it("admits when it doesn't know", async () => {
  answers("sendTransaction", OFFLINE);
  answers("getTransaction", OFFLINE);
  expect(await pay()).toBeInstanceOf(UncertainError);
});

it("starts over after a rejection, which proves no money moved", async () => {
  answers("sendTransaction", { status: "PENDING" });
  answers("getTransaction", { status: GetTransactionStatus.FAILED }, SUCCESS);
  expect(await pay()).toBe(saved[1].hash);
  expect(signed).toBe(2);
});

it("gives up after a few rejections, and explains refusals", async () => {
  answers("getTransaction", { status: GetTransactionStatus.FAILED });
  answers("sendTransaction", { status: "PENDING" });
  expect(((await pay()) as Error).message).toMatch(/No money moved/);
  expect(signed).toBe(4);
  answers("sendTransaction", REFUSED("txTooLate"));
  expect(((await pay()) as Error).message).toMatch(/too long to approve/);
});

it("leaves room for other people paying at the same moment", async () => {
  answers("getTransaction", SUCCESS);
  const send = answers("sendTransaction", { status: "PENDING" });
  await pay();
  const [transaction] = send.mock.calls[0] as unknown as [{ fee: string; toEnvelope(): xdr.TransactionEnvelope }];
  const envelope = transaction.toEnvelope();
  if (envelope.type !== "envelopeTypeTx") throw new Error("unexpected envelope");
  const { ext } = envelope.value.tx;
  if (ext.type !== "sorobanData") throw new Error("no resource data");
  // Payouts 5 to 9, each with its codes and shares.
  expect(new SorobanDataBuilder(ext.value).getReadWrite()).toHaveLength(15);
  expect(Number(transaction.fee)).toBeGreaterThan(Number(ext.value.resourceFee));
});
