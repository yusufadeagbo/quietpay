# Quietpay

**Pay a group on Stellar without showing who got which wallet.**

Stellar payments are public. If you pay ten people, anyone can see their wallets, what else they hold and where they spend it. Quietpay breaks the link between the person and the wallet. Even the payer can't tell which wallet belongs to whom.

It's for people who pay groups: teams paying contractors, grant programmes and hackathons paying winners, and aid organisations whose recipients could be put at risk by a public list.

## How it works

1. **Each person shares a pay code.** Their browser makes a secret and shows a code derived from it. The secret stays on their device.
2. **The payer locks the money.** They paste the codes and choose one amount for everyone. The contract holds the total.
3. **Each person claims to any wallet.** Their browser makes a zero-knowledge proof that says "I own one of these codes, pay this wallet" without saying which code.

What isn't claimed by the deadline goes back to the payer.

## How to run

You need [Node.js](https://nodejs.org) 22.12 or later. There is nothing to configure and no wallet to install.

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

## On Testnet

Contract: [`CCVZ5QQDASBM6OLJLK6Y33ZF77TI5Y7A4HKZSF3LNV5NT6XQR3WDD3A3`](https://stellar.expert/explorer/testnet/contract/CCVZ5QQDASBM6OLJLK6Y33ZF77TI5Y7A4HKZSF3LNV5NT6XQR3WDD3A3)

| Step | Transaction |
|---|---|
| Lock 75 XLM for three people | [`c54f2956…`](https://stellar.expert/explorer/testnet/tx/c54f295692a683e7cbe8543242b4d3e956b86b7d014e22b767987337e4cc458c) |
| First claim, fee paid by an unrelated account | [`72db42cb…`](https://stellar.expert/explorer/testnet/tx/72db42cb3ee731f1ef0b83490a9b2585bfb6cf13ee4ff589fad52a9f8a8a18ac) |
| Second claim | [`f740e84c…`](https://stellar.expert/explorer/testnet/tx/f740e84c9ac4dfd1d1e2d0c7c51a6df640ce221e3230ff5033de986698916713) |
| Unclaimed 25 XLM refunded after the deadline | [`a0940314…`](https://stellar.expert/explorer/testnet/tx/a0940314e0b2a6a1c32398c7770476516f73aea1148076544a4fde5919d471f6) |

Repeat all of it, including the attempts to cheat, with `npm run test:live` in `web/`. It takes about five minutes, because it waits for a deadline to pass.

## What it protects against

| Attempt | What happens |
|---|---|
| Copying someone's proof to get paid instead of them | Rejected. The proof names the wallet it pays |
| Claiming twice, to the same or another wallet | Rejected. Each code gives one fixed marker per payout |
| Altering a used proof so it looks new | Rejected. The contract remembers the marker, not the proof |
| Using a proof in another payout or contract | Rejected. The proof covers both |
| The payer taking the money back early | Not possible before the deadline |
| Someone changing the contract | Not possible. It has no admin and can't be upgraded |

## What it doesn't hide

- **The payer, the amounts, the pay codes and the paid wallets are public.** Only the match between codes and wallets is hidden.
- **Small lists hide less.** A payer could also fill a list with their own codes, which would leave you with nobody to blend in with. Claim only if you recognise the group.
- **Your own habits can give you away.** Examples are claiming to a wallet people know is yours, or moving the money there straight after.
- **The network sees your IP address.** The app talks to Stellar's public Testnet servers directly.

## Not finished

- **Testnet only, and not audited.** One person made the proving key, so that person could fake proofs. Real money needs a [setup ceremony](https://docs.circom.io/getting-started/proving-circuits/) with several independent people.
- **The app pays from a Testnet account it creates.** It doesn't connect to wallets like Freighter yet.
- **Claim fees are free only on Testnet**, where the app creates a throwaway account to pay them. On Mainnet, someone would have to run a small service that submits claims. The contract already allows that, because anyone can submit a claim without being able to change it.
- **The app only shows XLM.** The contract accepts any Stellar asset.
- **Up to 256 people per payout.**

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

The contract verifies the proof with Stellar's built-in BN254 functions, records the marker and sends the money, all in one transaction. The payout value covers the contract's address and the payout number.

## Tests

```bash
cargo test --manifest-path contract/Cargo.toml   # contract, with real proofs
cd web
npm run check                                    # types
npm test                                         # hashing, pay codes, input checks
npx playwright install chromium                  # once
npm run test:e2e                                 # the whole flow in a browser, on Testnet
npm run test:live                                # the attacks above, on Testnet
```

To deploy your own contract you also need Rust with the `wasm32v1-none` target and Stellar CLI 30 or later. Run `npm run deploy -- <key name>` in `web/`. It updates the address the app uses.

If you change the circuit, compile it with [circom 2](https://docs.circom.io/getting-started/installation/) and `--O2`, run a new setup, replace the files in `circuits/setup/`, and run `npm run fixtures`.

## Background

All the code here was written for Stellar Hacks: Full Orbit in December 2026. The way proofs are encoded for Stellar follows [zksoroban](https://github.com/yusufadeagbo/zksoroban), an earlier project by the same author.

[MIT licence](LICENSE)
