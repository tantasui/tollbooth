# recorded-mpp-session-open-testnet

- Transaction: `a9ae1fba5ba830d0f99d745637bb2eb1d6656e59f87be390ffa6e8a819eba481` ([stellar.expert](https://stellar.expert/explorer/testnet/tx/a9ae1fba5ba830d0f99d745637bb2eb1d6656e59f87be390ffa6e8a819eba481))
- Network: stellar:testnet, ledger 6248374
- Recorded: 2026-12-20 with `tollbooth-classify fetch-tx --network testnet a9ae1fba5ba830d0f99d745637bb2eb1d6656e59f87be390ffa6e8a819eba481`
  (Stellar RPC `getTransaction` at https://soroban-testnet.stellar.org, reshaped to the
  `getTransactions` item form: `txHash` added)
- Why it is here: Deploys a contract with wasm fa20901b…7bc4 (one-way-channel interface) with an initial deposit. Found via `open` events with getEvents.
