<img src="docs/assets/logo.svg" alt="Tollbooth logo: a halftone toll barrier, gate raised" width="96">

# Tollbooth

Developer tooling for agent payments on Stellar, built for **Stellar Hacks: Full Orbit**
(DoraHacks).

- **Tester**: point it at an x402 or MPP paid endpoint on Stellar and it checks every step of
  the payment end to end (challenge → payload → verify → settle → paid response), then gives a
  scored report.
- **Explorer**: finds x402 and MPP payments on Stellar mainnet and classifies them, with the
  reasons and a confidence level for each.

**Try it live: [tollbooth.brimble.app](https://tollbooth.brimble.app)**.
[Check an endpoint](https://tollbooth.brimble.app/check) or
[browse the explorer](https://tollbooth.brimble.app/explorer) (recorded data, re-indexed every 6 hours).

> **Status:** the tester is built, on npm, and verified live on Stellar testnet. `check`
> scores Stellar's x402 demo 100/100 and its MPP demo 90/100. A real **x402 payment** to
> Stellar's demo scored 100/100 (paid, settled, verified on-chain, replay and expiry
> rejected), and a real MPP charge payment passed the same tests, from the CLI and the web
> page. A real **MPP session** (three vouchers, replay refused, channel closed on-chain)
> scored 96/100 on testnet against the official channel server, which needed one workaround
> for an SDK bug. The explorer shows **93
> real x402 payments on mainnet** (March to December 2026, 21 payers, 2 paid APIs, as of 27 Dec)
> and 1,869 on testnet (166 at high confidence, as of 28 Dec), re-indexed every 6 hours. Details in [What's done / mocked](#whats-done--mocked).

| Home | A check report | The explorer |
|---|---|---|
| [![Home page: the URL field, try-an-example links, the npx command and how it works](docs/screenshots/home.png)](https://tollbooth.brimble.app) | [![A recorded 100/100 report for a real x402 payment to Stellar's demo](docs/screenshots/check-report.png)](https://tollbooth.brimble.app/check) | [![Explorer on mainnet: 87 payments, 20 payers, payments per week](docs/screenshots/explorer.png)](https://tollbooth.brimble.app/explorer) |

Screenshots of the live site, 24 Dec 2026. The report is the recorded payment in
[`recorded-x402-stellar-demo-pay.json`](shared/fixtures/check-reports/recorded-x402-stellar-demo-pay.source.md).

**Reviewing Tollbooth?** [`docs/FOR-REVIEWERS.md`](docs/FOR-REVIEWERS.md) is a ten-minute path
through things you can check yourself.

## What Tollbooth found

Things we learned by pointing these tools at the real networks (December 2026). Each one
links to the evidence.

- **Agent payments on Stellar mainnet are real but sparse: 93 in nine months.** Reading the
  whole history of the two known mainnet x402 payees from Horizon, the explorer labels **93
  x402 payments** (as of 27 Dec) from 21 payers, 1.93 USDC in total: 50 to Stellar's own
  mainnet x402 demo (15 payers, 9 March to 27 December) and 43 to Nirium (6 payers, July to 9
  December). On 20 Dec the RPC's ~7-day window (13–20 Dec) held none: no transfer to either
  payee, no payment-channel event from any contract, and nothing in a 52,713-transaction full
  scan. Two days later it held 6, all 0.01 USDC to the demo on 21 Dec, and the 6-hourly index
  found 2 more on 23 Dec and 6 on 27 Dec. Payments to payees we don't know, through a facilitator nobody has
  published, are counted as sponsored transfers but not labelled, so 93 is a floor. The live explorer is re-indexed every 6 hours.
  ([snapshot](shared/fixtures/explorer/recorded-pubnet-snapshot.source.md),
  [methodology](docs/explorer-methodology.md))
- **On published mainnet ground truth, the classifier finds all of it.** Nirium lists its
  mainnet x402 payments to its billing account. We read every incoming transfer to that
  account from Horizon (44, July to December) and classified each one: **43 labelled x402**,
  exactly Nirium's count, from 6 payers, totalling 1.43 USDC. The 44th is an escrow release
  that Nirium itself says is not x402, and we don't label it either. All 43 were fee-bumped by
  `GA5SXMFJ…IF3M`, which integrators call OpenZeppelin's x402 sponsor; OpenZeppelin hasn't
  published it, so it isn't in our registry and these are medium confidence, not high.
  ([fixtures](shared/fixtures/rpc-txs/recorded-x402-nirium-horizon-pubnet.source.md))
- **Stellar's x402 demo doesn't settle through the public facilitator.** Our 100/100 payment
  to it, and 16 others the explorer found, were fee-bumped by one account
  (`GA6THKUY…VH7TL`) that no public page names. An agent can't tell from the chain who settled
  its payment. ([tx](https://stellar.expert/explorer/testnet/tx/dfc3744be4c70c3c363d5f7ac50c584cac3e6c1ce114dede6c266f56f9bac582))
  On mainnet, all 93 payments (the demo's and Nirium's) were fee-bumped by a different single
  account, `GA5SXMFJ…IF3M`: one sponsor carries all the mainnet x402 traffic we can see.
- **A fixed x402 bug is still live in production.** `check` now sends a malformed payment
  (nothing signed). Stellar's demos refuse it cleanly. Nirium's x402 API, on testnet and
  mainnet, refuses it too but answers with a raw JavaScript error ("Cannot destructure property
  'extra' of 'accepted'…"): the bug Nirium itself reported upstream
  ([x402#3171](https://github.com/x402-foundation/x402/issues/3171)), fixed in `@x402/core`
  2.23.0 in August. Harmless here (no money moves), but it shows why you test the deployed
  endpoint rather than the changelog.
  ([report](shared/fixtures/check-reports/recorded-x402-nirium-testnet-check.source.md))
- **The `@stellar/mpp` you install from npm ships invalid mainnet token ids.** In 0.7.1, still
  the latest, `USDC_SAC_MAINNET` is missing its last two characters and `XLM_SAC_MAINNET` is
  not a valid id at all. It was fixed upstream in September but never released
  ([#68](https://github.com/stellar/stellar-mpp-sdk/issues/68)); `check` flags it as an invalid
  asset.
- **x402 and MPP don't share an SDK today.** `@x402/stellar` needs `@stellar/stellar-sdk` 17;
  `@stellar/mpp` 0.7.1 breaks on 17 (release requested in
  [#108](https://github.com/stellar/stellar-mpp-sdk/issues/108)); and SDK 15 can't parse current
  testnet ledger headers. It already blocks other projects: Nirium's SDK can't ship its MPP
  client until a release ([nirium#349](https://github.com/nirium-protocol/nirium/issues/349),
  [nirium#533](https://github.com/nirium-protocol/nirium/pull/533)). Tollbooth runs both SDKs
  side by side to test both protocols.
- **The official MPP session server refuses every payment on current testnet.** We opened a
  channel on testnet (the one-way-channel wasm already installed there) and ran
  `@stellar/mpp` 0.7.1's channel server, exactly as its README shows. It answered every voucher
  with 402: its on-chain state check reads with `@stellar/stellar-sdk` 15, which can't parse
  current ledger data (`XDR Read Error: unknown StellarValueType member for value 3`). With the
  check turned off (`checkOnChainState: false`, which also stops it seeing disputes) the whole
  session worked: 3 vouchers, replay refused, close on-chain, 96/100. The same run showed the
  close request is paid too, so a channel closes for one request more than the vouchers.
  ([report](shared/fixtures/check-reports/recorded-mpp-session-local-pay.source.md),
  [close tx](https://stellar.expert/explorer/testnet/tx/d73b3c98899df6901b33ec1b93966b296ff0ff8e66e3589627f24be3c19ddb64))
- **Minimum-fee bids are the default.** Stock `@stellar/mpp` bids 100 stroops, the network
  minimum, which Stellar's own guide names as a cause of mainnet settlement timeouts under surge
  pricing. `pay` warns on it (`onchain.fee`), and did on our live MPP payment.
- **Test USDC doesn't need the captcha faucet.** The testnet DEX sells Circle's test USDC for
  test XLM; `keygen --fund` now buys it (from 0.2.0), so a new user gets from nothing to a real
  x402 payment with two commands.

## Who it's for

- **Builders of paid APIs on Stellar** who want to know their x402 / MPP endpoint actually
  works for an agent before shipping it.
- **Agent builders** who want to check an endpoint before their agent pays it.
- **Ecosystem teams** who want to see how much agent-payment traffic is happening on
  mainnet, and through which facilitators.

## Quick start (npm)

The tester is on npm as [`tollbooth-stellar`](https://www.npmjs.com/package/tollbooth-stellar).
Node 22 or later, nothing to clone:

```sh
npx tollbooth-stellar check https://stellar.org/x402-demo/api/protected/testnet \
  --facilitator https://www.x402.org/facilitator                      # never pays
npx tollbooth-stellar check https://mpp-server.stellar.buzz/chat --method POST \
  --header 'Content-Type: application/json' --data '{"message":"hi"}'
npm install -g tollbooth-stellar   # installs `tollbooth`, `tollbooth-stellar`, `stellar-tollbooth`
```

Run on 2026-12-20 from the published 0.1.0, these scored 100/100 and 90/100.

## How to run from source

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

Behind an HTTPS proxy (corporate network, some CI), set `NODE_USE_ENV_PROXY=1`: Node's
built-in `fetch`, used by the Stellar SDK and the x402 packages, ignores `HTTPS_PROXY`
without it.

```sh
pnpm tester check <url> [--facilitator https://www.x402.org/facilitator]   # never pays
pnpm tester keygen --fund          # testnet key: Friendbot XLM, USDC trustline, and 1 test
                                   # USDC bought with test XLM (--usdc N for more, 0 to skip)
TOLLBOOTH_SECRET=S... pnpm tester pay <url> --network testnet --max 0.05
TOLLBOOTH_SECRET=S... TOLLBOOTH_COMMITMENT_SECRET=S... \
  pnpm tester pay <url> --session --vouchers 3 --max 0.05
```

Output: terminal report by default, `--json` (a `CheckReport`), `--md`, `--ci` (exit 1 on any
fail; `--fail-on-warn` too). `pnpm tester help` lists every flag.

**Stellar CLI plugin.** The `stellar-tollbooth` bin makes Tollbooth a plugin of the official
`stellar` CLI: after `npm install -g tollbooth-stellar`, `stellar plugin ls` lists `tollbooth`
and `stellar tollbooth check <url>` runs it. Tried 2026-12-20 with stellar-cli 30.1.0 on Linux
(x402 demo: 100/100). stellar-cli runs any `stellar-<name>` on PATH
([source](https://github.com/stellar/stellar-cli/blob/main/cmd/soroban-cli/src/commands/plugin/default.rs));
on Windows `plugin ls` only lists `.exe` plugins, so npm's `.cmd` shim may not show there
(untested).

**npm package:** published as `tollbooth-stellar` (the name `stellar-tollbooth` belongs to an
unrelated project). To release: bump `version` in `packages/tester/package.json`, run
`pnpm --filter @tollbooth/tester pack:npm`, then `npm publish` in `packages/tester/npm/`. The
script bundles in the private `shared` package and copies the JSON schemas alongside.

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

### Canary (scheduled monitoring)

`tollbooth canary <file.json>` checks a list of endpoints, and pages of a deployed Tollbooth
site, and exits 1 if any is down: a failed check, a score under the endpoint's `minScore`, or
an error. Endpoints marked `"mode": "pay"` make one real testnet payment (with
`TOLLBOOTH_SECRET`), which is the only way to see a facilitator that still answers 402 but has
stopped settling. OpenZeppelin's hosted facilitator was in that state on mainnet for about a
month in 2026 ([OZ #47](https://github.com/OpenZeppelin/relayer-plugin-x402-facilitator/issues/47)).

[`.github/workflows/canary.yml`](.github/workflows/canary.yml) runs
[`.github/canary.json`](.github/canary.json) every 6 hours: Stellar's x402 demo (testnet and
mainnet routes), the MPP demo, Nirium's x402 API (testnet and mainnet), and the live site's `/check` and `/explorer`. Once a day it also
pays the x402 demo 0.01 test USDC. When something is down it opens one issue labelled
`canary`, comments on it while it stays down, and closes it on recovery. The payment needs a
repository secret `TOLLBOOTH_CANARY_SECRET` (a key from `tollbooth keygen --fund`; 1 USDC lasts
about 100 days); without it the payment is skipped, not failed. This repository has it set. The
same workflow also runs the published Action on a clean runner, as a user's workflow would.

### Explorer index (scheduled)

[`.github/workflows/explorer-index.yml`](.github/workflows/explorer-index.yml) keeps the
explorer's snapshots current. Every 6 hours, for mainnet and testnet, it runs
`ingest --mode events` from the stored cursor (so consecutive runs read every ledger in the RPC's
~7-day window) and, on mainnet, `ingest --mode horizon` (the whole history of transfers to the
registry's payees; testnet's demo payee has too many to re-read every run), then exports. It commits a snapshot when payments changed, or once a day so "What was
read" stays current; the push redeploys the site. A check script refuses an export that lost a
committed payment or hit the export limit. The SQLite database (cursors, coverage, and the
one-off scans that seeded it) is the `explorer.sqlite` asset of the
[`explorer-db` release](https://github.com/tantasui/tollbooth/releases/tag/explorer-db); without
it the run fails rather than start from nothing. No full scan of every transaction runs on a
schedule, so payments to payees outside the registry are found only by one-off scans.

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

To run the production build in a container (the host can set `PORT`; default 3000):

```sh
docker build -t tollbooth-web . && docker run --rm -p 3000:3000 tollbooth-web
```

The live site runs this image on Brimble (`brimble.toml`). Every push to `main` redeploys it.

### Explorer

```sh
# Read testnet's whole RPC window cheaply: transfers to known payees + channel events
cargo run --release -p tollbooth-classifier -- ingest --network testnet --mode events
# Read every transaction from a ledger on (resumable; run again to continue)
cargo run --release -p tollbooth-classifier -- ingest --network pubnet --mode scan --from <ledger> --max-pages 500
cargo run --release -p tollbooth-classifier -- ingest --network pubnet --mode horizon   # whole history of registered payees
cargo run --release -p tollbooth-classifier -- serve        # JSON API on :8790
cargo run --release -p tollbooth-classifier -- mcp          # MCP server on stdio, same queries
cargo run --release -p tollbooth-classifier -- candidates --network testnet   # for human review
TOLLBOOTH_EXPLORER_API=http://127.0.0.1:8790 pnpm --filter @tollbooth/web dev  # /explorer
```

Mainnet RPC defaults to `https://rpc.lightsail.network/` (a free provider from the Stellar
docs); override with `--rpc` or `TOLLBOOTH_RPC_PUBNET`. RPC keeps about 7 days of history;
`--hubble` explains the BigQuery backfill, which is not wired in. Without
`TOLLBOOTH_EXPLORER_API`, `/explorer` shows the recorded snapshots in
`shared/fixtures/explorer/`, which the explorer-index workflow refreshes. How labels are decided, and where they are wrong:
[docs/explorer-methodology.md](docs/explorer-methodology.md) (also at `/explorer/methodology`).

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
Recorded ones include real testnet and mainnet transactions in `shared/fixtures/rpc-txs/`
that the classifier tests replay.

Signing and payment always go through the official packages (`@x402/stellar`,
`@stellar/mpp`, `@stellar/stellar-sdk`); Tollbooth never builds signatures itself. Because of
that, the tests swap in fake payers, so **real signing is only exercised by a live run**.

## What's done / mocked

| Area | Status | Notes |
|---|---|---|
| Shared contract (`shared/schemas`) | ✅ Done | JSON Schemas for `CheckReport`, `ClassifiedPayment`, facilitator registry. |
| Generated TS types | ✅ Done | `pnpm gen:types`; CI fails if stale. |
| Rust serde structs | ✅ Done | Hand-written; tests check them against fixtures and schema enums. |
| `shared/facilitators.json` | ✅ 6 entries | x402.org's two testnet facilitators, Stellar's x402 demo payees (testnet + mainnet), the MPP demo recipient (testnet), Nirium's mainnet x402 billing account. Each with the URL it was read from. `classifier candidates` proposes more for human review. |
| Fixtures | ✅ Recorded + synthetic | Recorded tester reports (`check-reports/recorded-*`), 12 recorded transactions (`rpc-txs/`: x402 on testnet and on mainnet, MPP charge shape, session open/close, normal transfer, sponsored non-payment, escrow on testnet and a mainnet escrow release to a known x402 payee, fee-bump self-transfer) and two explorer snapshots (`explorer/`), each with a `*.source.md`. |
| Tester: `check` (x402 + MPP) | ✅ Verified live | 402 status, header decode (official decoders), schema, scheme/intent, network, USDC contract per network, SEP-41 probe via RPC, payTo, recipient trustline, price, timeout, fee sponsorship, facilitator `/supported`, and (x402) a malformed payment must be refused with 402 and a reason, not a 5xx, a leaked `TypeError` or a 200 ([x402#3171](https://github.com/x402-foundation/x402/issues/3171); both Stellar demos pass). Refusals in `pay` show the server's stated reason, decoded from `PAYMENT-REQUIRED`. Live: x402 demo 100/100 (x402.org `/supported` included), MPP demo 90/100. |
| Tester: `pay`, MPP charge | ✅ Verified live | Real payment against the `@stellar/mpp` README charge server on testnet: official signing, settlement, on-chain transfer verified, fee WARN at 100 stroops, replay and expiry rejected. Tx `a3c017bb…d5f6`. |
| Tester: `pay`, x402 | ✅ Verified live | 2026-12-20, published `npx tollbooth-stellar pay` against Stellar's x402 demo: **100/100**. Signed with `@x402/stellar`, `/verify` on x402.org, settled by the demo in 12 s, PAYMENT-RESPONSE and on-chain transfer match, replay and expiry rejected (one 0.01 USDC charge in total). Tx [`dfc3744b…c582`](https://stellar.expert/explorer/testnet/tx/dfc3744be4c70c3c363d5f7ac50c584cac3e6c1ce114dede6c266f56f9bac582). Our explorer independently labels it x402. |
| Tester: `pay --session` (MPP channel) | ✅ Verified live, with a server workaround | 2026-12-24 on testnet, **96/100**: a channel opened with `scripts/open-mpp-channel.ts` (tx [`052cf19d…cb23`](https://stellar.expert/explorer/testnet/tx/052cf19d8d6291930fa23f6457c07eda34914027bef5947638267e3e3497cb23)), the official `@stellar/mpp` channel server (`scripts/live-mpp-session-server.ts`), 3 vouchers accepted, replay refused, close for 0.04 XLM verified on-chain (tx [`d73b3c98…db64`](https://stellar.expert/explorer/testnet/tx/d73b3c98899df6901b33ec1b93966b296ff0ff8e66e3589627f24be3c19ddb64)); our explorer labels both txs. The server ran with `checkOnChainState: false`, since its SDK 15 state check fails on testnet (see Known limits). The run fixed two tester bugs (close amount, replay of a refused voucher). Stellar's MPP demo uses factory channels, which `pay --session` refuses unsigned. |
| Tester: `keygen --fund` | ✅ Verified live | Friendbot XLM, USDC trustline, then buys test USDC on the testnet DEX with test XLM (path payment to self, at most 20 XLM per USDC), so no captcha faucet. Falls back to printing Circle's faucet link if the order book can't fill it. 2026-12-20: a fresh key got 1 USDC for 0.45 XLM ([tx](https://stellar.expert/explorer/testnet/tx/ee043e3c47c56e976dbeeca303c13f6df4b31d4e0db2255902cb3f8cdb874cb4)). |
| Tester: output, `--ci`, `validate` | ✅ Done | Terminal, JSON, Markdown, exit codes. |
| Tester: scoring | ✅ Done | pass 1, warn 0.5, fail 0, skip not counted; any fail caps at 49. |
| GitHub Action (`action.yml`) | ✅ Verified live | Until 24 Dec it failed on any runner without pnpm ("pnpm: not found" in the postinstall); the self-test installed pnpm first, which hid it. Reproduced in a clean `node:22` container and fixed with a corepack shim. Since then: the `clean-runner` self-test job (Node only, offline x402 stub) passes on every push, and on 2026-12-24 the canary ran `tantasui/tollbooth@main` on a clean GitHub runner against Stellar's x402 demo: **100/100**. |
| Canary (`canary`, scheduled workflow) | ✅ Running on GitHub, daily payment on | 2026-12-20: all three endpoints up (100, 100, 90) and a real payment to the x402 demo through the canary path (100/100, tx [`86cb3d0b…dca8`](https://stellar.expert/explorer/testnet/tx/86cb3d0b8b92d1dafce7347f145a8407e4eaf3a0a554e692f94b50e0098fdca8), 11 s). Offline tests use the mock server. On GitHub, scheduled runs failed at the build step until 2026-12-23 (pnpm was not on PATH; fixed). First green run that day: all five endpoints up (x402 demo 100 on both routes, MPP demo 90, Nirium 97 and 97) and the live site's `/check` 100. The repository secret `TOLLBOOTH_CANARY_SECRET` was set on 2026-12-24 with a fresh testnet key holding 3 test USDC (about 300 days of payments). The manual run that day was all green: the five endpoints and both site pages up, the published Action (`tantasui/tollbooth@main`) 100, and the payment on GitHub 98/100, tx [`9693de78…6384`](https://stellar.expert/explorer/testnet/tx/9693de78873797f361cfbaec8675ab11ff1e128ad06aaf3eaf7405d43c3b6384). |
| Explorer index (`explorer-index`, scheduled workflow) | ✅ Running on GitHub | Every 6 h: `ingest --mode events` from the stored cursor on both networks, `--mode horizon` on mainnet, export, and a commit when payments change (or daily). Database seeded on 2026-12-22 by re-running the 20 Dec scans and passes (`*.source.md`) and kept as the `explorer.sqlite` asset of the `explorer-db` release. No scheduled full scan, so payees outside the registry are found only by one-off scans. First run on GitHub 2026-12-23 00:51 UTC (manual): resumed from the seed's cursors on both networks, nothing new, database uploaded back, under 2 minutes. Its commit path has run on schedule since: 23 Dec 14:09 and 23:21 UTC it committed new snapshots (mainnet 85 → 87, testnet 1,763 → 1,803), and each commit redeployed the live site. |
| Web `/` (home) | ✅ Real data, recorded | URL field with try-an-example links (the x402 demo and Nirium, testnet and mainnet: the canary's GET endpoints) and a copyable `npx tollbooth-stellar check` line; how it works in three steps; a short slip of the recorded 100/100 x402 payment (`recorded-x402-stellar-demo-pay.json`, linked to its testnet tx and the full report); mainnet headline numbers and the latest payment with its stellar.expert link, from the same snapshot as `/explorer`; a six-question FAQ. Nothing on the page is an illustration. |
| Web `/check` | ✅ Verified live | Server-side check of the x402 demo (100/100); "Pay on testnet" made a real MPP charge payment (tx `06d1c804…7a92`, 96/100) and, on the live site, a real x402 payment to Stellar's demo (tx [`ac3543b9…4416`](https://stellar.expert/explorer/testnet/tx/ac3543b993e6cc1be7fd20765dda27e6499051027e80b340d5ee08274c3a4416), 100/100, replay rejected; the expiry test is CLI only); share links; SSRF guard refuses private/metadata hosts, checked again at connect time on every request (DNS rebinding); each connection tries every resolved address, IPv6 and IPv4, so a server without IPv6 still reaches dual-stack hosts. The report reads as a slip: score first, then one line per check, failures on top; Check and Pay share one URL field. |
| Web `/explorer` | ✅ Real data, recorded | Mainnet: 93 x402 payments as of 27 Dec (Horizon backfill of the registered payees, plus the 7-day RPC pass and a 240-ledger scan); testnet: 1,869 as of 28 Dec (Horizon history of the registered payees since the December 2025 reset, the 7-day RPC pass and a 3,930-ledger scan). Re-indexed every 6 hours. Headline numbers, activity chart, top payees/payers, payment list with confidence and reasons, methodology page. Reads a live `classifier serve` if `TOLLBOOTH_EXPLORER_API` is set, else the recorded snapshots. The chart shows payments per day for short ranges and per week for long ones; confidence shown as a word and marks, not a warning colour; rows stack on phones. |
| Classifier: decode + fingerprints | ✅ Done, unit-tested | stellar-xdr decode (meta V3/V4, fee bumps, muxed). x402 (facilitator/relayer/payee), MPP charge, MPP session open/close by wasm hash. Tested on recorded XDRs incl. false-positive cases. |
| Classifier: `ingest`, `serve`, `mcp`, `candidates`, `export` | ✅ Verified live | Stellar RPC (`scan` every tx, or `events` for watched payees + channel events) into SQLite, resumable. `--mode horizon` reads the whole history of transfers to the registered payees from Horizon, however old (verified live on mainnet: 79 payments). Run on testnet and mainnet (results above). `classify-tx`/`fetch-tx --horizon` read single older transactions from Horizon (no result meta there, so labels come from the call and its auth entries). Hubble/BigQuery backfill is only a printed plan (no GCP credentials). |
| npm package `tollbooth-stellar` | ✅ Published, 0.2.0 | `npx tollbooth-stellar` from a clean folder scored the x402 demo 100/100 and the MPP demo 90/100. Install, `validate`, the library import and its types were tested from the tarball. CI packs it on every push and fails if npm has to rewrite the manifest. |
| Live site | ✅ Deployed | [tollbooth.brimble.app](https://tollbooth.brimble.app), from the `Dockerfile` via `brimble.toml`. `/check` and "Pay on testnet" run live; `/explorer` shows the recorded snapshots, refreshed by the explorer-index workflow. Links unfurl with a preview card (Open Graph and Twitter tags, a 1200×630 image built at deploy time). Favicon and Apple touch icon are the halftone logo (`docs/assets/`, drawn by `make-logo.mjs`). |
| CI | ✅ Done | pnpm build/typecheck/test, npm pack, cargo fmt/clippy/test. |

### Known limits

- **MPP sessions can't be opened by the tester.** In `@stellar/mpp` 0.7 the server is
  configured with one channel contract and its commitment key, and the channel is deployed
  out of band. The tester therefore needs `TOLLBOOTH_COMMITMENT_SECRET` for a channel the
  server already knows; `packages/tester/scripts/open-mpp-channel.ts` opens one on testnet.
- **`@stellar/mpp` 0.7.1's channel server can't check channel state on current testnet**
  (SDK 15 can't parse the ledger data), so it refuses every voucher. Our live session ran it
  with `checkOnChainState: false`, which also turns off its dispute and token/recipient checks
  on chain. Use that only for testing.
- **x402 verify vs settle timing.** A client only sees one round trip for the paid request.
  `verify` time is measured only when you pass `--facilitator` (a direct `/verify` call).
- **`@stellar/mpp` 0.7.1 mainnet constants are malformed**: `USDC_SAC_MAINNET` (54 chars) and
  `XLM_SAC_MAINNET` (55 chars) fail StrKey validation. Tollbooth uses the USDC contract ids
  from `@x402/stellar` instead. Details in [docs/sources.md](docs/sources.md).
- **SDK versions.** `@stellar/stellar-sdk` 15 can't parse current testnet ledger headers, so
  the tester reads the chain with SDK 17. `@stellar/mpp` 0.7.1 only builds payments on SDK 15,
  so it keeps that. Both are installed.
- **Stellar's MPP demo** uses a factory-based session request that no published package
  defines; `check` warns and checks its fields, and `pay` doesn't support it.
- The web tester doesn't call a facilitator's `/supported` (the CLI does with `--facilitator`).
- The web SSRF guard checks every connection's own DNS answer, so DNS rebinding is refused, but
  those requests connect directly: on a host whose outbound traffic must go through an HTTP
  proxy, the web checker can't reach targets.
- **Explorer coverage is uneven.** For the registered payees we have their whole history
  (Horizon). Beyond them, Stellar RPC keeps ~7 days and a full `scan` of mainnet runs at about
  1 ledger per second here, so mainnet was scanned for 240 ledgers (plus ~1 450 in an unlogged
  run). x402 payments to unknown payees via unregistered facilitators outside those ledgers
  are missed. Horizon has no result meta, so the backfilled labels rest on the contract
  call and its auth entries, not on transfer events.
- **Explorer labels are heuristics.** "MPP charge" (payee submits) and medium-confidence x402
  can be other sponsored flows; see `docs/explorer-methodology.md`.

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

## License

MIT, see [LICENSE](LICENSE).
