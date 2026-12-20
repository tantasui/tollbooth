# recorded-testnet-snapshot

Real classifier output for stellar:testnet, shown by /explorer when no live API is set.

- Recorded: 2026-12-20 with `tollbooth-classify export --network testnet`
- From two runs against https://soroban-testnet.stellar.org:
  - `ingest --mode events` over ledgers 6223563–6344472 (the RPC's whole retention
    window), watching the registry's testnet payees;
  - `ingest --mode scan` over ledgers 6327259–6331188 (every transaction, 80 000 read).
- Labels follow docs/explorer-methodology.md; the "MPP charge" labels are the
  payee-submits pattern and are mostly contract-wallet transfers we cannot confirm as MPP.
- Regenerate by re-running both commands into one database and exporting again. Never edit by hand.
