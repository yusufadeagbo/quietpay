# Paying people different amounts

Status: the circuit, the contract and `web/src/lib/shares.ts` are done. The app doesn't use them yet, and still works with the deployed contract, which pays everyone the same.

## The problem

Payments on Stellar show their amount. If one person on the list is owed 3,217 and a wallet receives 3,217, the wallet is theirs, however good the proof is.

## How it works

Everyone is paid in equal shares. With shares of 100, someone owed 3,200 has 32 of them. They can claim up to 8 at a time, whenever they like and to any wallets. A proof shows that the claimer owns that many unclaimed shares. It doesn't show which person they are, how many shares they have or how many they've claimed before.

The tree has the same shape as before. Each person takes two places at the bottom, a pay code and a number of shares, so a payout can have 128 people instead of 256.

## What it doesn't hide

- **How many shares each pay code has.** The list is public, though the pay codes don't have names on them. The payer knows whose is whose.
- **The best paid, if they take everything to one wallet.** A wallet that has collected 32 shares can only belong to someone with 32 or more. `crowdSize` counts those people, and `safeTake` gives the most a wallet can take while enough people could own it. The app must show this before a claim.
- **Claims made together.** Several claims in the same minute are probably one person, even to different wallets.
- **Wallets that meet later.** Moving money between two of them links them.

## Limits

- 128 people, and 1,023 shares each.
- Every amount has to be a whole number of shares. Amounts like 3,217.43 need rounding or a small share, and small shares mean many claims.

## Measured on Testnet

| | Instructions | Fee |
|---|---|---|
| Create a payout for 128 people | 279M of the 400M allowed | 0.79 XLM |
| Claim 8 shares | 34M | 0.02 XLM |

A proof takes between 1 and 2 seconds on a laptop, for any number of shares.

## Still to do

- The app: amounts in the pay list, choosing how much to claim and to where, and the warning above
- Receipts. The circuit can already prove "at least this many shares"
- The deploy script, which still uses the old verifying key
- An audit and a proper setup ceremony, as before
