//! Horizon backfill (`ingest --mode horizon`) with a fake Horizon that serves the two
//! recorded mainnet transactions. The payments-page records are synthetic, shaped like
//! Horizon's `/accounts/<id>/payments` records. Offline.

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;

use serde_json::{json, Value};
use tollbooth_classifier::decode::RpcTx;
use tollbooth_classifier::fingerprint::{builtin_channel_wasm, Knowledge, NoLookup};
use tollbooth_classifier::horizon::{incoming_invoke, HorizonSource};
use tollbooth_classifier::ingest::{ingest_horizon, IngestOpts, Mode};
use tollbooth_classifier::registry::{Registry, BUILTIN};
use tollbooth_classifier::rpc::RpcError;
use tollbooth_classifier::store::Store;
use tollbooth_classifier::Network;

const NIRIUM: &str = "GCLBBPON256CV7ATEHM5B54BOKNC7GX53MBINJ42MHVXGDMMZ3ZWKBHP";
const PAYMENT: &str = "recorded-x402-nirium-horizon-pubnet";
const ESCROW: &str = "recorded-escrow-release-to-x402-payee-horizon-pubnet";

fn fixture(name: &str) -> RpcTx {
    let p = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../shared/fixtures/rpc-txs")
        .join(format!("{name}.json"));
    serde_json::from_str(&std::fs::read_to_string(p).expect("read")).expect("parse")
}

fn record(token: usize, kind: &str, ok: bool, hash: &str, to: &str) -> Value {
    json!({
        "paging_token": token.to_string(),
        "type": kind,
        "transaction_successful": ok,
        "transaction_hash": hash,
        "asset_balance_changes": [{"type": "transfer", "from": "GAAA", "to": to, "amount": "0.05"}],
    })
}

struct FakeHorizon {
    pages: HashMap<String, Vec<Vec<Value>>>,
    txs: HashMap<String, RpcTx>,
    tx_calls: RefCell<Vec<String>>,
}

impl HorizonSource for FakeHorizon {
    fn payments_page(&self, account: &str, cursor: Option<&str>) -> Result<Vec<Value>, RpcError> {
        let pages = self.pages.get(account).cloned().unwrap_or_default();
        let i = match cursor {
            None => 0,
            // The cursor is the last record's paging token; pages are 200 records long.
            Some(c) => c.parse::<usize>().expect("token") / 200 + 1,
        };
        Ok(pages.get(i).cloned().unwrap_or_default())
    }
    fn transaction(&self, hash: &str) -> Result<Option<RpcTx>, RpcError> {
        self.tx_calls.borrow_mut().push(hash.to_owned());
        Ok(self.txs.get(hash).cloned())
    }
}

fn opts() -> IngestOpts {
    IngestOpts {
        network: Network::Pubnet,
        mode: Mode::Scan,
        from: None,
        to: None,
        max_pages: None,
        watch: Vec::new(),
        tokens: Vec::new(),
        event_window: 2000,
        channels: false,
    }
}

#[test]
fn backfills_the_whole_history_of_registered_payees() {
    let pay = fixture(PAYMENT);
    let esc = fixture(ESCROW);
    // Page 1: 199 classic payments, then the escrow release (200 records, so page 2 is read).
    // Page 2: an outgoing transfer, a failed call, the x402 payment, and the payment again.
    let mut p1: Vec<Value> = (0..199)
        .map(|i| record(i, "payment", true, &format!("{i:064x}"), NIRIUM))
        .collect();
    p1.push(record(
        199,
        "invoke_host_function",
        true,
        &esc.tx_hash,
        NIRIUM,
    ));
    let p2 = vec![
        record(
            200,
            "invoke_host_function",
            true,
            &"b".repeat(64),
            "GSOMEONEELSE",
        ),
        record(201, "invoke_host_function", false, &"c".repeat(64), NIRIUM),
        record(202, "invoke_host_function", true, &pay.tx_hash, NIRIUM),
        record(203, "invoke_host_function", true, &pay.tx_hash, NIRIUM),
    ];
    let h = FakeHorizon {
        pages: HashMap::from([(NIRIUM.to_owned(), vec![p1, p2])]),
        txs: HashMap::from([
            (pay.tx_hash.clone(), pay.clone()),
            (esc.tx_hash.clone(), esc.clone()),
        ]),
        tx_calls: RefCell::new(Vec::new()),
    };
    let k = Knowledge {
        registry: Registry::from_json(BUILTIN).expect("registry"),
        channel_wasm: builtin_channel_wasm(),
    };
    let store = Store::memory().expect("store");
    let r =
        ingest_horizon(&h, &store, &k, &opts(), &NoLookup, "2026-12-20T00:00:00Z").expect("ingest");

    // Only incoming, successful contract calls are fetched, each once.
    assert_eq!(
        *h.tx_calls.borrow(),
        vec![esc.tx_hash.clone(), pay.tx_hash.clone()]
    );
    assert_eq!(r.txs_seen, 2);
    assert_eq!(r.payments, 1, "the escrow release is not a payment");
    assert_eq!((r.from_ledger, r.to_ledger), (esc.ledger, pay.ledger));
    // Two registry payees on pubnet, each with at least one page.
    assert!(r.pages >= 3, "pages {}", r.pages);

    let s = store.stats(Network::Pubnet, "low").expect("stats");
    assert_eq!(s["count"], 1);
    let cov = s["coverage"].as_array().expect("coverage");
    assert_eq!(cov.len(), 1);
    assert_eq!(cov[0]["mode"], "horizon");

    // Idempotent: running again changes nothing.
    ingest_horizon(&h, &store, &k, &opts(), &NoLookup, "2026-12-20T01:00:00Z").expect("again");
    assert_eq!(
        store.stats(Network::Pubnet, "low").expect("stats")["count"],
        1
    );
}

#[test]
fn incoming_invoke_filters_records() {
    let h = "a".repeat(64);
    assert_eq!(
        incoming_invoke(&record(1, "invoke_host_function", true, &h, NIRIUM), NIRIUM),
        Some(h.clone())
    );
    assert_eq!(
        incoming_invoke(&record(1, "payment", true, &h, NIRIUM), NIRIUM),
        None
    );
    assert_eq!(
        incoming_invoke(
            &record(1, "invoke_host_function", false, &h, NIRIUM),
            NIRIUM
        ),
        None
    );
    assert_eq!(
        incoming_invoke(
            &record(1, "invoke_host_function", true, &h, "GOTHER"),
            NIRIUM
        ),
        None
    );
    assert_eq!(
        incoming_invoke(
            &json!({"type": "invoke_host_function", "transaction_successful": true}),
            NIRIUM
        ),
        None
    );
}
