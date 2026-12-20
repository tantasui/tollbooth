# recorded-pubnet-snapshot

Real classifier output for stellar:pubnet, shown by /explorer when no live API is set.
It holds **zero labelled payments**. That is the finding, not a bug.

- Recorded: 2026-12-20 with `tollbooth-classify export --network pubnet`
- From two runs against https://rpc.lightsail.network into one database:
  - `ingest --mode events` over ledgers 65970266–66091175 (the RPC's whole ~7-day
    retention window). Watched: transfers of pubnet USDC to the registry's mainnet x402
    payee, and `open`/`close` events from any contract. Result: 0 matching events.
  - `ingest --mode scan --from 66091074 --to 66091313`: every transaction in 240 ledgers,
    52 713 read. Result: 0 payments; 10 sponsored transfers, none labelled (8 fee-bumped
    self-signed transfers from GBVVWAJ7…GT34, 1 from GCGOWY6X…LUK4, and 1 contract-wallet
    transfer of 5 000 USDC submitted by a third party, tx 6ebf9673…c910, which looks like a
    smart-wallet relayer rather than a paid API call).
- Not in this snapshot: an earlier scan of ledgers 66088296–66089747 (~1 450 ledgers) that was
  stopped by hand before it logged its coverage. It also found 0 payments and 68 sponsored
  transfers, all fee-bump-only (66 by GBVVWAJ7…GT34).
- Separate check, not in this snapshot (2026-12-20): `ingest --mode events --watch
  GCLBBPON256CV7ATEHM5B54BOKNC7GX53MBINJ42MHVXGDMMZ3ZWKBHP --no-channels` (Nirium's mainnet
  billing account, from https://github.com/nirium-protocol/nirium/blob/main/EVIDENCE.md) over
  ledgers 65976350–66097259: 0 USDC transfers to it. Nirium's EVIDENCE.md lists 43 x402 payments
  from 9 Jul to 9 Dec 2026, all before this window.
- Regenerate by re-running both commands into one database and exporting again. Never edit by hand.
