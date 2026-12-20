# Sources

What the tester and the explorer are built on, where each fact comes from, and how it was read. Read on
2026-12-19 unless noted.

**Access note.** At first the cloud build environment could not reach `developers.stellar.org`
or `skills.stellar.org`, so the Stellar docs pages were read from their source files in the
`stellar/stellar-docs` GitHub repo (`main` branch), which is what developers.stellar.org is
built from. Once network access was granted (same day), the rendered x402 and MPP pages were
fetched and spot-checked (demo links, testnet USDC contract): they match. The skill was then
read too (next section).

## Stellar documentation (via github.com/stellar/stellar-docs)

| Page (published URL) | Source file read | Used for |
|---|---|---|
| https://developers.stellar.org/docs/build/agentic-payments | `docs/build/agentic-payments/index.mdx` | x402 vs MPP overview |
| https://developers.stellar.org/docs/build/agentic-payments/x402 | `docs/build/agentic-payments/x402/index.mdx` | USDC issuers + SEP-41 contract ids (testnet and mainnet); facilitators (Coinbase x402.org, OpenZeppelin Channels, Vellar, Rail402); demo at stellar.org/x402-demo |
| https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide | `docs/build/agentic-payments/x402/quickstart-guide.mdx` | client payment flow with `x402Client` + `ExactStellarScheme`; the 1-stroop client fee step; testnet facilitator `https://www.x402.org/facilitator`; trustline code (Horizon `feeStats` p90 capped at 100 000); Circle faucet for testnet USDC |
| https://developers.stellar.org/docs/build/agentic-payments/x402/built-on-stellar | `docs/build/agentic-payments/x402/built-on-stellar.mdx` | OpenZeppelin facilitator URLs, API keys, `/supported` example response |
| https://developers.stellar.org/docs/build/agentic-payments/mpp | `docs/build/agentic-payments/mpp/index.mdx` | charge vs session; demo at mpp.stellar.buzz |
| https://developers.stellar.org/docs/build/agentic-payments/mpp/charge-guide | `docs/build/agentic-payments/mpp/charge-guide.mdx` | pull/push modes, sponsored fees, `Mppx` client usage, replay `Store` |
| https://developers.stellar.org/docs/build/agentic-payments/mpp/channel-guide | `docs/build/agentic-payments/mpp/channel-guide.mdx` | session = one-way channel; channel deployed out of band; server closes with highest commitment |

## Specifications

| Source | Used for |
|---|---|
| https://github.com/coinbase/x402/blob/main/specs/x402-specification-v2.md | PaymentRequired / PaymentRequirements / PaymentPayload / SettlementResponse fields; facilitator `/verify`, `/settle`, `/supported` |
| https://github.com/coinbase/x402/blob/main/specs/transports-v2/http.md | `PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE`, `PAYMENT-RESPONSE` headers (base64 JSON); status codes |
| https://github.com/coinbase/x402/blob/main/specs/schemes/exact/scheme_exact_stellar.md | `exact` on Stellar: v2 only, SEP-41 only, `stellar:pubnet`/`stellar:testnet`, auth-entry expiry = current ledger + ceil(maxTimeoutSeconds / ledger time), `extra.areFeesSponsored` "currently always true", facilitator sets the fee (simulation resource fee + inclusion buffer) |

The coinbase/x402 README says the canonical repo moved to github.com/x402-foundation/x402;
the files above were read from coinbase/x402 `main`.

MPP: the `@stellar/mpp` README points to draft-stellar-charge-00
(https://paymentauth.org/draft-stellar-charge-00). The tester relies on the wire format as
implemented by `mppx` (parse/serialize) and the zod schemas exported by `@stellar/mpp`,
not on a separate reading of the draft.

## Package READMEs and published code (npm tarballs)

| Package | Version | Used for |
|---|---|---|
| `@x402/core` | 2.34.0 | `x402Client`, `x402HTTPClient`, header encode/decode, `HTTPFacilitatorClient` (`getSupported`, `verify`), `PaymentRequiredV2Schema` |
| `@x402/stellar` | 2.34.0 | `ExactStellarScheme` (client), `createEd25519Signer`, `USDC_PUBNET_ADDRESS`, `USDC_TESTNET_ADDRESS`, network passphrases; README: "Mainnet requires custom RPC URL" |
| `@stellar/mpp` | 0.7.1 | `stellar.charge` / `stellar.channel` clients, charge and channel request schemas; README: channel lifecycle, `close` action, `feePayer` |
| `mppx` | 0.6.31 | `Mppx.create({ polyfill: false }).createCredential`, `Challenge` parse/serialize, `Receipt` (pinned to 0.6.x: `@stellar/mpp` 0.7.1 declares `mppx ^0.6.29` as a peer) |
| `@stellar/stellar-sdk` | 15.x (and 17.x via `@x402/stellar`) | RPC reads, XDR decoding, keygen, trustline |

Facts read from published code, not READMEs:

- `@stellar/mpp` 0.7.1 builds client transactions and channel `close` transactions with
  `fee: "100"` (`DEFAULT_FEE` / `BASE_FEE`), i.e. the minimum inclusion fee. That is why
  `onchain.fee` / `session.close.fee` WARN on stock `@stellar/mpp` servers.
- `@stellar/mpp` 0.7.1 channel server returns the close transaction hash as the receipt
  `reference`.
- **Shipped bug:** `@stellar/mpp` 0.7.1 exports `USDC_SAC_MAINNET =
  "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI"` (54 characters, fails
  `StrKey.isValidContract`) and `XLM_SAC_MAINNET = "CAS3J7GYLGVE45MR3HPSFG352DAANEV5GGMFTO3IZIE4JMCDALQO57Y"`
  (55 characters, a different string, also invalid). Derived with the SDK
  (`Asset.contractId(Networks.PUBLIC)`), the right ids are `CCW67…SJMI75` and
  `CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA`; both testnet ids are right.
  **Already known upstream** (checked 2026-12-20): reported in
  [stellar-mpp-sdk#68](https://github.com/stellar/stellar-mpp-sdk/issues/68), fixed on `main`
  by #69 on 2026-09-09, but 0.7.1 is still the latest on npm, so installs still get the bad ids.
  A release is requested in [#108](https://github.com/stellar/stellar-mpp-sdk/issues/108) (for
  the SDK 17 break below). Tollbooth takes USDC ids from `@x402/stellar` and flags the bad id as
  an invalid asset.

## Other repos (README only)

| Repo | Used for |
|---|---|
| https://github.com/stellar-experimental/one-way-channel | channel lifecycle, `close`, `withdrawn` getter, commitments are cumulative |
| https://github.com/stellar/x402-stellar | the code behind stellar.org/x402-demo (paywall at `/x402-demo`, API at `/x402-demo/api` → `/protected/<network>`) |
| https://github.com/stellar/stellar-cli (`FULL_HELP_DOCS.md`, `cmd/soroban-cli/src/commands/plugin/default.rs` at b00c475) | `stellar plugin ls` / `stellar plugin search` exist. An unknown subcommand runs the first `stellar-<name>` (or `soroban-<name>`) found on PATH with the remaining arguments; `plugin search` lists GitHub repos with the topic `stellar-cli-plugin`. Confirmed by running stellar-cli 30.1.0 (built from crates.io) with `tollbooth-stellar` installed: `plugin ls` lists `tollbooth`, `stellar tollbooth check` works. |

## Stellar agentic-payments skill

Read 2026-12-19, after network access was granted: https://skills.stellar.org/skills/agentic-payments/SKILL.md
and its playbooks `x402.md` and `mpp.md` in the same folder.

| Fact | Where | Used for |
|---|---|---|
| `payTo` / `recipient` are classic `G...` accounts and need a USDC trustline; without one the SAC `transfer` fails with `op_no_trust` | SKILL.md "Testnet setup", x402.md "Trustline missing on the recipient" | new `payto.trustline` check |
| A self-hosted `ExactStellarScheme` bids `BASE_FEE` (100 stroops) unless `inclusionFeeStroops` is set (2.27.0+); mainnet settlement then times out after verify passes; size it from `getFeeStats` | x402.md troubleshooting | confirms `onchain.fee` (WARN at 100) |
| Auth entries: `latestLedger + 12` is the suggested minimum; expired entries fail at settlement | x402.md | consistent with `timeout.sane` / expiry test |
| x402.org facilitator: testnet only, no API key; OZ Channels needs an API key on both networks | x402.md "Facilitator options" | `--facilitator` help text, demo-targets.md |
| Session (channel) contract is deployed out of band; the server is configured with the channel and a 64-hex commitment key | mpp.md "Session" | confirms `pay --session` design |
| Circle's testnet USDC faucet is web-only (captcha), no API | SKILL.md step 4 | `keygen --fund` buys test USDC on the testnet DEX instead (seen working 2026-12-20, liquidity not guaranteed) and prints the faucet link only as a fallback |

## Production bugs other teams hit (read 2026-12-20)

From Nirium's public devlog (https://github.com/nirium-protocol/nirium/blob/main/docs/devlog.md),
cross-checked against the upstream issues it links. Tollbooth checks for each one it can see
from outside:

| Bug | Upstream | Tollbooth check |
|---|---|---|
| A payload without `accepted` made `@x402/core` answer with a raw `TypeError` | [x402#3171](https://github.com/x402-foundation/x402/issues/3171), fixed by [#3180](https://github.com/x402-foundation/x402/pull/3180) | `x402.bad-payment` (sends exactly that payload; never pays). Fixed in `@x402/core` 2.23.0; on 2026-12-20 Nirium's own testnet and mainnet APIs still answered with the raw error |
| A rejected payment (402, body `{}`) settled anyway ~30 s later | [x402#3148](https://github.com/x402-foundation/x402/issues/3148), open | not yet: needs watching the payer's balance after a refusal |
| OpenZeppelin's hosted facilitator stopped settling on mainnet for about a month (stale RPC URL) | [OZ relayer-plugin-x402-facilitator#47](https://github.com/OpenZeppelin/relayer-plugin-x402-facilitator/issues/47), closed | the canary's daily `pay` (a 402 challenge alone does not show it) |
| A settle-time amount override was not checked against the agreed amount | [x402#3338](https://github.com/x402-foundation/x402/pull/3338), merged | `onchain.transfer` compares the on-chain amount with the requirements |
| "MPP is billing in production" was claimed from a valid 402 challenge alone | (Nirium's own correction) | why `check` and `pay` are separate, and why the canary pays |

## Found live (2026-12-19, testnet)

- `@stellar/stellar-sdk` 15.1.0 can't parse the current testnet ledger header
  (`XDR Read Error: unknown StellarValueType member for value 3`). `getLatestLedger` fails,
  while `getAccount` and simulation still work. The tester's RPC reader uses SDK 17.5.0.
- `@stellar/mpp` 0.7.1 (latest on npm) works on its peer SDK 15 for a pull-mode charge
  payment today, but not on SDK 17 (it calls `toEnvelope().v1()`), so it stays on 15. Known
  upstream: fixed on `main`, release requested in
  [stellar-mpp-sdk#108](https://github.com/stellar/stellar-mpp-sdk/issues/108) (open).
  Downstream impact (read 2026-12-20): Nirium's `initMpp()` can't complete a paid MPP charge
  on npm 0.7.1 + SDK 17 ([nirium#349](https://github.com/nirium-protocol/nirium/issues/349));
  draft [nirium#533](https://github.com/nirium-protocol/nirium/pull/533) traces it to the same
  `toEnvelope().v1()` call, settles on testnet with `@stellar/mpp` built from `main`, and is
  blocked on #108.
- `@stellar/mpp` clients bound the transaction by the challenge's `expires` when present, not
  by the `timeout` option (`dist/charge/client/Charge.js`: `setTimebounds(0, expiresTimestamp)`).
- Stellar's hosted MPP demo (`mpp-server.stellar.buzz/chat`, found in the mpp.stellar.buzz
  page's JS) sends a channel challenge with `channelFactory`, `deposit`, `token`, `recipient`,
  `refundWaitingPeriod`, no `methodDetails.network`, and the XLM asset contract as token.
  That request shape is in neither @stellar/mpp 0.7.1 nor the `main` branch of
  stellar/stellar-mpp-sdk (`sdk/src/channel/Methods.ts`).
- `balance(G...)` on the USDC asset contract fails with `Error(Contract, #13)` for an account
  without a trustline (and for a missing account); it returns the balance otherwise.
- Node's built-in `fetch` (used by SDK 17 and the x402 packages) ignores `HTTPS_PROXY`
  unless `NODE_USE_ENV_PROXY=1` is set; axios before 1.16.1 fails behind HTTPS proxies.

## Not read

- https://mpp.dev and https://paymentauth.org/draft-stellar-charge-00: the MPP wire format is
  taken from `mppx` and the `@stellar/mpp` schemas instead.

## Explorer (read 2026-12-20)

| Source | Used for |
|---|---|
| [RPC `getTransactions`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransactions) | `startLedger` *or* `pagination.cursor` (then no `startLedger`), `limit` 1–200 (default 50); items carry `envelopeXdr`, `resultXdr`, `resultMetaXdr`, `events.contractEventsXdr`, `feeBump`, `createdAt`; paging works only inside the provider's history retention |
| [RPC `getEvents`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents) | contract-event filters by contract id and topic (`*`, `**`), `startLedger`/`endLedger`, cursor paging; retention: "stock default of 120960 ledgers (about 7 days)", inspect with `getHealth` (`ledgerRetentionWindow`, `oldestLedger`) |
| [RPC providers](https://developers.stellar.org/docs/data/apis/rpc/providers) | SDF runs testnet RPC only; mainnet default is Lightsail Network (`rpc.lightsail.network`, listed free). Its "full archive" endpoint answered with a 64-ledger window on 2026-12-20, so it is not used |
| [Stellar Asset Contract](https://developers.stellar.org/docs/tokens/stellar-asset-contract) | an issuer on either side of a SAC transfer emits `mint`/`burn`, not `transfer` |
| [CAP-46-6](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0046-06.md), [CAP-67](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0067.md) | `transfer` event: topics `["transfer", from, to, sep0011_asset]`, data `i128` amount, or a map `{amount, to_muxed_id}` for muxed destinations; classic operations emit the same events since protocol 23 |
| [`exact` scheme on Stellar](https://github.com/coinbase/x402/blob/main/specs/schemes/exact/scheme_exact_stellar.md) | client signs an auth entry for `transfer(from, to, amount)`; the facilitator submits and pays the fee (`areFeesSponsored`) |
| [x402 docs, facilitators](https://developers.stellar.org/docs/build/agentic-payments/x402) | facilitators on Stellar: x402.org (testnet), OpenZeppelin Channels (testnet + mainnet, API key), Vellar (testnet), Rail402 (testnet + mainnet, key). OZ's plugin "leverages OpenZeppelin Channels to submit transactions" (channel accounts + fee bump) |
| https://www.x402.org/facilitator/supported | `signers["stellar:*"]`: GC6CSX…YN3K, GC5OLU…NRET → `facilitators.json` (testnet) |
| https://stellar.org/x402-demo/api/protected/mainnet and `/testnet` | payTo in the `PAYMENT-REQUIRED` header → `facilitators.json` `x402-payee` entries |
| `POST https://mpp-server.stellar.buzz/chat` | 402 `request.recipient` → `mpp-service` entry; `channelFactory` CDT3…NJ44 |
| [stellar-experimental/one-way-channel](https://github.com/stellar-experimental/one-way-channel) @ `25dea1b` | channel functions (`__constructor`, `top_up`, `settle`, `close`, `close_start`, `refund`, getters), events `open`/`close`/`withdraw`/`refund`; `close` requires the recipient's auth, pays out, then refunds the funder; the factory's `open` deploys a channel and has a `wasm_hash()` getter |
| [Horizon `GET /transactions/{hash}`](https://developers.stellar.org/docs/data/apis/horizon/api-reference/retrieve-a-transaction) | `envelope_xdr`, `result_xdr`, `successful`, `ledger`, `created_at`; checked on horizon.stellar.org 2026-12-20: no `result_meta_xdr` in the response, and it serves transactions older than RPC retention |
| [`stellar-xdr` 30.0.0](https://crates.io/crates/stellar-xdr) | XDR decoding (protocol 30, mainnet's version on 2026-12-20 per `getNetwork`) |

How the channel wasm hashes were found (never guessed):

- `605c9ea164a36fe771fdbdf38cd99f20ca8c25cbaa6de8ac43bcff72f7397bcf`: simulated `wasm_hash()`
  on the testnet factory CDT3EF73C25AIENBQMIH2PCMQWEXT4YE73ED5SJIARWF4QROL7N6NJ44.
- `fa20901bbf72ffb32f8ffbf366b0b713191708ba93fac2e3127c18e6f7277bc4`: the wasm of contracts
  found through testnet `open` events (e.g. tx `a9ae1fba…b481`). Downloaded the code with
  `getLedgerEntries` (its SHA-256 equals the hash), and its `contractspecv0` section lists every
  channel function above. Interface match, not a release: labels from it are medium.
- `56a900a5…99e9` also emits `close` but its spec is an escrow ("basket", "attestation"): not
  a channel; kept as a false-positive fixture.

Found live (2026-12-20):

- Testnet x402 demo payments are fee-bumped by GA6THKUY…VH7TL with varying inner sources
  (channel-account pattern). No public page names this account, so it is not in the
  registry; `candidates` lists it.
- Mainnet, ledgers 65970266–66091175 (the RPC's whole window): no USDC `transfer` to the
  demo's mainnet payTo, and no contract emitted an `open` or `close` event.
- Mainnet full scan, ledgers 66091074–66091313 (52 713 txs) plus an unlogged run over
  66088296–66089747: 0 payments. Sponsored transfers seen were fee-bumped self-signed USDC
  transfers (mostly by GBVVWAJ7…GT34) and one 5 000 USDC contract-wallet transfer submitted
  by a third party (tx 6ebf9673…c910); none fit an x402 or MPP rule.
- Hubble (BigQuery) backfill was not tried: no Google Cloud credentials in this environment.
- 2026-12-20: our own `tollbooth pay` to Stellar's x402 demo (tx `dfc3744b…c582`) was settled by
  the demo server, not by x402.org (we called only x402.org's `/verify`): inner source
  GCFO6I…CAG3, fee bump paid by GA6THKUY…VH7TL. So GA6THKUY…VH7TL settles the demo's payments.
  It is still not in the registry: no page from its operator names it, and this is our
  inference from one transaction.
