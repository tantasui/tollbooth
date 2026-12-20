//! Ingest: Stellar RPC → decode → classify → SQLite.
//!
//! Two modes:
//! - `scan`: every transaction via `getTransactions`, paginated by cursor and
//!   resumable. Complete, but mainnet carries 200+ transactions per ledger.
//! - `events`: `getEvents` for SAC/SEP-41 `transfer` events whose `to` is a
//!   watched payee (registry x402-payee / mpp-service entries plus `--watch`),
//!   then `getTransaction` for each hit. Cheap enough to cover RPC's whole
//!   retention window, but it only finds payments to payees we already know.
//!
//! RPC keeps a limited window (the stock default is 120 960 ledgers, about
//! 7 days). For older payments to known payees, [`ingest_horizon`] reads their whole
//! history from Horizon; a full backfill needs Hubble (see `--hubble`).

use std::collections::BTreeSet;

use stellar_xdr::{Limits, ScAddress, ScSymbol, ScVal, WriteXdr};

use crate::contract::{FacilitatorRole, Network};
use crate::decode::{decode, RpcTx};
use crate::fingerprint::{classify, Knowledge, WasmLookup};
use crate::rpc::{Rpc, RpcWasmLookup, Start};
use crate::store::Store;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Scan,
    Events,
}

impl Mode {
    pub fn as_str(self) -> &'static str {
        match self {
            Mode::Scan => "scan",
            Mode::Events => "events",
        }
    }
}

#[derive(Debug, Clone)]
pub struct IngestOpts {
    pub network: Network,
    pub mode: Mode,
    pub from: Option<u32>,
    pub to: Option<u32>,
    pub max_pages: Option<u32>,
    /// Extra payee addresses to watch in events mode.
    pub watch: Vec<String>,
    /// Token contracts to watch in events mode.
    pub tokens: Vec<String>,
    /// Ledgers per getEvents window (shrinks on provider limits).
    pub event_window: u32,
    /// Events mode: also look for one-way-channel `open` / `close` events.
    pub channels: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IngestReport {
    pub from_ledger: u32,
    pub to_ledger: u32,
    pub txs_seen: u64,
    pub decode_errors: u64,
    pub payments: u64,
    pub sponsored_transfers: u64,
    pub pages: u32,
    pub stopped: String,
}

/// USDC SAC per network (from the Stellar x402 docs and `@x402/stellar`).
pub fn default_tokens(n: Network) -> Vec<String> {
    match n {
        Network::Pubnet => vec!["CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75".into()],
        Network::Testnet => vec![
            "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA".into(),
            // Native XLM SAC on testnet (used by the MPP demo's channels).
            "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC".into(),
        ],
    }
}

/// Wasm lookup that asks the store's cache first, then RPC.
pub struct CachedLookup<'a, R: Rpc> {
    pub rpc: &'a R,
    pub store: &'a Store,
}

impl<R: Rpc> WasmLookup for CachedLookup<'_, R> {
    fn wasm_hash(&self, network: Network, contract: &str) -> Option<String> {
        if let Ok(Some(cached)) = self.store.cached_wasm(network, contract) {
            return cached;
        }
        let h = RpcWasmLookup { rpc: self.rpc }.wasm_hash(network, contract);
        let _ = self.store.cache_wasm(network, contract, h.as_deref());
        h
    }
}

fn process(
    tx: &RpcTx,
    network: Network,
    k: &Knowledge,
    lookup: &dyn WasmLookup,
    store: &Store,
    r: &mut IngestReport,
) -> Result<(), String> {
    r.txs_seen += 1;
    let facts = match decode(tx, network) {
        Ok(f) => f,
        Err(_) => {
            r.decode_errors += 1;
            return Ok(());
        }
    };
    let out = classify(&facts, k, lookup);
    if let Some(s) = &out.sponsored {
        store.put_sponsored(s, out.payment.is_some())?;
        r.sponsored_transfers += 1;
    }
    if let Some(p) = &out.payment {
        store.put_payment(p)?;
        r.payments += 1;
    }
    Ok(())
}

pub fn ingest<R: Rpc>(
    rpc: &R,
    store: &Store,
    k: &Knowledge,
    o: &IngestOpts,
    now: &str,
) -> Result<IngestReport, String> {
    let health = rpc.get_health().map_err(|e| e.to_string())?;
    let lookup = CachedLookup { rpc, store };
    let mut r = IngestReport::default();
    if let Some(from) = o.from {
        if from < health.oldest_ledger {
            return Err(format!(
                "ledger {from} is older than this RPC's retention (oldest {}, window {} ledgers). RPC keeps only recent history; for older data see --hubble.",
                health.oldest_ledger, health.ledger_retention_window
            ));
        }
    }
    match o.mode {
        Mode::Scan => scan(rpc, store, k, o, &lookup, &health, &mut r)?,
        Mode::Events => events(rpc, store, k, o, &lookup, &health, &mut r)?,
    }
    store.log_scan(
        o.network,
        o.mode.as_str(),
        r.from_ledger,
        r.to_ledger,
        r.txs_seen,
        now,
    )?;
    Ok(r)
}

fn scan<R: Rpc>(
    rpc: &R,
    store: &Store,
    k: &Knowledge,
    o: &IngestOpts,
    lookup: &dyn WasmLookup,
    health: &crate::rpc::Health,
    r: &mut IngestReport,
) -> Result<(), String> {
    let mut start = match (o.from, store.cursor(o.network, "scan")?) {
        (Some(l), _) => Start::Ledger(l),
        (None, Some((Some(c), _))) => Start::Cursor(c),
        (None, Some((None, l))) => Start::Ledger(l + 1),
        // Nothing stored: start one hour (720 ledgers) back.
        (None, None) => Start::Ledger(
            health
                .latest_ledger
                .saturating_sub(720)
                .max(health.oldest_ledger),
        ),
    };
    r.from_ledger = match &start {
        Start::Ledger(l) => *l,
        Start::Cursor(_) => store.cursor(o.network, "scan")?.map(|c| c.1).unwrap_or(0),
    };
    let to = o.to.unwrap_or(u32::MAX);
    loop {
        if o.max_pages.is_some_and(|m| r.pages >= m) {
            r.stopped = "max pages reached; run again to resume".into();
            break;
        }
        let page = rpc
            .get_transactions(&start, 200)
            .map_err(|e| e.to_string())?;
        r.pages += 1;
        let mut past_end = false;
        let mut last = r.to_ledger;
        for tx in &page.transactions {
            if tx.ledger > to {
                past_end = true;
                break;
            }
            process(tx, o.network, k, lookup, store, r)?;
            last = last.max(tx.ledger);
        }
        r.to_ledger = last;
        if past_end {
            store.set_cursor(o.network, "scan", None, to)?;
            r.to_ledger = to;
            r.stopped = format!("reached --to {to}");
            break;
        }
        store.set_cursor(o.network, "scan", Some(&page.cursor), last)?;
        if page.transactions.is_empty() {
            r.stopped = format!("caught up with the latest ledger {}", page.latest_ledger);
            break;
        }
        start = Start::Cursor(page.cursor.clone());
    }
    Ok(())
}

fn symbol_topic(s: &str) -> Result<String, String> {
    let sym = ScSymbol(s.try_into().map_err(|_| "bad symbol".to_string())?);
    ScVal::Symbol(sym)
        .to_xdr_base64(Limits::none())
        .map_err(|e| e.to_string())
}

fn address_topic(a: &str) -> Result<String, String> {
    let addr: ScAddress = a
        .parse()
        .map_err(|_| format!("not a Stellar address: {a}"))?;
    ScVal::Address(addr)
        .to_xdr_base64(Limits::none())
        .map_err(|e| e.to_string())
}

/// Payees to watch: registry x402-payee / mpp-service entries + extras.
/// Backfill from Horizon: the full history of contract-call transfers to each watched payee
/// (registry `x402-payee` / `mpp-service` entries plus `--watch`), however old. Horizon gives
/// no result meta, so labels rest on the call and its auth entries. Idempotent: re-running
/// replaces the same rows. Coverage is logged as mode `horizon`.
pub fn ingest_horizon<H: crate::horizon::HorizonSource>(
    h: &H,
    store: &Store,
    k: &Knowledge,
    o: &IngestOpts,
    lookup: &dyn WasmLookup,
    now: &str,
) -> Result<IngestReport, String> {
    let payees = watch_list(k, o);
    if payees.is_empty() {
        return Err(
            "horizon mode needs payees: none in the registry for this network; pass --watch G…"
                .into(),
        );
    }
    let mut r = IngestReport::default();
    let (mut lo, mut hi) = (u32::MAX, 0u32);
    let mut seen: BTreeSet<String> = BTreeSet::new();
    'payees: for payee in &payees {
        let mut cursor: Option<String> = None;
        loop {
            if o.max_pages.is_some_and(|m| r.pages >= m) {
                r.stopped = "max pages reached; history may be incomplete".into();
                break 'payees;
            }
            let page = h
                .payments_page(payee, cursor.as_deref())
                .map_err(|e| e.to_string())?;
            r.pages += 1;
            for rec in &page {
                let Some(hash) = crate::horizon::incoming_invoke(rec, payee) else {
                    continue;
                };
                if !seen.insert(hash.clone()) {
                    continue;
                }
                let Some(tx) = h.transaction(&hash).map_err(|e| e.to_string())? else {
                    continue;
                };
                lo = lo.min(tx.ledger);
                hi = hi.max(tx.ledger);
                process(&tx, o.network, k, lookup, store, &mut r)?;
            }
            match page
                .last()
                .and_then(|p| p.get("paging_token"))
                .and_then(|t| t.as_str())
            {
                Some(t) if page.len() >= 200 => cursor = Some(t.to_owned()),
                _ => break,
            }
        }
    }
    if r.stopped.is_empty() {
        r.stopped = format!("full history of {} watched payee(s)", payees.len());
    }
    if hi > 0 {
        r.from_ledger = lo;
        r.to_ledger = hi;
    }
    store.log_scan(
        o.network,
        "horizon",
        r.from_ledger,
        r.to_ledger,
        r.txs_seen,
        now,
    )?;
    Ok(r)
}

pub fn watch_list(k: &Knowledge, o: &IngestOpts) -> Vec<String> {
    let mut set: BTreeSet<String> = o.watch.iter().cloned().collect();
    for e in k.registry.entries(o.network) {
        if matches!(
            e.role,
            FacilitatorRole::X402Payee | FacilitatorRole::MppService
        ) {
            set.insert(e.address.clone());
        }
    }
    set.into_iter().collect()
}

fn events<R: Rpc>(
    rpc: &R,
    store: &Store,
    k: &Knowledge,
    o: &IngestOpts,
    lookup: &dyn WasmLookup,
    health: &crate::rpc::Health,
    r: &mut IngestReport,
) -> Result<(), String> {
    let payees = watch_list(k, o);
    if payees.is_empty() && !o.channels {
        return Err("events mode needs payees to watch: none in the registry for this network; pass --watch G…".into());
    }
    let transfer = symbol_topic("transfer")?;
    // (contract ids, topic filters). One filter per payee:
    // ["transfer", *, <payee>, **] on the watched tokens. getEvents allows up
    // to 5 topic filters per filter object.
    let mut topic_sets: Vec<(Vec<String>, Vec<Vec<String>>)> = Vec::new();
    if o.channels {
        // The one-way-channel contract emits `open` from its constructor and
        // `close` from close()/close_start(); any contract may emit events
        // with these names, so hits are only candidates for the fingerprints.
        topic_sets.push((
            Vec::new(),
            vec![
                vec![symbol_topic("open")?, "**".into()],
                vec![symbol_topic("close")?, "**".into()],
            ],
        ));
    }
    for chunk in payees.chunks(5) {
        let mut ts = Vec::new();
        for p in chunk {
            ts.push(vec![
                transfer.clone(),
                "*".into(),
                address_topic(p)?,
                "**".into(),
            ]);
        }
        topic_sets.push((o.tokens.clone(), ts));
    }
    let from = match (o.from, store.cursor(o.network, "events")?) {
        (Some(l), _) => l,
        // The oldest ledger moves while we run; keep a margin.
        (None, Some((_, l))) => (l + 1).max(health.oldest_ledger + 50),
        (None, None) => health.oldest_ledger + 50,
    };
    let end =
        o.to.unwrap_or(health.latest_ledger)
            .min(health.latest_ledger);
    r.from_ledger = from;
    r.to_ledger = from;
    let mut s = from;
    let mut window = o.event_window.max(10);
    let mut hashes: BTreeSet<String> = BTreeSet::new();
    while s < end {
        if o.max_pages.is_some_and(|m| r.pages >= m) {
            r.stopped = "max pages reached; run again to resume".into();
            break;
        }
        let e = (s + window).min(end);
        let mut ok = true;
        for (contract_ids, topics) in &topic_sets {
            let mut cursor: Option<String> = None;
            loop {
                match rpc.get_events(s, e, contract_ids, topics, cursor.as_deref(), 1000) {
                    Ok(page) => {
                        r.pages += 1;
                        let n = page.events.len();
                        for ev in page.events {
                            hashes.insert(ev.tx_hash);
                        }
                        if n < 1000 {
                            break;
                        }
                        cursor = page.cursor;
                    }
                    Err(err) if err.0.contains("limit") && window > 10 => {
                        ok = false;
                        break;
                    }
                    Err(err) => return Err(err.to_string()),
                }
            }
            if !ok {
                break;
            }
        }
        if !ok {
            window = (window / 2).max(10);
            continue;
        }
        for h in std::mem::take(&mut hashes) {
            if let Some(tx) = rpc.get_transaction(&h).map_err(|e| e.to_string())? {
                process(&tx, o.network, k, lookup, store, r)?;
            }
        }
        store.set_cursor(o.network, "events", None, e)?;
        r.to_ledger = e;
        s = e;
    }
    if r.stopped.is_empty() {
        r.stopped = format!("reached ledger {end}");
    }
    Ok(())
}
