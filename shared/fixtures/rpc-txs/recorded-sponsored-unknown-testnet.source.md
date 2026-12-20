# recorded-sponsored-unknown-testnet

- Transaction: `1ac7e40eb43879f0910baa1b3fe741eb5ec5272a4ecfcea9da9d70407ce0f558` ([stellar.expert](https://stellar.expert/explorer/testnet/tx/1ac7e40eb43879f0910baa1b3fe741eb5ec5272a4ecfcea9da9d70407ce0f558))
- Network: stellar:testnet, ledger 6327314
- Recorded: 2026-12-20 with `tollbooth-classify fetch-tx --network testnet 1ac7e40eb43879f0910baa1b3fe741eb5ec5272a4ecfcea9da9d70407ce0f558`
  (Stellar RPC `getTransaction` at https://soroban-testnet.stellar.org, reshaped to the
  `getTransactions` item form: `txHash` added)
- Why it is here: A sponsored native transfer whose submitter is in no registry and whose payee is unknown: must not be labelled, only counted for `candidates`.
