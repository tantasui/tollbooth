//! Serde mirror of `shared/schemas/*.schema.json`.
//!
//! The JSON Schemas are the source of truth. These structs are written by hand
//! and kept in step by the tests in `tests/contract.rs`, which deserialize every
//! fixture in `shared/fixtures/` and compare each enum here with the schema's
//! `enum` list. Patterns (addresses, hashes, amounts) are enforced by the
//! schema validators on the TypeScript side, not here.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// Stellar network as a CAIP-2 identifier.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Network {
    #[serde(rename = "stellar:pubnet")]
    Pubnet,
    #[serde(rename = "stellar:testnet")]
    Testnet,
}

// ---------------------------------------------------------------- CheckReport

/// Payment protocol the tested endpoint speaks.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Protocol {
    X402,
    MppCharge,
    MppSession,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CheckStatus {
    Pass,
    Warn,
    Fail,
    Skip,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Check {
    pub id: String,
    pub title: String,
    pub status: CheckStatus,
    pub detail: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub evidence: Option<serde_json::Map<String, serde_json::Value>>,
}

/// Wall-clock durations in milliseconds.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Timings {
    pub challenge_ms: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub verify_ms: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settle_ms: Option<f64>,
    pub total_ms: f64,
}

/// Result of testing one paid endpoint end to end.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CheckReport {
    pub url: String,
    pub protocol: Protocol,
    pub network: Network,
    /// RFC 3339, UTC.
    pub checked_at: String,
    pub checks: Vec<Check>,
    pub timings: Timings,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tx_hash: Option<String>,
    /// 0..=100
    pub score: u8,
}

// ---------------------------------------------------------- ClassifiedPayment

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PaymentKind {
    X402,
    MppCharge,
    MppSessionOpen,
    MppSessionClose,
}

/// high: verified facilitator or unambiguous protocol marker.
/// medium: structural match only. low: heuristic.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Confidence {
    Low,
    Medium,
    High,
}

/// One on-chain transaction classified as an x402 or MPP payment.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClassifiedPayment {
    pub tx_hash: String,
    pub ledger: u32,
    /// RFC 3339, UTC.
    pub closed_at: String,
    pub network: Network,
    pub kind: PaymentKind,
    pub confidence: Confidence,
    /// Account or contract the funds came from.
    pub payer: String,
    /// Account or contract the funds went to.
    pub payee: String,
    /// Source account of the transaction envelope (the fee payer).
    pub submitter: String,
    /// `native`, `CODE:ISSUER`, or a Soroban token contract address.
    pub asset: String,
    /// Smallest unit, decimal integer string.
    pub amount: String,
    /// `id` of the matching entry in `shared/facilitators.json`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub facilitator: Option<String>,
    pub reasons: Vec<String>,
}

// -------------------------------------------------------- FacilitatorRegistry

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FacilitatorRole {
    Facilitator,
    Relayer,
    ChannelAccount,
    X402Payee,
    MppService,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FacilitatorEntry {
    pub id: String,
    pub name: String,
    pub role: FacilitatorRole,
    pub address: String,
    pub source: String,
    pub verified: bool,
    /// YYYY-MM-DD
    pub added_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FacilitatorRegistry {
    #[serde(rename = "$schema", default, skip_serializing_if = "Option::is_none")]
    pub schema: Option<String>,
    pub version: u32,
    pub networks: BTreeMap<Network, Vec<FacilitatorEntry>>,
}
