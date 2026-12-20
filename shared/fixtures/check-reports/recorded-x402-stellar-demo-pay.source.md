# recorded-x402-stellar-demo-pay.json

- Source: a real x402 payment to Stellar's x402 demo on stellar:testnet, recorded
  2026-12-20 13:33 UTC.
- Endpoint: `https://stellar.org/x402-demo/api/protected/testnet` (0.01 USDC, `exact`).
- Payer: a throwaway testnet key from `tollbooth keygen --fund` (secret not stored anywhere in
  the repo). Its 1 test USDC was bought with test XLM on the testnet DEX (path payment,
  tx fb56fac34954b50b7864704c09c56a4094727041282f2e4ee1e0d979fa1773b7), not from Circle's faucet.
- Command, with the **published** npm package:
  `TOLLBOOTH_SECRET=… npx tollbooth-stellar@0.1.0 pay https://stellar.org/x402-demo/api/protected/testnet --network testnet --max 0.05 --facilitator https://www.x402.org/facilitator --json-file …`
- Result: 100/100. `/verify` was called on x402.org; the demo server settled on its own
  (fee bump by GA6THKUY…VH7TL). Settlement tx:
  dfc3744be4c70c3c363d5f7ac50c584cac3e6c1ce114dede6c266f56f9bac582
  (https://stellar.expert/explorer/testnet/tx/dfc3744be4c70c3c363d5f7ac50c584cac3e6c1ce114dede6c266f56f9bac582).
  Payer USDC went from 1.00 to 0.99: the replay and expiry attempts were rejected and cost
  nothing.
- Output written by the tester, not edited.
