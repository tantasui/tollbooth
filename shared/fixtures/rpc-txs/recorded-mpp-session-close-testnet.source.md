# recorded-mpp-session-close-testnet

- Transaction: `30dc7156767ab8ffb61a33e53d527f50c4102782c8b32eab05760991a2e24d20` ([stellar.expert](https://stellar.expert/explorer/testnet/tx/30dc7156767ab8ffb61a33e53d527f50c4102782c8b32eab05760991a2e24d20))
- Network: stellar:testnet, ledger 6248402
- Recorded: 2026-12-20 with `tollbooth-classify fetch-tx --network testnet 30dc7156767ab8ffb61a33e53d527f50c4102782c8b32eab05760991a2e24d20`
  (Stellar RPC `getTransaction` at https://soroban-testnet.stellar.org, reshaped to the
  `getTransactions` item form: `txHash` added)
- Why it is here: close() on a channel with wasm fa20901b…7bc4; pays the recipient and refunds the funder. Found via `close` events with getEvents.
