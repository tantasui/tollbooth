# recorded-mpp-stellar-demo-check.json

- Source: https://mpp-server.stellar.buzz/chat, the API behind https://mpp.stellar.buzz
  (Stellar's MPP demo, named in https://developers.stellar.org/docs/build/agentic-payments/mpp).
  The API host was read from the demo page's JS bundle (`mppServerUrl`); it is not in the docs.
- Network: stellar:testnet (assumed; the challenge has no network id). Recorded 2026-12-19 12:38 UTC.
- Command: `pnpm tester check https://mpp-server.stellar.buzz/chat --method POST --header 'Content-Type: application/json' --data '{"message":"hi"}' --json-file …`
- No payment was made. Output written by the tester, not edited.
