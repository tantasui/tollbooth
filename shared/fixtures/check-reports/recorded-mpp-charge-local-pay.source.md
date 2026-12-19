# recorded-mpp-charge-local-pay.json

- Source: a real MPP charge payment on stellar:testnet, recorded 2026-12-19 12:47–12:52 UTC.
- Server: `packages/tester/scripts/live-mpp-charge-server.ts` (the @stellar/mpp 0.7.1 README
  charge server, currency = testnet XLM asset contract) on 127.0.0.1, with a Friendbot-funded
  recipient. Payer: a throwaway Friendbot-funded testnet key from `tollbooth keygen --fund`
  (secret not stored anywhere in the repo).
- Command: `TOLLBOOTH_SECRET=… pnpm tester pay http://127.0.0.1:8788/paid --network testnet --max 0.05 --expiry-wait 330000 --json-file …`
- Settlement tx: a3c017bb1d7f2a03a30cb67cf88ad1b28f1cc3b8bb4b84c3ca8a62e3bd59d5f6
  (https://stellar.expert/explorer/testnet/tx/a3c017bb1d7f2a03a30cb67cf88ad1b28f1cc3b8bb4b84c3ca8a62e3bd59d5f6).
- Output written by the tester, not edited.
