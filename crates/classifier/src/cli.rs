//! Command implementations for the `tollbooth-classify` binary.

use std::collections::HashMap;

use crate::api::{parse_network, route};
use crate::contract::Network;
use crate::decode::{decode, rfc3339, RpcTx};
use crate::fingerprint::{builtin_channel_wasm, classify, ChannelWasm, Knowledge};
use crate::ingest::{default_tokens, ingest as run_ingest, IngestOpts, Mode};
use crate::registry::{Registry, BUILTIN};
use crate::rpc::{HttpRpc, Rpc, RpcWasmLookup};
use crate::store::Store;

/// Parsed `--flag value` options (repeatable) and positional arguments.
#[derive(Debug, Default)]
pub struct Args {
    pub flags: HashMap<String, Vec<String>>,
    pub positional: Vec<String>,
}

const BOOL_FLAGS: &[&str] = &["hubble", "no-channels", "horizon"];

impl Args {
    pub fn parse(raw: &[String]) -> Result<Self, String> {
        let mut a = Args::default();
        let mut it = raw.iter();
        while let Some(x) = it.next() {
            if let Some(name) = x.strip_prefix("--") {
                if BOOL_FLAGS.contains(&name) {
                    a.flags
                        .entry(name.to_owned())
                        .or_default()
                        .push("true".into());
                    continue;
                }
                let v = it.next().ok_or_else(|| format!("--{name} needs a value"))?;
                a.flags.entry(name.to_owned()).or_default().push(v.clone());
            } else {
                a.positional.push(x.clone());
            }
        }
        Ok(a)
    }

    pub fn get(&self, k: &str) -> Option<&str> {
        self.flags.get(k).and_then(|v| v.last()).map(String::as_str)
    }

    pub fn all(&self, k: &str) -> Vec<String> {
        self.flags.get(k).cloned().unwrap_or_default()
    }

    fn num(&self, k: &str) -> Result<Option<u32>, String> {
        self.get(k)
            .map(|v| {
                v.parse::<u32>()
                    .map_err(|_| format!("--{k} must be a number"))
            })
            .transpose()
    }

    fn network(&self) -> Result<Network, String> {
        let n = self
            .get("network")
            .ok_or("--network pubnet|testnet is required")?;
        parse_network(n).ok_or_else(|| format!("unknown network {n}"))
    }
}

/// Default RPC per network. Testnet: SDF's public RPC. Pubnet: SDF runs none;
/// this is a free provider listed on
/// https://developers.stellar.org/docs/data/apis/rpc/providers . Override
/// with --rpc or TOLLBOOTH_RPC_PUBNET / TOLLBOOTH_RPC_TESTNET.
pub fn default_rpc(n: Network) -> String {
    let (var, url) = match n {
        Network::Pubnet => ("TOLLBOOTH_RPC_PUBNET", "https://rpc.lightsail.network/"),
        Network::Testnet => (
            "TOLLBOOTH_RPC_TESTNET",
            "https://soroban-testnet.stellar.org",
        ),
    };
    std::env::var(var).unwrap_or_else(|_| url.to_owned())
}

fn rpc_for(a: &Args, n: Network) -> Result<HttpRpc, String> {
    let url = a
        .get("rpc")
        .map(str::to_owned)
        .unwrap_or_else(|| default_rpc(n));
    HttpRpc::new(&url).map_err(|e| e.to_string())
}

pub fn knowledge(a: &Args) -> Result<Knowledge, String> {
    let text = match a.get("registry") {
        Some(p) => std::fs::read_to_string(p).map_err(|e| format!("{p}: {e}"))?,
        None => BUILTIN.to_owned(),
    };
    let registry = Registry::from_json(&text).map_err(|e| format!("registry: {e}"))?;
    let mut channel_wasm = builtin_channel_wasm();
    for h in a.all("channel-wasm") {
        if h.len() != 64 || !h.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(format!("--channel-wasm {h}: expected 64 hex characters"));
        }
        channel_wasm.push(ChannelWasm {
            hash: h.to_lowercase(),
            confidence: crate::contract::Confidence::Medium,
            source: "--channel-wasm (given on the command line)".into(),
        });
    }
    Ok(Knowledge {
        registry,
        channel_wasm,
    })
}

fn db(a: &Args) -> Result<Store, String> {
    Store::open(a.get("db").unwrap_or("explorer.sqlite"))
}

fn now() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    rfc3339(secs)
}

fn print_json(v: &impl serde::Serialize) -> Result<(), String> {
    println!(
        "{}",
        serde_json::to_string_pretty(v).map_err(|e| e.to_string())?
    );
    Ok(())
}

/// One transaction from RPC, or from Horizon with --horizon / --horizon-url (for ones past RPC
/// retention; Horizon gives no meta, so no events).
fn uses_horizon(a: &Args) -> bool {
    a.get("horizon-url").is_some() || a.get("horizon").is_some()
}

fn get_tx(a: &Args, n: Network, rpc: &HttpRpc, hash: &str) -> Result<Option<RpcTx>, String> {
    let horizon = a
        .get("horizon-url")
        .or_else(|| a.get("horizon").map(|_| crate::horizon::default_horizon(n)));
    match horizon {
        Some(url) => crate::horizon::get_transaction(url, hash),
        None => rpc.get_transaction(hash),
    }
    .map_err(|e| e.to_string())
}

pub fn fetch_tx(a: &Args) -> Result<(), String> {
    let n = a.network()?;
    let rpc = rpc_for(a, n)?;
    let hash = a.positional.first().ok_or("give a transaction hash")?;
    let tx = get_tx(a, n, &rpc, hash)?.ok_or(if uses_horizon(a) {
        "not found on Horizon (wrong network?)"
    } else {
        "not found (outside this RPC's retention? try --horizon)"
    })?;
    print_json(&tx)
}

pub fn classify_tx(a: &Args) -> Result<(), String> {
    let n = a.network()?;
    let rpc = rpc_for(a, n)?;
    let k = knowledge(a)?;
    let lookup = RpcWasmLookup { rpc: &rpc };
    let mut out = Vec::new();
    for hash in &a.positional {
        let Some(tx) = get_tx(a, n, &rpc, hash)? else {
            out.push(serde_json::json!({"txHash": hash, "error": "not found"}));
            continue;
        };
        let facts = decode(&tx, n).map_err(|e| e.to_string())?;
        let o = classify(&facts, &k, &lookup);
        out.push(serde_json::json!({
            "txHash": hash,
            "payment": o.payment,
            "sponsoredTransfer": o.sponsored.map(|s| serde_json::json!({"submitter": s.fee_source.unwrap_or(s.source), "payer": s.payer, "payee": s.payee})),
            "facts": {"source": facts.source, "feeSource": facts.fee_source, "ops": facts.op_count,
                      "invokes": facts.invokes.iter().map(|i| format!("{}.{}", i.contract, i.function)).collect::<Vec<_>>(),
                      "transfers": facts.transfers.len(),
                      "touchedInstances": facts.touched_instances.iter().map(|c| format!("{} wasm {}", c.contract, c.wasm_hash)).collect::<Vec<_>>(),
                      "invokedWasm": facts.invokes.iter().map(|i| (i.contract.clone(), crate::fingerprint::WasmLookup::wasm_hash(&lookup, n, &i.contract))).collect::<Vec<_>>(),
                      "createdContracts": facts.created_contracts.iter().map(|c| format!("{} wasm {}", c.contract, c.wasm_hash)).collect::<Vec<_>>()},
        }));
    }
    print_json(&out)
}

const HUBBLE: &str = "Backfill from SDF's Hubble dataset (BigQuery) is not wired in yet.
Hubble holds full history in `crypto-stellar.crypto_stellar` (see
https://developers.stellar.org/docs/data/analytics/hubble). It needs a Google
Cloud project with billing. The plan: export history_transactions rows
(tx_envelope, tx_result, tx_meta) for a ledger range to JSON lines with the
same field names as RPC (envelopeXdr, resultXdr, resultMetaXdr, ledger,
txHash, createdAt) and feed them to the same decoder.";

pub fn ingest(a: &Args) -> Result<(), String> {
    if a.get("hubble").is_some() {
        println!("{HUBBLE}");
        return Ok(());
    }
    let n = a.network()?;
    let horizon = a.get("mode") == Some("horizon");
    let mode = match a.get("mode").unwrap_or("scan") {
        "scan" | "horizon" => Mode::Scan,
        "events" => Mode::Events,
        m => return Err(format!("unknown --mode {m}")),
    };
    let rpc = rpc_for(a, n)?;
    let store = db(a)?;
    let k = knowledge(a)?;
    let tokens = {
        let t = a.all("token");
        if t.is_empty() {
            default_tokens(n)
        } else {
            t
        }
    };
    let opts = IngestOpts {
        network: n,
        mode,
        from: a.num("from")?,
        to: a.num("to")?,
        max_pages: a.num("max-pages")?,
        watch: a.all("watch"),
        tokens,
        event_window: a.num("event-window")?.unwrap_or(2000),
        channels: a.get("no-channels").is_none(),
    };
    if horizon {
        let base = a
            .get("horizon-url")
            .unwrap_or(crate::horizon::default_horizon(n))
            .to_owned();
        let h = crate::horizon::HttpHorizon { base };
        let lookup = crate::ingest::CachedLookup {
            rpc: &rpc,
            store: &store,
        };
        let r = crate::ingest::ingest_horizon(&h, &store, &k, &opts, &lookup, &now())?;
        return print_json(&r);
    }
    let r = run_ingest(&rpc, &store, &k, &opts, &now())?;
    print_json(&r)
}

pub fn serve(a: &Args) -> Result<(), String> {
    let store = db(a)?;
    let port = a.num("port")?.unwrap_or(8790);
    let host = a.get("host").unwrap_or("127.0.0.1");
    let server = tiny_http::Server::http(format!("{host}:{port}")).map_err(|e| e.to_string())?;
    eprintln!("tollbooth explorer API on http://{host}:{port} (/stats, /payments, /payments/<tx>, /candidates)");
    for req in server.incoming_requests() {
        let (status, body) = if *req.method() == tiny_http::Method::Get {
            route(&store, req.url())
        } else {
            (405, serde_json::json!({"error": "GET only"}))
        };
        let mut resp = tiny_http::Response::from_string(body.to_string()).with_status_code(status);
        for (k, v) in [
            ("Content-Type", "application/json"),
            ("Access-Control-Allow-Origin", "*"),
        ] {
            if let Ok(h) = tiny_http::Header::from_bytes(k.as_bytes(), v.as_bytes()) {
                resp = resp.with_header(h);
            }
        }
        let _ = req.respond(resp);
    }
    Ok(())
}

pub fn mcp(a: &Args) -> Result<(), String> {
    let store = db(a)?;
    crate::mcp::run_stdio(&store).map_err(|e| e.to_string())
}

pub fn candidates(a: &Args) -> Result<(), String> {
    let store = db(a)?;
    let n = a
        .get("network")
        .and_then(parse_network)
        .unwrap_or(Network::Pubnet);
    let k = knowledge(a)?;
    let min = a.num("min-txs")?.unwrap_or(3);
    let mut items = store.candidates(n, min)?;
    // Mark which candidates are already in the registry.
    for it in &mut items {
        if let Some(s) = it
            .get("submitter")
            .and_then(|v| v.as_str())
            .map(str::to_owned)
        {
            let known = k.registry.lookup(n, &s).map(|e| e.id.clone());
            it["inRegistry"] = serde_json::json!(known);
        }
    }
    print_json(&serde_json::json!({
        "network": n,
        "note": "Proposals for HUMAN review. These accounts paid fees for transfers someone else authorized. That fits an x402 facilitator, but also wallets with fee sponsorship, relayers, and other services. Add one to shared/facilitators.json only with a public source URL where the address is published.",
        "candidates": items,
    }))
}

/// Snapshot of /stats and /payments for one network, for the web page when
/// no live API is configured.
pub fn export(a: &Args) -> Result<(), String> {
    let store = db(a)?;
    let n = a.network()?;
    let mut f = crate::store::PaymentFilter::new(n);
    f.limit = a.num("limit")?.unwrap_or(u32::MAX);
    let payments = store.payments(&f)?;
    let stats = store.stats(n, "low")?;
    print_json(&serde_json::json!({
        "generatedAt": now(),
        "network": n,
        "stats": stats,
        "payments": payments,
    }))
}
