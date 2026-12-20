# recorded-x402-nirium-testnet-check

- Endpoint: `GET https://nirium-agent.fly.dev/api/v1/premium/market` (Nirium's testnet x402
  API, named in https://github.com/nirium-protocol/nirium/blob/main/packages/sdk/README.md:
  "`/api/v1/premium/market` ($0.05 USDC), paid on both networks").
- Recorded: 2026-12-20 with `tollbooth check <url> --network testnet --json-file …`. `check`
  never pays.
- Score 97: every check passes except `x402.bad-payment` (warn). Sent a payment header with no
  `accepted` field, the server refused it with 402 but its reason is a raw JavaScript error,
  "Cannot destructure property 'extra' of 'accepted' as it is undefined.". That is the bug in
  x402-foundation/x402#3171, fixed in `@x402/core` 2.23.0 (2026-08-18; the guard
  `if (!paymentPayload.accepted)` is absent from 2.22.0 and present from 2.23.0, read from the
  npm tarballs). Nirium's repository lockfile includes `@x402/express` 2.17.0 and
  `@x402/core` 2.17.0; which version is deployed is not visible from outside.
- The mainnet endpoint `https://nirium-agent-mainnet.fly.dev/api/v1/premium/market` gave the
  same result the same day (97, same warning). Not recorded separately.
