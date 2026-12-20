# recorded-pubnet-snapshot

Real classifier output for stellar:pubnet, shown by /explorer when no live API is set.
It holds **79 labelled x402 payments**, all from the Horizon backfill; the RPC passes found none.

- Recorded: 2026-12-20 15:34 UTC with `tollbooth-classify export --network pubnet`, from three
  runs into one database:
  - `ingest --mode events` against https://rpc.lightsail.network over ledgers
    65970266–66091175 (the RPC's whole ~7-day retention window). Watched: transfers of pubnet
    USDC to the registry's mainnet x402 payee, and `open`/`close` events from any contract.
    Result: 0 matching events.
  - `ingest --mode scan --from 66091074 --to 66091313` against the same RPC: every transaction
    in 240 ledgers, 52 713 read. Result: 0 payments; 10 sponsored transfers, none labelled
    (8 fee-bumped self-signed transfers from GBVVWAJ7…GT34, 1 from GCGOWY6X…LUK4, and 1
    contract-wallet transfer of 5 000 USDC submitted by a third party, tx 6ebf9673…c910, which
    looks like a smart-wallet relayer rather than a paid API call).
  - `ingest --mode horizon` against https://horizon.stellar.org (2026-12-20 15:34 UTC): the
    whole history of contract-call transfers to the two pubnet payees in
    `shared/facilitators.json`. 80 transactions, ledgers 61575678–65900825:
    - Stellar x402 demo payTo GCGUB2W3…5SAR: 36 x402 payments, 10 payers, 0.01 USDC each,
      2026-03-09 to 2026-11-23.
    - Nirium billing account GCLBBPON…KBHP: 43 x402 payments, 6 payers, 2026-07-09 to
      2026-12-09, matching the 43 that Nirium lists in
      https://github.com/nirium-protocol/nirium/blob/main/EVIDENCE.md. The 80th transaction, an
      escrow release to the same account, is correctly not labelled.
    - All 79 were fee-bumped by GA5SXMFJ…IF3M (not in the registry: no operator publishes it),
      so all are **medium** confidence. Horizon has no result meta, so each label's reasons say
      that no transfer event was checked.
- Not in this snapshot: an earlier scan of ledgers 66088296–66089747 (~1 450 ledgers) that was
  stopped by hand before it logged its coverage. It also found 0 payments and 68 sponsored
  transfers, all fee-bump-only (66 by GBVVWAJ7…GT34).
- Regenerate by re-running the three commands into one database and exporting again. Never
  edit by hand.
