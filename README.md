# Tollbooth

Developer tooling for agent payments on Stellar, built for **Stellar Hacks: Full Orbit**
(DoraHacks).

- **Tester**: point it at an x402 or MPP paid endpoint on Stellar and it checks every step of
  the payment end to end (challenge → payload → verify → settle → paid response), then gives a
  scored report.
- **Explorer**: finds x402 and MPP payments on Stellar mainnet and classifies them, with the
  reasons and a confidence level for each.

> **Status: early.** The shared contract, CLI shells, web shell and CI work. Live endpoint
> checks and mainnet scanning are **not implemented yet**. The web pages show synthetic
> sample data. See [What's done / mocked](#whats-done--mocked).

## Who it's for

- **Builders of paid APIs on Stellar** who want to know their x402 / MPP endpoint actually
  works for an agent before shipping it.
- **Agent builders** who want to check an endpoint before their agent pays it.
- **Ecosystem teams** who want to see how much agent-payment traffic is happening on
  mainnet, and through which facilitators.

## How to run

Requirements: Node 22, pnpm 10, Rust stable. Everything below runs offline.

```sh
pnpm install    # once; also builds the shared package
```

| Part | Command | What you get today |
|---|---|---|
| Tester | `pnpm tester validate shared/fixtures/check-reports/synthetic-x402-pass.json` | Validates a `CheckReport` against the schema and re-checks its score. `pnpm tester check <url>` exists but exits with "not implemented yet". |
| Explorer | `pnpm explorer validate shared/fixtures/classified-payments/synthetic-x402.json` | Validates `ClassifiedPayment` JSON with the Rust types (runs `cargo run`). `scan` exits with "not implemented yet". |
| Web | `pnpm web` → <http://localhost:3000> | `/check` and `/explorer` rendering the synthetic fixtures. |

Tests and checks (what CI runs):

```sh
pnpm check:types && pnpm build && pnpm typecheck && pnpm test
cargo fmt --all --check && cargo clippy --all-targets -- -D warnings && cargo test
```

### Offline by design

The cloud build environment this is developed in may not reach Stellar networks, and judges
may not have network or funded keys. So **every test runs against fixtures in
`shared/fixtures/`**, never the live network. Fixtures are either *recorded* from a real
source (with a `*.source.md` saying where and when) or *synthetic* (file name starts with
`synthetic-`, made up to exercise the schema). Today all fixtures are synthetic.

## What's done / mocked

| Area | Status | Notes |
|---|---|---|
| Shared contract (`shared/schemas`) | ✅ Done | JSON Schemas for `CheckReport`, `ClassifiedPayment`, facilitator registry. |
| Generated TS types | ✅ Done | `pnpm gen:types`; CI fails if stale. |
| Rust serde structs | ✅ Done | Hand-written; tests check them against fixtures and schema enums. |
| `shared/facilitators.json` | ⬜ Empty | Format documented in `shared/README.md`. Entries only from public, citable sources. |
| Fixtures | 🟡 Synthetic only | No recorded HTTP or Horizon/RPC data yet. |
| Tester: `validate` | ✅ Done | Schema validation and score check. |
| Tester: `check <url>` | ❌ Not implemented | Prints "not implemented yet", exits 2. |
| Tester: scoring | ✅ Done | pass 1, warn 0.5, fail 0, skip not counted; any fail caps at 49. |
| Classifier: `validate` | ✅ Done | |
| Classifier: classification rules | ❌ Not implemented | |
| Classifier: `scan` mainnet | ❌ Not implemented | Prints "not implemented yet", exits 2. |
| Web `/check`, `/explorer` | 🟡 Mocked | Real UI, synthetic data from `shared/fixtures/`. |
| CI | ✅ Done | pnpm build/typecheck/test, cargo fmt/clippy/test. |

## Repository layout

```
shared/            schemas, generated TS types, validators, facilitators.json, fixtures/
packages/tester    TypeScript CLI (Node 22)
crates/classifier  Rust library + tollbooth-classify binary
apps/web           Next.js app (/check, /explorer)
docs/PLAN.md       order of work
AGENTS.md          rules for contributors and coding agents
```

## Hackathon note

All code in this repository was written during the Stellar Hacks: Full Orbit hackathon.
