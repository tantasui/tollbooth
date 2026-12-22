//! Read single transactions from Horizon, for ones older than Stellar RPC's ~7-day retention.
//!
//! Horizon returns the envelope and result XDR but, on SDF's public instances, no
//! `result_meta_xdr`, so there are no contract events: the classifier then decides from the
//! invocation and its auth entries alone and says so in its reasons.

use serde_json::Value;

use crate::contract::Network;
use crate::decode::RpcTx;
use crate::rpc::{http_agent, RpcError};

/// SDF's public Horizon for each network. Override with --horizon-url.
pub fn default_horizon(n: Network) -> &'static str {
    match n {
        Network::Pubnet => "https://horizon.stellar.org",
        Network::Testnet => "https://horizon-testnet.stellar.org",
    }
}

/// Attempts per Horizon request. A full-history backfill makes one request per payment, so
/// on a busy payee a single stalled request would otherwise fail the whole run.
const ATTEMPTS: u32 = 4;

/// Whether an error is worth retrying: timeouts, connection errors, HTTP 429 and 5xx. Other
/// 4xx answers will not change on a retry.
fn retryable(e: &RpcError) -> bool {
    match e.0.split_once("HTTP ") {
        Some((_, rest)) => rest.starts_with("429") || rest.starts_with('5'),
        None => true,
    }
}

/// Run `f` up to `attempts` times, calling `wait(n)` before retry `n` (1-based).
fn retry_with<T>(
    attempts: u32,
    mut f: impl FnMut() -> Result<T, RpcError>,
    wait: impl Fn(u32),
) -> Result<T, RpcError> {
    let mut n = 1;
    loop {
        match f() {
            Err(e) if n < attempts && retryable(&e) => {
                wait(n);
                n += 1;
            }
            r => return r,
        }
    }
}

fn retry<T>(f: impl FnMut() -> Result<T, RpcError>) -> Result<T, RpcError> {
    retry_with(ATTEMPTS, f, |n| {
        std::thread::sleep(std::time::Duration::from_secs(5 * u64::from(n)))
    })
}

/// `GET /transactions/<hash>`; `None` if Horizon has no such transaction. Retries
/// transient failures.
pub fn get_transaction(base: &str, hash: &str) -> Result<Option<RpcTx>, RpcError> {
    retry(|| get_transaction_once(base, hash))
}

fn get_transaction_once(base: &str, hash: &str) -> Result<Option<RpcTx>, RpcError> {
    let url = format!("{}/transactions/{hash}", base.trim_end_matches('/'));
    let resp = http_agent()?
        .get(&url)
        .call()
        .map_err(|e| RpcError(format!("horizon: {e}")))?;
    let status = resp.status().as_u16();
    if status == 404 {
        return Ok(None);
    }
    let v: Value = resp
        .into_body()
        .read_json()
        .map_err(|e| RpcError(format!("horizon: HTTP {status}, bad JSON: {e}")))?;
    if status != 200 {
        return Err(RpcError(format!("horizon: HTTP {status}: {v}")));
    }
    from_horizon(&v).map(Some)
}

/// What the Horizon backfill reads. The HTTP implementation is [`HttpHorizon`]; tests
/// use a fixture-backed fake.
pub trait HorizonSource {
    /// One page (ascending, up to 200) of `GET /accounts/<account>/payments` records after
    /// `cursor`. Includes `invoke_host_function` operations, whose records carry
    /// `asset_balance_changes`.
    fn payments_page(&self, account: &str, cursor: Option<&str>) -> Result<Vec<Value>, RpcError>;
    fn transaction(&self, hash: &str) -> Result<Option<RpcTx>, RpcError>;
}

pub struct HttpHorizon {
    pub base: String,
}

impl HorizonSource for HttpHorizon {
    fn payments_page(&self, account: &str, cursor: Option<&str>) -> Result<Vec<Value>, RpcError> {
        retry(|| self.payments_page_once(account, cursor))
    }

    fn transaction(&self, hash: &str) -> Result<Option<RpcTx>, RpcError> {
        get_transaction(&self.base, hash)
    }
}

impl HttpHorizon {
    fn payments_page_once(
        &self,
        account: &str,
        cursor: Option<&str>,
    ) -> Result<Vec<Value>, RpcError> {
        let mut url = format!(
            "{}/accounts/{account}/payments?order=asc&limit=200",
            self.base.trim_end_matches('/')
        );
        if let Some(c) = cursor {
            url.push_str("&cursor=");
            url.push_str(c);
        }
        let resp = http_agent()?
            .get(&url)
            .call()
            .map_err(|e| RpcError(format!("horizon: {e}")))?;
        let status = resp.status().as_u16();
        if status == 404 {
            // Account never created on this network.
            return Ok(Vec::new());
        }
        let v: Value = resp
            .into_body()
            .read_json()
            .map_err(|e| RpcError(format!("horizon: HTTP {status}, bad JSON: {e}")))?;
        if status != 200 {
            return Err(RpcError(format!("horizon: HTTP {status}: {v}")));
        }
        Ok(v.pointer("/_embedded/records")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default())
    }
}

/// A payments record worth classifying: a successful contract call that moved a token to
/// `account`. Classic payments are skipped (x402 and MPP settle through contract calls).
pub fn incoming_invoke(record: &Value, account: &str) -> Option<String> {
    if record.get("type").and_then(Value::as_str) != Some("invoke_host_function")
        || record
            .get("transaction_successful")
            .and_then(Value::as_bool)
            != Some(true)
    {
        return None;
    }
    let to_account = record
        .get("asset_balance_changes")
        .and_then(Value::as_array)?
        .iter()
        .any(|c| c.get("to").and_then(Value::as_str) == Some(account));
    if !to_account {
        return None;
    }
    record
        .get("transaction_hash")
        .and_then(Value::as_str)
        .map(str::to_owned)
}

/// Reshapes a Horizon transaction record into the `getTransactions` item form.
pub fn from_horizon(v: &Value) -> Result<RpcTx, RpcError> {
    let s = |k: &str| v.get(k).and_then(Value::as_str).map(str::to_owned);
    let hash = s("hash").ok_or_else(|| RpcError("horizon: no hash".into()))?;
    let ledger = v
        .get("ledger")
        .and_then(Value::as_u64)
        .ok_or_else(|| RpcError("horizon: no ledger".into()))?;
    let successful = v
        .get("successful")
        .and_then(Value::as_bool)
        .ok_or_else(|| RpcError("horizon: no successful flag".into()))?;
    let created_at = s("created_at")
        .and_then(|t| unix_from_rfc3339(&t))
        .map(|secs| Value::String(secs.to_string()));
    let tx = serde_json::json!({
        "status": if successful { "SUCCESS" } else { "FAILED" },
        "txHash": hash,
        "ledger": ledger,
        "createdAt": created_at,
        "envelopeXdr": s("envelope_xdr"),
        "resultXdr": s("result_xdr"),
        "resultMetaXdr": s("result_meta_xdr"),
    });
    serde_json::from_value(tx).map_err(|e| RpcError(format!("horizon: {e}")))
}

/// "YYYY-MM-DDTHH:MM:SSZ" → unix seconds (Horizon's `created_at` format).
pub fn unix_from_rfc3339(t: &str) -> Option<i64> {
    let b = t.as_bytes();
    if b.len() != 20 || b[4] != b'-' || b[7] != b'-' || b[10] != b'T' || b[19] != b'Z' {
        return None;
    }
    let n = |r: std::ops::Range<usize>| t.get(r)?.parse::<i64>().ok();
    let (y, m, d) = (n(0..4)?, n(5..7)?, n(8..10)?);
    let (hh, mm, ss) = (n(11..13)?, n(14..16)?, n(17..19)?);
    // Days from civil (Howard Hinnant), the inverse of decode::rfc3339.
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(days * 86_400 + hh * 3600 + mm * 60 + ss)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::decode::rfc3339;

    #[test]
    fn rfc3339_round_trips() {
        for secs in [0, 951_782_400, 1_795_029_163, 4_102_444_799] {
            assert_eq!(unix_from_rfc3339(&rfc3339(secs)), Some(secs), "{secs}");
        }
        assert_eq!(
            unix_from_rfc3339("2026-11-18T19:12:43Z"),
            Some(1_795_029_163)
        );
        for bad in [
            "",
            "2026-11-18 13:52:43Z",
            "2026-11-18T13:52:43",
            "2026-11-18T13:52:43.5Z",
        ] {
            assert_eq!(unix_from_rfc3339(bad), None, "{bad}");
        }
    }

    #[test]
    fn reshapes_a_horizon_record() {
        let rec = serde_json::json!({
            "hash": "ab".repeat(32),
            "ledger": 65548624,
            "successful": false,
            "created_at": "2026-11-18T19:12:43Z",
            "envelope_xdr": "AAAA",
            "result_xdr": "BBBB",
            "fee_charged": "100"
        });
        let tx = from_horizon(&rec).expect("reshapes");
        let v = serde_json::to_value(&tx).expect("serializes");
        assert_eq!(v["status"], "FAILED");
        assert_eq!(v["ledger"], 65548624);
        assert_eq!(v["createdAt"], "1795029163");
        assert_eq!(v["envelopeXdr"], "AAAA");
        assert!(tx.result_meta_xdr.is_none());
        assert!(from_horizon(&serde_json::json!({"ledger": 1, "successful": true})).is_err());
    }
}

#[cfg(test)]
mod retry_tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn retries_transient_errors_then_succeeds() {
        let calls = Cell::new(0);
        let waits = Cell::new(0);
        let r = retry_with(
            4,
            || {
                calls.set(calls.get() + 1);
                match calls.get() {
                    1 => Err(RpcError("horizon: timeout: global".into())),
                    2 => Err(RpcError("horizon: HTTP 503: {}".into())),
                    _ => Ok(7),
                }
            },
            |_| waits.set(waits.get() + 1),
        );
        assert_eq!(r.expect("third call succeeds"), 7);
        assert_eq!((calls.get(), waits.get()), (3, 2));
    }

    #[test]
    fn does_not_retry_a_client_error_and_stops_after_the_last_attempt() {
        let calls = Cell::new(0);
        let r: Result<(), _> = retry_with(
            4,
            || {
                calls.set(calls.get() + 1);
                Err(RpcError("horizon: HTTP 400: bad cursor".into()))
            },
            |_| {},
        );
        assert!(r.is_err());
        assert_eq!(calls.get(), 1);

        calls.set(0);
        let r: Result<(), _> = retry_with(
            3,
            || {
                calls.set(calls.get() + 1);
                Err(RpcError("horizon: HTTP 429: slow down".into()))
            },
            |_| {},
        );
        assert!(r.is_err());
        assert_eq!(calls.get(), 3);
    }
}
