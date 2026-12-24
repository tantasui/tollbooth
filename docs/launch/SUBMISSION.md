# DoraHacks BUIDL: Tollbooth

Paste each section into the matching field. Numbers are as of 23 Dec 2026 (explorer snapshot
23:21 UTC); re-check `/explorer` on submission day and update the mainnet line if it grew.

## Name

Tollbooth

## Tagline (short)

Will an agent get through your paywall? Test x402 and MPP payments on Stellar end to end, and
find them on mainnet.

## Links

- Live site: https://tollbooth.brimble.app
- Repository: https://github.com/tantasui/tollbooth
- npm: https://www.npmjs.com/package/tollbooth-stellar
- Ten-minute reviewer path: https://github.com/tantasui/tollbooth/blob/main/docs/FOR-REVIEWERS.md
- Demo video: (add after recording)

## Description

### The problem

Agents can now pay for APIs on Stellar with x402 and MPP. But a paid endpoint has many ways to
fail an agent that a browser never shows: the wrong USDC contract for the network, a payee
with no trustline, a facilitator that answers 402 but no longer settles, a malformed payment
that crashes the server instead of being refused. Nobody could tell from outside whether an
endpoint actually works, or how much agent-payment traffic Stellar mainnet really carries.

### What Tollbooth does

**Tester** (CLI on npm, GitHub Action, and the web page at `/check`). Point it at a paid
endpoint and it walks the payment the way an agent does:

- `check` (never pays): decodes the 402 challenge with the official packages, then checks
  protocol, network, the USDC contract on chain, the payee's trustline, price, timeout, fee
  sponsorship and the facilitator. It also sends a deliberately malformed payment, which must
  be refused cleanly.
- `pay` (testnet, capped): signs with `@x402/stellar` or `@stellar/mpp`, then confirms the
  paid response, the transfer on chain, and that a replayed or expired payment is refused.
- `keygen --fund`: a testnet key with test USDC bought on the testnet DEX, no captcha faucet,
  so you go from nothing to a real payment in two commands.
- The result is a scored report (terminal, JSON, Markdown). `--ci` and the GitHub Action fail
  a build on any failed check.
- A canary runs every 6 hours against public endpoints and opens an issue when one goes down.

**Explorer** (Rust, at `/explorer`). Reads Stellar ledgers (RPC and Horizon) and labels x402
and MPP payments by fingerprint, each with its reasons and a confidence level. Re-indexed every
6 hours by a scheduled workflow. Also available as a JSON API and an MCP server.

### Try it in two minutes

```sh
npx tollbooth-stellar check https://stellar.org/x402-demo/api/protected/testnet
```

Expected: 100/100. Or open https://tollbooth.brimble.app and press an example.

### Proof on chain

- A real x402 payment by `tollbooth pay` to Stellar's x402 demo, 100/100 (testnet):
  `dfc3744be4c70c3c363d5f7ac50c584cac3e6c1ce114dede6c266f56f9bac582`
- The same from the live web page, 100/100 (testnet):
  `ac3543b993e6cc1be7fd20765dda27e6499051027e80b340d5ee08274c3a4416`
- A real MPP charge payment (testnet):
  `a3c017bb1d7f2a03a30cb67cf88ad1b28f1cc3b8bb4b84c3ca8a62e3bd59d5f6`
- The canary's payment path (testnet):
  `86cb3d0b8b92d1dafce7347f145a8407e4eaf3a0a554e692f94b50e0098fdca8`
- The latest mainnet x402 payment the explorer found (not ours; 23 Dec 2026):
  `cd52a311230ac16dad6655f49d99835dc3a9ed23145356ed4264deaab7f02447`

### What we found by pointing it at the real networks

- **Agent payments on Stellar mainnet are real but sparse:** 87 x402 payments from March to
  December 2026, from 20 payers, 1.87 USDC in total, to two paid APIs (Stellar's x402 demo and
  Nirium). That's a floor: payees nobody has published aren't labelled.
- **The classifier matches published ground truth:** Nirium lists 43 mainnet x402 payments;
  the explorer labels the same 43 and leaves out the one escrow release on that account.
- **One sponsor carries all of it:** all 87 mainnet payments were fee-bumped by a single
  account that no public page names.
- **A fixed x402 bug is still live in production:** a third-party API answers a malformed
  payment with a raw JavaScript error, the bug fixed upstream in `@x402/core` 2.23.0.
- **The npm `@stellar/mpp` ships invalid mainnet token ids** (0.7.1, fixed upstream but
  unreleased). `check` flags it.

### Honest about what isn't done

MPP payment sessions are tested against mocks only; a live session needs a deployed channel
contract. Explorer coverage beyond the registered payees is limited by RPC's ~7-day window.
The README's "What's done / mocked" table lists every feature with dates and tx hashes.

### Who it's for

Builders of paid APIs on Stellar who want to know their endpoint works for an agent before
shipping it; agent builders deciding whether to pay an endpoint; ecosystem teams tracking how
much agent-payment traffic mainnet carries.

### How it's built

TypeScript CLI (Node 22) using the official `@x402/stellar`, `@stellar/mpp` and
`@stellar/stellar-sdk` for all signing; Rust classifier (stellar-xdr, SQLite); Next.js web app.
A shared JSON Schema contract between all three, with CI checking that the Rust and TypeScript
types match it. Every test runs offline against recorded or synthetic fixtures. MIT licence;
all code written during the hackathon.

## Tags

Stellar, x402, MPP, AI agents, payments, developer tools
