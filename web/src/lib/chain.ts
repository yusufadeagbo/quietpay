import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  nativeToScVal,
  Networks,
  Operation,
  rpc,
  scValToNative,
  SorobanDataBuilder,
  type Transaction,
  TransactionBuilder,
  xdr
} from "@stellar/stellar-sdk";

import type { Currency } from "./assets.ts";
import { fromBytes, toBytes32, toHex } from "./field.ts";
import type { AnyProof } from "./prove.ts";
import type { Entry } from "./shares.ts";
import { sameForAll } from "./route.ts";
import { keypairSigner, type Signer, WalletError } from "./signer.ts";

const RPC_URL = "https://soroban-testnet.stellar.org";
const FRIENDBOT_URL = "https://friendbot.stellar.org";

/** The smallest unit is a ten-millionth, for XLM and USDC alike. */
export const UNIT = 10_000_000n;

const TRUSTLINE_AUTHORIZED = 1;

const TOKEN_BALANCE_TOO_LOW = 10;
const TOKEN_TRUSTLINE_MISSING = 13;

/** Ours start at 101 and must match `Error` in the contract. */
const ERRORS: Record<number, string> = {
  [TOKEN_BALANCE_TOO_LOW]: "The account doesn't have enough money for this.",
  [TOKEN_TRUSTLINE_MISSING]: "One of the accounts isn't set up to hold this currency.",
  101: "There's no payout with this number.",
  102: "A payout needs between 2 and 128 people.",
  103: "The amount must be more than zero.",
  104: "The deadline must be within the next 90 days.",
  105: "This was already claimed.",
  106: "The proof was rejected.",
  107: "This payout has closed.",
  108: "This payout is still open, so it can't be refunded yet.",
  109: "There's nothing left to refund.",
  110: "The pay codes are out of order, or one is in the list twice.",
  111: "The label is too long.",
  112: "One of the pay codes isn't valid.",
  113: "The money can't go to Quietpay itself. Use another wallet.",
  114: "Someone on the list has too many or too few shares."
};

export interface Payout {
  id: number;
  sender: string;
  token: string;
  /** What one share is worth. */
  share: bigint;
  people: number;
  /** Everyone's together. */
  shares: number;
  /** How many of the shares. */
  claimed: number;
  root: bigint;
  /** Unix seconds. */
  deadline: number;
  refunded: boolean;
  note: string;
}

export interface Receipt {
  hash: string;
  value: unknown;
}

export class ChainError extends Error {
  override name = "ChainError";
  readonly code?: number;

  constructor(message: string, code?: number) {
    super(message);
    this.code = code;
  }
}

/** The money may or may not have moved, so it isn't safe to try again yet. */
export class UncertainError extends Error {
  override name = "UncertainError";
}

/** Turns an RPC or contract failure into something a person can act on. */
export function explain(error: unknown): Error {
  if (
    error instanceof ChainError ||
    error instanceof WalletError ||
    error instanceof UncertainError
  ) {
    return error;
  }
  const text = error instanceof Error ? error.message : String(error);
  const code = Number(/Error\(Contract, #(\d+)\)/.exec(text)?.[1]);
  if (code in ERRORS) return new ChainError(ERRORS[code], code);
  if (/MissingValue.*contract|contract.*(MissingValue|does not exist)/is.test(text)) {
    return new ChainError(
      "This Quietpay contract isn't on Testnet any more. Stellar wipes Testnet a few times a year."
    );
  }
  if (/account not found/i.test(text)) {
    return new ChainError("This account doesn't exist on Testnet yet.");
  }
  if (/fetch|network|timeout|socket/i.test(text)) {
    return new ChainError("Couldn't reach the Stellar network. Check your connection and retry.");
  }
  return new ChainError(`Stellar rejected the request: ${text.slice(0, 200)}`);
}

const server = new rpc.Server(RPC_URL);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const isMissing = (error: unknown) => /not found/i.test(String(error));

/**
 * Repeats a request that is safe to repeat. The public servers are sometimes a
 * few seconds apart, so "not found" isn't believed the first time either.
 */
async function retry<T>(request: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request();
    } catch (error) {
      if (attempt === (isMissing(error) ? 4 : 6)) throw error;
      await wait(isMissing(error) ? 1500 : 500 * attempt);
    }
  }
}

/** Something changed on the network in the meantime. Nothing happened, so start over. */
class OutdatedError extends Error {}

const bytes = (value: Uint8Array) => nativeToScVal(value, { type: "bytes" });
const address = (value: string) => new Address(value).toScVal();
const u32 = (value: number) => nativeToScVal(value, { type: "u32" });

/** How long a signed transaction stays valid. Leaves time to approve it. */
const VALID_SECONDS = 180;
const MAX_INCLUSION_FEE = 100_000;

let feeCheckedAt = 0;
let inclusionFee = BASE_FEE;

/** What the network is asking for right now, so busy times don't block payments. */
async function currentFee(): Promise<string> {
  if (Date.now() - feeCheckedAt > 60_000) {
    try {
      const { sorobanInclusionFee } = await server.getFeeStats();
      const asked = Number(sorobanInclusionFee.p95) * 2;
      inclusionFee = String(Math.min(Math.max(asked, Number(BASE_FEE)), MAX_INCLUSION_FEE));
      feeCheckedAt = Date.now();
    } catch {
      // Not worth failing over. The last known fee is a fine guess.
    }
  }
  return inclusionFee;
}

function build(source: Account, operations: xdr.Operation[], fee: string = BASE_FEE): Transaction {
  const builder = new TransactionBuilder(source, { fee, networkPassphrase: Networks.TESTNET });
  for (const operation of operations) builder.addOperation(operation);
  const expires = Math.floor(now()) + VALID_SECONDS;
  return builder.setTimebounds(0, expires).build();
}

let clockOffset = 0;

/** Unix seconds by the network's clock, once syncClock has run. */
export const now = () => Date.now() / 1000 + clockOffset;

/** Corrects for a device whose clock is wrong, which would break deadlines. */
export async function syncClock(): Promise<void> {
  // Never holds the page up for long, for example without a connection.
  await Promise.race([measureClock(), wait(2500)]);
}

async function measureClock(): Promise<void> {
  try {
    const sent = Date.now();
    // Any hash will do. The answer always says when the last ledger closed.
    const { latestLedgerCloseTime } = await retry(() => server.getTransaction("00".repeat(32)));
    const difference = Number(latestLedgerCloseTime) - (sent + Date.now()) / 2000;
    // The last ledger is always a few seconds old, so small gaps mean nothing.
    clockOffset = Math.abs(difference) > 30 ? difference : 0;
  } catch {
    // The device's own clock is the next best thing.
  }
}

/** Calls a read-only method. Nothing is sent and no account is needed. */
async function read(contractId: string, method: string, args: xdr.ScVal[] = []): Promise<unknown> {
  try {
    const source = new Account(Keypair.random().publicKey(), "0");
    const transaction = build(source, [new Contract(contractId).call(method, ...args)]);
    const result = await retry(() => server.simulateTransaction(transaction));
    if (rpc.Api.isSimulationError(result)) throw new Error(result.error);
    if (!result.result) throw new Error("the contract returned nothing");
    return scValToNative(result.result.retval);
  } catch (error) {
    throw explain(error);
  }
}

export type Outcome =
  | { state: "success"; value: unknown }
  | { state: "failed" }
  /** It can never happen now. */
  | { state: "expired" }
  | { state: "waiting" };

/** What became of a transaction that stops being valid at `expires`. */
export async function outcomeOf(hash: string, expires: number): Promise<Outcome> {
  const result = await server.getTransaction(hash);
  switch (result.status) {
    case rpc.Api.GetTransactionStatus.SUCCESS:
      return {
        state: "success",
        value: result.returnValue && scValToNative(result.returnValue)
      };
    case rpc.Api.GetTransactionStatus.FAILED:
      return { state: "failed" };
    default:
      // Only certain when the server that answered has itself gone past the end.
      return { state: Number(result.latestLedgerCloseTime) > expires ? "expired" : "waiting" };
  }
}

export interface Sent {
  hash: string;
  expires: number;
}

const REFUSALS: Record<string, string> = {
  txTooLate: "It took too long to approve, so nothing was sent. Try again.",
  txInsufficientBalance: "The account doesn't have enough XLM for the network fee.",
  txInsufficientFee: "The network is very busy. Wait a minute, then try again."
};

/**
 * Signs and submits a transaction, then waits until its result is certain.
 * `onSigned` runs before anything is sent, so the caller can save the hash.
 */
async function submit(
  signer: Signer,
  transaction: Transaction,
  onSigned?: (sent: Sent) => void
): Promise<Receipt> {
  const signed = await signer.sign(transaction);
  const hash = toHex(signed.hash());
  const expires = Number(signed.timeBounds?.maxTime);
  onSigned?.({ hash, expires });

  let delivered = false;
  let tries = 0;
  while (now() < expires + 45) {
    try {
      // Safe to repeat, because a signed transaction only counts once.
      if (!delivered) {
        tries++;
        const sent = await server.sendTransaction(signed);
        if (sent.status === "ERROR") {
          const reason = sent.errorResult?.result.type ?? "";
          // After a dropped connection, a refusal can mean that an earlier try got
          // through. Only a first try's refusal proves that nothing was sent.
          if (tries === 1) {
            if (reason === "txBadSeq") throw new OutdatedError();
            throw new ChainError(REFUSALS[reason] ?? `Stellar refused the payment (${reason}).`);
          }
        }
        delivered = sent.status !== "TRY_AGAIN_LATER";
      }
      const outcome = await outcomeOf(hash, expires);
      if (outcome.state === "success") return { hash, value: outcome.value };
      // Final, and proof that no money moved. Preparing it again either works or
      // says what's wrong.
      if (outcome.state === "failed") throw new OutdatedError();
      if (outcome.state === "expired") {
        throw new ChainError("The payment didn't go through, so no money moved. It's safe to retry.");
      }
    } catch (error) {
      if (error instanceof ChainError || error instanceof OutdatedError) throw error;
      // A dropped connection says nothing about the transaction. Keep asking.
    }
    await wait(1500);
  }
  throw new UncertainError(
    "The connection dropped before Stellar confirmed this. It may have gone through."
  );
}

/** Builds, signs and submits, starting over if the network moved on meanwhile. */
async function execute(
  signer: Signer,
  operation: xdr.Operation,
  prepare: (transaction: Transaction) => Promise<Transaction> = async (it) => it,
  onSigned?: (sent: Sent) => void
): Promise<Receipt> {
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        const { accountId, sequenceNumber } = await retry(async () => {
          const account = await server.getAccount(signer.address);
          return { accountId: account.accountId(), sequenceNumber: account.sequenceNumber() };
        });
        const fee = await currentFee();
        // Rebuilt for each try, because building moves the sequence number on.
        const transaction = await retry(() =>
          prepare(build(new Account(accountId, sequenceNumber), [operation], fee))
        );
        return await submit(signer, transaction, onSigned);
      } catch (error) {
        if (!(error instanceof OutdatedError)) throw error;
        if (attempt === 4) {
          throw new ChainError("Stellar is very busy, so this didn't go through. No money moved.");
        }
        // Not all at the same moment again.
        await wait(4000 + Math.random() * 3000);
      }
    }
  } catch (error) {
    throw explain(error);
  }
}

function call(
  signer: Signer,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
  onSigned?: (sent: Sent) => void,
  adjust: (transaction: Transaction) => Transaction = (it) => it
): Promise<Receipt> {
  const operation = new Contract(contractId).call(method, ...args);
  const prepare = async (it: Transaction) => adjust(await server.prepareTransaction(it));
  return execute(signer, operation, prepare, onSigned);
}

/** How many payouts can be made at the same moment without getting in each other's way. */
const RESERVED = 5;
const MAX_INSTRUCTIONS = 400_000_000;
/** The most one payout can take up, with 128 people and the longest label. */
const LARGEST_PAYOUT_BYTES = 9_500;
/** More than the network charges for one more entry, in stroops. */
const FEE_PER_ENTRY = 10_000n;

/**
 * A transaction has to declare every entry it will write, and how many bytes.
 * When several people pay at once, a new payout can end up with a higher number
 * than the one it was prepared for, and it would fail. So this also lists the
 * next few numbers, and leaves room for whatever other people put there, because
 * listed entries that exist count as written.
 *
 * If even more people pay at once, it fails without moving money, and `execute`
 * starts over.
 */
function reserveNumbers(transaction: Transaction, contractId: string, next: number): Transaction {
  const envelope = transaction.toEnvelope();
  if (envelope.type !== "envelopeTypeTx" || envelope.value.tx.ext.type !== "sorobanData") {
    throw new Error("the prepared transaction has no resource data");
  }
  const data = envelope.value.tx.ext.value;
  const entry = (kind: string, id: number) =>
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(contractId).toScAddress(),
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(kind), u32(id)]),
        durability: xdr.ContractDataDurability.persistent
      })
    );
  const builder = new SorobanDataBuilder(data);
  const listed = new Set(builder.getReadWrite().map((key) => key.toXDR("base64")));
  const extra = Array.from({ length: RESERVED }, (_, i) => next + i)
    .flatMap((id) => [entry("Payout", id), entry("Codes", id), entry("Shares", id)])
    .filter((key) => !listed.has(key.toXDR("base64")));

  const resourceFee = BigInt(data.resourceFee.toString()) + FEE_PER_ENTRY * BigInt(extra.length);
  const { instructions, diskReadBytes, writeBytes } = data.resources;
  const sorobanData = builder
    .appendFootprint([], extra)
    .setResources(
      // Loading other people's entries takes a little more work too.
      Math.min(Math.ceil(instructions * 1.1), MAX_INSTRUCTIONS),
      diskReadBytes,
      writeBytes + (RESERVED - 1) * LARGEST_PAYOUT_BYTES
    )
    .setResourceFee(resourceFee.toString())
    .build();
  return TransactionBuilder.cloneFrom(transaction, { sorobanData }).build();
}

export interface NewPayout {
  currency: Currency;
  /** What one share is worth, in the smallest unit. */
  share: bigint;
  /** In any order. The contract gets them sorted, which hides the original order. */
  entries: Entry[];
  /** Unix seconds. */
  deadline: number;
  note: string;
}

export async function createPayout(
  sender: Signer,
  contractId: string,
  payout: NewPayout,
  onSigned?: (sent: Sent) => void
): Promise<Receipt & { id: number }> {
  const entries = [...payout.entries].sort((a, b) => (a.code < b.code ? -1 : 1));
  const args = [
    address(sender.address),
    address(payout.currency.contract),
    nativeToScVal(payout.share, { type: "i128" }),
    xdr.ScVal.scvVec(entries.map(({ code }) => bytes(toBytes32(code)))),
    xdr.ScVal.scvVec(entries.map(({ shares }) => u32(shares))),
    nativeToScVal(BigInt(payout.deadline), { type: "u64" }),
    nativeToScVal(payout.note, { type: "string" })
  ];
  let next: number;
  try {
    next = (await getLatestId(contractId)) + 1;
  } catch (error) {
    throw explain(error);
  }
  const receipt = await call(sender, contractId, "create", args, onSigned, (it) =>
    reserveNumbers(it, contractId, next)
  );
  return { ...receipt, id: Number(receipt.value) };
}

/** `payer` only pays the network fee. It has no say in who gets the money. */
export function submitClaim(
  payer: Signer,
  contractId: string,
  id: number,
  recipient: string,
  proof: AnyProof
): Promise<Receipt> {
  const field = (name: string, value: Uint8Array) =>
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: bytes(value) });
  return call(payer, contractId, "claim", [
    u32(id),
    address(recipient),
    "nullifiers" in proof
      ? xdr.ScVal.scvVec(proof.nullifiers.map(bytes))
      : bytes(proof.nullifier),
    xdr.ScVal.scvMap([field("a", proof.a), field("b", proof.b), field("c", proof.c)])
  ]);
}

export function refundPayout(payer: Signer, contractId: string, id: number): Promise<Receipt> {
  return call(payer, contractId, "refund", [u32(id)]);
}

export async function getPayout(contractId: string, id: number): Promise<Payout> {
  type Common = Omit<Payout, "id" | "root" | "deadline" | "share" | "shares"> & {
    root: Uint8Array;
    deadline: bigint;
  };
  // Contracts from before shares paid everyone the same amount, once.
  type Raw = Common & ({ share: bigint; shares: number } | { amount: bigint });
  const raw = (await read(contractId, "payout", [u32(id)])) as Raw;
  const { sender, token, people, claimed, refunded, note } = raw;
  const [share, shares] = "amount" in raw ? [raw.amount, people] : [raw.share, raw.shares];
  return {
    ...{ id, sender, token, share, people, shares, claimed, refunded, note },
    root: fromBytes(raw.root),
    deadline: Number(raw.deadline)
  };
}

/** Everyone on a payout's list, with how many shares they have. */
export async function getEntries(contractId: string, id: number): Promise<Entry[]> {
  const list = (method: string) => read(contractId, method, [u32(id)]);
  const [codes, shares] = await Promise.all([
    list("codes") as Promise<Uint8Array[]>,
    sameForAll(contractId) ? undefined : (list("shares") as Promise<number[]>)
  ]);
  return codes.map((code, i) => ({ code: fromBytes(code), shares: shares?.[i] ?? 1 }));
}

export async function getLatestId(contractId: string): Promise<number> {
  return (await read(contractId, "latest")) as number;
}

export async function isClaimed(
  contractId: string,
  id: number,
  nullifier: bigint
): Promise<boolean> {
  const args = [u32(id), bytes(toBytes32(nullifier))];
  return (await read(contractId, "is_claimed", args)) as boolean;
}

/** What an account holds, or undefined if it can't hold this currency yet. */
export async function getBalance(owner: string, currency: Currency): Promise<bigint | undefined> {
  try {
    return (await read(currency.contract, "balance", [address(owner)])) as bigint;
  } catch (error) {
    if (error instanceof ChainError && error.code === TOKEN_TRUSTLINE_MISSING) return undefined;
    throw error;
  }
}

/** Gives a Testnet account free test XLM, creating it if needed. */
async function fund(publicKey: string): Promise<void> {
  await retry(async () => {
    const response = await fetch(`${FRIENDBOT_URL}?addr=${publicKey}`);
    // 400 means the account already has its money, which is fine on a retry.
    if (!response.ok && response.status !== 400) {
      throw new Error(`network: friendbot answered ${response.status}`);
    }
  });
}

/** A new Testnet account with free test XLM. */
export async function newFundedAccount(): Promise<Keypair> {
  try {
    const keypair = Keypair.random();
    await fund(keypair.publicKey());
    if (!(await exists(() => server.getAccount(keypair.publicKey())))) {
      throw new Error("network: the new account hasn't arrived yet");
    }
    return keypair;
  } catch (error) {
    throw explain(error);
  }
}

async function exists(request: () => Promise<unknown>): Promise<boolean> {
  try {
    await retry(request);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

/** Lets one of our own accounts hold `currency`. XLM needs no setup. */
export async function acceptCurrency(keypair: Keypair, currency: Currency): Promise<void> {
  if (currency.asset.isNative()) return;
  const signer = keypairSigner(keypair);
  try {
    if (await exists(() => server.getTrustline(keypair.publicKey(), currency.asset))) return;
    await execute(signer, Operation.changeTrust({ asset: currency.asset }));
  } catch (error) {
    throw explain(error);
  }
}

/**
 * Checks that a wallet can receive `amount`, before anyone spends time on a
 * proof. A missing Testnet account is created, because it needs to exist first.
 */
export async function checkRecipient(
  wallet: string,
  currency: Currency,
  amount: bigint
): Promise<void> {
  // Contract wallets hold balances inside the token, so they need no setup.
  if (!wallet.startsWith("G")) return;
  const { asset, code } = currency;
  try {
    if (asset.isNative()) {
      if (!(await exists(() => server.getAccount(wallet)))) await fund(wallet);
      return;
    }
    if (wallet === asset.getIssuer()) return;
    let line: Awaited<ReturnType<typeof server.getTrustline>>;
    try {
      line = await retry(() => server.getTrustline(wallet, asset));
    } catch (error) {
      if (!isMissing(error)) throw error;
      throw new ChainError(
        `This wallet can't receive ${code} yet. Add ${code} in the wallet first, or use another one.`
      );
    }
    if ((line.flags & TRUSTLINE_AUTHORIZED) === 0) {
      throw new ChainError(`The company behind ${code} has blocked this wallet. Use another one.`);
    }
    if (BigInt(line.limit.toString()) - BigInt(line.balance.toString()) < amount) {
      throw new ChainError(`This wallet has reached its own limit for ${code}. Raise it, or use another one.`);
    }
  } catch (error) {
    throw explain(error);
  }
}

/** Swaps test XLM on Stellar's exchange until the account holds `needed`. */
export async function topUp(keypair: Keypair, currency: Currency, needed: bigint): Promise<void> {
  const have = (await getBalance(keypair.publicKey(), currency)) ?? 0n;
  if (currency.asset.isNative() || have >= needed) return;
  await acceptCurrency(keypair, currency);
  const signer = keypairSigner(keypair);
  try {
    const operation = Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      // Whatever the swap doesn't use stays in the account.
      sendMax: "9000",
      destination: keypair.publicKey(),
      destAsset: currency.asset,
      destAmount: toDecimal(needed - have),
      path: []
    });
    await execute(signer, operation);
  } catch {
    throw new ChainError(
      `Couldn't get enough test ${currency.code} for this. Try a smaller amount, or use XLM.`
    );
  }
}

/** An amount in the smallest unit as a plain decimal, like "12.5000000". */
export function toDecimal(amount: bigint): string {
  return `${amount / UNIT}.${(amount % UNIT).toString().padStart(7, "0")}`;
}
