# recorded-pubnet-snapshot

Real classifier output for stellar:pubnet, shown by /explorer when no live API is set. Since
2026-12-23 it is refreshed by `.github/workflows/explorer-index.yml`; `generatedAt` in the JSON
is the time of the last export. Never edit by hand.

## How the database was seeded (2026-12-22)

The database behind the first recording (20 Dec) was not kept, so it was rebuilt on 2026-12-22
by re-running the same passes into one SQLite file, which the workflow now keeps as the
`explorer.sqlite` asset of the `explorer-db` release:

- `ingest --mode scan --from 66091074 --to 66091313` against https://rpc.lightsail.network:
  the same 240 ledgers as on 20 Dec, every transaction. 52 713 read, 0 payments, 10 sponsored
  transfers, none labelled: the same result as on 20 Dec (mostly fee-bumped self-signed
  transfers from GBVVWAJ7…GT34, and one 5 000 USDC contract-wallet transfer submitted by a third
  party, tx 6ebf9673…c910, which looks like a smart-wallet relayer, not a paid API call).
- `ingest --mode events` against the same RPC over ledgers 66016266–66137175 (its whole ~7-day
  window on 22 Dec), watching transfers of pubnet USDC to the registry's payees and `open` /
  `close` events from any contract: 6 transactions, 6 x402 payments.
- `ingest --mode horizon` against https://horizon.stellar.org: the whole history of
  contract-call transfers to the two pubnet payees in `shared/facilitators.json`. 86
  transactions, ledgers 61575678–66112309:
  - Stellar x402 demo payTo GCGUB2W3…5SAR: 42 x402 payments, 13 payers, 0.01 USDC each,
    2026-03-09 to 2026-12-21.
  - Nirium billing account GCLBBPON…KBHP: 43 x402 payments, 6 payers, 2026-07-09 to 2026-12-09,
    matching the 43 that Nirium lists in
    https://github.com/nirium-protocol/nirium/blob/main/EVIDENCE.md. The 86th transaction, an
    escrow release to the same account, is correctly not labelled.

Result: **85 x402 payments**, 19 payers, 1.85 USDC. All 79 recorded on 20 Dec are still there;
the 6 new ones are 0.01 USDC payments to the Stellar demo on 2026-12-21 from 3 payers, also
found by the events pass. All 85 were fee-bumped by GA5SXMFJ…IF3M (not in the registry: no
operator publishes it), so all are **medium** confidence. Horizon has no result meta, so
labels from the Horizon pass say in their reasons that no transfer event was checked.

Not in the database: an earlier scan on 20 Dec of ledgers 66088296–66089747 that was stopped
by hand before it logged its coverage (0 payments, 68 sponsored transfers, all fee-bump-only).

## After the seed

Every 6 hours the workflow runs `ingest --mode events` from the stored cursor and
`ingest --mode horizon`, exports, and commits this file when payments changed or once a day.
`.github/scripts/explorer-snapshot.mjs` refuses an export that lost a committed payment or was
cut short. No full scan runs on a schedule.
