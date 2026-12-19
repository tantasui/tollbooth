# Tollbooth

Developer tooling for agent payments on Stellar, built for **Stellar Hacks: Full Orbit**
(DoraHacks).

- **Tester**: point it at an x402 or MPP paid endpoint on Stellar and it checks every step of
  the payment end to end (challenge → payload → verify → settle → paid response), then gives a
  scored report.
- **Explorer**: finds x402 and MPP payments on Stellar mainnet and classifies them, with the
  reasons and a confidence level for each.

> **Status:** the tester (`check`, `pay`, sessions, CI action, web `/check`) is built and
> tested **against local mock servers only**. It has **not yet run against a live Stellar
> endpoint or paid on testnet**: the build environment's network blocks the Stellar hosts.
> The explorer is still a shell. See [What's done / mocked](#whats-done--mocked).

## Who it's for

- **Builders of paid APIs on Stellar** who want to know their x402 / MPP endpoint actually
  works for an agent before shipping it.
- **Agent builders** who want to check an endpoint before their agent pays it.
- **Ecosystem teams** who want to see how much agent-payment traffic is happening on
  mainnet, and through which facilitators.

## How to run

Requirements: Node 22, pnpm 10, Rust stable.

```sh
pnpm install    # once; also builds the shared package
```

### Tester, offline demo (one command each, no network)

```sh
# terminal 1: a mock x402 server that uses the mainnet USDC contract on testnet
cd packages/tester && npx tsx test/fixtures/serve.ts x402 wrong-asset
# terminal 2: check it (prints a scored report; --ci makes it exit 1)
pnpm tester check http://127.0.0.1:<port>/paid --no-rpc --ci
```

Other faults: `bad-header`, `missing-fields`, `classic-asset`, `bad-payto`, `zero-price`,
`short-timeout`, `not-sponsored`, … for x402 and `bad-header`, `wrong-asset`, `no-expires`,
`min-fee`, `session`, … for MPP (`mpp` instead of `x402`). Full list in
`packages/tester/test/fixtures/mock-*-server.ts`.

### Tester, live (needs network to Stellar testnet)

```sh
pnpm tester check <url> [--facilitator https://www.x402.org/facilitator]   # never pays
pnpm tester keygen --fund          # testnet key, Friendbot XLM, USDC trustline; prints the
                                   # Circle faucet link for test USDC
TOLLBOOTH_SECRET=S... pnpm tester pay <url> --network testnet --max 0.05
TOLLBOOTH_SECRET=S... TOLLBOOTH_COMMITMENT_SECRET=S... \
  pnpm tester pay <url> --session --vouchers 3 --max 0.05
```

Output: terminal report by default, `--json` (a `CheckReport`), `--md`, `--ci` (exit 1 on any
fail; `--fail-on-warn` too). `pnpm tester help` lists every flag. The package installs two
bins, `tollbooth` and `stellar-tollbooth`; the second is meant to let `stellar tollbooth …` work
as a Stellar CLI plugin (naming rule taken from stellar-cli's help, not yet tried).

Live endpoints to try are in [docs/demo-targets.md](docs/demo-targets.md). Every check id is
listed in [docs/checks.md](docs/checks.md).

### GitHub Action

```yaml
- uses: tantasui/tollbooth@main
  with:
    url: https://staging.example.com/paid
    mode: check            # or pay (needs TOLLBOOTH_SECRET in env)
    network: testnet
    max: "0.05"
```

It fails the job on any failed check, writes the Markdown report to the job summary and
exposes `score` and `report` outputs. `.github/workflows/action-self-test.yml` runs it against
the mock server.

### Web

```sh
pnpm web    # http://localhost:3000/check
```

Paste a URL and press **Check** to run `tollbooth check` server-side. **Pay on testnet** only
works when the server has `TOLLBOOTH_WEB_SECRET` (a funded testnet key). It pays testnet only,
capped by `TOLLBOOTH_WEB_MAX` (default 0.01, hard cap 0.05 USDC) and rate-limited. Results
are shared as `/check?r=…` links that carry the report itself; nothing is stored. The server
refuses private and loopback hosts unless `TOLLBOOTH_WEB_ALLOW_PRIVATE=1` is set (for local
demos against the mocks).

### Explorer

`pnpm explorer validate shared/fixtures/classified-payments/synthetic-x402.json` validates
`ClassifiedPayment` JSON with the Rust types. `scan` exits with "not implemented yet".

### Tests (what CI runs)

```sh
pnpm check:types && pnpm build && pnpm typecheck && pnpm test
cargo fmt --all --check && cargo clippy --all-targets -- -D warnings && cargo test
```

### Offline by design

The cloud build environment this is developed in may not reach Stellar networks, and judges
may not have network or funded keys. So **every test runs offline**: against fixtures in
`shared/fixtures/` and against the tester's own mock servers and fake chain in
`packages/tester/test/fixtures/`. Fixtures are either *recorded* from a real source (with a
`*.source.md` saying where and when) or *synthetic* (file name starts with `synthetic-`).
Today all fixtures are synthetic.

Signing and payment always go through the official packages (`@x402/stellar`,
`@stellar/mpp`, `@stellar/stellar-sdk`); Tollbooth never builds signatures itself. Because of
that, the tests swap in fake payers, so **real signing is only exercised by a live run**.

## What's done / mocked

| Area | Status | Notes |
|---|---|---|
| Shared contract (`shared/schemas`) | ✅ Done | JSON Schemas for `CheckReport`, `ClassifiedPayment`, facilitator registry. |
| Generated TS types | ✅ Done | `pnpm gen:types`; CI fails if stale. |
| Rust serde structs | ✅ Done | Hand-written; tests check them against fixtures and schema enums. |
| `shared/facilitators.json` | ⬜ Empty | Format documented in `shared/README.md`. Entries only from public, citable sources. |
| Fixtures | 🟡 Synthetic only | No recorded HTTP or RPC data yet. |
| Tester: `check` (x402 + MPP) | 🟡 Built, mock-tested | 402 status, header decode (official decoders), schema, scheme/intent, network, USDC contract per network, SEP-41 probe via RPC, payTo, price, timeout, fee sponsorship, facilitator `/supported`. Never run against a live endpoint yet. |
| Tester: `pay` (x402, MPP charge) | 🟡 Built, mock-tested | Pays with the official clients; on-chain verify (tx success, transfer amount/recipient/asset, PAYMENT-RESPONSE match), fee check against fee stats (WARN at 100 stroops), replay and expiry tests, timings. Tests use fake payers and a fake chain; no real testnet payment made yet. |
| Tester: `pay --session` (MPP channel) | 🟡 Built, mock-tested | N vouchers, replay, close, close amount verified on-chain. Opening a channel is out of band: the channel must already be deployed and known to the server (see below). |
| Tester: `keygen --fund` | 🟡 Built, not run | Friendbot + USDC trustline via Horizon testnet. Test USDC comes from Circle's faucet (manual). |
| Tester: output, `--ci`, `validate` | ✅ Done | Terminal, JSON, Markdown, exit codes. |
| Tester: scoring | ✅ Done | pass 1, warn 0.5, fail 0, skip not counted; any fail caps at 49. |
| GitHub Action (`action.yml`) | ✅ Done | Self-test workflow runs it against the mock server. |
| Web `/check` | 🟡 Built, mock-tested | Real server-side check, testnet pay action, share links. Pay path not run live. |
| Web `/explorer` | 🟡 Mocked | Synthetic data from `shared/fixtures/`. |
| Classifier: rules, `scan` mainnet | ❌ Not implemented | |
| CI | ✅ Done | pnpm build/typecheck/test, cargo fmt/clippy/test. |

### Known limits

- **MPP sessions can't be opened by the tester.** In `@stellar/mpp` 0.7 the server is
  configured with one channel contract and its commitment key, and the channel is deployed
  out of band. The tester therefore needs `TOLLBOOTH_COMMITMENT_SECRET` for a channel the
  server already knows.
- **x402 verify vs settle timing.** A client only sees one round trip for the paid request.
  `verify` time is measured only when you pass `--facilitator` (a direct `/verify` call).
- **`@stellar/mpp` 0.7.1 mainnet constants are malformed**: `USDC_SAC_MAINNET` (54 chars) and
  `XLM_SAC_MAINNET` (55 chars) fail StrKey validation. Tollbooth uses the USDC contract ids
  from `@x402/stellar` instead. Details in [docs/sources.md](docs/sources.md).
- The web SSRF guard checks DNS once before fetching; it doesn't pin the resolved IP.

## Repository layout

```
shared/            schemas, generated TS types, validators, facilitators.json, fixtures/
packages/tester    TypeScript CLI (Node 22)
crates/classifier  Rust library + tollbooth-classify binary
apps/web           Next.js app (/check, /explorer)
docs/              PLAN.md, sources.md, demo-targets.md, checks.md
action.yml         GitHub Action
AGENTS.md          rules for contributors and coding agents
```

## Hackathon note

All code in this repository was written during the Stellar Hacks: Full Orbit hackathon.
