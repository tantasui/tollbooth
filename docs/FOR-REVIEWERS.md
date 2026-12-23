# Tollbooth in 10 minutes

Six things you can check yourself, without cloning and without trusting us. Each one says
what you should see.

## 1. Check a live paid endpoint (1 minute, never pays)

```sh
npx tollbooth-stellar check https://stellar.org/x402-demo/api/protected/testnet
```

You should see **100/100**: the 402 challenge decoded with the official `@x402/core`, the USDC
contract read on-chain, the payee's trustline, the price and the timeout. The same check runs
in the browser at [tollbooth.brimble.app/check](https://tollbooth.brimble.app/check), which
runs the latest code (it also sends a malformed payment, see 2).

## 2. A check that finds a real problem (1 minute)

Open [this check of Nirium's testnet x402 API](https://tollbooth.brimble.app/check?url=https%3A%2F%2Fnirium-agent.fly.dev%2Fapi%2Fv1%2Fpremium%2Fmarket)
(or run `tollbooth check` from this repository; the malformed-payment check ships in npm 0.2.0).

**97/100** on 2026-12-20, with one warning: a malformed payment is refused, but with a raw
JavaScript error. That is an upstream bug fixed in `@x402/core` 2.23.0 and still live on this
third-party API. Details: [the recorded report](../shared/fixtures/check-reports/recorded-x402-nirium-testnet-check.source.md).

## 3. A real payment, verified on-chain (2 minutes)

Open [tx `dfc3744b…c582`](https://stellar.expert/explorer/testnet/tx/dfc3744be4c70c3c363d5f7ac50c584cac3e6c1ce114dede6c266f56f9bac582):
0.01 USDC paid by `tollbooth pay` to Stellar's x402 demo, signed with `@x402/stellar`. The
[report](../shared/fixtures/check-reports/recorded-x402-stellar-demo-pay.json) shows the
settlement matched the `PAYMENT-RESPONSE`, and that the replay and the expired payment were
refused. To make your own, `npx tollbooth-stellar keygen --fund` gives a testnet key with test
USDC (no captcha), then `pay <url> --max 0.05`.

## 4. Mainnet payments, found by fingerprint (2 minutes)

[tollbooth.brimble.app/explorer](https://tollbooth.brimble.app/explorer) shows **85 x402
payments on mainnet** (March to December 2026, 19 payers, as of 22 Dec; re-indexed every 6
hours, so you may see more). Click any row's "Why we think this
is x402" for the reasons, then open the transaction on stellar.expert and compare. Ground
truth: Nirium publishes its own list of 43 mainnet x402 payments
([EVIDENCE.md](https://github.com/nirium-protocol/nirium/blob/main/EVIDENCE.md)); the explorer
labels the same 43 and leaves out the escrow release on that account.

## 5. What it gets wrong (2 minutes)

[docs/explorer-methodology.md](explorer-methodology.md), "Where it is wrong": every false
positive and false negative we know of, each with a recorded test case. The README's
[Known limits](../README.md#known-limits) says what is mocked, and the
[What's done / mocked](../README.md#whats-done--mocked) table says which features ran live,
with dates and transaction hashes.

## 6. Everything runs offline in CI (1 minute)

[CI](https://github.com/tantasui/tollbooth/actions/workflows/ci.yml) runs every test against
recorded or synthetic data in [`shared/fixtures`](../shared/fixtures/README.md); each recorded
file has a `.source.md` saying where and when it was recorded. The
[canary](https://github.com/tantasui/tollbooth/actions/workflows/canary.yml) checks the live
endpoints every 6 hours and opens an issue when one is down.

Every source we relied on (specs, package code, docs, upstream issues) is in
[docs/sources.md](sources.md).
