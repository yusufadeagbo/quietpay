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
  type Transaction,
  TransactionBuilder,
  xdr
} from "@stellar/stellar-sdk";

import type { Currency } from "./assets.ts";
import { fromBytes, toBytes32, toHex } from "./field.ts";
import type { ClaimProof } from "./prove.ts";
import { keypairSigner, type Signer, WalletError } from "./signer.ts";

const RPC_URL = "https://soroban-testnet.stellar.org";
const FRIENDBOT_URL = "https://friendbot.stellar.org";

/** The smallest unit is a ten-millionth, for XLM and USDC alike. */
export const UNIT = 10_000_000n;

const TOKEN_BALANCE_TOO_LOW = 10;
const TOKEN_TRUSTLINE_MISSING = 13;

/** Ours start at 101 and must match `Error` in the contract. */
const ERRORS: Record<number, string> = {
  [TOKEN_BALANCE_TOO_LOW]: "The account doesn't have enough money for this.",
  [TOKEN_TRUSTLINE_MISSING]: "One of the accounts isn't set up to hold this currency.",
  101: "There's no payout with this number.",
  102: "A payout needs between 2 and 256 people.",
  103: "The amount must be more than zero.",
  104: "The deadline must be within the next 90 days.",
  105: "This pay code was already used to claim this payout.",
  106: "The proof was rejected.",
  107: "This payout has closed.",
  108: "This payout is still open, so it can't be refunded yet.",
  109: "There's nothing left to refund.",
  110: "The pay codes are out of order, or one is in the list twice.",
  111: "The label is too long."
};

export interface Payout {
  id: number;
  sender: string;
  token: string;
  amount: bigint;
  people: number;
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

/** Turns an RPC or contract failure into something a person can act on. */
export function explain(error: unknown): Error {
  if (error instanceof ChainError || error instanceof WalletError) return error;
  const text = error instanceof Error ? error.message : String(error);
  const code = Number(/Error\(Contract, #(\d+)\)/.exec(text)?.[1]);
  if (code in ERRORS) return new ChainError(ERRORS[code], code);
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

/** The account's sequence number was out of date, so nothing happened. */
class StaleAccountError extends Error {}

const bytes = (value: Uint8Array) => nativeToScVal(value, { type: "bytes" });
const address = (value: string) => new Address(value).toScVal();
const u32 = (value: number) => nativeToScVal(value, { type: "u32" });

function build(source: Account, operations: xdr.Operation[]): Transaction {
  const builder = new TransactionBuilder(source, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET
  });
  for (const operation of operations) builder.addOperation(operation);
  // Long enough to read and approve the payment in a wallet.
  return builder.setTimeout(180).build();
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

/** Signs and submits a transaction, then waits for its result. */
async function submit(signer: Signer, transaction: Transaction): Promise<Receipt> {
  const signed = await signer.sign(transaction);
  const hash = toHex(signed.hash());

  // A signed transaction only counts once, so sending it again after a dropped
  // connection is safe.
  const sent = await retry(() => server.sendTransaction(signed));
  if (sent.status === "ERROR") {
    if (sent.errorResult?.result.type === "txBadSeq") throw new StaleAccountError();
    throw new Error("the transaction was not accepted");
  }

  for (let i = 0; i < 40; i++) {
    const result = await retry(() => server.getTransaction(hash));
    if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return { hash, value: result.returnValue && scValToNative(result.returnValue) };
    }
    if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error("the transaction failed");
    }
    await wait(1500);
  }
  throw new ChainError(`Still waiting for transaction ${hash}. Check it before retrying.`);
}

/** Builds, signs and submits, starting over if the account was out of date. */
async function execute(
  signer: Signer,
  operation: xdr.Operation,
  prepare: (transaction: Transaction) => Promise<Transaction> = async (it) => it
): Promise<Receipt> {
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        const { accountId, sequenceNumber } = await retry(async () => {
          const account = await server.getAccount(signer.address);
          return { accountId: account.accountId(), sequenceNumber: account.sequenceNumber() };
        });
        // Rebuilt for each try, because building moves the sequence number on.
        const transaction = await retry(() =>
          prepare(build(new Account(accountId, sequenceNumber), [operation]))
        );
        return await submit(signer, transaction);
      } catch (error) {
        if (!(error instanceof StaleAccountError)) throw error;
        if (attempt === 3) throw new Error("network: the servers are out of step");
        await wait(5000);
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
  args: xdr.ScVal[]
): Promise<Receipt> {
  return execute(signer, new Contract(contractId).call(method, ...args), (transaction) =>
    server.prepareTransaction(transaction)
  );
}

export interface NewPayout {
  currency: Currency;
  /** For each person, in the smallest unit. */
  amount: bigint;
  /** In ascending order. */
  codes: bigint[];
  root: bigint;
  /** Unix seconds. */
  deadline: number;
  note: string;
}

export async function createPayout(
  sender: Signer,
  contractId: string,
  payout: NewPayout
): Promise<Receipt & { id: number }> {
  const receipt = await call(sender, contractId, "create", [
    address(sender.address),
    address(payout.currency.contract),
    nativeToScVal(payout.amount, { type: "i128" }),
    xdr.ScVal.scvVec(payout.codes.map((code) => bytes(toBytes32(code)))),
    bytes(toBytes32(payout.root)),
    nativeToScVal(BigInt(payout.deadline), { type: "u64" }),
    nativeToScVal(payout.note, { type: "string" })
  ]);
  return { ...receipt, id: Number(receipt.value) };
}

/** `payer` only pays the network fee. It has no say in who gets the money. */
export function submitClaim(
  payer: Signer,
  contractId: string,
  id: number,
  recipient: string,
  proof: ClaimProof
): Promise<Receipt> {
  const field = (name: string, value: Uint8Array) =>
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: bytes(value) });
  return call(payer, contractId, "claim", [
    u32(id),
    address(recipient),
    bytes(proof.nullifier),
    xdr.ScVal.scvMap([field("a", proof.a), field("b", proof.b), field("c", proof.c)])
  ]);
}

export function refundPayout(payer: Signer, contractId: string, id: number): Promise<Receipt> {
  return call(payer, contractId, "refund", [u32(id)]);
}

export async function getPayout(contractId: string, id: number): Promise<Payout> {
  const raw = (await read(contractId, "payout", [u32(id)])) as Omit<
    Payout,
    "id" | "root" | "deadline"
  > & { root: Uint8Array; deadline: bigint };
  return { ...raw, id, root: fromBytes(raw.root), deadline: Number(raw.deadline) };
}

export async function getCodes(contractId: string, id: number): Promise<bigint[]> {
  const raw = (await read(contractId, "codes", [u32(id)])) as Uint8Array[];
  return raw.map(fromBytes);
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

const hasTrustline = (publicKey: string, asset: Asset) =>
  exists(() => server.getTrustline(publicKey, asset));

/** Lets one of our own accounts hold `currency`. XLM needs no setup. */
export async function acceptCurrency(keypair: Keypair, currency: Currency): Promise<void> {
  if (currency.asset.isNative()) return;
  const signer = keypairSigner(keypair);
  try {
    if (await hasTrustline(keypair.publicKey(), currency.asset)) return;
    await execute(signer, Operation.changeTrust({ asset: currency.asset }));
  } catch (error) {
    throw explain(error);
  }
}

/**
 * Checks that a wallet can receive `currency`, before anyone spends time on a
 * proof. A missing Testnet account is created, because it needs to exist first.
 */
export async function checkRecipient(wallet: string, currency: Currency): Promise<void> {
  // Contract wallets hold balances inside the token, so they need no setup.
  if (!wallet.startsWith("G")) return;
  try {
    if (currency.asset.isNative()) {
      if (!(await exists(() => server.getAccount(wallet)))) await fund(wallet);
      return;
    }
    if (wallet !== currency.asset.getIssuer() && !(await hasTrustline(wallet, currency.asset))) {
      throw new ChainError(
        `This wallet can't receive ${currency.code} yet. Add ${currency.code} in the wallet first, or use another one.`
      );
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
