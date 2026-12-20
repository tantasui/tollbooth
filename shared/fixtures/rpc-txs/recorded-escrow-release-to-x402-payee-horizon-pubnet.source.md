# recorded-escrow-release-to-x402-payee-horizon-pubnet

- Transaction: `0c533088ab6326a78b9f79c197b7636ca4662a0d72562968ddea37f370a8192b` ([stellar.expert](https://stellar.expert/explorer/public/tx/0c533088ab6326a78b9f79c197b7636ca4662a0d72562968ddea37f370a8192b))
- Network: stellar:pubnet, 2026-09-03
- Recorded: 2026-12-20 with `tollbooth-classify fetch-tx --network pubnet --horizon 0c533088ab6326a78b9f79c197b7636ca4662a0d72562968ddea37f370a8192b`
  (SDF Horizon; no `resultMetaXdr`, see recorded-x402-nirium-horizon-pubnet.source.md).
- Why it is here: **false-positive case.** A USDC transfer *to a known x402 payee* (Nirium's
  billing account) that is not an x402 payment: an escrow `release_milestone_funds` call.
  Nirium's EVIDENCE.md says so explicitly ("not x402 and is not counted"). Paying a known payee
  must not be enough for a label.
