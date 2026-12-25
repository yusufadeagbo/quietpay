# Quietpay

**Pay a group on Stellar without showing who got which wallet.**

![The Quietpay home page. Six people are on the left and six wallets on the right. The lines between them disappear into the pattern printed inside a pay envelope.](docs/home.png)

Stellar payments are public. If you pay ten people, anyone can see their wallets, what else they hold and where they spend it. Quietpay breaks the link between the person and the wallet. Even the payer can't tell which wallet belongs to whom.

It's for people who pay groups: teams paying contractors, grant programmes and hackathons paying winners, and aid organisations whose recipients could be put at risk by a public list.

## How it works

1. **Each person shares a pay code.** Their browser makes a secret and shows a code derived from it. The secret stays on their device.
2. **The payer locks the money.** They paste the codes and choose one amount for everyone, or a different one for each. The contract holds the total.
3. **Each person claims to any wallet.** Their browser makes a zero-knowledge proof that says "I own one of these codes, pay this wallet" without saying which code.

If one person is owed 3,200 and a wallet receives 3,200, no proof can hide whose it is. So different amounts are paid in **equal shares**. Someone with 32 shares of 100 can claim them in parts, to several wallets, and the app shows how many people on the list could own each one. [How shares work](docs/different-amounts.md).

Afterwards, they can **prove their income without showing their wallet**. A receipt tells a landlord or a bank who the payer is and that they set aside at least a certain amount for this person, and nothing else. It's a link that anyone can check in their browser.

What isn't claimed by the deadline goes back to the payer. Payouts can be in XLM or USDC, for up to 128 people.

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

To see how different amounts are hidden, choose **Different amounts** before adding the example list. You get the most, so the app suggests claiming only part of it.

To try a receipt, choose **Prove your pay** after claiming, make one for "Acme Rentals", and open its link in a private window.

To try it as two people, open **Get paid** in a private window, copy the code and add it to a list in your main window. The payout then appears under **Waiting for you** in the private window. You can also pay in test USDC, or from the [Freighter](https://www.freighter.app) wallet set to Test Net.

## On Testnet

Contract: [`CDBPHGXREC3C3JZQI45Y3G73VJPU2U5FWZ3WAZSFAFNT2AAUPE43Z4JU`](https://stellar.expert/explorer/testnet/contract/CDBPHGXREC3C3JZQI45Y3G73VJPU2U5FWZ3WAZSFAFNT2AAUPE43Z4JU)

| Step | Transaction |
|---|---|
| Lock 75 XLM for three people | [`fc2c5b27…`](https://stellar.expert/explorer/testnet/tx/fc2c5b27b97e024cc8f901212815a22a0de1bf5027ce7558ecc95d82cea85e13) |
| First claim, fee paid by an unrelated account | [`11b1752b…`](https://stellar.expert/explorer/testnet/tx/11b1752b025bbc702d3aa766a7df61e0cb1ba1d1f7e3fbeb003627083d758955) |
| Second claim | [`c5e34f54…`](https://stellar.expert/explorer/testnet/tx/c5e34f54c1967cddd6b433d59039d7a73da0a418c16100ee163d012ee6a298bc) |
| Unclaimed 25 XLM refunded after the deadline | [`8fc0bad7…`](https://stellar.expert/explorer/testnet/tx/8fc0bad7276bd56a6303a5556123c5a2ac834e3e5bd8988e228f22f8189c0f20) |
| Lock 15 USDC for three people | [`f3b2b978…`](https://stellar.expert/explorer/testnet/tx/f3b2b978b3b300b29584e01e2f0290ebc5a545a1cafe9e9cbc85bf02ffc09f34) |
| Claim in USDC | [`e6ebf301…`](https://stellar.expert/explorer/testnet/tx/e6ebf3013dfb2bf69c6a55b888254191d867e64c6b892800b5b278b4ad764564) |
| Lock 120, 30 and 30 XLM for three people | [`9e23a4f3…`](https://stellar.expert/explorer/testnet/tx/9e23a4f39e3b65598ccd35753f8ffc080ef2e0a7d86a666206438ce9c12fdb50) |
| Claim 80 of the 120 | [`86bc7154…`](https://stellar.expert/explorer/testnet/tx/86bc71547c67c083a45ef748cd8cbb137e65b47333749e84805dc17d5649cc00) |
| Claim the other 40 to another wallet | [`05b39302…`](https://stellar.expert/explorer/testnet/tx/05b393029a30e33df42e864f8802600ec646eb9c2f2d6cbe165b375121dfd3df) |
| Lock money for 128 people | [`bf0c1554…`](https://stellar.expert/explorer/testnet/tx/bf0c15549336e94e39a3bea9b7a7f1a09fac4fb19ebaef8226fc301a3f411d00) |
| Claim from that list | [`ac79f058…`](https://stellar.expert/explorer/testnet/tx/ac79f0587c9a563013b61e020728981af31c1a1f9f729e042b7c2a31f1e4243a) |

Repeat all of it, including the attempts to cheat, with `npm run test:live` in `web/`. It takes about six minutes, because it waits for a deadline to pass.

## What it protects against

| Attempt | What happens |
|---|---|
| Copying someone's proof to get paid instead of them | Rejected. The proof names the wallet it pays |
| Claiming twice, to the same or another wallet | Rejected. Each share has one fixed marker per payout |
| Claiming more shares than you were given | Rejected. The number is part of the tree |
| Altering a used proof so it looks new | Rejected. The contract remembers the marker, not the proof |
| Using a proof in another payout or contract | Rejected. The proof covers both |
| A payout in a worthless token, made to look real | The app hides it, and only claims XLM and Circle's USDC |
| Setting up a payout nobody can claim | Not possible. The contract builds the list's Merkle tree itself |
| The payer taking the money back early | Not possible before the deadline |
| Someone changing the contract | Not possible. It has no admin and can't be upgraded |

[When things go wrong](docs/when-things-go-wrong.md) covers lost connections, closed tabs, wrong clocks and more, with the test for each one.

## What it doesn't hide

- **The payer, the amounts, the pay codes and the paid wallets are public.** Only the match between codes and wallets is hidden.
- **The best paid stand out if they take everything to one wallet.** The app warns them, but can't stop them.
- **Claims made together look like one person**, even to different wallets.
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

For a person with `secret` and a number of `shares`, the circuit checks:

```text
pay code  = Poseidon(secret)
leaf      = Poseidon(pay code, shares), and it is in the payout's Merkle tree
markers   = Poseidon(secret, payout, number) for up to 8 of those shares
recipient = the wallet to pay
```

When a payout is made, the contract builds the Merkle tree with Stellar's built-in Poseidon function, so a payout that exists can always be claimed. For 128 people that takes about two thirds of what one transaction may use.

For a claim, it verifies the proof with Stellar's built-in BN254 functions, records the markers and sends the money, all in one transaction. The payout value covers the contract's address and the payout number.

### Receipts

A receipt uses the same circuit as a claim, with other values in place of the payout and the recipient:

```text
scope     = hash("scope", contract, payout number, who it's for)
statement = hash("statement", all of that, and the date)
person    = Poseidon(secret, scope, 0)
```

- Changing the name, date or payout breaks the proof.
- `person` is the same each time one person shows one payout to one audience, so nobody can pose as two people. It's different for every other audience, and from the markers used in claims, so it can't be linked to a wallet.
- The circuit marks it as a receipt, which no contract accepts, so it can't be used to take money.
- It says "at least this many shares", so people can show less than they were given.

It proves that the person is on the payer's list for at least that amount. It doesn't prove that they've collected it, or their name, and only the payer can confirm that the paying account is theirs.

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
