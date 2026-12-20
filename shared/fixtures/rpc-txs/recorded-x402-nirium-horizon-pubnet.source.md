# recorded-x402-nirium-horizon-pubnet

- Transaction: `ed5a41cf0b504a674ac621845767994d333aa253b9f9f3f7c5133df389e6d5d4` ([stellar.expert](https://stellar.expert/explorer/public/tx/ed5a41cf0b504a674ac621845767994d333aa253b9f9f3f7c5133df389e6d5d4))
- Network: stellar:pubnet, ledger 65548624, 2026-11-18
- Recorded: 2026-12-20 with `tollbooth-classify fetch-tx --network pubnet --horizon ed5a41cf0b504a674ac621845767994d333aa253b9f9f3f7c5133df389e6d5d4`
  (SDF Horizon https://horizon.stellar.org, `GET /transactions/<hash>`, reshaped to the
  `getTransactions` item form). Older than Stellar RPC's ~7-day retention, hence Horizon.
  **No `resultMetaXdr`**: SDF's Horizon doesn't serve it, so the fixture has no contract events.
- Why it is here: **mainnet ground truth.** Nirium lists it in its
  [EVIDENCE.md](https://github.com/nirium-protocol/nirium/blob/main/EVIDENCE.md) (section 1,
  "tx 1", 18 Nov 2026) as an x402 purchase (0.05 USDC, `/api/v1/premium/market`) by an AgentLedger
  agent wallet (GA7KZG5E…AWKR) to Nirium's billing account GCLBBPON…KBHP. Fee bump paid by
  GA5SXMFJ…IF3M, which integrators (not OpenZeppelin) identify as the fee sponsor of
  OpenZeppelin's hosted x402 facilitator
  ([OZ relayer-plugin-x402-facilitator#47](https://github.com/OpenZeppelin/relayer-plugin-x402-facilitator/issues/47));
  not in our registry for that reason.
