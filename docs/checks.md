# Checks

Every check the tester can emit, by id. A report scores pass 1, warn 0.5, fail 0; skips
don't count, and any fail caps the score at 49. Sources for each rule are in
[sources.md](sources.md).

## `check` (no payment)

| Id | Protocol | Fails / warns when |
|---|---|---|
| `http.reachable` | both | The request errors or times out. |
| `challenge.status-402` | both | The unpaid response is not HTTP 402. |
| `protocol.detected` | both | Neither a `PAYMENT-REQUIRED` header (x402 v2) nor `WWW-Authenticate: Payment` (MPP) is present. An x402 v1 body-only challenge fails here. |
| `x402.header.decode` | x402 | `PAYMENT-REQUIRED` is not base64 JSON (decoded with `@x402/core`). |
| `x402.version` | x402 | `x402Version` is not 2. Stellar's `exact` scheme is v2 only. |
| `x402.schema` | x402 | The payload fails `@x402/core`'s `PaymentRequiredV2Schema`. |
| `x402.resource` | x402 | `resource.url` is missing (fail) or names another URL (warn). |
| `x402.accepts` | x402 | `accepts[]` has no `stellar:*` option. |
| `x402.scheme` | x402 | The scheme is not `exact`. |
| `x402.fees-sponsored` | x402 | `extra.areFeesSponsored` is not `true` (warn). |
| `mpp.header.parse` | MPP | `WWW-Authenticate: Payment` does not parse (mppx `Challenge`). |
| `mpp.method` | MPP | `method` is not `stellar`. |
| `mpp.expires` | MPP | `expires` is not a date or already past (fail); missing, under 10 s or over 1 h away (warn). |
| `mpp.intent` | MPP | The intent is not `charge` or `channel`. |
| `mpp.schema` | MPP | `request` fails `@stellar/mpp`'s charge/channel schema (fail). A factory-based channel request (`channelFactory`, `deposit`, …), which no published package defines, is a warn and its fields are checked one by one. |
| `mpp.fee-payer` | MPP charge | Reports whether the server sponsors fees. |
| `mpp.channel` | MPP channel | The channel (or channel factory) is not a contract address. |
| `mpp.channel.state` | MPP channel | The channel contract's `token()` / `to()` can't be read (skipped if the RPC is unreachable). |
| `network.id` | both | Not `stellar:testnet` or `stellar:pubnet` (fail); MPP without `methodDetails.network` warns and assumes testnet, the `@stellar/mpp` default. |
| `asset.strkey` | both | The asset is not a contract strkey (e.g. a classic `CODE:ISSUER`). |
| `asset.usdc` | both | The asset is the *other* network's USDC (fail) or not USDC at all (warn). |
| `asset.sep41` | both | `decimals()`, `symbol()`, `name()` can't be simulated on the contract (skipped offline or if the RPC is unreachable). |
| `payto.valid` | both | The recipient is not a valid G… / C… address (fail) or is a muxed M… address (warn). |
| `payto.trustline` | both | A G… recipient has no trustline for the asset: `balance()` on the asset contract fails with `Error(Contract, #13)`, so every payment would fail with `op_no_trust`. Skipped for contract recipients and when the asset wasn't read on-chain. |
| `price.sane` | both | The amount is not an integer in atomic units or is 0 (fail), or is over 1 token unit per request (warn). |
| `timeout.sane` | x402 | `maxTimeoutSeconds` is under 10 or over 600 (warn). |
| `facilitator.supported` | x402 | `--facilitator`'s `/supported` doesn't list this network and scheme (skipped without `--facilitator`). |

## `pay`

| Id | Fails / warns when |
|---|---|
| `pay.guard` | The challenge's network isn't `--network`, it's pubnet without `--allow-pubnet`, or the price is above `--max`. Nothing is signed. |
| `pay.sign` | The official client can't build the payment. |
| `facilitator.verify` | x402 with `--facilitator`: `/verify` rejects the payload. |
| `paid.status-200` | The paid request doesn't return 2xx. |
| `x402.payment-response` | `PAYMENT-RESPONSE` is missing, undecodable, `success: false`, or names another network. |
| `mpp.receipt` / `mpp.receipt.tx` | The `Payment-Receipt` is missing or invalid (fail), or its reference is not a tx hash (warn). |
| `onchain.tx-success` | The tx isn't found via Stellar RPC, or didn't succeed. |
| `onchain.transfer` | The tx isn't a `transfer` on the asset contract to `payTo` for exactly the required amount (and from the payer). |
| `onchain.fee` | The inclusion fee is ≤ 100 stroops (the network minimum, a known cause of settlement timeouts under load) or under the current p50 (warn). |
| `replay.rejected` | Resending the same payment is accepted again. |
| `expiry.rejected` | A payment sent after it expired is accepted. x402: signed with a 5 s expiry, sent after `--expiry-wait` (30 s). MPP: `@stellar/mpp` binds the tx to the challenge's `expires`, so the test waits until the challenge has expired (+6 s); skipped, with the flag to use, when that's longer than `--expiry-wait` (default 60 s). |

## `pay --session` (MPP channel)

| Id | Fails / warns when |
|---|---|
| `session.intent` | The challenge is not a `channel` intent. |
| `session.vouchers` | Any of the N vouchers is refused. |
| `session.cumulative` | The cumulative amount doesn't grow by the per-request amount. |
| `replay.rejected` | Resending the last voucher is accepted. |
| `session.close.receipt` | The close request returns no receipt or tx hash. |
| `session.close` | The close tx doesn't call `close` on the channel with the cumulative amount, or `withdrawn()` doesn't match afterwards. |
| `session.close.fee` | As `onchain.fee`, for the close tx. |
