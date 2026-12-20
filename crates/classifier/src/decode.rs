//! Decode one transaction (as returned by Stellar RPC `getTransactions` /
//! `getTransaction`) into the plain facts the fingerprints need.
//!
//! Nothing here classifies; it only reads XDR. Sources for the formats are in
//! `docs/sources.md` (RPC `getTransactions`, CAP-46-6 / CAP-67 SAC events).

use serde::Deserialize;
use stellar_xdr::{
    ContractEvent, ContractEventBody, ContractExecutable, FeeBumpTransactionInnerTx, HostFunction,
    LedgerEntryChange, LedgerEntryData, Limits, OperationBody, ReadXdr, ScAddress, ScVal,
    SorobanAuthorizationEntry, SorobanAuthorizedFunction, SorobanAuthorizedInvocation,
    SorobanCredentials, Transaction, TransactionEnvelope, TransactionMeta, TransactionResult,
    TransactionResultResult,
};

use crate::contract::Network;

/// One transaction as Stellar RPC returns it (`getTransactions` item).
/// Only the fields we read; unknown fields are ignored on purpose so newer RPC
/// versions don't break ingest.
#[derive(Debug, Clone, Deserialize, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RpcTx {
    pub status: String,
    pub tx_hash: String,
    pub ledger: u32,
    /// Unix seconds, as a string (`createdAt` in getTransactions).
    #[serde(default)]
    pub created_at: Option<serde_json::Value>,
    pub envelope_xdr: String,
    #[serde(default)]
    pub result_xdr: Option<String>,
    #[serde(default)]
    pub result_meta_xdr: Option<String>,
    #[serde(default)]
    pub events: Option<RpcTxEvents>,
}

#[derive(Debug, Clone, Deserialize, serde::Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct RpcTxEvents {
    #[serde(default)]
    pub contract_events_xdr: Option<Vec<Vec<String>>>,
}

/// An authorization entry signed by an address (not the tx source).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuthFact {
    /// Strkey of the authorizing address (G… or C…).
    pub address: String,
    /// `contract.function` calls in the authorized tree, root first.
    pub calls: Vec<(String, String)>,
}

/// A `transfer` call made directly by an InvokeHostFunction operation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InvokeFact {
    pub contract: String,
    pub function: String,
    /// Address-typed arguments as strkeys, other args as `None`.
    pub address_args: Vec<Option<String>>,
    /// i128 arguments as decimal strings, other args as `None`.
    pub i128_args: Vec<Option<String>>,
    /// Source account of the operation, if it overrides the tx source.
    pub op_source: Option<String>,
}

/// A SEP-41 / SAC `transfer` event (CAP-46-6, CAP-67).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TransferEvent {
    pub contract: String,
    pub from: String,
    pub to: String,
    /// SAC events carry a 4th topic, the SEP-11 asset string (`native` or
    /// `CODE:ISSUER`). Custom SEP-41 tokens may not.
    pub sep11_asset: Option<String>,
    pub amount: String,
}

/// A contract instance created by the transaction, with its wasm hash.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CreatedContract {
    pub contract: String,
    pub wasm_hash: String,
}

/// Everything the fingerprints look at for one transaction.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TxFacts {
    pub tx_hash: String,
    pub ledger: u32,
    pub closed_at: String,
    pub network: Network,
    pub successful: bool,
    /// Source account of the (inner) transaction.
    pub source: String,
    /// Fee source of the fee-bump envelope, if any.
    pub fee_source: Option<String>,
    pub op_count: usize,
    /// True if every operation is InvokeHostFunction.
    pub all_invoke: bool,
    pub invokes: Vec<InvokeFact>,
    pub auths: Vec<AuthFact>,
    pub transfers: Vec<TransferEvent>,
    pub created_contracts: Vec<CreatedContract>,
    /// Contract instances touched (read or written) in the meta, with wasm hash.
    pub touched_instances: Vec<CreatedContract>,
}

impl TxFacts {
    /// The account that paid the fee: fee-bump fee source, else tx source.
    pub fn submitter(&self) -> &str {
        self.fee_source.as_deref().unwrap_or(&self.source)
    }
}

#[derive(Debug)]
pub struct DecodeError(pub String);

impl std::fmt::Display for DecodeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for DecodeError {}

fn err<E: std::fmt::Display>(what: &str) -> impl FnOnce(E) -> DecodeError + '_ {
    move |e| DecodeError(format!("{what}: {e}"))
}

/// Strkey of an ScAddress (G…, C…, M…; other kinds use their Display form).
pub fn addr(a: &ScAddress) -> String {
    a.to_string()
}

fn muxed(m: &stellar_xdr::MuxedAccount) -> String {
    // Use the underlying G… account so muxed and plain ids of the same
    // account compare equal.
    match m {
        stellar_xdr::MuxedAccount::Ed25519(k) => {
            stellar_strkey::ed25519::PublicKey(k.0).to_string()
        }
        stellar_xdr::MuxedAccount::MuxedEd25519(mm) => {
            stellar_strkey::ed25519::PublicKey(mm.ed25519.0).to_string()
        }
    }
}

/// Address in an ScVal, if it holds one.
pub fn scval_addr(v: &ScVal) -> Option<String> {
    match v {
        ScVal::Address(a) => Some(base_addr(a)),
        _ => None,
    }
}

/// Muxed addresses reduced to their base account / contract.
fn base_addr(a: &ScAddress) -> String {
    match a {
        ScAddress::MuxedAccount(m) => stellar_strkey::ed25519::PublicKey(m.ed25519.0).to_string(),
        ScAddress::MuxedContract(m) => stellar_strkey::Contract(m.contract_id.0 .0).to_string(),
        other => addr(other),
    }
}

pub fn scval_i128(v: &ScVal) -> Option<String> {
    match v {
        ScVal::I128(p) => Some(((i128::from(p.hi) << 64) | i128::from(p.lo)).to_string()),
        _ => None,
    }
}

fn scval_str(v: &ScVal) -> Option<String> {
    match v {
        ScVal::String(s) => Some(s.0.to_utf8_string_lossy()),
        ScVal::Symbol(s) => Some(s.0.to_utf8_string_lossy()),
        _ => None,
    }
}

/// `transfer` event data: an i128, or (CAP-67, muxed destination) a map with
/// an `amount` key.
fn transfer_amount(v: &ScVal) -> Option<String> {
    if let Some(a) = scval_i128(v) {
        return Some(a);
    }
    if let ScVal::Map(Some(m)) = v {
        for e in m.iter() {
            if scval_str(&e.key).as_deref() == Some("amount") {
                return scval_i128(&e.val);
            }
        }
    }
    None
}

fn parse_transfer(ev: &ContractEvent) -> Option<TransferEvent> {
    let contract = ev.contract_id.as_ref()?.to_string();
    let ContractEventBody::V0(body) = &ev.body;
    let topics: &[ScVal] = body.topics.as_slice();
    if topics.len() < 3 || scval_str(&topics[0]).as_deref() != Some("transfer") {
        return None;
    }
    Some(TransferEvent {
        contract,
        from: scval_addr(&topics[1])?,
        to: scval_addr(&topics[2])?,
        sep11_asset: topics.get(3).and_then(scval_str),
        amount: transfer_amount(&body.data)?,
    })
}

fn walk_auth(inv: &SorobanAuthorizedInvocation, out: &mut Vec<(String, String)>) {
    match &inv.function {
        SorobanAuthorizedFunction::ContractFn(c) => {
            out.push((
                addr(&c.contract_address),
                c.function_name.0.to_utf8_string_lossy(),
            ));
        }
        SorobanAuthorizedFunction::CreateContractHostFn(_)
        | SorobanAuthorizedFunction::CreateContractV2HostFn(_) => {
            out.push((String::new(), "__create_contract".into()));
        }
    }
    for s in inv.sub_invocations.iter() {
        walk_auth(s, out);
    }
}

fn auth_fact(e: &SorobanAuthorizationEntry) -> Option<AuthFact> {
    let address = match &e.credentials {
        SorobanCredentials::SourceAccount => return None,
        SorobanCredentials::Address(c) | SorobanCredentials::AddressV2(c) => base_addr(&c.address),
        SorobanCredentials::AddressWithDelegates(c) => base_addr(&c.address_credentials.address),
    };
    let mut calls = Vec::new();
    walk_auth(&e.root_invocation, &mut calls);
    Some(AuthFact { address, calls })
}

fn inner_tx(env: &TransactionEnvelope) -> Result<(Transaction, Option<String>), DecodeError> {
    match env {
        TransactionEnvelope::Tx(v1) => Ok((v1.tx.clone(), None)),
        TransactionEnvelope::TxFeeBump(fb) => {
            let FeeBumpTransactionInnerTx::Tx(inner) = &fb.tx.inner_tx;
            Ok((inner.tx.clone(), Some(muxed(&fb.tx.fee_source))))
        }
        TransactionEnvelope::TxV0(_) => Err(DecodeError("v0 envelope (pre-Soroban)".into())),
    }
}

fn collect_instances(
    changes: &[LedgerEntryChange],
    created: &mut Vec<CreatedContract>,
    touched: &mut Vec<CreatedContract>,
) {
    for ch in changes {
        let (entry, is_created) = match ch {
            LedgerEntryChange::Created(e) => (e, true),
            LedgerEntryChange::Updated(e)
            | LedgerEntryChange::State(e)
            | LedgerEntryChange::Restored(e) => (e, false),
            LedgerEntryChange::Removed(_) => continue,
        };
        let LedgerEntryData::ContractData(cd) = &entry.data else {
            continue;
        };
        if !matches!(cd.key, ScVal::LedgerKeyContractInstance) {
            continue;
        }
        let ScVal::ContractInstance(inst) = &cd.val else {
            continue;
        };
        let ContractExecutable::Wasm(h) = &inst.executable else {
            continue;
        };
        let c = CreatedContract {
            contract: addr(&cd.contract),
            wasm_hash: hex::encode(h.0),
        };
        let list = if is_created {
            &mut *created
        } else {
            &mut *touched
        };
        if !list.contains(&c) {
            list.push(c);
        }
    }
}

fn closed_at(created_at: &Option<serde_json::Value>) -> String {
    let secs = match created_at {
        Some(serde_json::Value::String(s)) => s.parse::<i64>().ok(),
        Some(serde_json::Value::Number(n)) => n.as_i64(),
        _ => None,
    };
    secs.map(rfc3339)
        .unwrap_or_else(|| "1970-01-01T00:00:00Z".into())
}

/// Unix seconds → RFC 3339 UTC, without pulling in a date crate.
pub fn rfc3339(secs: i64) -> String {
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    // Civil-from-days (Howard Hinnant).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60
    )
}

/// Decode one RPC transaction.
pub fn decode(tx: &RpcTx, network: Network) -> Result<TxFacts, DecodeError> {
    let limits = Limits::none();
    let env = TransactionEnvelope::from_xdr_base64(&tx.envelope_xdr, limits.clone())
        .map_err(err("envelope"))?;
    let (inner, fee_source) = inner_tx(&env)?;
    let source = muxed(&inner.source_account);

    let mut invokes = Vec::new();
    let mut auths = Vec::new();
    let mut all_invoke = !inner.operations.is_empty();
    for op in inner.operations.iter() {
        let OperationBody::InvokeHostFunction(ihf) = &op.body else {
            all_invoke = false;
            continue;
        };
        for a in ihf.auth.iter() {
            if let Some(f) = auth_fact(a) {
                auths.push(f);
            }
        }
        if let HostFunction::InvokeContract(c) = &ihf.host_function {
            let args: &[ScVal] = c.args.as_slice();
            invokes.push(InvokeFact {
                contract: addr(&c.contract_address),
                function: c.function_name.0.to_utf8_string_lossy(),
                address_args: args.iter().map(scval_addr).collect(),
                i128_args: args.iter().map(scval_i128).collect(),
                op_source: op.source_account.as_ref().map(muxed),
            });
        }
    }

    let successful = match &tx.result_xdr {
        Some(r) => {
            let res =
                TransactionResult::from_xdr_base64(r, limits.clone()).map_err(err("result"))?;
            matches!(
                res.result,
                TransactionResultResult::TxSuccess(_)
                    | TransactionResultResult::TxFeeBumpInnerSuccess(_)
            )
        }
        None => tx.status == "SUCCESS",
    };

    let mut transfers = Vec::new();
    let mut created_contracts = Vec::new();
    let mut touched_instances = Vec::new();
    let mut have_meta_events = false;
    if let Some(m) = &tx.result_meta_xdr {
        let meta = TransactionMeta::from_xdr_base64(m, limits.clone()).map_err(err("meta"))?;
        match &meta {
            TransactionMeta::V3(v3) => {
                for op in v3.operations.iter() {
                    collect_instances(
                        &op.changes.0,
                        &mut created_contracts,
                        &mut touched_instances,
                    );
                }
                if let Some(sm) = &v3.soroban_meta {
                    have_meta_events = true;
                    transfers.extend(sm.events.iter().filter_map(parse_transfer));
                }
            }
            TransactionMeta::V4(v4) => {
                have_meta_events = true;
                for op in v4.operations.iter() {
                    collect_instances(
                        &op.changes.0,
                        &mut created_contracts,
                        &mut touched_instances,
                    );
                    transfers.extend(op.events.iter().filter_map(parse_transfer));
                }
            }
            _ => {}
        }
    }
    if !have_meta_events {
        if let Some(evs) = tx
            .events
            .as_ref()
            .and_then(|e| e.contract_events_xdr.as_ref())
        {
            for op in evs {
                for e in op {
                    let ev =
                        ContractEvent::from_xdr_base64(e, limits.clone()).map_err(err("event"))?;
                    transfers.extend(parse_transfer(&ev));
                }
            }
        }
    }

    Ok(TxFacts {
        tx_hash: tx.tx_hash.clone(),
        ledger: tx.ledger,
        closed_at: closed_at(&tx.created_at),
        network,
        successful,
        source,
        fee_source,
        op_count: inner.operations.len(),
        all_invoke,
        invokes,
        auths,
        transfers,
        created_contracts,
        touched_instances,
    })
}

#[cfg(test)]
mod tests {
    use super::rfc3339;

    #[test]
    fn rfc3339_known_dates() {
        assert_eq!(rfc3339(0), "1970-01-01T00:00:00Z");
        assert_eq!(rfc3339(1_797_745_063), "2026-12-20T05:37:43Z");
        assert_eq!(rfc3339(951_782_400), "2000-02-29T00:00:00Z");
    }
}
