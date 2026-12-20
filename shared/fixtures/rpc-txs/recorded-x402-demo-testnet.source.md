# recorded-x402-demo-testnet

- Transaction: `038a4ff5cf373fc16f62b7e0c404c817f29f94a6e047adad562b86e388066f87` ([stellar.expert](https://stellar.expert/explorer/testnet/tx/038a4ff5cf373fc16f62b7e0c404c817f29f94a6e047adad562b86e388066f87))
- Network: stellar:testnet, ledger 6228543
- Recorded: 2026-12-20 with `tollbooth-classify fetch-tx --network testnet 038a4ff5cf373fc16f62b7e0c404c817f29f94a6e047adad562b86e388066f87`
  (Stellar RPC `getTransaction` at https://soroban-testnet.stellar.org, reshaped to the
  `getTransactions` item form: `txHash` added)
- Why it is here: A payment to the Stellar x402 demo's testnet payTo (GCHEI4…OR2W), found with `ingest --mode events`. Fee-bumped: inner source is a channel-like account, fee source GA6THKUY…VH7TL (not in the registry; no public source names it).
