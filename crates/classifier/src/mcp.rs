//! A small MCP server (JSON-RPC 2.0 over stdio, one message per line) that
//! exposes the explorer queries as tools for agents. Implements
//! `initialize`, `tools/list` and `tools/call`; notifications are ignored.

use std::io::{BufRead, Write};

use serde_json::{json, Value};

use crate::api::route;
use crate::store::Store;

const PROTOCOL: &str = "2025-06-18";

fn tools() -> Value {
    let net = json!({"type": "string", "enum": ["pubnet", "testnet"], "default": "pubnet"});
    let conf = json!({"type": "string", "enum": ["low", "medium", "high"], "default": "low"});
    json!([
        {
            "name": "explorer_stats",
            "description": "Headline numbers for classified x402 / MPP payments on Stellar: count, unique payers and payees, volume per day and asset, average price, breakdown by facilitator and kind, scan coverage. Labels are heuristic; each payment carries reasons.",
            "inputSchema": {"type": "object", "properties": {"network": net, "minConfidence": conf}}
        },
        {
            "name": "explorer_payments",
            "description": "List classified payments, newest first, with filters.",
            "inputSchema": {"type": "object", "properties": {
                "network": net, "minConfidence": conf,
                "kind": {"type": "string", "enum": ["x402", "mpp-charge", "mpp-session-open", "mpp-session-close"]},
                "payer": {"type": "string"}, "payee": {"type": "string"},
                "facilitator": {"type": "string"}, "asset": {"type": "string"},
                "day": {"type": "string", "description": "YYYY-MM-DD"},
                "limit": {"type": "integer", "default": 50, "maximum": 500},
                "offset": {"type": "integer", "default": 0}
            }}
        },
        {
            "name": "explorer_payment",
            "description": "One classified payment by transaction hash, with the reasons it was labelled.",
            "inputSchema": {"type": "object", "required": ["tx"], "properties": {"tx": {"type": "string"}}}
        },
        {
            "name": "explorer_candidates",
            "description": "Submitter accounts that sponsor many single transfers: candidates for the facilitator registry, for human review only.",
            "inputSchema": {"type": "object", "properties": {"network": net, "minTxs": {"type": "integer", "default": 3}}}
        }
    ])
}

fn to_query(args: &Value) -> String {
    let mut parts = Vec::new();
    if let Some(o) = args.as_object() {
        for (k, v) in o {
            let s = match v {
                Value::String(s) => s.clone(),
                Value::Number(n) => n.to_string(),
                Value::Bool(b) => b.to_string(),
                _ => continue,
            };
            let enc: String = s
                .bytes()
                .map(|b| {
                    if b.is_ascii_alphanumeric() || b"-_.:".contains(&b) {
                        (b as char).to_string()
                    } else {
                        format!("%{b:02X}")
                    }
                })
                .collect();
            parts.push(format!("{k}={enc}"));
        }
    }
    parts.join("&")
}

/// Handle one JSON-RPC message; `None` for notifications.
pub fn handle(store: &Store, msg: &Value) -> Option<Value> {
    let id = msg.get("id").cloned()?;
    let method = msg.get("method").and_then(Value::as_str).unwrap_or("");
    let params = msg.get("params").cloned().unwrap_or(Value::Null);
    let result = match method {
        "initialize" => Ok(json!({
            "protocolVersion": params.get("protocolVersion").and_then(Value::as_str).unwrap_or(PROTOCOL),
            "capabilities": {"tools": {}},
            "serverInfo": {"name": "tollbooth-explorer", "version": env!("CARGO_PKG_VERSION")}
        })),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({"tools": tools()})),
        "tools/call" => {
            let name = params.get("name").and_then(Value::as_str).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or(json!({}));
            let path = match name {
                "explorer_stats" => Some(format!("/stats?{}", to_query(&args))),
                "explorer_payments" => Some(format!("/payments?{}", to_query(&args))),
                "explorer_payment" => args
                    .get("tx")
                    .and_then(Value::as_str)
                    .map(|t| format!("/payments/{t}")),
                "explorer_candidates" => Some(format!("/candidates?{}", to_query(&args))),
                _ => None,
            };
            match path {
                None => Err((-32602, format!("unknown tool or missing arguments: {name}"))),
                Some(p) => {
                    let (status, body) = route(store, &p);
                    let text = serde_json::to_string_pretty(&body).unwrap_or_default();
                    Ok(
                        json!({"content": [{"type": "text", "text": text}], "isError": status != 200}),
                    )
                }
            }
        }
        _ => Err((-32601, format!("method not found: {method}"))),
    };
    Some(match result {
        Ok(r) => json!({"jsonrpc": "2.0", "id": id, "result": r}),
        Err((code, m)) => {
            json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": m}})
        }
    })
}

pub fn run_stdio(store: &Store) -> std::io::Result<()> {
    let stdin = std::io::stdin();
    let mut out = std::io::stdout().lock();
    for line in stdin.lock().lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(msg) => handle(store, &msg),
            Err(e) => Some(
                json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32700, "message": e.to_string()}}),
            ),
        };
        if let Some(r) = reply {
            writeln!(out, "{r}")?;
            out.flush()?;
        }
    }
    Ok(())
}
