# Demo targets

Public Stellar x402 / MPP endpoints to point `tollbooth` at. The rule (from the task brief):
**only endpoints named in the official docs, with links.** Nothing here was invented, and
anything not stated word for word in the docs is marked as inferred.

Status as of 19 Dec 2026: **none of these has been reached from the build environment yet**
(its network blocks `stellar.org` and `mpp.stellar.buzz`). They are documented targets, not
verified ones. Update the "Last checked" column when you run them.

| # | Target | Protocol | Where the docs name it | Paid API URL | Last checked |
|---|---|---|---|---|---|
| 1 | Stellar x402 demo — <https://stellar.org/x402-demo> | x402 v2, `exact`, testnet and mainnet | [x402 docs, "Demo"](https://developers.stellar.org/docs/build/agentic-payments/x402) ([source](https://github.com/stellar/stellar-docs/blob/main/docs/build/agentic-payments/x402/index.mdx)): "Send an x402 payment on Stellar Testnet or Mainnet" | **Inferred:** `https://stellar.org/x402-demo/api/protected/testnet` | not yet |
| 2 | Stellar MPP demo — <https://mpp.stellar.buzz> | MPP `charge`, testnet | [MPP docs, "Demo"](https://developers.stellar.org/docs/build/agentic-payments/mpp) ([source](https://github.com/stellar/stellar-docs/blob/main/docs/build/agentic-payments/mpp/index.mdx)): "charges 0.01 USDC per request … on Stellar Testnet" | **Not documented.** Open the site, find the request that returns 402, paste that URL. | not yet |

### How the inferred x402 path was derived

From the demo's source, [stellar/x402-stellar](https://github.com/stellar/x402-stellar)
README: ingress routes `/x402-demo/api(/|$)(.*)` → server `/$2`, and the server exposes
`/protected/<network>` for each configured network. Putting the two together gives the URL
above. It is not stated anywhere as a public URL; check it before relying on it.

## Commands

```sh
# Read-only checks (never pay):
pnpm tester check https://stellar.org/x402-demo/api/protected/testnet \
  --facilitator https://www.x402.org/facilitator
pnpm tester check <mpp.stellar.buzz paid URL>

# One real testnet payment (needs a funded testnet key, see README):
pnpm tester keygen --fund            # prints TOLLBOOTH_SECRET; add testnet USDC from the faucet it links
TOLLBOOTH_SECRET=S... pnpm tester pay <url> --network testnet --max 0.05
```

## Self-hosted targets

Both demos are open source and run locally, which is the reliable option for a judge
without network access to the hosted copies:

- x402: [stellar/x402-stellar](https://github.com/stellar/x402-stellar) (`examples/simple-paywall/`).
- MPP: [stellar/stellar-mpp-sdk `demo/`](https://github.com/stellar/stellar-mpp-sdk/tree/main/demo)
  (`pnpm demo:charge-server`).

And fully offline, the misbehaving mock servers in this repo:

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
- No third-party paid APIs: the docs don't name any public Stellar x402/MPP API besides the
  two demos.
