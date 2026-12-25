import { type Keypair, Networks, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";

/** An account that can pay: a key held by this app, or a wallet extension. */
export interface Signer {
  address: string;
  sign(transaction: Transaction): Promise<Transaction>;
}

export function keypairSigner(keypair: Keypair): Signer {
  return {
    address: keypair.publicKey(),
    async sign(transaction) {
      transaction.sign(keypair);
      return transaction;
    }
  };
}

/** A wallet problem, worded for the person using it. */
export class WalletError extends Error {
  override name = "WalletError";
}

/** Asks the Freighter extension for an account. It never shares its key. */
export async function connectFreighter(): Promise<Signer> {
  const freighter = await import("@stellar/freighter-api");
  if (!(await freighter.isConnected()).isConnected) {
    throw new WalletError(
      "Freighter wasn't found in this browser. Install it, or use the test account instead."
    );
  }
  const access = await freighter.requestAccess();
  if (access.error || !access.address) {
    throw new WalletError("Freighter didn't share an account. Unlock it, then try again.");
  }
  const network = await freighter.getNetworkDetails();
  if (network.networkPassphrase !== Networks.TESTNET) {
    throw new WalletError("Freighter is on another network. Switch it to Test Net, then try again.");
  }

  return {
    address: access.address,
    async sign(transaction) {
      const signed = await freighter.signTransaction(transaction.toXDR(), {
        networkPassphrase: Networks.TESTNET,
        address: access.address
      });
      if (signed.error || !signed.signedTxXdr) {
        throw new WalletError("The payment wasn't approved in Freighter.");
      }
      if (signed.signerAddress && signed.signerAddress !== access.address) {
        throw new WalletError("Freighter switched to another account. Connect it again.");
      }
      return TransactionBuilder.fromXDR(signed.signedTxXdr, Networks.TESTNET) as Transaction;
    }
  };
}
