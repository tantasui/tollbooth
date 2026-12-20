//! Fingerprints: decide whether a decoded transaction is an x402 or MPP
//! payment, and say why. Every label carries reasons; anything that matches
//! no rule is ignored. The heuristics and their false-positive risks are
//! written up in `docs/explorer-methodology.md`.

use std::collections::HashMap;

use crate::contract::{
    ClassifiedPayment, Confidence, FacilitatorEntry, FacilitatorRole, Network, PaymentKind,
};
use crate::decode::{TransferEvent, TxFacts};
use crate::registry::Registry;

/// A wasm hash known to be the `@stellar/mpp` one-way payment-channel
/// contract, with where we got it. Code is identified by its hash, so a hash
/// applies on every network.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChannelWasm {
    pub hash: String,
    /// High when the hash came from the channel software itself; medium when
    /// we matched a deployed contract's interface to the source.
    pub confidence: Confidence,
    pub source: String,
}

/// Channel contract wasm hashes we have looked up (never guessed). Source:
/// https://github.com/stellar-experimental/one-way-channel (contracts/channel
/// and contracts/channel-factory). See docs/sources.md for how each was read.
pub fn builtin_channel_wasm() -> Vec<ChannelWasm> {
    vec![
        ChannelWasm {
            hash: "605c9ea164a36fe771fdbdf38cd99f20ca8c25cbaa6de8ac43bcff72f7397bcf".into(),
            confidence: Confidence::High,
            source: "returned by wasm_hash() of the channel factory CDT3EF73C25AIENBQMIH2PCMQWEXT4YE73ED5SJIARWF4QROL7N6NJ44 (testnet), which the MPP demo https://mpp.stellar.buzz names in its 402 challenge; read 2026-12-20".into(),
        },
        ChannelWasm {
            hash: "fa20901bbf72ffb32f8ffbf366b0b713191708ba93fac2e3127c18e6f7277bc4".into(),
            confidence: Confidence::Medium,
            source: "testnet contract code whose contract spec has every function of one-way-channel contracts/channel (constructor, top_up, settle, close, close_start, refund, prepare_commitment, getters) and which emits its open/close events; not tied to a release, so medium".into(),
        },
    ]
}

/// Looks up the wasm hash of a contract instance (Stellar RPC
/// `getLedgerEntries` in production, a map in tests).
pub trait WasmLookup {
    fn wasm_hash(&self, network: Network, contract: &str) -> Option<String>;
}

/// A lookup that knows nothing; classification then relies on the meta alone.
pub struct NoLookup;

impl WasmLookup for NoLookup {
    fn wasm_hash(&self, _: Network, _: &str) -> Option<String> {
        None
    }
}

impl WasmLookup for HashMap<String, String> {
    fn wasm_hash(&self, _: Network, contract: &str) -> Option<String> {
        self.get(contract).cloned()
    }
}

/// Everything the fingerprints know besides the transaction itself.
pub struct Knowledge {
    pub registry: Registry,
    pub channel_wasm: Vec<ChannelWasm>,
}

impl Knowledge {
    fn channel(&self, hash: &str) -> Option<&ChannelWasm> {
        self.channel_wasm.iter().find(|c| c.hash == hash)
    }
}

/// A sponsored single `transfer` call: payer signed an auth entry, someone
/// else submitted and paid the fee. Recorded for every match, labelled or
/// not, so `candidates` can propose submitter accounts for human review.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SponsoredTransfer {
    pub tx_hash: String,
    pub ledger: u32,
    pub closed_at: String,
    pub network: Network,
    pub source: String,
    pub fee_source: Option<String>,
    pub payer: String,
    pub payee: String,
    pub asset: String,
    pub amount: String,
    /// True when the payer is the inner transaction source and only the fee
    /// was paid by someone else (fee bump). Wallet fee sponsorship looks like
    /// this; the x402 `exact` flow does not (the payer signs an auth entry).
    /// Counted for candidates, never labelled.
    pub fee_bump_only: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Outcome {
    pub payment: Option<ClassifiedPayment>,
    pub sponsored: Option<SponsoredTransfer>,
}

impl Outcome {
    fn none() -> Self {
        Outcome {
            payment: None,
            sponsored: None,
        }
    }
}

fn asset_of(contract: &str, ev: Option<&TransferEvent>) -> String {
    match ev.and_then(|e| e.sep11_asset.clone()) {
        // SAC events carry the SEP-11 asset; schema wants `native` or CODE:ISSUER.
        Some(a) if a == "native" || a.contains(':') => a,
        _ => contract.to_owned(),
    }
}

fn role_name(r: FacilitatorRole) -> &'static str {
    match r {
        FacilitatorRole::Facilitator => "facilitator",
        FacilitatorRole::Relayer => "relayer",
        FacilitatorRole::ChannelAccount => "channel account",
        FacilitatorRole::X402Payee => "x402 payee",
        FacilitatorRole::MppService => "MPP service",
    }
}

fn describe(e: &FacilitatorEntry) -> String {
    format!("{} ({}, source: {})", e.name, role_name(e.role), e.source)
}

/// Classify one decoded transaction.
pub fn classify(f: &TxFacts, k: &Knowledge, lookup: &dyn WasmLookup) -> Outcome {
    if !f.successful {
        return Outcome::none();
    }
    if let Some(p) = session_open(f, k) {
        return Outcome {
            payment: Some(p),
            sponsored: None,
        };
    }
    if let Some(p) = session_close(f, k, lookup) {
        return Outcome {
            payment: Some(p),
            sponsored: None,
        };
    }
    charge(f, k)
}

/// Who paid whom, what and how much.
struct Flow {
    payer: String,
    payee: String,
    asset: String,
    amount: String,
}

fn base(
    f: &TxFacts,
    kind: PaymentKind,
    confidence: Confidence,
    flow: Flow,
    reasons: Vec<String>,
) -> ClassifiedPayment {
    let Flow {
        payer,
        payee,
        asset,
        amount,
    } = flow;
    ClassifiedPayment {
        tx_hash: f.tx_hash.clone(),
        ledger: f.ledger,
        closed_at: f.closed_at.clone(),
        network: f.network,
        kind,
        confidence,
        payer,
        payee,
        submitter: f.submitter().to_owned(),
        asset,
        amount,
        facilitator: None,
        reasons,
    }
}

/// mpp-session-open: the transaction created a contract instance whose wasm
/// hash is a known channel contract.
fn session_open(f: &TxFacts, k: &Knowledge) -> Option<ClassifiedPayment> {
    let (created, cw) = f
        .created_contracts
        .iter()
        .find_map(|c| k.channel(&c.wasm_hash).map(|w| (c, w)))?;
    let src = &cw.source;
    let deposit = f.transfers.iter().find(|t| t.to == created.contract);
    let mut reasons = vec![format!(
        "Created contract {} with wasm hash {} = the MPP one-way channel contract ({src}).",
        created.contract, created.wasm_hash
    )];
    let open_call = f.invokes.iter().find(|i| i.function == "open");
    if let Some(o) = open_call {
        reasons.push(format!("Called open() on factory {}.", o.contract));
        if let Some(Some(to)) = o.address_args.get(4) {
            reasons.push(format!("Channel recipient (open arg `to`): {to}."));
        }
    }
    let (payer, asset, amount) = match deposit {
        Some(d) => {
            reasons.push(format!(
                "Deposit: transfer of {} from {} into the channel (token {}).",
                d.amount, d.from, d.contract
            ));
            (
                d.from.clone(),
                asset_of(&d.contract, Some(d)),
                d.amount.clone(),
            )
        }
        None => {
            reasons.push("No deposit transfer event found in the meta.".into());
            let from = open_call
                .and_then(|o| o.address_args.get(2).cloned().flatten())
                .unwrap_or_else(|| f.source.clone());
            let token = open_call
                .and_then(|o| o.address_args.get(1).cloned().flatten())
                .unwrap_or_else(|| created.contract.clone());
            (from, token, "0".into())
        }
    };
    Some(base(
        f,
        PaymentKind::MppSessionOpen,
        cw.confidence,
        Flow {
            payer,
            payee: created.contract.clone(),
            asset,
            amount,
        },
        reasons,
    ))
}

/// mpp-session-close: close() on a contract whose wasm hash is a known
/// channel contract. Payee is the recipient the channel paid out to.
fn session_close(f: &TxFacts, k: &Knowledge, lookup: &dyn WasmLookup) -> Option<ClassifiedPayment> {
    let call = f.invokes.iter().find(|i| i.function == "close")?;
    let (hash, how) = match f
        .touched_instances
        .iter()
        .find(|c| c.contract == call.contract)
    {
        Some(c) => (c.wasm_hash.clone(), "from the transaction meta"),
        None => (
            lookup.wasm_hash(f.network, &call.contract)?,
            "from getLedgerEntries",
        ),
    };
    let cw = k.channel(&hash)?;
    let src = &cw.source;
    let mut reasons = vec![
        format!("Called close() on {} whose wasm hash {hash} ({how}) = the MPP one-way channel contract ({src}).", call.contract),
    ];
    // close() requires the recipient's auth; it is the tx source or an
    // address auth entry. The payout goes to it; a later transfer back to
    // the funder is the refund.
    let authorizers: Vec<&str> = std::iter::once(f.source.as_str())
        .chain(f.auths.iter().map(|a| a.address.as_str()))
        .collect();
    let outs: Vec<&TransferEvent> = f
        .transfers
        .iter()
        .filter(|t| t.from == call.contract)
        .collect();
    let payout = outs
        .iter()
        .find(|t| authorizers.contains(&t.to.as_str()))
        .copied();
    let (payee, asset, amount) = match payout {
        Some(t) => {
            reasons.push(format!(
                "Payout: transfer of {} from the channel to {}, who authorized close().",
                t.amount, t.to
            ));
            if outs.len() > 1 {
                reasons.push("A second transfer out of the channel is the refund to the funder; not counted.".into());
            }
            (
                t.to.clone(),
                asset_of(&t.contract, Some(t)),
                t.amount.clone(),
            )
        }
        None => {
            reasons
                .push("No payout transfer to the closing party (nothing left to withdraw).".into());
            (
                f.source.clone(),
                outs.first()
                    .map(|t| asset_of(&t.contract, Some(t)))
                    .unwrap_or_else(|| call.contract.clone()),
                "0".into(),
            )
        }
    };
    Some(base(
        f,
        PaymentKind::MppSessionClose,
        cw.confidence,
        Flow {
            payer: call.contract.clone(),
            payee,
            asset,
            amount,
        },
        reasons,
    ))
}

/// x402 / mpp-charge: a single InvokeHostFunction `transfer(from, to, amount)`
/// on a token, authorized by `from` with an address auth entry, submitted by
/// someone else.
fn charge(f: &TxFacts, k: &Knowledge) -> Outcome {
    if f.op_count != 1 || !f.all_invoke {
        return Outcome::none();
    }
    let Some(call) = f.invokes.first() else {
        return Outcome::none();
    };
    if call.function != "transfer" || call.address_args.len() != 3 {
        return Outcome::none();
    }
    let (Some(payer), Some(payee), Some(amount)) = (
        call.address_args[0].clone(),
        call.address_args[1].clone(),
        call.i128_args[2].clone(),
    ) else {
        return Outcome::none();
    };
    let ev = f.transfers.iter().find(|t| {
        t.contract == call.contract && t.from == payer && t.to == payee && t.amount == amount
    });
    let submitter = f.submitter().to_owned();
    let paid_by_other = payer != f.source
        && payer != submitter
        && call.op_source.as_deref() != Some(payer.as_str());
    let payer_auth = f.auths.iter().any(|a| {
        a.address == payer
            && a.calls.first() == Some(&(call.contract.clone(), "transfer".to_owned()))
    });
    let asset = asset_of(&call.contract, ev);
    let record = |fee_bump_only| SponsoredTransfer {
        tx_hash: f.tx_hash.clone(),
        ledger: f.ledger,
        closed_at: f.closed_at.clone(),
        network: f.network,
        source: f.source.clone(),
        fee_source: f.fee_source.clone(),
        payer: payer.clone(),
        payee: payee.clone(),
        asset: asset.clone(),
        amount: amount.clone(),
        fee_bump_only,
    };
    if payer == f.source && f.fee_source.as_deref().is_some_and(|fs| fs != payer) {
        // Self-signed transfer wrapped in someone else's fee bump.
        return Outcome {
            payment: None,
            sponsored: Some(record(true)),
        };
    }
    if !paid_by_other || !payer_auth {
        // The payer submitted it themselves: a normal transfer. (Unsponsored
        // MPP charge in pull mode looks exactly like this; see methodology.)
        return Outcome::none();
    }
    let sponsored = record(false);

    let mut reasons = vec![
        format!("Single operation: transfer({payer} → {payee}, {amount}) on token {}.", call.contract),
        format!("Payer {payer} authorized it with a Soroban address auth entry, not as the transaction source."),
    ];
    match &f.fee_source {
        Some(fs) => reasons.push(format!(
            "Submitted by {} (inner source) inside a fee bump paid by {fs}; the payer paid no fee.",
            f.source
        )),
        None => reasons.push(format!(
            "Submitted by {} who paid the fee; the payer paid no fee.",
            f.source
        )),
    }
    match ev {
        Some(_) => reasons.push("Matching SAC/SEP-41 transfer event emitted.".into()),
        None => {
            reasons.push("No matching transfer event found (meta missing or custom token).".into())
        }
    }

    let lookup = |a: &str| k.registry.lookup(f.network, a);
    let submitter_entry = f
        .fee_source
        .as_deref()
        .and_then(lookup)
        .or_else(|| lookup(&f.source));
    let submitter_entry = submitter_entry.filter(|e| {
        matches!(
            e.role,
            FacilitatorRole::Facilitator
                | FacilitatorRole::Relayer
                | FacilitatorRole::ChannelAccount
        )
    });
    let payee_entry = lookup(&payee).filter(|e| {
        matches!(
            e.role,
            FacilitatorRole::X402Payee | FacilitatorRole::MppService
        )
    });

    let out = |kind, conf, facilitator: Option<String>, extra: Vec<String>| {
        let mut r = reasons.clone();
        r.extend(extra);
        let mut p = base(
            f,
            kind,
            conf,
            Flow {
                payer: payer.clone(),
                payee: payee.clone(),
                asset: asset.clone(),
                amount: amount.clone(),
            },
            r,
        );
        p.facilitator = facilitator;
        Outcome {
            payment: Some(p),
            sponsored: Some(sponsored.clone()),
        }
    };

    if let Some(e) = submitter_entry {
        let mut extra = vec![format!(
            "Submitter is in facilitators.json: {}.",
            describe(e)
        )];
        let conf = if e.role == FacilitatorRole::Facilitator {
            Confidence::High
        } else {
            extra
                .push("This account also submits non-x402 traffic, so the label is medium.".into());
            Confidence::Medium
        };
        if let Some(p) = payee_entry {
            extra.push(format!("Payee is in facilitators.json: {}.", describe(p)));
        }
        return out(PaymentKind::X402, conf, Some(e.id.clone()), extra);
    }
    if submitter == payee || f.source == payee {
        let mut extra = vec![format!("The payee {payee} submitted the transaction itself: the MPP charge pattern (server broadcasts the client-signed transfer).")];
        let conf = match payee_entry {
            Some(p) if p.role == FacilitatorRole::MppService => {
                extra.push(format!("Payee is a known MPP service: {}.", describe(p)));
                Confidence::High
            }
            _ => Confidence::Medium,
        };
        return out(PaymentKind::MppCharge, conf, None, extra);
    }
    if let Some(p) = payee_entry.filter(|p| p.role == FacilitatorRole::X402Payee) {
        let extra = vec![
            format!("Payee is a known x402 payTo: {}.", describe(p)),
            "Submitter is not in facilitators.json, so the facilitator is unknown.".into(),
        ];
        return out(PaymentKind::X402, Confidence::Medium, None, extra);
    }
    Outcome {
        payment: None,
        sponsored: Some(sponsored),
    }
}
