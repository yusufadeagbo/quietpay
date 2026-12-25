# Working on Quietpay

Read [README.md](README.md) first. It covers what the project does, how to run it and what isn't finished.

## Run and check

```bash
cd web && npm ci && npm run dev                  # the app, on Testnet
npm run check && npm test                        # types and unit tests
npx playwright install chromium && npm run test:e2e
npm run test:live                                # every attack in the README
cargo test --manifest-path contract/Cargo.toml   # from the repository root
```

No environment variables or keys are needed. The tests create their own Testnet accounts.

## Where things are

- `circuits/shares.circom`: what a proof shows. [docs/different-amounts.md](docs/different-amounts.md) explains shares
- `circuits/claim.circom`: the same for earlier contracts, where everyone has one share. Keep it, or their payouts can't be claimed
- `web/src/lib/shares.ts`: shares, their proofs, and how many people could own a wallet
- `web/src/lib/claim.ts`: claiming from either kind of contract
- `web/src/lib/pay-list.ts`: reads codes and amounts. Refuse what's unclear, never guess
- `contract/src/lib.rs`: the contract
- `web/src/lib/field.ts`: pay codes, the Merkle tree and hashing
- `web/src/lib/prove.ts`: makes a proof
- `web/src/lib/receipt.ts`: proof of income, made with the same circuit
- `web/src/lib/chain.ts`: everything that talks to Stellar
- `web/src/lib/signer.ts`: the test account and Freighter
- `web/src/lib/store.ts`: everything kept in the browser. Save before sending, never after
- `web/src/lib/route.ts`: links, and the earlier contracts the app still works with

## These must match

- `payoutInput` and `recipientInput` in `field.ts`, and `payout_input` and `to_field` in the contract
- The error numbers in `chain.ts`, and `Error` in the contract
- `MAX_ENTRIES`, `MAX_SHARES` and `MAX_TAKE` in `shares.ts`, `Shares(7, 8, 10)` in the circuit, and `MAX_PEOPLE`, `MAX_SHARES` and `MAX_TAKE` in the contract
- After `npm run deploy`, add the previous address to `EARLIER_CONTRACTS` in `route.ts`, or its payouts can't be claimed in the app
- `CIRCUIT_HASHES` in `circuit.ts`, and the files in `circuits/setup`
- `contract/src/poseidon_constants.rs` is generated. Run `npm run poseidon`
- `contract/src/fixtures.rs` is generated. Run `npm run fixtures` after changing the circuit or its setup
