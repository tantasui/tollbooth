# recorded-testnet-snapshot

Real classifier output for stellar:testnet, shown by /explorer when no live API is set. Since
2026-12-23 it is refreshed by `.github/workflows/explorer-index.yml`; `generatedAt` in the JSON
is the time of the last export. Never edit by hand.

## How the database was seeded (2026-12-22)

The database behind the first recording (20 Dec, 56 payments) was not kept, so it was rebuilt
on 2026-12-22 into one SQLite file, which the workflow now keeps as the `explorer.sqlite` asset
of the `explorer-db` release. Against https://soroban-testnet.stellar.org and
https://horizon-testnet.stellar.org:

- `ingest --mode scan` over ledgers 6327259–6331188, the same range as on 20 Dec, every
  transaction (80 014 read). Run as two halves, 6327259–6329191 and 6329192–6331188, in
  separate database files merged afterwards, after a network outage stopped the first attempt.
- `ingest --mode events` over ledgers 6270822–6391094 (the RPC's whole window on 22 Dec),
  watching the registry's testnet payees and channel events. Also two runs (6270822–6367950
  and 6367950–6391094), merged, for the same reason.
- `ingest --mode horizon`: the whole history of contract-call transfers to the registry's two
  testnet payees (the Stellar x402 demo payee and the MPP demo recipient), 1 735 transactions
  from ledger 758, just after the testnet reset in December 2025.

Result: **1 763 payments**, 288 payers, 25 payees, 2025-12-17 to 2026-12-22:
1 574 x402 (medium) and 17 x402 (high), 147 MPP session closes (high), 1 session open
(medium), 24 MPP charges (medium). All 56 recorded on 20 Dec are still there. Eight of them
are older than the RPC's window now and came back through the Horizon pass.

Labels follow docs/explorer-methodology.md; the "MPP charge" labels are the payee-submits
pattern and are mostly contract-wallet transfers we cannot confirm as MPP.

## After the seed

Every 6 hours the workflow runs `ingest --mode events` from the stored cursor, exports, and
commits this file when payments changed or once a day. It does not run the Horizon pass on
testnet (the demo payee's history is too long to re-read every 6 hours) or a full scan, so
testnet payments to payees outside the registry are found only by one-off scans.
`.github/scripts/explorer-snapshot.mjs` refuses an export that lost a committed payment or was
cut short.
