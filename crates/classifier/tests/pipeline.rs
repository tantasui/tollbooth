//! Ingest → SQLite → API / MCP, with a fake RPC that serves the recorded
//! fixtures in shared/fixtures/rpc-txs. Offline.

use std::cell::RefCell;
use std::path::PathBuf;

use serde_json::{json, Value};
use tollbooth_classifier::api::route;
use tollbooth_classifier::decode::RpcTx;
use tollbooth_classifier::fingerprint::{builtin_channel_wasm, Knowledge};
use tollbooth_classifier::ingest::{ingest, IngestOpts, Mode};
use tollbooth_classifier::registry::{Registry, BUILTIN};
use tollbooth_classifier::rpc::{EventPage, Health, Rpc, RpcError, RpcEvent, Start, TxPage};
use tollbooth_classifier::store::Store;
use tollbooth_classifier::Network;

const NAMES: &[&str] = &[
    "recorded-mpp-session-open-testnet",
    "recorded-mpp-session-close-testnet",
    "recorded-x402-demo-testnet",
    "recorded-normal-transfer-testnet",
    "recorded-escrow-close-testnet",
    "recorded-sponsored-non-payment-testnet",
    "recorded-sponsored-unknown-testnet",
    "recorded-mpp-charge-shape-testnet",
    "recorded-x402-org-facilitator-testnet",
];

fn load() -> Vec<RpcTx> {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../shared/fixtures/rpc-txs");
    let mut v: Vec<RpcTx> = NAMES
        .iter()
        .map(|n| {
            serde_json::from_str(
                &std::fs::read_to_string(dir.join(format!("{n}.json"))).expect("read"),
            )
            .expect("parse")
        })
        .collect();
    v.sort_by_key(|t| t.ledger);
    v
}

/// Serves the fixtures as if they were the whole chain, two per page.
struct FakeRpc {
    txs: Vec<RpcTx>,
    oldest: u32,
    calls: RefCell<Vec<String>>,
}

impl FakeRpc {
    fn new() -> Self {
        let txs = load();
        let oldest = txs[0].ledger;
        Self {
            txs,
            oldest,
            calls: RefCell::new(Vec::new()),
        }
    }
    fn latest(&self) -> u32 {
        self.txs.last().map(|t| t.ledger).unwrap_or(0) + 10
    }
}

impl Rpc for FakeRpc {
    fn get_health(&self) -> Result<Health, RpcError> {
        Ok(Health {
            status: "healthy".into(),
            latest_ledger: self.latest(),
            oldest_ledger: self.oldest,
            ledger_retention_window: 120_960,
        })
    }

    fn get_transactions(&self, start: &Start, limit: u32) -> Result<TxPage, RpcError> {
        self.calls
            .borrow_mut()
            .push(format!("getTransactions {start:?}"));
        let from = match start {
            Start::Ledger(l) => self
                .txs
                .iter()
                .position(|t| t.ledger >= *l)
                .unwrap_or(self.txs.len()),
            Start::Cursor(c) => c
                .parse::<usize>()
                .map_err(|_| RpcError("bad cursor".into()))?,
        };
        let n = (limit as usize).min(2);
        let page: Vec<RpcTx> = self.txs.iter().skip(from).take(n).cloned().collect();
        Ok(TxPage {
            cursor: (from + page.len()).to_string(),
            transactions: page,
            latest_ledger: self.latest(),
            oldest_ledger: Some(self.oldest),
        })
    }

    fn get_transaction(&self, hash: &str) -> Result<Option<RpcTx>, RpcError> {
        self.calls
            .borrow_mut()
            .push(format!("getTransaction {hash}"));
        Ok(self.txs.iter().find(|t| t.tx_hash == hash).cloned())
    }

    fn get_events(
        &self,
        start: u32,
        end: u32,
        contract_ids: &[String],
        topics: &[Vec<String>],
        _cursor: Option<&str>,
        _limit: u32,
    ) -> Result<EventPage, RpcError> {
        self.calls.borrow_mut().push(format!(
            "getEvents {start}-{end} contracts={} topics={}",
            contract_ids.len(),
            topics.len()
        ));
        // Pretend every fixture in the window emitted a matching event; the
        // fingerprints must sort them out.
        let events = self
            .txs
            .iter()
            .filter(|t| t.ledger >= start && t.ledger < end)
            .map(|t| RpcEvent {
                ledger: t.ledger,
                tx_hash: t.tx_hash.clone(),
                contract_id: None,
            })
            .collect();
        Ok(EventPage {
            events,
            latest_ledger: self.latest(),
            cursor: None,
        })
    }

    fn get_ledger_entries(&self, _keys: &[String]) -> Result<Vec<String>, RpcError> {
        Ok(vec![])
    }
}

fn knowledge() -> Knowledge {
    Knowledge {
        registry: Registry::from_json(BUILTIN).expect("registry"),
        channel_wasm: builtin_channel_wasm(),
    }
}

fn opts(mode: Mode) -> IngestOpts {
    IngestOpts {
        network: Network::Testnet,
        mode,
        from: None,
        to: None,
        max_pages: None,
        watch: vec![],
        tokens: vec!["CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA".into()],
        event_window: 1_000_000,
        channels: true,
    }
}

fn get(store: &Store, path: &str) -> (u16, Value) {
    route(store, path)
}

#[test]
fn scan_labels_the_payments_and_resumes_from_the_cursor() {
    let rpc = FakeRpc::new();
    let store = Store::memory().expect("store");
    let k = knowledge();
    let first = rpc.txs[0].ledger;

    // Two pages only, then stop.
    let mut o = opts(Mode::Scan);
    o.from = Some(first);
    o.max_pages = Some(2);
    let r1 = ingest(&rpc, &store, &k, &o, "2026-12-20T00:00:00Z").expect("ingest");
    assert_eq!(r1.txs_seen, 4);
    assert!(r1.stopped.contains("max pages"));

    // Resume with no --from: continues from the stored cursor, sees the rest
    // exactly once.
    let mut o2 = opts(Mode::Scan);
    o2.max_pages = None;
    let r2 = ingest(&rpc, &store, &k, &o2, "2026-12-20T00:01:00Z").expect("resume");
    assert_eq!(r1.txs_seen + r2.txs_seen, NAMES.len() as u64);
    assert!(r2.stopped.contains("caught up"));
    assert!(rpc.calls.borrow().iter().any(|c| c.contains("Cursor")));

    let (status, stats) = get(&store, "/stats?network=testnet");
    assert_eq!(status, 200);
    // open, close, x402 demo, mpp-charge shape, x402.org = 5 labels.
    assert_eq!(stats["count"], 5, "{stats:#}");
    assert_eq!(stats["sponsoredTransfers"]["total"], 4);
    assert_eq!(stats["sponsoredTransfers"]["unlabelled"], 1);
    let (_, high) = get(&store, "/stats?network=testnet&minConfidence=high");
    assert_eq!(high["count"], 1);
    assert_eq!(stats["coverage"][0]["mode"], "scan");
}

#[test]
fn ledgers_outside_retention_are_refused_with_a_reason() {
    let rpc = FakeRpc::new();
    let store = Store::memory().expect("store");
    let mut o = opts(Mode::Scan);
    o.from = Some(rpc.oldest - 1);
    let e = ingest(&rpc, &store, &knowledge(), &o, "now").expect_err("must refuse");
    assert!(e.contains("retention"), "{e}");
}

#[test]
fn scan_stops_at_to() {
    let rpc = FakeRpc::new();
    let store = Store::memory().expect("store");
    let mut o = opts(Mode::Scan);
    o.from = Some(rpc.txs[0].ledger);
    o.to = Some(rpc.txs[2].ledger);
    let r = ingest(&rpc, &store, &knowledge(), &o, "now").expect("ingest");
    assert_eq!(r.txs_seen, 3);
    assert!(r.stopped.contains("--to"));
}

#[test]
fn events_mode_fetches_each_hit_once_and_labels_the_same_way() {
    let rpc = FakeRpc::new();
    let store = Store::memory().expect("store");
    let mut o = opts(Mode::Events);
    o.from = Some(rpc.oldest);
    let r = ingest(&rpc, &store, &knowledge(), &o, "now").expect("ingest");
    assert_eq!(r.txs_seen, NAMES.len() as u64);
    let calls = rpc.calls.borrow();
    // Channel filter (no contract ids) and the payee filter (token ids).
    assert!(calls.iter().any(|c| c.contains("contracts=0 topics=2")));
    assert!(calls.iter().any(|c| c.contains("contracts=1")));
    let fetched: Vec<_> = calls
        .iter()
        .filter(|c| c.starts_with("getTransaction "))
        .collect();
    assert_eq!(fetched.len(), NAMES.len(), "each hash fetched once");
    let (_, stats) = get(&store, "/stats?network=testnet");
    assert_eq!(stats["count"], 5);
}

#[test]
fn api_filters_detail_and_errors() {
    let rpc = FakeRpc::new();
    let store = Store::memory().expect("store");
    let mut o = opts(Mode::Scan);
    o.from = Some(rpc.oldest);
    ingest(&rpc, &store, &knowledge(), &o, "now").expect("ingest");

    let (s, list) = get(&store, "/payments?network=testnet&kind=x402");
    assert_eq!(s, 200);
    let items = list["items"].as_array().expect("items");
    assert_eq!(items.len(), 2);
    assert!(items
        .iter()
        .all(|p| p["kind"] == "x402" && !p["reasons"].as_array().expect("reasons").is_empty()));

    let (_, f) = get(
        &store,
        "/payments?network=testnet&facilitator=x402-org-facilitator-2",
    );
    assert_eq!(f["items"].as_array().map(Vec::len), Some(1));

    let tx = items[0]["txHash"].as_str().expect("hash").to_owned();
    let (s, one) = get(&store, &format!("/payments/{tx}"));
    assert_eq!(s, 200);
    assert_eq!(one["txHash"], json!(tx));

    assert_eq!(get(&store, "/payments/00").0, 404);
    assert_eq!(get(&store, "/nope").0, 404);
    assert_eq!(get(&store, "/stats?network=mars").0, 400);
    assert_eq!(
        get(&store, "/payments?network=testnet&minConfidence=certain").0,
        400
    );

    let (s, c) = get(&store, "/candidates?network=testnet&minTxs=1");
    assert_eq!(s, 200);
    assert!(c["note"].as_str().expect("note").contains("HUMAN"));
    assert!(!c["items"].as_array().expect("items").is_empty());

    // Stats shape the web page relies on.
    let (_, st) = get(&store, "/stats?network=testnet");
    for key in [
        "count",
        "uniquePayers",
        "uniquePayees",
        "daily",
        "byAsset",
        "byFacilitator",
        "byKind",
        "topPayees",
        "topPayers",
        "coverage",
    ] {
        assert!(st.get(key).is_some(), "stats lacks {key}");
    }
}

#[test]
fn mcp_lists_and_calls_tools() {
    let rpc = FakeRpc::new();
    let store = Store::memory().expect("store");
    let mut o = opts(Mode::Scan);
    o.from = Some(rpc.oldest);
    ingest(&rpc, &store, &knowledge(), &o, "now").expect("ingest");

    let h = |m: Value| tollbooth_classifier::mcp::handle(&store, &m);
    let init = h(json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}})).expect("reply");
    assert_eq!(init["result"]["serverInfo"]["name"], "tollbooth-explorer");
    assert!(h(json!({"jsonrpc":"2.0","method":"notifications/initialized"})).is_none());

    let list = h(json!({"jsonrpc":"2.0","id":2,"method":"tools/list"})).expect("reply");
    let names: Vec<&str> = list["result"]["tools"]
        .as_array()
        .expect("tools")
        .iter()
        .filter_map(|t| t["name"].as_str())
        .collect();
    assert_eq!(
        names,
        [
            "explorer_stats",
            "explorer_payments",
            "explorer_payment",
            "explorer_candidates"
        ]
    );

    let call = h(json!({"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"explorer_stats","arguments":{"network":"testnet"}}})).expect("reply");
    assert_eq!(call["result"]["isError"], false);
    let text = call["result"]["content"][0]["text"].as_str().expect("text");
    let v: Value = serde_json::from_str(text).expect("json text");
    assert_eq!(v["count"], 5);

    let bad = h(json!({"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"nope"}}))
        .expect("reply");
    assert_eq!(bad["error"]["code"], -32602);
    let unknown = h(json!({"jsonrpc":"2.0","id":5,"method":"resources/list"})).expect("reply");
    assert_eq!(unknown["error"]["code"], -32601);
}
