# recorded-normal-transfer-testnet

- Transaction: `a3c017bb1d7f2a03a30cb67cf88ad1b28f1cc3b8bb4b84c3ca8a62e3bd59d5f6` ([stellar.expert](https://stellar.expert/explorer/testnet/tx/a3c017bb1d7f2a03a30cb67cf88ad1b28f1cc3b8bb4b84c3ca8a62e3bd59d5f6))
- Network: stellar:testnet, ledger 6332155
- Recorded: 2026-12-20 with `tollbooth-classify fetch-tx --network testnet a3c017bb1d7f2a03a30cb67cf88ad1b28f1cc3b8bb4b84c3ca8a62e3bd59d5f6`
  (Stellar RPC `getTransaction` at https://soroban-testnet.stellar.org, reshaped to the
  `getTransactions` item form: `txHash` added)
- Why it is here: Tollbooth's own MPP charge payment from 2026-12-19 (docs/demo-targets.md). Unsponsored pull mode: the payer built and signed the whole transaction, so on chain it is a plain transfer by its own source. Must be ignored.
