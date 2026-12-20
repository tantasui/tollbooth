# shared/fixtures

Recorded and synthetic data that every test runs against. **Tests must not touch the
network**: the cloud build environment may not reach Stellar (Horizon, RPC) or live paid
endpoints, and CI must be reproducible.

| Folder | What | Origin |
|---|---|---|
| `check-reports/` | Valid `CheckReport` documents | `synthetic-*`: hand-written to exercise the schema; URLs, hashes and scores are made up. `recorded-*`: real tester output from live testnet runs, each with a `*.source.md`. |
| `classified-payments/` | Valid `ClassifiedPayment` documents | **Synthetic.** Addresses are checksum-valid StrKeys built from repeated bytes (`0x11…`, `0x22…`); they are not real participants. Tx hashes are `aaa…`/`bbb…`/`ccc…`. |
| `rpc-txs/` | Stellar RPC transactions (`getTransactions` item form) | **Recorded** from testnet with `tollbooth-classify fetch-tx`; each has a `*.source.md` saying why it is there and what label it must get. Replayed by `crates/classifier/tests`. |
| `explorer/` | `/explorer` snapshots (stats + payments) | **Recorded** classifier output, each with a `*.source.md` giving the ledger coverage. |
| `invalid/` | Documents both the TS and Rust sides must reject | Synthetic. The file name says what is wrong. |

Planned (not yet present):

- `http/` — recorded request/response pairs from real x402 and MPP endpoints, replayed by the tester.

Rules for recorded fixtures:

1. Record from a real source and keep the source in a sibling `*.source.md`
   (URL or tx hash, network, date, tool and command used).
2. Never commit secrets: strip `Authorization`, cookies, API keys and signing seeds.
3. Never edit a recorded response by hand. If a test needs a variant, add a synthetic
   fixture and name it `synthetic-*`.
