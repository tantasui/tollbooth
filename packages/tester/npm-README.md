# tollbooth-stellar

Test an [x402](https://www.x402.org/) or MPP paid endpoint on Stellar end to end: the 402
challenge, the payment payload, settlement, the paid response and the on-chain transfer. You
get a scored report (terminal, JSON or Markdown) and a CI-friendly exit code.

```sh
npx tollbooth-stellar check https://your-api.example/paid    # inspect the 402; never pays
```

Part of [Tollbooth](https://github.com/tantasui/tollbooth), built for Stellar Hacks: Full Orbit.

## Commands

```
tollbooth check <url> [options]            Inspect the 402 challenge. Never pays.
tollbooth pay <url> --max <amount>         Pay once on testnet and verify everything on-chain.
tollbooth pay <url> --session --max <amount> [--vouchers N]
                                           MPP session: N vouchers, then close and verify.
tollbooth keygen [--fund] [--usdc N]       New testnet key; --fund: Friendbot XLM, USDC trustline,
                                           and N test USDC bought with test XLM (default 1).
tollbooth validate <report.json>           Validate a CheckReport file.
tollbooth canary <canary.json> [--skip-pay]
                                           Check a list of endpoints (and, with TOLLBOOTH_SECRET,
                                           pay the `pay` ones on testnet); exit 1 if any is down.
```

The binary is installed as `tollbooth-stellar`, `tollbooth` and `stellar-tollbooth` (the last
makes `stellar tollbooth …` work as a Stellar CLI plugin). Run `tollbooth --help` for every
option.

## Paying

`pay` signs with the official packages (`@x402/stellar`, `@stellar/mpp`) using the key in
`TOLLBOOTH_SECRET`. It pays on testnet only unless you pass `--allow-pubnet`, and never more than
`--max`. Make a throwaway testnet key with `tollbooth keygen --fund`; never use a funded
mainnet key for testing.

## In CI

```sh
npx tollbooth-stellar check "$STAGING_URL" --ci --md-file "$GITHUB_STEP_SUMMARY"
```

`--ci` exits 1 when a check fails (`--fail-on-warn` also on warnings). A GitHub Action wrapper
lives in the repository (`uses: tantasui/tollbooth@main`). To monitor endpoints on a schedule,
see the canary in the repository's README.

## Status

See the repository README's "What's done / mocked" table for what was verified live and what
is only tested against mocks.

Requires Node 22 or later.
