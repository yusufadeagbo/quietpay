import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr
} from "@stellar/stellar-sdk";

import { fromBytes, toBytes32, toHex } from "./field.ts";
import type { ClaimProof } from "./prove.ts";

export const RPC_URL = "https://soroban-testnet.stellar.org";
const FRIENDBOT_URL = "https://friendbot.stellar.org";
const PASSPHRASE = Networks.TESTNET;

/** Testnet XLM, as a token contract. */
export const XLM_TOKEN = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
export const STROOPS = 10_000_000n;

/** Must match `Error` in the contract. */
const ERRORS: Record<number, string> = {
  1: "There's no payout with this number.",
  2: "A payout needs between 2 and 256 people.",
  3: "The amount must be more than zero.",
  4: "The deadline must be within the next 90 days.",
  5: "This pay code was already used to claim this payout.",
  6: "The proof was rejected.",
  7: "This payout has closed.",
  8: "This payout is still open, so it can't be refunded yet.",
  9: "There's nothing left to refund.",
  10: "The same pay code is in the list twice."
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
}

export interface Receipt {
  hash: string;
  value: unknown;
}

export class ChainError extends Error {
  readonly code?: number;

  constructor(message: string, code?: number) {
    super(message);
    this.name = "ChainError";
    this.code = code;
  }
}

/** Turns an RPC or contract failure into something a person can act on. */
export function explain(error: unknown): ChainError {
  if (error instanceof ChainError) return error;
  const text = error instanceof Error ? error.message : String(error);
  const code = Number(/Error\(Contract, #(\d+)\)/.exec(text)?.[1]);
  if (text.includes("balance is not sufficient") || text.includes("resulting balance")) {
    return new ChainError("The account doesn't have enough money for this.");
  }
  if (code in ERRORS) return new ChainError(ERRORS[code], code);
  if (/fetch|network|timeout|socket/i.test(text)) {
    return new ChainError("Couldn't reach the Stellar network. Check your connection and retry.");
  }
  return new ChainError(`Stellar rejected the request: ${text.slice(0, 200)}`);
}

const server = new rpc.Server(RPC_URL);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Repeats a read-only request when the connection fails. */
async function retry<T>(request: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request();
    } catch (error) {
      if (attempt === 5) throw error;
      await wait(500 * attempt);
    }
  }
}

const bytes = (value: Uint8Array) => nativeToScVal(value, { type: "bytes" });
const address = (value: string) => new Address(value).toScVal();
const u32 = (value: number) => nativeToScVal(value, { type: "u32" });

function build(source: Account, contractId: string, method: string, args: xdr.ScVal[]) {
  return new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(60)
    .build();
}

/** Calls a read-only method. Nothing is sent and no account is needed. */
async function read(contractId: string, method: string, args: xdr.ScVal[]): Promise<unknown> {
  try {
    const source = new Account(Keypair.random().publicKey(), "0");
    const result = await retry(() =>
      server.simulateTransaction(build(source, contractId, method, args))
    );
    if (rpc.Api.isSimulationError(result)) throw new Error(result.error);
    if (!result.result) throw new Error("the contract returned nothing");
    return scValToNative(result.result.retval);
  } catch (error) {
    throw explain(error);
  }
}

async function send(
  signer: Keypair,
  contractId: string,
  method: string,
  args: xdr.ScVal[]
): Promise<Receipt> {
  try {
    const source = await retry(() => server.getAccount(signer.publicKey()));
    const transaction = await retry(() =>
      server.prepareTransaction(
        build(new Account(source.accountId(), source.sequenceNumber()), contractId, method, args)
      )
    );
    transaction.sign(signer);
    const hash = toHex(transaction.hash());

    // The signed transaction can only count once, so sending it again after a
    // dropped connection is safe.
    const sent = await retry(() => server.sendTransaction(transaction));
    if (sent.status === "ERROR") throw new Error("the transaction was not accepted");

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
  } catch (error) {
    throw explain(error);
  }
}

export interface NewPayout {
  /** In stroops, for each person. */
  amount: bigint;
  /** In ascending order. */
  codes: bigint[];
  root: bigint;
  /** Unix seconds. */
  deadline: number;
  token?: string;
}

export async function createPayout(
  sender: Keypair,
  contractId: string,
  payout: NewPayout
): Promise<Receipt & { id: number }> {
  const receipt = await send(sender, contractId, "create", [
    address(sender.publicKey()),
    address(payout.token ?? XLM_TOKEN),
    nativeToScVal(payout.amount, { type: "i128" }),
    xdr.ScVal.scvVec(payout.codes.map((code) => bytes(toBytes32(code)))),
    bytes(toBytes32(payout.root)),
    nativeToScVal(BigInt(payout.deadline), { type: "u64" })
  ]);
  return { ...receipt, id: Number(receipt.value) };
}

/** `payer` only pays the network fee. It has no say in who gets the money. */
export function submitClaim(
  payer: Keypair,
  contractId: string,
  id: number,
  recipient: string,
  proof: ClaimProof
): Promise<Receipt> {
  const field = (name: string, value: Uint8Array) =>
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: bytes(value) });
  return send(payer, contractId, "claim", [
    u32(id),
    address(recipient),
    bytes(proof.nullifier),
    xdr.ScVal.scvMap([field("a", proof.a), field("b", proof.b), field("c", proof.c)])
  ]);
}

export function refundPayout(payer: Keypair, contractId: string, id: number): Promise<Receipt> {
  return send(payer, contractId, "refund", [u32(id)]);
}

export async function getPayout(contractId: string, id: number): Promise<Payout> {
  const raw = (await read(contractId, "payout", [u32(id)])) as {
    sender: string;
    token: string;
    amount: bigint;
    people: number;
    claimed: number;
    root: Uint8Array;
    deadline: bigint;
    refunded: boolean;
  };
  return { ...raw, id, root: fromBytes(raw.root), deadline: Number(raw.deadline) };
}

export async function getCodes(contractId: string, id: number): Promise<bigint[]> {
  const raw = (await read(contractId, "codes", [u32(id)])) as Uint8Array[];
  return raw.map(fromBytes);
}

export async function isClaimed(
  contractId: string,
  id: number,
  nullifier: bigint
): Promise<boolean> {
  const args = [u32(id), bytes(toBytes32(nullifier))];
  return (await read(contractId, "is_claimed", args)) as boolean;
}

/** A new Testnet account with free test money. */
export async function newFundedAccount(): Promise<Keypair> {
  const keypair = Keypair.random();
  await fund(keypair.publicKey());
  return keypair;
}

export async function fund(publicKey: string): Promise<void> {
  try {
    await retry(async () => {
      const response = await fetch(`${FRIENDBOT_URL}?addr=${publicKey}`);
      // 400 means the account already has its money, which is fine on a retry.
      if (!response.ok && response.status !== 400) {
        throw new Error(`network: friendbot answered ${response.status}`);
      }
    });
    await retry(() => server.getAccount(publicKey));
  } catch (error) {
    throw explain(error);
  }
}

/** XLM balance in stroops. */
export async function getBalance(publicKey: string): Promise<bigint> {
  return (await read(XLM_TOKEN, "balance", [address(publicKey)])) as bigint;
}

/**
 * Creates the wallet on Testnet if it doesn't exist yet, since an account has to
 * exist before it can receive XLM.
 */
export async function ensureWallet(wallet: string): Promise<void> {
  if (!wallet.startsWith("G")) return;
  try {
    await retry(() =>
      server.getAccount(wallet).catch((error: unknown) => {
        if (/not found/i.test(String(error))) return fund(wallet);
        throw error;
      })
    );
  } catch (error) {
    throw explain(error);
  }
}
