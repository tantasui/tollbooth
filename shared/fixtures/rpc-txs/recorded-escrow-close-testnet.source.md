# recorded-escrow-close-testnet

- Transaction: `79cbb91e59b450c76197367f01bfbabe25e3c9d446351d3a578de8e0b6db58cb` ([stellar.expert](https://stellar.expert/explorer/testnet/tx/79cbb91e59b450c76197367f01bfbabe25e3c9d446351d3a578de8e0b6db58cb))
- Network: stellar:testnet, ledger 6247887
- Recorded: 2026-12-20 with `tollbooth-classify fetch-tx --network testnet 79cbb91e59b450c76197367f01bfbabe25e3c9d446351d3a578de8e0b6db58cb`
  (Stellar RPC `getTransaction` at https://soroban-testnet.stellar.org, reshaped to the
  `getTransactions` item form: `txHash` added)
- Why it is here: close() on an unrelated escrow contract (wasm 56a900a5…99e9, whose spec mentions baskets and attestations): a false-positive test for the session-close fingerprint.
