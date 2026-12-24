# Demo targets

Public Stellar x402 / MPP endpoints to point `tollbooth` at. The rule (from the task brief):
**only endpoints named in the official docs, with links.** Anything not stated word for word
in the docs is marked as such.

| # | Target | Protocol | Where the docs name it | Paid API URL | Last checked (testnet) |
|---|---|---|---|---|---|
| 1 | Stellar x402 demo: <https://stellar.org/x402-demo> | x402 v2, `exact` | [x402 docs, "Demo"](https://developers.stellar.org/docs/build/agentic-payments/x402): "Send an x402 payment on Stellar Testnet or Mainnet" | `https://stellar.org/x402-demo/api/protected/testnet` (derived from the [source](https://github.com/stellar/x402-stellar), see below) | 2026-12-19: `check` **100/100** ([report](../shared/fixtures/check-reports/recorded-x402-stellar-demo-check.json)). 2026-12-20: `pay` **100/100**, tx [`dfc3744b…c582`](https://stellar.expert/explorer/testnet/tx/dfc3744be4c70c3c363d5f7ac50c584cac3e6c1ce114dede6c266f56f9bac582) ([report](../shared/fixtures/check-reports/recorded-x402-stellar-demo-pay.json)). |
| 2 | Stellar MPP demo: <https://mpp.stellar.buzz> | MPP session (`channel`, factory variant) | [MPP docs, "Demo"](https://developers.stellar.org/docs/build/agentic-payments/mpp): "charges 0.01 USDC per request … on Stellar Testnet" | `POST https://mpp-server.stellar.buzz/chat` (found in the demo page's JS, not in the docs) | 2026-12-19: `check` **90/100**, 3 warns ([report](../shared/fixtures/check-reports/recorded-mpp-stellar-demo-check.json)). Not paid: factory channels aren't supported yet. |

What the live checks found on the MPP demo, worth knowing if you build against it:

- It answers with a **session** challenge whose request has `channelFactory`, `deposit`,
  `token`, `recipient` and `refundWaitingPeriod`. No published `@stellar/mpp` (0.7.1) defines
  this shape, and neither does the SDK's `main` branch.
- `methodDetails.network` is missing.
- The token is the testnet **XLM** asset contract
  (`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`), not USDC as the docs say.

### How the x402 path was derived

From [stellar/x402-stellar](https://github.com/stellar/x402-stellar)'s README: ingress routes
`/x402-demo/api(/|$)(.*)` → server `/$2`, and the server exposes `/protected/<network>`.
Confirmed live: the URL answers 402 with a valid `PAYMENT-REQUIRED` header.

## Commands

```sh
# Behind an HTTPS proxy, Node's fetch needs this to use it:
export NODE_USE_ENV_PROXY=1

pnpm tester check https://stellar.org/x402-demo/api/protected/testnet \
  --facilitator https://www.x402.org/facilitator
pnpm tester check https://mpp-server.stellar.buzz/chat --method POST \
  --header 'Content-Type: application/json' --data '{"message":"hi"}'
```

## Getting test USDC without the captcha

[Circle's faucet](https://faucet.circle.com/) needs a captcha, but the testnet DEX also sells
Circle's test USDC for test XLM. `tollbooth keygen --fund` now does this for you: a path payment
to itself (`pathPaymentStrictReceive`, send XLM, receive USDC:GBBD47IF…LFLA5, signed with
`@stellar/stellar-sdk`), 1 USDC by default, at most 20 XLM per USDC. The same trade by hand
(tx `fb56fac3…73b7`) paid for the x402 demo run above. DEX liquidity on testnet is not
guaranteed; if the order book can't fill it, keygen prints the faucet link instead.

## A real payment without the demos

The MPP demo uses factory channels, which `pay` doesn't support. To see a full live `pay` anyway, run the `@stellar/mpp` README's charge server
locally against **real testnet**, charging in XLM, which Friendbot provides:

```sh
# from the repo root
pnpm tester keygen --fund                     # payer; copy the printed export line
pnpm tester keygen --fund --usdc 0            # recipient; note its G... address
STELLAR_RECIPIENT=G... npx tsx packages/tester/scripts/live-mpp-charge-server.ts   # prints the URL
TOLLBOOTH_SECRET=S... pnpm tester pay http://127.0.0.1:8788/paid --network testnet --max 0.05
#   add --expiry-wait 330000 to include the expiry test (the server's challenges live 5 min)
```

This was run on 2026-12-19 and scored **96/100**: settlement tx
[`a3c017bb…d5f6`](https://stellar.expert/explorer/testnet/tx/a3c017bb1d7f2a03a30cb67cf88ad1b28f1cc3b8bb4b84c3ca8a62e3bd59d5f6)
verified on-chain, replay and expiry rejected, and the fee WARN fired on @stellar/mpp's
100-stroop bid ([report](../shared/fixtures/check-reports/recorded-mpp-charge-local-pay.json)).

### A live MPP session

Stellar's MPP demo uses factory channels, so `pay --session` can't use it. The same approach
works for sessions: open a channel on testnet from the one-way-channel wasm already installed
there, and run the `@stellar/mpp` README's channel server against it.

```sh
# from packages/tester; three throwaway testnet keys: funder (payer), recipient, commitment key
TOLLBOOTH_SECRET=S...funder COMMITMENT_PUBLIC=G... STELLAR_RECIPIENT=G... \
  npx tsx scripts/open-mpp-channel.ts --deposit 1           # prints the channel C...
MPP_CHANNEL=C... COMMITMENT_PUBLIC=G... STELLAR_RECIPIENT=G... FEE_PAYER_SECRET=S...recipient \
  npx tsx scripts/live-mpp-session-server.ts --no-state-check
TOLLBOOTH_SECRET=S...funder TOLLBOOTH_COMMITMENT_SECRET=S...commitment \
  npx tsx src/cli.ts pay http://127.0.0.1:8789/paid --session --vouchers 3 --max 0.05 --network testnet
```

Run on 2026-12-24: **96/100**, 3 vouchers, replay refused, close on-chain for 0.04 XLM
([report](../shared/fixtures/check-reports/recorded-mpp-session-local-pay.source.md)).
`--no-state-check` is needed because the package's server reads channel state with SDK 15,
which fails on current testnet; without it every voucher is refused.

## Offline targets

The misbehaving mock servers in this repo need no network:

```sh
cd packages/tester
npx tsx test/fixtures/serve.ts x402            # well-behaved
npx tsx test/fixtures/serve.ts x402 wrong-asset
npx tsx test/fixtures/serve.ts mpp min-fee
# then: pnpm tester check <printed url> --no-rpc
```

Fault names are listed in `packages/tester/test/fixtures/mock-x402-server.ts` and
`mock-mpp-server.ts`.

## Not included

- **Facilitators** (x402.org, OpenZeppelin Channels, Vellar, Rail402) are not paid endpoints.
  Use them with `--facilitator` for the `/supported` check.
- No third-party paid APIs: the docs name no public Stellar x402/MPP API besides the two demos.

## Third-party endpoints

Not named in Stellar's docs, so not demo targets by the rule above; listed with the page that
names them. The canary checks them (`check` only, never pays).

| Target | Named in | Last checked |
|---|---|---|
| `GET https://nirium-agent.fly.dev/api/v1/premium/market` (Nirium, testnet, 0.05 USDC) | [nirium SDK README](https://github.com/nirium-protocol/nirium/blob/main/packages/sdk/README.md) | 2026-12-20: `check` **97/100**, one warn: a malformed payment is refused with a raw JavaScript error ([report](../shared/fixtures/check-reports/recorded-x402-nirium-testnet-check.json)) |
| `GET https://nirium-agent-mainnet.fly.dev/api/v1/premium/market` (Nirium, mainnet, 0.05 USDC) | same | 2026-12-20: `check` **97/100**, same warn |
