# Paying people different amounts

## The problem

Payments on Stellar show their amount. If one person on the list is owed 3,217 and a wallet receives 3,217, the wallet is theirs, however good the proof is.

## How it works

Everyone is paid in equal shares. With shares of 100, someone owed 3,200 has 32 of them. They can claim up to 8 at a time, whenever they like and to any wallets. A proof shows that the claimer owns that many unclaimed shares. It doesn't show which person they are, how many shares they have or how many they've claimed before.

The tree has the same shape as before. Each person takes two places at the bottom, a pay code and a number of shares, so a payout can have 128 people instead of 256.

## What it doesn't hide

- **How many shares each pay code has.** The list is public, though the pay codes don't have names on them. The payer knows whose is whose.
- **The best paid, if they take everything to one wallet.** A wallet that has collected 32 shares can only belong to someone with 32 or more. `crowdSize` counts those people, and `safeTake` gives the most a wallet can take while enough people could own it. The app shows this before a claim and suggests an amount that at least half of the people could have.
- **Habits.** That count is the most people it could be. If someone guesses that a wallet took all of a person's pay, a smaller amount points to the lower paid.
- **Claims made together.** Several claims in the same minute are probably one person, even to different wallets.
- **Wallets that meet later.** Moving money between two of them links them.

## Limits

- 128 people. The contract allows 1,023 shares each. The app stops at 64, which is 8 claims.
- Every amount has to be a whole number of shares. Amounts like 3,217.43 need rounding, which the app offers to do.

## Measured on Testnet

| | Instructions | Fee |
|---|---|---|
| Create a payout for 128 people | 279M of the 400M allowed | 0.79 XLM |
| Claim 8 shares | 34M | 0.02 XLM |

A proof takes between 1 and 2 seconds on a laptop, for any number of shares.

## Looking up claimed shares

Asking Stellar's server about all of someone's shares would show it which ones belong together, and so which wallets do. The app remembers in the browser how many were claimed, and asks only about the next one. After a key is moved to another device, it has to search once, with about ten questions.

## Receipts

A receipt says "at least this many shares", so people can show less than they were given. It uses the same circuit with `receipt` set to 1, which the contract never accepts. It shows only the value of the first share, so one person can't pose as several.
