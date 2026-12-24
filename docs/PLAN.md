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

### 1. Tester (`packages/tester`, `apps/web/app/check`): built, on npm, verified live

Done: `check`, `pay` (x402, MPP charge), `pay --session`, `keygen --fund`, terminal / JSON /
Markdown / `--ci` output, `action.yml`, web `/check` with testnet pay and share links,
misbehaving mock servers and a fake chain for offline tests. Check ids: `docs/checks.md`.

Verified live on testnet (2026-12-19): `check` on both demos, `keygen --fund`, a full MPP
charge `pay` from the CLI and from the web page. 2026-12-20: published to npm as
`tollbooth-stellar`; a full x402 `pay` against Stellar's demo scored 100/100. See README and
`docs/demo-targets.md`.

Left:

1. ~~A live MPP session~~ Done 2026-12-24: 96/100 on testnet with a channel we opened and the
   official channel server (with `checkOnChainState: false`; see README, Known limits).
2. Support factory-based MPP sessions once a package defines them (Stellar's demo uses them).
3. Record raw HTTP/RPC exchanges into `shared/fixtures/` and replay them in tests.
4. Try the Stellar CLI plugin on Windows (works on Linux with stellar-cli 30.1.0).

### 2. Explorer lite (`crates/classifier`, `apps/web/app/explorer`)

Done (2026-12-20): XDR decode, x402 / MPP charge / MPP session fingerprints with reasons,
RPC ingest into SQLite (full scan and events prefilter, resumable), JSON API, MCP server,
candidates for the registry, `/explorer` and its methodology page, recorded testnet and
mainnet fixtures. Methodology: `docs/explorer-methodology.md`.

Left:

1. Hubble (BigQuery) backfill behind `--hubble`: needs a GCP project with billing.
2. Label `settle()` on channels; multi-op and router-contract payments.
3. Find a mainnet channel wasm hash from a published release or deployment.
4. Registry: research `candidates` output (e.g. the testnet relayer GA6THKUY…VH7TL) and add
   only accounts whose operator publishes them.

"Lite" means: a bounded ledger range and a small rule set with honest confidence levels, not a
full indexer.

### 3. Polish

README with real demo output and screenshots, "What's done / mocked" table up to date, demo
video, DoraHacks submission text. Cut scope before cutting tests or honesty.

## Shared files

`shared/` is the contract between tester, classifier and web. Change a schema, regenerate the
TS types, update the Rust structs and fixtures in the same commit.
