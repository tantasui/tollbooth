# recorded-x402-tollbooth-pay-testnet

- Transaction: `dfc3744be4c70c3c363d5f7ac50c584cac3e6c1ce114dede6c266f56f9bac582` ([stellar.expert](https://stellar.expert/explorer/testnet/tx/dfc3744be4c70c3c363d5f7ac50c584cac3e6c1ce114dede6c266f56f9bac582))
- Network: stellar:testnet, ledger 6349990
- Recorded: 2026-12-20 with `tollbooth-classify fetch-tx --network testnet dfc3744be4c70c3c363d5f7ac50c584cac3e6c1ce114dede6c266f56f9bac582`
  (Stellar RPC `getTransaction` at https://soroban-testnet.stellar.org, reshaped to the
  `getTransactions` item form: `txHash` added)
- Why it is here: **ground truth.** We made this payment ourselves with
  `npx tollbooth-stellar pay https://stellar.org/x402-demo/api/protected/testnet` (report:
  `shared/fixtures/check-reports/recorded-x402-stellar-demo-pay.json`), so we know it is an x402
  payment. The classifier sees only the chain. Payer GDEURL…NCT3 is a throwaway testnet key
  (secret not stored anywhere in the repo). The demo server settled it: inner source
  GCFO6I…CAG3, fee bump paid by GA6THKUY…VH7TL.
