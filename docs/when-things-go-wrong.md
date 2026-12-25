# When things go wrong

What Quietpay does in the cases that usually lose people money or trust. Each row names the test that covers it. If you find a case that isn't here, please open an issue.

## Paying

| Case | What happens | Covered by |
|---|---|---|
| The connection dies after paying, before the answer arrives | The payment was saved before it was sent. The form stays blocked until Stellar proves that it went through, or that it no longer can | `disasters.spec.ts`, `payment.test.ts` |
| Stellar refuses a repeated send, because the first one worked | The app keeps waiting for the first one. It never signs a second payment | `payment.test.ts` |
| Several people pay at the same moment | Each transaction reserves the next 5 payout numbers. If it still gets crowded, it fails without moving money and starts over by itself | `live-test.ts` |
| The network is busy | The app offers the fee others are paying, up to 0.01 XLM, and keeps trying | `payment.test.ts` |
| Approving in the wallet takes too long | Nothing is sent, and the app says so | `payment.test.ts` |
| The wallet is on another network, declines, or has too little money | Explained before or instead of paying | `payout.spec.ts` |
| Codes pasted from a spreadsheet or a chat, with names | The codes are picked out. Names stay on the device | `input.test.ts` |
| A typo in a code, or the same code twice | The line number is shown. Every code has a checksum | `field.test.ts`, `input.test.ts` |
| An amount that could be read two ways, like `1,5` or `1.234` | Refused with its line number, never guessed. The slip lists how many people get each amount | `input.test.ts`, `payout.spec.ts` |
| Amounts too uneven to split into equal shares | The app offers to round them, and changes the list so it shows what will be paid | `input.test.ts`, `payout.spec.ts` |
| Someone sends their secret key instead of their code | The payer is told, so that person can make a new one | `input.test.ts` |
| The device's clock is wrong | Deadlines use Stellar's clock | `disasters.spec.ts` |

## Claiming

| Case | What happens | Covered by |
|---|---|---|
| The page closes during a claim to a new wallet | The wallet's key was saved before the claim was sent. It's under **Get paid** | `disasters.spec.ts` |
| Someone copies a claim and changes the wallet | The proof names the wallet, so it fails | `tests.rs`, `live-test.ts` |
| Someone claims a share twice, or more shares than they have | Rejected, and a claim that is only partly valid pays nothing | `tests.rs`, `live-test.ts` |
| The best paid take everything to one wallet, which would show it's theirs | The app suggests a safe amount, and warns when only one person could own the wallet | `shares.test.ts`, `payout.spec.ts` |
| Part of the pay was claimed on another device | The app finds where to continue | `inbox.test.ts` |
| A claim in several payments stops halfway | What arrived is kept. The app says how much, and offers the rest | Not tested |
| The wallet can't hold USDC, is blocked by Circle, or is at its own limit | Checked before making a proof | `payout.spec.ts` for the first |
| The money is claimed to Quietpay's own address | Rejected, because it would be stuck | `tests.rs`, `live-test.ts` |
| The proof files arrive damaged or replaced | They're checked against fixed hashes, then downloaded again | `safety.test.ts` for the hashes |
| The key in the browser is replaced by mistake | The previous key still works | `safety.test.ts`, `inbox.test.ts` |
| The browser refuses to save anything | The app still works, and warns people to copy their keys | `disasters.spec.ts` |

## Attacks on the payout itself

| Case | What happens | Covered by |
|---|---|---|
| A payer sets up a payout nobody can claim | Not possible. The contract builds the Merkle tree itself from the list | `tests.rs` |
| A payout in a worthless token that looks real | The app hides it and won't claim it | `inbox.test.ts` |
| A label with characters that disguise the text | They're removed before it's shown | `safety.test.ts` |
| An old link after a new contract is deployed | Links name their contract, so they never open someone else's payout. Earlier contracts still work | `safety.test.ts`, `disasters.spec.ts` |
| Code injected into the page tries to send keys away | The page may only contact Stellar's Testnet servers | `disasters.spec.ts` |
| Money is created, lost or paid twice by some odd sequence | 60 random games of 25 moves each check the balance after every move | `tests.rs` |

## Receipts

| Case | What happens | Covered by |
|---|---|---|
| The name, date, amount or payout is changed | The check fails | `receipt.test.ts`, `receipt.spec.ts` |
| A receipt made for one landlord is shown to another | It still names the first one, and the page says to check that | `receipt.spec.ts` |
| Several people use one person's receipt with the same landlord | They all have the same number | `receipt.test.ts` |
| Someone tries to claim money with a receipt | The proof doesn't fit a claim | `receipt.test.ts` |
| The link is cut off, or contains characters that mislead | It's refused before anything is checked | `receipt.test.ts`, `receipt.spec.ts` |
| Stellar can't be reached | The page says it couldn't check, not that the receipt is false | Not tested |

## What it can't fix

- **A lost key with no backup.** Unclaimed money goes back to the payer after the deadline, but the person can't claim it.
- **An issuer freezing its own asset.** Circle can block any account that holds USDC, including this contract.
- **A payer who closes their account.** The refund waits in the contract until the account exists again and can hold the currency.
- **An exchange deposit address.** Those need a memo. The app warns about it, but can't recognise one.
- **Testnet resets.** Stellar wipes Testnet a few times a year, and every payout goes with it.
- **A device with malware, or a malicious browser extension.** They can read whatever the browser can.
