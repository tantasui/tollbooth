# recorded-fee-bump-self-transfer-pubnet

- Transaction: `8299a198218ba133629e71a6b0355fbaa9d0d1e75a2504afab2b76df4eab680c` ([stellar.expert](https://stellar.expert/explorer/public/tx/8299a198218ba133629e71a6b0355fbaa9d0d1e75a2504afab2b76df4eab680c))
- Network: stellar:pubnet, ledger 66090005
- Recorded: 2026-12-20 with `tollbooth-classify fetch-tx --network pubnet 8299a198218ba133629e71a6b0355fbaa9d0d1e75a2504afab2b76df4eab680c`
  (Stellar RPC `getTransaction` at https://rpc.lightsail.network/)
- Why it is here: a USDC `transfer` whose payer is the inner transaction's own source,
  wrapped in a fee bump paid by another account. Fee sponsorship, not the x402 auth-entry
  flow: counted as a "fee-bump only" sponsored transfer, never labelled.
