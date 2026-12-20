//! Tollbooth classifier: finds and classifies x402 / MPP payments on Stellar.
//!
//! [`decode`] turns Stellar RPC transactions into facts, [`fingerprint`] labels them,
//! [`ingest`] pulls them from RPC into [`store`] (SQLite), and [`api`] / [`mcp`] serve
//! the results. See docs/explorer-methodology.md for the rules and their limits.

pub mod api;
pub mod cli;
pub mod contract;
pub mod decode;
pub mod fingerprint;
pub mod horizon;
pub mod ingest;
pub mod mcp;
pub mod registry;
pub mod rpc;
pub mod store;

pub use contract::*;
