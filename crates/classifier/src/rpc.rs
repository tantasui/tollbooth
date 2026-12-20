//! Stellar RPC client behind a trait, so tests use recorded pages instead of
//! the network. Methods and fields follow
//! https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods .

use std::time::Duration;

use serde::Deserialize;
use serde_json::{json, Value};

use crate::decode::RpcTx;

#[derive(Debug)]
pub struct RpcError(pub String);

impl std::fmt::Display for RpcError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for RpcError {}

/// Where a `getTransactions` page starts: a ledger, or the cursor from the
/// previous page (then startLedger must be omitted).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Start {
    Ledger(u32),
    Cursor(String),
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TxPage {
    pub transactions: Vec<RpcTx>,
    pub latest_ledger: u32,
    #[serde(default)]
    pub oldest_ledger: Option<u32>,
    pub cursor: String,
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Health {
    pub status: String,
    pub latest_ledger: u32,
    pub oldest_ledger: u32,
    pub ledger_retention_window: u32,
}

/// One `getEvents` item (only what the prefilter needs).
#[derive(Debug, Clone, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RpcEvent {
    pub ledger: u32,
    pub tx_hash: String,
    #[serde(default)]
    pub contract_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EventPage {
    pub events: Vec<RpcEvent>,
    pub latest_ledger: u32,
    #[serde(default)]
    pub cursor: Option<String>,
}

pub trait Rpc {
    fn get_health(&self) -> Result<Health, RpcError>;
    fn get_transactions(&self, start: &Start, limit: u32) -> Result<TxPage, RpcError>;
    /// `getTransaction` reshaped into the `getTransactions` item form.
    fn get_transaction(&self, hash: &str) -> Result<Option<RpcTx>, RpcError>;
    /// `getEvents` for contract events with the given contract ids and topic
    /// filters (base64 ScVals, `*`, `**`), between two ledgers.
    fn get_events(
        &self,
        start: u32,
        end: u32,
        contract_ids: &[String],
        topics: &[Vec<String>],
        cursor: Option<&str>,
        limit: u32,
    ) -> Result<EventPage, RpcError>;
    /// `getLedgerEntries` for base64 LedgerKeys; returns base64 LedgerEntryData.
    fn get_ledger_entries(&self, keys: &[String]) -> Result<Vec<String>, RpcError>;
}

/// JSON-RPC over HTTPS. Honours HTTPS_PROXY and, if set, SSL_CERT_FILE (as a
/// replacement root store, the way OpenSSL does).
pub struct HttpRpc {
    url: String,
    agent: ureq::Agent,
}

/// HTTP client shared by RPC and Horizon. Honours HTTPS_PROXY and, if set, SSL_CERT_FILE (as a
/// replacement root store, the way OpenSSL does).
pub fn http_agent() -> Result<ureq::Agent, RpcError> {
    let mut cfg = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(120)))
        .http_status_as_error(false)
        .proxy(ureq::Proxy::try_from_env());
    if let Ok(path) = std::env::var("SSL_CERT_FILE") {
        let pem =
            std::fs::read(&path).map_err(|e| RpcError(format!("SSL_CERT_FILE {path}: {e}")))?;
        let certs: Vec<_> = ureq::tls::parse_pem(&pem)
            .filter_map(|i| match i {
                Ok(ureq::tls::PemItem::Certificate(c)) => Some(c),
                _ => None,
            })
            .collect();
        if !certs.is_empty() {
            let tls = ureq::tls::TlsConfig::builder()
                .root_certs(ureq::tls::RootCerts::Specific(std::sync::Arc::new(certs)))
                .build();
            cfg = cfg.tls_config(tls);
        }
    }
    Ok(cfg.build().new_agent())
}

impl HttpRpc {
    pub fn new(url: &str) -> Result<Self, RpcError> {
        Ok(Self {
            url: url.to_owned(),
            agent: http_agent()?,
        })
    }

    fn call(&self, method: &str, params: Value) -> Result<Value, RpcError> {
        let body = json!({"jsonrpc": "2.0", "id": 1, "method": method, "params": params});
        let mut last = String::new();
        for attempt in 0..4u32 {
            if attempt > 0 {
                std::thread::sleep(Duration::from_millis(500 * 2u64.pow(attempt)));
            }
            let resp = match self.agent.post(&self.url).send_json(&body) {
                Ok(r) => r,
                Err(e) => {
                    last = format!("{method}: {e}");
                    continue;
                }
            };
            let status = resp.status().as_u16();
            let v: Value = match resp.into_body().read_json() {
                Ok(v) => v,
                Err(e) => {
                    last = format!("{method}: HTTP {status}, bad JSON: {e}");
                    continue;
                }
            };
            if let Some(e) = v.get("error") {
                let msg = e
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("error")
                    .to_owned();
                // Over the provider's processing limit: worth a retry. Bad
                // params: not.
                if msg.contains("limit") || status == 429 || status >= 500 {
                    last = format!("{method}: {msg}");
                    continue;
                }
                return Err(RpcError(format!("{method}: {msg}")));
            }
            return v
                .get("result")
                .cloned()
                .ok_or_else(|| RpcError(format!("{method}: no result")));
        }
        Err(RpcError(last))
    }
}

fn de<T: serde::de::DeserializeOwned>(what: &str, v: Value) -> Result<T, RpcError> {
    serde_json::from_value(v).map_err(|e| RpcError(format!("{what}: {e}")))
}

impl Rpc for HttpRpc {
    fn get_health(&self) -> Result<Health, RpcError> {
        de("getHealth", self.call("getHealth", Value::Null)?)
    }

    fn get_transactions(&self, start: &Start, limit: u32) -> Result<TxPage, RpcError> {
        let params = match start {
            Start::Ledger(l) => json!({"startLedger": l, "pagination": {"limit": limit}}),
            Start::Cursor(c) => json!({"pagination": {"cursor": c, "limit": limit}}),
        };
        de("getTransactions", self.call("getTransactions", params)?)
    }

    fn get_transaction(&self, hash: &str) -> Result<Option<RpcTx>, RpcError> {
        let mut v = self.call("getTransaction", json!({"hash": hash}))?;
        if v.get("status").and_then(Value::as_str) == Some("NOT_FOUND") {
            return Ok(None);
        }
        if let Some(o) = v.as_object_mut() {
            o.insert("txHash".into(), Value::String(hash.to_owned()));
            if let Some(ct) = o.remove("createdAt") {
                o.insert("createdAt".into(), ct);
            }
        }
        de("getTransaction", v).map(Some)
    }

    fn get_events(
        &self,
        start: u32,
        end: u32,
        contract_ids: &[String],
        topics: &[Vec<String>],
        cursor: Option<&str>,
        limit: u32,
    ) -> Result<EventPage, RpcError> {
        let mut filter = json!({"type": "contract", "topics": topics});
        if !contract_ids.is_empty() {
            filter["contractIds"] = json!(contract_ids);
        }
        let filters = json!([filter]);
        let params = match cursor {
            Some(c) => json!({"filters": filters, "pagination": {"cursor": c, "limit": limit}}),
            None => {
                json!({"startLedger": start, "endLedger": end, "filters": filters, "pagination": {"limit": limit}})
            }
        };
        de("getEvents", self.call("getEvents", params)?)
    }

    fn get_ledger_entries(&self, keys: &[String]) -> Result<Vec<String>, RpcError> {
        let v = self.call("getLedgerEntries", json!({"keys": keys}))?;
        Ok(v.get("entries")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|e| e.get("xdr").and_then(Value::as_str).map(str::to_owned))
                    .collect()
            })
            .unwrap_or_default())
    }
}

/// `WasmLookup` over RPC `getLedgerEntries` (the contract instance entry).
pub struct RpcWasmLookup<'a, R: Rpc> {
    pub rpc: &'a R,
}

impl<R: Rpc> crate::fingerprint::WasmLookup for RpcWasmLookup<'_, R> {
    fn wasm_hash(&self, _network: crate::contract::Network, contract: &str) -> Option<String> {
        use stellar_xdr::{
            ContractDataDurability, ContractExecutable, LedgerEntryData, LedgerKey,
            LedgerKeyContractData, Limits, ReadXdr, ScAddress, ScVal, WriteXdr,
        };
        let addr: ScAddress = contract.parse().ok()?;
        let key = LedgerKey::ContractData(LedgerKeyContractData {
            contract: addr,
            key: ScVal::LedgerKeyContractInstance,
            durability: ContractDataDurability::Persistent,
        });
        let b64 = key.to_xdr_base64(Limits::none()).ok()?;
        let entries = self.rpc.get_ledger_entries(&[b64]).ok()?;
        let data = LedgerEntryData::from_xdr_base64(entries.first()?, Limits::none()).ok()?;
        let LedgerEntryData::ContractData(cd) = data else {
            return None;
        };
        let ScVal::ContractInstance(inst) = cd.val else {
            return None;
        };
        match inst.executable {
            ContractExecutable::Wasm(h) => Some(hex::encode(h.0)),
            _ => None,
        }
    }
}
