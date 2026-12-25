import type { Page } from "@playwright/test";
import { type Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";

interface Options {
  network?: string;
  /** Declines payments, as if the person closed the popup. */
  declines?: boolean;
}

/**
 * Stands in for the Freighter extension. It answers the same window messages the
 * extension does, and signs with a real Testnet key.
 */
export async function installFreighter(page: Page, keypair: Keypair, options: Options = {}) {
  await page.exposeFunction("signWithTestKey", (xdr: string) => {
    if (options.declines) return null;
    const transaction = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
    transaction.sign(keypair);
    return transaction.toXDR();
  });
  await page.addInitScript(
    ({ publicKey, networkPassphrase }) => {
      const sign = (window as unknown as { signWithTestKey(xdr: string): Promise<string | null> })
        .signWithTestKey;
      window.addEventListener("message", async ({ data }) => {
        if (data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
        const answer = async (): Promise<object> => {
          switch (data.type) {
            case "REQUEST_CONNECTION_STATUS":
              return { isConnected: true };
            case "REQUEST_ACCESS":
              return { publicKey };
            case "REQUEST_NETWORK_DETAILS":
              return { networkDetails: { network: "TESTNET", networkUrl: "", networkPassphrase } };
            case "SUBMIT_TRANSACTION": {
              const signedTransaction = await sign(data.transactionXdr);
              return signedTransaction
                ? { signedTransaction, signerAddress: publicKey }
                : { apiError: { code: -4, message: "The user rejected this request." } };
            }
            default:
              return {};
          }
        };
        window.postMessage(
          // The extension really does spell this field "messagedId".
          { source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: data.messageId, ...(await answer()) },
          window.location.origin
        );
      });
    },
    { publicKey: keypair.publicKey(), networkPassphrase: options.network ?? Networks.TESTNET }
  );
}
