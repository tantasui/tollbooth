//! JSON API over the store, shared by `serve` (HTTP) and `mcp` (stdio).

use serde_json::{json, Value};

use crate::contract::Network;
use crate::store::{PaymentFilter, Store};

pub fn parse_network(s: &str) -> Option<Network> {
    match s {
        "pubnet" | "mainnet" | "stellar:pubnet" => Some(Network::Pubnet),
        "testnet" | "stellar:testnet" => Some(Network::Testnet),
        _ => None,
    }
}

fn decode_component(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'+' => out.push(b' '),
            b'%' if i + 2 < b.len() => {
                if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                    out.push(v);
                    i += 2;
                } else {
                    out.push(b'%');
                }
            }
            c => out.push(c),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn query_pairs(q: &str) -> Vec<(String, String)> {
    q.split('&')
        .filter(|p| !p.is_empty())
        .map(|p| {
            let (k, v) = p.split_once('=').unwrap_or((p, ""));
            (decode_component(k), decode_component(v))
        })
        .collect()
}

fn get<'a>(q: &'a [(String, String)], k: &str) -> Option<&'a str> {
    q.iter().find(|(a, _)| a == k).map(|(_, v)| v.as_str())
}

/// Filter from string key/values (HTTP query or MCP tool arguments).
pub fn filter_from(q: &[(String, String)]) -> Result<PaymentFilter, String> {
    let network = parse_network(get(q, "network").unwrap_or("pubnet"))
        .ok_or("network must be pubnet or testnet")?;
    let mut f = PaymentFilter::new(network);
    if let Some(c) = get(q, "minConfidence").or(get(q, "confidence")) {
        if !matches!(c, "low" | "medium" | "high") {
            return Err("minConfidence must be low, medium or high".into());
        }
        f.min_confidence = c.to_owned();
    }
    let opt = |k: &str| get(q, k).filter(|v| !v.is_empty()).map(str::to_owned);
    f.kind = opt("kind");
    f.payer = opt("payer");
    f.payee = opt("payee");
    f.facilitator = opt("facilitator");
    f.asset = opt("asset");
    f.day = opt("day");
    if let Some(l) = get(q, "limit") {
        // Capped here, not in the store, so `export` can write a complete snapshot.
        f.limit = l
            .parse::<u32>()
            .map_err(|_| "limit must be a number")?
            .min(500);
    }
    if let Some(o) = get(q, "offset") {
        f.offset = o.parse().map_err(|_| "offset must be a number")?;
    }
    Ok(f)
}

/// Route one GET request. Returns (HTTP status, body).
pub fn route(store: &Store, path_and_query: &str) -> (u16, Value) {
    let (path, q) = path_and_query
        .split_once('?')
        .unwrap_or((path_and_query, ""));
    let q = query_pairs(q);
    let res: Result<Option<Value>, String> = (|| {
        let network = || {
            parse_network(get(&q, "network").unwrap_or("pubnet"))
                .ok_or_else(|| "network must be pubnet or testnet".to_string())
        };
        match path.trim_end_matches('/') {
            "" | "/health" => Ok(Some(
                json!({"ok": true, "endpoints": ["/stats", "/payments", "/payments/<tx>", "/candidates"]}),
            )),
            "/stats" => store
                .stats(network()?, get(&q, "minConfidence").unwrap_or("low"))
                .map(Some),
            "/payments" => {
                let f = filter_from(&q)?;
                let items = store.payments(&f)?;
                Ok(Some(
                    json!({"items": items, "limit": f.limit, "offset": f.offset}),
                ))
            }
            "/candidates" => {
                let min = get(&q, "minTxs").and_then(|v| v.parse().ok()).unwrap_or(3);
                Ok(Some(json!({
                    "note": "Proposals for HUMAN review. Add an account to facilitators.json only with a public source URL.",
                    "items": store.candidates(network()?, min)?,
                })))
            }
            p if p.starts_with("/payments/") => store.payment(&p["/payments/".len()..]),
            _ => Err("not found".into()),
        }
    })();
    match res {
        Ok(Some(v)) => (200, v),
        Ok(None) => (404, json!({"error": "not found"})),
        Err(e) if e == "not found" => (404, json!({"error": e})),
        Err(e) => (400, json!({"error": e})),
    }
}
