# recorded-mpp-charge-shape-testnet

- Transaction: `14253152197e765812701d556d22bbc253c15fa6d5c9c52a502b302a620a6a9a` ([stellar.expert](https://stellar.expert/explorer/testnet/tx/14253152197e765812701d556d22bbc253c15fa6d5c9c52a502b302a620a6a9a))
- Network: stellar:testnet, ledger 6330822
- Recorded: 2026-12-20 with `tollbooth-classify fetch-tx --network testnet 14253152197e765812701d556d22bbc253c15fa6d5c9c52a502b302a620a6a9a`
  (Stellar RPC `getTransaction` at https://soroban-testnet.stellar.org, reshaped to the
  `getTransactions` item form: `txHash` added)
- Why it is here: A sponsored transfer from a contract wallet where the payee is also the transaction source: the shape of an MPP charge broadcast by the server. Found with `ingest --mode scan`; nothing says it is MPP, which is why the label is only medium.
