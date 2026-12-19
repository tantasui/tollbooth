# Sources

What the tester is built on, where each fact comes from, and how it was read. Read on
2026-12-19 unless noted.

**Access note.** The cloud build environment could not reach `developers.stellar.org` or
`skills.stellar.org` (host not allowed). The Stellar docs pages were therefore read from
their source files in the `stellar/stellar-docs` GitHub repo (`main` branch), which is what
developers.stellar.org is built from. The skill file was **not** read (see the last section).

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
- **Bug found:** `@stellar/mpp` 0.7.1 exports `USDC_SAC_MAINNET =
  "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI"` (54 characters, fails
  `StrKey.isValidContract`) and `XLM_SAC_MAINNET` (55 characters, also invalid). The Stellar
  docs and `@x402/stellar` give mainnet USDC as `CCW67…SJMI75` (56 characters, valid).
  Tollbooth takes USDC ids from `@x402/stellar` and flags the truncated id as an invalid asset.

## Other repos (README only)

| Repo | Used for |
|---|---|
| https://github.com/stellar-experimental/one-way-channel | channel lifecycle, `close`, `withdrawn` getter, commitments are cumulative |
| https://github.com/stellar/x402-stellar | the code behind stellar.org/x402-demo (paywall at `/x402-demo`, API at `/x402-demo/api` → `/protected/<network>`) |
| https://github.com/stellar/stellar-cli (`FULL_HELP_DOCS.md`) | `stellar plugin ls` / `stellar plugin search` exist. The rule that `stellar <name>` runs a `stellar-<name>` binary on PATH was **not** confirmed from these files. |

## Not read

- **https://skills.stellar.org/skills/agentic-payments/SKILL.md**: host blocked in the cloud
  build environment. Nothing in the tester is based on it. Read it when network access allows,
  and record any differences here.
- developers.stellar.org rendered pages: read from source instead (above).
