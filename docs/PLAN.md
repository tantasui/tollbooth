# Plan

Solo build for Stellar Hacks: Full Orbit (DoraHacks). Deadline: **29 Dec 2026**.
Work on `main` with small commits, one concern each. Keep CI green on every push.

## Judging weights

| Criterion | Weight | What it means here |
|---|---|---|
| Working product | 30 | Judges clone and run it: one command per demo, offline fixtures so it works without network. |
| Innovation | 25 | End-to-end payment testing and on-chain classification for x402 / MPP on Stellar. |
| Market fit | 25 | Builders of paid APIs and agents on Stellar; ecosystem teams tracking adoption. |
| Code quality | 20 | Shared typed contract, tests on fixtures, fmt / clippy / strict TS in CI. |

## Order of work

### 0. Foundation (done)

Monorepo, shared contract (schemas, generated TS types, Rust serde structs), empty
facilitator registry, synthetic fixtures, CI, README / AGENTS.md, web shell rendering fixtures.

### 1. Tester (`packages/tester`, `apps/web/app/check`)

1. Record real x402 and MPP challenge / verify / settle exchanges into `shared/fixtures/http/`
   (with `*.source.md`), from testnet where possible.
2. HTTP layer behind an interface; a replay transport reads fixtures in tests.
3. Checks, each producing a `Check`: unpaid request returns 402; challenge parses; challenge
   names a Stellar network and asset; payment payload builds and signs (testnet key from env);
   facilitator verify; settle; settlement visible on chain (Horizon / RPC behind an interface);
   paid response returned; receipt present.
4. `tollbooth check <url>` prints a readable summary and `--json` emits a `CheckReport`.
5. `/check` page: paste a report or run against a URL server-side.

### 2. Explorer lite (`crates/classifier`, `apps/web/app/explorer`)

1. Record a small set of real mainnet transactions (Horizon / RPC JSON) into
   `shared/fixtures/horizon/`, each with a `*.source.md`.
2. Classifier as a pure function: transaction (+ registry) → `Option<ClassifiedPayment>` with
   reasons and confidence. Tests on recorded fixtures only.
3. Fill `shared/facilitators.json` from published sources only.
4. `tollbooth-classify scan` over a ledger range, JSON lines out.
5. `/explorer` page renders a recorded scan.

"Lite" means: a bounded ledger range and a small rule set with honest confidence levels, not a
full indexer.

### 3. Polish

README with real demo output and screenshots, "What's done / mocked" table up to date, demo
video, DoraHacks submission text. Cut scope before cutting tests or honesty.

## Shared files

`shared/` is the contract between tester, classifier and web. Change a schema, regenerate the
TS types, update the Rust structs and fixtures in the same commit.
