# recorded-mpp-session-local-pay.json

- Source: a real MPP session (one-way payment channel) on stellar:testnet, recorded
  2026-12-24 ~01:40 UTC. Score 96/100: 22 pass, 2 warn (the token is XLM, not USDC; the close
  bids the 100-stroop minimum fee), 0 fail.
- Channel: `CASDQQNBGEESBETCFV2LR6K3DQ4LV4V5YNB7NALJGAECLIKCBIPGYFN2`, opened by
  `packages/tester/scripts/open-mpp-channel.ts`: an instance of the one-way-channel wasm
  `fa20901b…7bc4` already installed on testnet (the same build as
  `rpc-txs/recorded-mpp-session-open-testnet`), token = testnet XLM asset contract, deposit
  1 XLM, refund period 120 ledgers. Open tx
  052cf19d8d6291930fa23f6457c07eda34914027bef5947638267e3e3497cb23
  (https://stellar.expert/explorer/testnet/tx/052cf19d8d6291930fa23f6457c07eda34914027bef5947638267e3e3497cb23).
- Server: `packages/tester/scripts/live-mpp-session-server.ts` (the @stellar/mpp 0.7.1 README
  channel server, with `recipient` and `currency` pinned and the recipient's key as close fee
  payer) on 127.0.0.1, run with **`--no-state-check`** (`checkOnChainState: false`). Without it
  the package's server refused every voucher: it reads channel state with stellar-sdk 15,
  which fails on current testnet ledger data ("XDR Read Error: unknown StellarValueType member
  for value 3"). That first attempt (0/3 vouchers) is not kept here; it is described in the
  README's known limits.
- Keys: funder (payer), recipient and commitment key are throwaway testnet keys
  (`tollbooth keygen --fund` and a random ed25519 key); no secret is stored anywhere in the repo.
- Command (from the repo source, not the npm package):
  `TOLLBOOTH_SECRET=… TOLLBOOTH_COMMITMENT_SECRET=… npx tsx packages/tester/src/cli.ts pay http://127.0.0.1:8789/paid --session --vouchers 3 --max 0.05 --network testnet --json-file …`
- Result: 3/3 vouchers accepted (cumulative 0.03 XLM), the replayed voucher refused, then the
  close credential: @stellar/mpp's client signs the previous cumulative plus the close
  request's own price, so the channel closed for 0.04 XLM (`withdrawn()` = 400000). Close tx
  d73b3c98899df6901b33ec1b93966b296ff0ff8e66e3589627f24be3c19ddb64
  (https://stellar.expert/explorer/testnet/tx/d73b3c98899df6901b33ec1b93966b296ff0ff8e66e3589627f24be3c19ddb64).
- Cross-check: `tollbooth-classify classify-tx --network testnet` labels the open tx
  `mpp-session-open` (payer = funder, 10000000 into the channel) and the close tx
  `mpp-session-close` (400000 to the recipient), both medium confidence.
- Output written by the tester, not edited.
