# Quietpay

**Pay a group on Stellar without showing who got which wallet.**

![The Quietpay home page. Six people are on the left and six wallets on the right. The lines between them disappear into the pattern printed inside a pay envelope.](docs/home.png)

Stellar payments are public. If you pay ten people, anyone can see their wallets, what else they hold and where they spend it. Quietpay breaks the link between the person and the wallet. Even the payer can't tell which wallet belongs to whom.

It's for people who pay groups: teams paying contractors, grant programmes and hackathons paying winners, and aid organisations whose recipients could be put at risk by a public list.

## How it works

1. **Each person shares a pay code.** Their browser makes a secret and shows a code derived from it. The secret stays on their device.
2. **The payer locks the money.** They paste the codes and choose one amount for everyone. The contract holds the total.
3. **Each person claims to any wallet.** Their browser makes a zero-knowledge proof that says "I own one of these codes, pay this wallet" without saying which code.

Afterwards, they can **prove their income without showing their wallet**. A receipt tells a landlord or a bank who the payer is and how much they set aside for this person, and nothing else. It's a link that anyone can check in their browser.

What isn't claimed by the deadline goes back to the payer. Payouts can be in XLM or USDC, for up to 256 people.

**[Try it on Testnet](https://yusufadeagbo.github.io/quietpay/)**, or run it yourself.

## How to run

You need [Node.js](https://nodejs.org) 22.12 or later. There is nothing to configure, and you don't need a wallet.

```bash
cd web
npm ci
npm run dev
```

Open the address it prints, then:

1. Choose **Pay people**, then **Try it with an example list**. This adds your browser's own code and four others.
2. Choose **Lock the money**. The app gets a free Testnet account and pays from it.
3. Choose **Make me a new wallet**, then **Claim**.
4. Follow the link to see the payment. It shows the wallet, but not which code was used.

To try a receipt, choose **Prove your pay** after claiming, make one for "Acme Rentals", and open its link in a private window.

To try it as two people, open **Get paid** in a private window, copy the code and add it to a list in your main window. The payout then appears under **Waiting for you** in the private window. You can also pay in test USDC, or from the [Freighter](https://www.freighter.app) wallet set to Test Net.

## On Testnet

Contract: [`CBK3TL5BQL3XTQNYKHG64LPUHZE2IWOHGNP6G6CVA4OCMVTRJAWPRYIN`](https://stellar.expert/explorer/testnet/contract/CBK3TL5BQL3XTQNYKHG64LPUHZE2IWOHGNP6G6CVA4OCMVTRJAWPRYIN)

| Step | Transaction |
|---|---|
| Lock 75 XLM for three people | [`3c74dc7c…`](https://stellar.expert/explorer/testnet/tx/3c74dc7c6d0f678e00a746da00931104735e0faca368dafca0337e233f9c2d93) |
| First claim, fee paid by an unrelated account | [`59c5437e…`](https://stellar.expert/explorer/testnet/tx/59c5437ea944b78497f35ade3ca927384b4057fe0366f1becd89dffccccb8fb7) |
| Second claim | [`359cc0d7…`](https://stellar.expert/explorer/testnet/tx/359cc0d7fb942eeeaee4e71d051a631ff7e7c85116e33eee96d1951affb21e68) |
| Unclaimed 25 XLM refunded after the deadline | [`2a74ff79…`](https://stellar.expert/explorer/testnet/tx/2a74ff79c918ea3084ec13abb036624220eeedb2b257274a1126ce04dfd0a2ef) |
| Lock 15 USDC for three people | [`4e2c7b20…`](https://stellar.expert/explorer/testnet/tx/4e2c7b2007ee269ff55feb10a30400f5f3fb1bee0e90d8d0995117ddd8ec6280) |
| Claim in USDC | [`e86e838b…`](https://stellar.expert/explorer/testnet/tx/e86e838b0360be11720947a8db79142e218a6e4e97eeecc8eaa061de0c14196d) |
| Lock money for 256 people | [`1ef5089d…`](https://stellar.expert/explorer/testnet/tx/1ef5089d25c16fa8cfb01cbd2bcf48a6ab93378d65683aa8ff3bdb231214d6f1) |
| Claim from that list | [`e9b1d35f…`](https://stellar.expert/explorer/testnet/tx/e9b1d35f6d9d3b9a24788d441214e9a71ce97d694a5e1eb1553beae6652d22d1) |

Repeat all of it, including the attempts to cheat, with `npm run test:live` in `web/`. It takes about six minutes, because it waits for a deadline to pass.

## What it protects against

| Attempt | What happens |
|---|---|
| Copying someone's proof to get paid instead of them | Rejected. The proof names the wallet it pays |
| Claiming twice, to the same or another wallet | Rejected. Each code gives one fixed marker per payout |
| Altering a used proof so it looks new | Rejected. The contract remembers the marker, not the proof |
| Using a proof in another payout or contract | Rejected. The proof covers both |
| A payout in a worthless token, made to look real | The app hides it, and only claims XLM and Circle's USDC |
| Setting up a payout nobody can claim | Not possible. The contract builds the list's Merkle tree itself |
| The payer taking the money back early | Not possible before the deadline |
| Someone changing the contract | Not possible. It has no admin and can't be upgraded |

[When things go wrong](docs/when-things-go-wrong.md) covers lost connections, closed tabs, wrong clocks and more, with the test for each one.

## What it doesn't hide

- **The payer, the amounts, the pay codes and the paid wallets are public.** Only the match between codes and wallets is hidden.
- **Small lists hide less.** A payer could also fill a list with their own codes, which would leave you with nobody to blend in with. Claim only if you recognise the group.
- **Your own habits can give you away.** Examples are claiming to a wallet people know is yours, or moving the money there straight after.
- **The network sees your IP address.** The app talks to Stellar's public Testnet servers directly.

## Not finished

- **Testnet only, and not audited.** One person made the proving key, so that person could fake proofs. Real money needs a [setup ceremony](https://docs.circom.io/getting-started/proving-circuits/) with several independent people.
- **Freighter is only tested with a stand-in.** The browser tests answer the same messages as the extension and sign real transactions, but nobody has recorded a run with the extension itself. Other wallets aren't supported.
- **Claim fees are free only on Testnet**, where the app creates a throwaway account to pay them. On Mainnet, someone would have to run a small service that submits claims. The contract already allows that, because anyone can submit a claim without being able to change it.
- **Losing your key means losing unclaimed money.** The app offers a backup key, but there is no recovery without it.

## How it's built

```text
circuits/   the zero-knowledge circuit (Circom, Groth16 on BN254)
contract/   the Soroban contract that holds and pays the money (Rust)
web/        the app (Svelte, TypeScript). Proofs are made in the browser
```

For a person with `secret`, the circuit checks:

```text
pay code  = Poseidon(secret), and it is in the payout's Merkle tree
marker    = Poseidon(secret, payout)
recipient = the wallet to pay
```

When a payout is made, the contract builds the Merkle tree with Stellar's built-in Poseidon function, so a payout that exists can always be claimed. For 256 people that takes about two thirds of what one transaction may use.

For a claim, it verifies the proof with Stellar's built-in BN254 functions, records the marker and sends the money, all in one transaction. The payout value covers the contract's address and the payout number.

### Receipts

A receipt uses the same circuit as a claim, with other values in place of the payout and the recipient:

```text
scope     = hash("scope", contract, payout number, who it's for)
statement = hash("statement", all of that, and the date)
person    = Poseidon(secret, scope)
```

- Changing the name, date or payout breaks the proof.
- `person` is the same each time one person shows one payout to one audience, so nobody can pose as two people. It's different for every other audience, and from the marker used in the claim, so it can't be linked to a wallet.
- No contract accepts these values, so a receipt can't be used to take money.

It proves that the person is on the payer's list for that amount. It doesn't prove that they've collected it, or their name, and only the payer can confirm that the paying account is theirs.

## Tests

```bash
cargo test --manifest-path contract/Cargo.toml   # contract, with real proofs
cd web
npm run check                                    # types
npm test                                         # hashing, pay codes, input checks
npx playwright install chromium                  # once
npm run test:e2e                                 # two people, USDC and Freighter, in a browser
npm run test:live                                # the attacks above, on Testnet
```

To deploy your own contract you also need Rust with the `wasm32v1-none` target and Stellar CLI 30 or later. Run `npm run deploy -- <key name>` in `web/`. It updates the address the app uses.

If you change the circuit, compile it with [circom 2](https://docs.circom.io/getting-started/installation/) and `--O2`, run a new setup, replace the files in `circuits/setup/`, and run `npm run fixtures`.

## Background

All the code here was written for Stellar Hacks: Full Orbit in December 2026. The way proofs are encoded for Stellar follows [zksoroban](https://github.com/yusufadeagbo/zksoroban), an earlier project by the same author.

[MIT licence](LICENSE)
