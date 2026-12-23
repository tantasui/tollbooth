//! SQLite storage for classified payments, sponsored transfers (candidate
//! input), ingest cursors and scan coverage.

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

use crate::contract::{ClassifiedPayment, Network};
use crate::fingerprint::SponsoredTransfer;

pub struct Store {
    pub conn: Connection,
}

pub type Result<T> = std::result::Result<T, String>;

fn e(x: rusqlite::Error) -> String {
    format!("sqlite: {x}")
}

pub fn net_str(n: Network) -> &'static str {
    match n {
        Network::Pubnet => "stellar:pubnet",
        Network::Testnet => "stellar:testnet",
    }
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS payments (
  tx_hash TEXT NOT NULL, network TEXT NOT NULL, ledger INTEGER NOT NULL,
  closed_at TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL,
  confidence TEXT NOT NULL, payer TEXT NOT NULL, payee TEXT NOT NULL,
  submitter TEXT NOT NULL, asset TEXT NOT NULL, amount TEXT NOT NULL,
  amount_num REAL NOT NULL, facilitator TEXT, json TEXT NOT NULL,
  PRIMARY KEY (network, tx_hash));
CREATE INDEX IF NOT EXISTS payments_day ON payments(network, day);
CREATE TABLE IF NOT EXISTS sponsored (
  tx_hash TEXT NOT NULL, network TEXT NOT NULL, ledger INTEGER NOT NULL,
  closed_at TEXT NOT NULL, source TEXT NOT NULL, fee_source TEXT,
  submitter TEXT NOT NULL, payer TEXT NOT NULL, payee TEXT NOT NULL,
  asset TEXT NOT NULL, amount TEXT NOT NULL, labelled INTEGER NOT NULL,
  fee_bump_only INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (network, tx_hash));
CREATE TABLE IF NOT EXISTS cursors (
  network TEXT NOT NULL, mode TEXT NOT NULL, cursor TEXT, last_ledger INTEGER NOT NULL,
  PRIMARY KEY (network, mode));
CREATE TABLE IF NOT EXISTS scans (
  network TEXT NOT NULL, mode TEXT NOT NULL, from_ledger INTEGER NOT NULL,
  to_ledger INTEGER NOT NULL, txs_seen INTEGER NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS wasm_cache (
  network TEXT NOT NULL, contract TEXT NOT NULL, wasm_hash TEXT,
  PRIMARY KEY (network, contract));
";

/// Columns added after the first release of the schema.
fn migrate(conn: &Connection) -> Result<()> {
    let has: bool = conn
        .prepare("SELECT 1 FROM pragma_table_info('sponsored') WHERE name='fee_bump_only'")
        .and_then(|mut s| s.exists([]))
        .map_err(e)?;
    if !has {
        conn.execute_batch(
            "ALTER TABLE sponsored ADD COLUMN fee_bump_only INTEGER NOT NULL DEFAULT 0;",
        )
        .map_err(e)?;
    }
    // The first schema keyed cursors by network alone, so an events run and a scan run on the
    // same network overwrote each other's position. Re-key by (network, mode), keeping the rows.
    let keyed_by_network_only: bool = conn
        .prepare("SELECT 1 FROM pragma_table_info('cursors') WHERE name='mode' AND pk=0")
        .and_then(|mut s| s.exists([]))
        .map_err(e)?;
    if keyed_by_network_only {
        conn.execute_batch(
            "BEGIN;
             ALTER TABLE cursors RENAME TO cursors_old;
             CREATE TABLE cursors (
               network TEXT NOT NULL, mode TEXT NOT NULL, cursor TEXT, last_ledger INTEGER NOT NULL,
               PRIMARY KEY (network, mode));
             INSERT INTO cursors SELECT network, mode, cursor, last_ledger FROM cursors_old;
             DROP TABLE cursors_old;
             COMMIT;",
        )
        .map_err(e)?;
    }
    Ok(())
}

impl Store {
    pub fn open(path: &str) -> Result<Self> {
        let conn = Connection::open(path).map_err(e)?;
        conn.execute_batch(SCHEMA).map_err(e)?;
        migrate(&conn)?;
        Ok(Self { conn })
    }

    pub fn memory() -> Result<Self> {
        let conn = Connection::open_in_memory().map_err(e)?;
        conn.execute_batch(SCHEMA).map_err(e)?;
        Ok(Self { conn })
    }

    pub fn put_payment(&self, p: &ClassifiedPayment) -> Result<()> {
        let json = serde_json::to_string(p).map_err(|x| x.to_string())?;
        let kind = serde_json::to_value(p.kind).map_err(|x| x.to_string())?;
        let conf = serde_json::to_value(p.confidence).map_err(|x| x.to_string())?;
        self.conn
            .execute(
                "INSERT OR REPLACE INTO payments VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)",
                params![
                    p.tx_hash,
                    net_str(p.network),
                    p.ledger,
                    p.closed_at,
                    p.closed_at.get(..10).unwrap_or(""),
                    kind.as_str().unwrap_or(""),
                    conf.as_str().unwrap_or(""),
                    p.payer,
                    p.payee,
                    p.submitter,
                    p.asset,
                    p.amount,
                    p.amount.parse::<f64>().unwrap_or(0.0),
                    p.facilitator,
                    json
                ],
            )
            .map_err(e)?;
        Ok(())
    }

    pub fn put_sponsored(&self, s: &SponsoredTransfer, labelled: bool) -> Result<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO sponsored VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)",
                params![
                    s.tx_hash,
                    net_str(s.network),
                    s.ledger,
                    s.closed_at,
                    s.source,
                    s.fee_source,
                    s.fee_source.as_deref().unwrap_or(&s.source),
                    s.payer,
                    s.payee,
                    s.asset,
                    s.amount,
                    labelled as i64,
                    s.fee_bump_only as i64
                ],
            )
            .map_err(e)?;
        Ok(())
    }

    pub fn cursor(&self, n: Network, mode: &str) -> Result<Option<(Option<String>, u32)>> {
        self.conn
            .query_row(
                "SELECT cursor, last_ledger FROM cursors WHERE network=?1 AND mode=?2",
                params![net_str(n), mode],
                |r| Ok((r.get::<_, Option<String>>(0)?, r.get::<_, u32>(1)?)),
            )
            .optional()
            .map_err(e)
    }

    pub fn set_cursor(
        &self,
        n: Network,
        mode: &str,
        cursor: Option<&str>,
        last_ledger: u32,
    ) -> Result<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO cursors VALUES (?1,?2,?3,?4)",
                params![net_str(n), mode, cursor, last_ledger],
            )
            .map_err(e)?;
        Ok(())
    }

    pub fn log_scan(
        &self,
        n: Network,
        mode: &str,
        from: u32,
        to: u32,
        txs: u64,
        at: &str,
    ) -> Result<()> {
        self.conn
            .execute(
                "INSERT INTO scans VALUES (?1,?2,?3,?4,?5,?6)",
                params![net_str(n), mode, from, to, txs as i64, at],
            )
            .map_err(e)?;
        Ok(())
    }

    pub fn cached_wasm(&self, n: Network, contract: &str) -> Result<Option<Option<String>>> {
        self.conn
            .query_row(
                "SELECT wasm_hash FROM wasm_cache WHERE network=?1 AND contract=?2",
                params![net_str(n), contract],
                |r| r.get::<_, Option<String>>(0),
            )
            .optional()
            .map_err(e)
    }

    pub fn cache_wasm(&self, n: Network, contract: &str, hash: Option<&str>) -> Result<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO wasm_cache VALUES (?1,?2,?3)",
                params![net_str(n), contract, hash],
            )
            .map_err(e)?;
        Ok(())
    }

    // ------------------------------------------------------------- queries

    /// Headline numbers, daily series and breakdowns for one network.
    pub fn stats(&self, n: Network, min_conf: &str) -> Result<Value> {
        let net = net_str(n);
        let confs = conf_set(min_conf);
        let w = format!("network=?1 AND confidence IN ({confs})");
        let one = |sql: &str| -> Result<i64> {
            self.conn
                .query_row(sql, params![net], |r| r.get(0))
                .map_err(e)
        };
        let count = one(&format!("SELECT COUNT(*) FROM payments WHERE {w}"))?;
        let payers = one(&format!(
            "SELECT COUNT(DISTINCT payer) FROM payments WHERE {w}"
        ))?;
        let payees = one(&format!(
            "SELECT COUNT(DISTINCT payee) FROM payments WHERE {w}"
        ))?;

        let rows = |sql: &str, cols: &[&str]| -> Result<Vec<Value>> {
            let mut st = self.conn.prepare(sql).map_err(e)?;
            let names: Vec<String> = cols.iter().map(|c| (*c).to_owned()).collect();
            let it = st
                .query_map(params![net], |r| {
                    let mut m = serde_json::Map::new();
                    for (i, c) in names.iter().enumerate() {
                        let v: rusqlite::types::Value = r.get(i)?;
                        m.insert(c.clone(), sql_json(v));
                    }
                    Ok(Value::Object(m))
                })
                .map_err(e)?;
            it.collect::<std::result::Result<Vec<_>, _>>().map_err(e)
        };
        let daily = rows(
            &format!("SELECT day, asset, COUNT(*), SUM(amount_num) FROM payments WHERE {w} GROUP BY day, asset ORDER BY day"),
            &["day", "asset", "count", "volume"],
        )?;
        let by_asset = rows(
            &format!("SELECT asset, COUNT(*), SUM(amount_num), AVG(amount_num) FROM payments WHERE {w} GROUP BY asset ORDER BY 2 DESC"),
            &["asset", "count", "volume", "avgPrice"],
        )?;
        let by_facilitator = rows(
            &format!("SELECT COALESCE(facilitator,'(unknown)'), COUNT(*) FROM payments WHERE {w} GROUP BY 1 ORDER BY 2 DESC"),
            &["facilitator", "count"],
        )?;
        let by_kind = rows(&format!("SELECT kind, confidence, COUNT(*) FROM payments WHERE {w} GROUP BY 1,2 ORDER BY 3 DESC"), &["kind", "confidence", "count"])?;
        let top_payees = rows(
            &format!("SELECT payee, asset, COUNT(*), SUM(amount_num), COUNT(DISTINCT payer) FROM payments WHERE {w} GROUP BY payee, asset ORDER BY 3 DESC LIMIT 20"),
            &["payee", "asset", "count", "volume", "payers"],
        )?;
        let top_payers = rows(
            &format!("SELECT payer, asset, COUNT(*), SUM(amount_num), COUNT(DISTINCT payee) FROM payments WHERE {w} GROUP BY payer, asset ORDER BY 3 DESC LIMIT 20"),
            &["payer", "asset", "count", "volume", "payees"],
        )?;
        let coverage = rows(
            "SELECT mode, MIN(from_ledger), MAX(to_ledger), SUM(txs_seen), COUNT(*), MAX(at) FROM scans WHERE network=?1 GROUP BY mode",
            &["mode", "fromLedger", "toLedger", "txsSeen", "runs", "lastRun"],
        )?;
        let sponsored = one("SELECT COUNT(*) FROM sponsored WHERE network=?1")?;
        let sponsored_unlabelled =
            one("SELECT COUNT(*) FROM sponsored WHERE network=?1 AND labelled=0")?;
        Ok(json!({
            "network": net,
            "minConfidence": min_conf,
            "count": count,
            "uniquePayers": payers,
            "uniquePayees": payees,
            "daily": daily,
            "byAsset": by_asset,
            "byFacilitator": by_facilitator,
            "byKind": by_kind,
            "topPayees": top_payees,
            "topPayers": top_payers,
            "coverage": coverage,
            "sponsoredTransfers": {"total": sponsored, "unlabelled": sponsored_unlabelled},
        }))
    }

    pub fn payments(&self, f: &PaymentFilter) -> Result<Vec<Value>> {
        let mut sql = format!(
            "SELECT json FROM payments WHERE network=?1 AND confidence IN ({})",
            conf_set(&f.min_confidence)
        );
        let mut args: Vec<String> = vec![net_str(f.network).to_owned()];
        for (col, v) in [
            ("kind", &f.kind),
            ("payer", &f.payer),
            ("payee", &f.payee),
            ("facilitator", &f.facilitator),
            ("asset", &f.asset),
            ("day", &f.day),
        ] {
            if let Some(v) = v {
                args.push(v.clone());
                sql.push_str(&format!(" AND {col}=?{}", args.len()));
            }
        }
        sql.push_str(&format!(
            " ORDER BY ledger DESC, tx_hash LIMIT {} OFFSET {}",
            f.limit, f.offset
        ));
        let mut st = self.conn.prepare(&sql).map_err(e)?;
        let it = st
            .query_map(rusqlite::params_from_iter(args.iter()), |r| {
                r.get::<_, String>(0)
            })
            .map_err(e)?;
        let mut out = Vec::new();
        for s in it {
            let s = s.map_err(e)?;
            out.push(serde_json::from_str(&s).map_err(|x| x.to_string())?);
        }
        Ok(out)
    }

    pub fn payment(&self, tx: &str) -> Result<Option<Value>> {
        let s: Option<String> = self
            .conn
            .query_row(
                "SELECT json FROM payments WHERE tx_hash=?1",
                params![tx],
                |r| r.get(0),
            )
            .optional()
            .map_err(e)?;
        s.map(|s| serde_json::from_str(&s).map_err(|x| x.to_string()))
            .transpose()
    }

    /// Submitters of sponsored single transfers, busiest first, with how
    /// many payers and payees they served. For human review only.
    pub fn candidates(&self, n: Network, min_txs: u32) -> Result<Vec<Value>> {
        let mut st = self
            .conn
            .prepare(
                "SELECT submitter, COUNT(*), COUNT(DISTINCT payer), COUNT(DISTINCT payee),
                        COUNT(DISTINCT source), SUM(labelled), MIN(closed_at), MAX(closed_at),
                        GROUP_CONCAT(DISTINCT asset), MIN(tx_hash), SUM(fee_bump_only)
                 FROM sponsored WHERE network=?1 GROUP BY submitter HAVING COUNT(*) >= ?2
                 ORDER BY 2 DESC LIMIT 100",
            )
            .map_err(e)?;
        let it = st
            .query_map(params![net_str(n), min_txs], |r| {
                Ok(json!({
                    "submitter": r.get::<_, String>(0)?,
                    "sponsoredTransfers": r.get::<_, i64>(1)?,
                    "distinctPayers": r.get::<_, i64>(2)?,
                    "distinctPayees": r.get::<_, i64>(3)?,
                    "distinctInnerSources": r.get::<_, i64>(4)?,
                    "alreadyLabelled": r.get::<_, i64>(5)?,
                    "firstSeen": r.get::<_, String>(6)?,
                    "lastSeen": r.get::<_, String>(7)?,
                    "assets": r.get::<_, String>(8)?,
                    "exampleTx": r.get::<_, String>(9)?,
                    "feeBumpOnly": r.get::<_, i64>(10)?,
                }))
            })
            .map_err(e)?;
        it.collect::<std::result::Result<Vec<_>, _>>().map_err(e)
    }
}

#[derive(Debug, Clone)]
pub struct PaymentFilter {
    pub network: Network,
    pub min_confidence: String,
    pub kind: Option<String>,
    pub payer: Option<String>,
    pub payee: Option<String>,
    pub facilitator: Option<String>,
    pub asset: Option<String>,
    pub day: Option<String>,
    pub limit: u32,
    pub offset: u32,
}

impl PaymentFilter {
    pub fn new(network: Network) -> Self {
        Self {
            network,
            min_confidence: "low".into(),
            kind: None,
            payer: None,
            payee: None,
            facilitator: None,
            asset: None,
            day: None,
            limit: 50,
            offset: 0,
        }
    }
}

fn conf_set(min: &str) -> &'static str {
    match min {
        "high" => "'high'",
        "medium" => "'high','medium'",
        _ => "'high','medium','low'",
    }
}

fn sql_json(v: rusqlite::types::Value) -> Value {
    use rusqlite::types::Value as V;
    match v {
        V::Null => Value::Null,
        V::Integer(i) => json!(i),
        V::Real(f) => json!(f),
        V::Text(s) => json!(s),
        V::Blob(b) => json!(hex::encode(b)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn api_and_mcp_cap_the_page_size_but_the_store_does_not() {
        let q = |l: &str| vec![("limit".to_owned(), l.to_owned())];
        let capped = crate::api::filter_from(&q("5000")).expect("filter");
        assert_eq!(capped.limit, 500);
        assert_eq!(crate::api::filter_from(&q("20")).expect("filter").limit, 20);
        // `export` builds its filter directly, so a large limit reaches the SQL unchanged.
        let s = Store::memory().expect("store");
        let mut f = PaymentFilter::new(Network::Pubnet);
        f.limit = 20_000;
        assert!(s.payments(&f).expect("query").is_empty());
    }

    #[test]
    fn events_and_scan_keep_their_own_cursor() {
        let s = Store::memory().expect("store");
        s.set_cursor(Network::Pubnet, "events", None, 100)
            .expect("set");
        s.set_cursor(Network::Pubnet, "scan", Some("c1"), 200)
            .expect("set");
        assert_eq!(
            s.cursor(Network::Pubnet, "events").expect("get"),
            Some((None, 100))
        );
        assert_eq!(
            s.cursor(Network::Pubnet, "scan").expect("get"),
            Some((Some("c1".to_owned()), 200))
        );
    }

    #[test]
    fn migrates_cursors_keyed_by_network_only() {
        let dir = std::env::temp_dir().join(format!("tollbooth-mig-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("dir");
        let path = dir.join("old.sqlite");
        let _ = std::fs::remove_file(&path);
        {
            let c = Connection::open(&path).expect("open");
            c.execute_batch(
                "CREATE TABLE cursors (network TEXT PRIMARY KEY, mode TEXT NOT NULL, cursor TEXT, last_ledger INTEGER NOT NULL);
                 INSERT INTO cursors VALUES ('stellar:pubnet','events',NULL,42);",
            )
            .expect("old schema");
        }
        let s = Store::open(path.to_str().expect("utf8")).expect("store");
        assert_eq!(
            s.cursor(Network::Pubnet, "events").expect("get"),
            Some((None, 42))
        );
        s.set_cursor(Network::Pubnet, "scan", None, 7).expect("set");
        assert_eq!(
            s.cursor(Network::Pubnet, "events").expect("get"),
            Some((None, 42))
        );
        drop(s);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
