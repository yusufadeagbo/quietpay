import { Asset, Networks } from "@stellar/stellar-sdk";

/** Something people can be paid in. All amounts have 7 decimals. */
export interface Currency {
  code: string;
  asset: Asset;
  /** The asset's token contract. */
  contract: string;
}

function currency(asset: Asset): Currency {
  return { code: asset.getCode(), asset, contract: asset.contractId(Networks.TESTNET) };
}

export const XLM = currency(Asset.native());
/** Circle's USDC on Testnet. */
export const USDC = currency(
  new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5")
);
export const CURRENCIES = [XLM, USDC];

export function currencyOf(contract: string): Currency | undefined {
  return CURRENCIES.find((item) => item.contract === contract);
}
