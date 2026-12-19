# AGENTS.md

Guidance for coding agents (and humans) working in this repo.

## What this is

Tollbooth: developer tooling for agent payments on Stellar, built for Stellar Hacks: Full
Orbit (DoraHacks, deadline 29 Dec 2026).

1. **Tester** (`packages/tester`, TypeScript CLI): checks an x402 or MPP endpoint end to end
   and emits a `CheckReport`.
2. **Explorer** (`crates/classifier`, Rust): finds x402 / MPP payments on Stellar mainnet and
   emits `ClassifiedPayment`s.
3. **Web** (`apps/web`, Next.js): `/check` renders reports, `/explorer` renders payments.

Plan and order of work: `docs/PLAN.md`.

## Layout

```
shared/            contract: schemas, generated TS types, validators, facilitators.json, fixtures
packages/tester    TS CLI (Node 22)
crates/classifier  Rust lib + `tollbooth-classify` binary (edition 2021)
apps/web           Next.js app router
docs/              PLAN.md and design notes
```

## Commands

```sh
pnpm install            # also builds shared/ (postinstall)
pnpm build              # all TS packages + Next build
pnpm test               # vitest in shared/ and packages/tester
pnpm typecheck
pnpm gen:types          # regenerate shared/src/types.ts after editing a schema
cargo fmt --all && cargo clippy --all-targets -- -D warnings && cargo test
```

CI runs all of the above (`.github/workflows/ci.yml`); keep it green.

## Rules

- **Offline tests only.** The cloud build environment may not reach Stellar networks
  (Horizon, Soroban RPC) or live paid endpoints. Every test runs against recorded or
  synthetic data in `shared/fixtures/`. Live network code must sit behind an interface that
  tests replace with a fixture-backed fake. See `shared/fixtures/README.md` for recording rules.
- **The contract lives in `shared/schemas`.** Change the schema first, run `pnpm gen:types`,
  update `crates/classifier/src/contract.rs`, add or fix a fixture, all in one commit.
  `crates/classifier/tests/contract.rs` fails if Rust enums drift from the schema.
- **No invented facts.** `shared/facilitators.json` gets an entry only with a public source
  URL; `verified: true` only after the address was seen at that URL. Do not make up
  facilitator addresses, endpoint URLs, protocol headers or tx hashes and present them as real.
  Synthetic fixtures are named `synthetic-*`.
- **Honest README.** When a feature lands or changes, update the "What's done / mocked" table
  in `README.md` in the same commit.
- **Hackathon window.** Only work done during the hackathon counts; do not import code
  written before it.
- Small commits on `main`, one concern each, with a message that says what and why.
- TypeScript: strict mode, ESM, no `any` without a comment saying why.
- Rust: `cargo fmt`, clippy clean with `-D warnings`, no `unwrap()` outside tests and `main`
  argument handling.
- Never commit secrets, signing keys or funded seeds, even testnet ones.
