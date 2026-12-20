# Explorer methodology

Neither x402 nor MPP writes a protocol marker on chain. A settled x402 payment is a
token `transfer`, like millions of others. So the explorer **guesses**, from the shape of
each transaction, and shows its reasons next to every label. This page says what it looks
at, what it misses, and what it gets wrong.

## What a transaction has to look like

The classifier (`crates/classifier`) reads each transaction from Stellar RPC and decodes
the envelope, the result and the meta with the `stellar-xdr` crate. For a payment it needs:

- **payer**: the `from` argument of `transfer(from, to, amount)`, cross-checked with a
  Soroban authorization entry signed by that address;
- **payee**: the `to` argument;
- **submitter**: whoever paid the fee: the fee-bump fee source if there is one, else the
  transaction source. The inner source is named in the reasons too;
- **asset and amount**: from the SAC `transfer` event (its 4th topic is the asset, e.g.
  `USDC:GA5Z…`), or the token contract address for tokens that do not emit it.

## The fingerprints

**x402** (the `exact` scheme on Stellar): the client signs an auth entry for
`transfer`; the facilitator builds the transaction, submits it and pays the fee. So we look
for a transaction with **one operation**, an InvokeHostFunction call to `transfer`, where
the payer authorized it with an address auth entry and **someone else paid the fee**
("sponsored transfer"). Then:

- submitter is a **facilitator** in `shared/facilitators.json` → **high**;
- submitter is a **relayer or channel account** in the registry (shared infrastructure that
  also carries non-x402 traffic) → **medium**;
- submitter unknown, but the payee is a **known x402 payTo** from the registry → **medium**.

**MPP charge**: in the sponsored flow the server builds and broadcasts the
client-signed transfer itself. So: a sponsored transfer whose **submitter is the payee** →
**medium**, **high** if the payee is a known MPP service in the registry.

**MPP session** (one-way payment channel, `stellar-experimental/one-way-channel`):

- **open**: the transaction creates a contract instance whose **wasm hash** is a known
  channel build. Payer is whoever funded the deposit; payee is the new channel contract.
- **close**: `close()` on a contract whose wasm hash is a known channel build. Payer is
  the channel; payee is whoever authorized `close()` and received the payout. The refund
  to the funder in the same transaction is not counted.

Known channel builds (`crates/classifier/src/fingerprint.rs`):

- `605c9ea1…7bcf`: returned by `wasm_hash()` on the channel factory that the MPP demo
  (mpp.stellar.buzz) names in its 402 challenge → labels are **high**.
- `fa20901b…7bc4`: a testnet build whose contract spec has every function of the channel
  source. We matched the interface, not a release, so labels are **medium**.

No mainnet channel build is known yet. Mainnet sessions show up only if their wasm hash
matches one of these.

**Everything else is ignored.** Sponsored transfers that match no rule are counted (see
"Candidates") but not labelled.

## Where it is wrong

False positives (we label something that is not x402 / MPP):

- **Fee sponsorship in general.** Smart wallets (passkey wallets, account abstraction),
  wallet relayers (e.g. Launchtube-style services), payroll and airdrop tools all
  produce "payer signs, someone else pays the fee" transfers. Only the registry or a
  known payee turns one into an x402 label, so a wrong registry entry means wrong labels.
- **Shared relayers.** OpenZeppelin Channels / Relayer submits x402 settlements and other
  Soroban calls. Hence relayer and channel-account entries give medium, never high.
- **"Payee submits" is not unique to MPP.** A merchant pulling a pre-authorized payment, a
  subscription service or a smart wallet's own relayer all look the same. In our testnet
  sample most of these transfers come from contract wallets; we cannot tell whether they
  are MPP. Hence medium.
- **Known payees receive other money.** A payment to an x402 demo's payTo is probably an
  x402 payment, but anyone can send USDC to that address. A payee match alone is not enough:
  the transfer must also be sponsored. Nirium's escrow release to its own billing account
  (a `release_milestone_funds` call) is a recorded fixture that stays unlabelled.
- **Interface-matched channel builds.** Any contract compiled from the same source, or
  one with the same function names, matches.

False negatives (real payments we miss):

- **Unsponsored MPP charge** (pull mode without fee sponsorship, and push mode): the
  client submits its own transfer. On chain it is a plain transfer. We cannot see it.
- **x402 through a facilitator we don't know** and to a payee we don't know: counted as a
  sponsored transfer, not labelled. Mainnet example: all 43 of Nirium's published x402
  payments were fee-bumped by `GA5SXMFJ…IF3M`, which integrators (not OpenZeppelin) name as
  OpenZeppelin's hosted facilitator's sponsor
  ([OZ #47](https://github.com/OpenZeppelin/relayer-plugin-x402-facilitator/issues/47)). Its
  `/supported` needs an API key, so it is not registered. Without Nirium's payee entry these
  43 would be counted, not labelled; with it they are x402 medium. A test covers both.
- **Multi-operation transactions**, batched settlements, or payments through router
  contracts: we only look at single-operation `transfer` calls.
- **MPP session vouchers** are off chain by design; only the open and close (and
  `settle`, which we do not label yet) touch the chain. Session volume is the payout at
  close, not the number of requests.
- **History.** Stellar RPC keeps about 7 days (120 960 ledgers by default). Older payments
  need SDF's Hubble dataset (BigQuery), which is not wired in. Mainnet has 200+
  transactions per ledger, so the full scan covers only short windows; the events mode
  covers the whole RPC window but only for payees we already know. Single older
  transactions can be read from Horizon (`classify-tx --horizon`), but SDF's Horizon
  serves no result meta, so there are no events to confirm the transfer: the label rests
  on the invocation and its auth entries, and the reasons say so.

## Candidates

`tollbooth-classify candidates` lists the accounts that paid fees for the most sponsored
single transfers, with how many payers and payees each served. That is a list for a
**human** to research. An account goes into `shared/facilitators.json` only with a public
URL where its operator publishes the address (a `/supported` response, docs, a repo).
`verified: true` only after someone saw it there.

## Reproduce

```sh
cargo run --release -p tollbooth-classifier -- ingest --network testnet --mode events
cargo run --release -p tollbooth-classifier -- ingest --network pubnet --mode horizon  # whole history of registered payees
cargo run --release -p tollbooth-classifier -- serve      # http://127.0.0.1:8790/stats
TOLLBOOTH_EXPLORER_API=http://127.0.0.1:8790 pnpm --filter @tollbooth/web dev
```
