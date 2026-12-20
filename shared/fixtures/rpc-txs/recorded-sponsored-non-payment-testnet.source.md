# recorded-sponsored-non-payment-testnet

- Transaction: `672176204de3f1a37f8cf9b2a5dce677562366cfd01409f2a55924cbf2a5f84f` ([stellar.expert](https://stellar.expert/explorer/testnet/tx/672176204de3f1a37f8cf9b2a5dce677562366cfd01409f2a55924cbf2a5f84f))
- Network: stellar:testnet, ledger 6344179
- Recorded: 2026-12-20 with `tollbooth-classify fetch-tx --network testnet 672176204de3f1a37f8cf9b2a5dce677562366cfd01409f2a55924cbf2a5f84f`
  (Stellar RPC `getTransaction` at https://soroban-testnet.stellar.org, reshaped to the
  `getTransactions` item form: `txHash` added)
- Why it is here: A fee-bumped transaction that calls set_price_stable on some contract: sponsored, but not a transfer. Must be ignored.
