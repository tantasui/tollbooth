use std::process::ExitCode;

use tollbooth_classifier::cli::{self, Args};
use tollbooth_classifier::ClassifiedPayment;

const HELP: &str = "tollbooth-classify - find and classify x402 / MPP payments on Stellar

Usage:
  tollbooth-classify ingest --network pubnet|testnet [--from <ledger>] [--to <ledger>]
                            [--db explorer.sqlite] [--rpc <url>] [--mode scan|events|horizon]
                            [--max-pages N] [--watch G…] [--token C…] [--no-channels]
                            [--hubble]
      Read transactions from Stellar RPC, classify them, store them in SQLite.
      Resumes from the stored cursor unless --from is given. --mode events
      first asks getEvents for transfer events on known tokens and fetches only
      those transactions (mainnet has 200+ transactions per ledger), plus
      one-way-channel open/close events unless --no-channels.
      --mode horizon reads the whole history of transfers to the watched payees
      from Horizon (--horizon-url to override), however old; no meta there.
      RPC keeps only a recent window (about 7 days on most providers);
      --hubble prints how to backfill from SDF's Hubble dataset instead.
  tollbooth-classify serve [--db explorer.sqlite] [--port 8790]
      JSON API: /stats, /payments, /payments/<tx>, /candidates, /health.
  tollbooth-classify mcp [--db explorer.sqlite]
      MCP server on stdio with the same queries as tools.
  tollbooth-classify candidates [--db explorer.sqlite] [--network pubnet] [--min-txs 3]
      Propose submitter accounts that sponsor many single transfers, for HUMAN
      review. Nothing is written to facilitators.json.
  tollbooth-classify export --network pubnet|testnet [--db explorer.sqlite] [--limit N]
      Print a JSON snapshot (stats + payments, all of them unless --limit) for the web page.
  tollbooth-classify classify-tx --network pubnet|testnet [--rpc <url>] [--horizon | --horizon-url <url>] <txhash>...
      Fetch and classify single transactions; prints JSON.
  tollbooth-classify fetch-tx --network pubnet|testnet [--rpc <url>] [--horizon | --horizon-url <url>] <txhash>
      Print the raw RPC transaction (for recording fixtures).
  tollbooth-classify validate <file.json>
      Check that a file holds a ClassifiedPayment or an array of them.

Common options:
  --registry <facilitators.json>   default: the copy built into this binary
  --channel-wasm <hex>             add a channel contract wasm hash (repeatable)
";

fn main() -> ExitCode {
    let raw: Vec<String> = std::env::args().skip(1).collect();
    let Some(cmd) = raw.first().cloned() else {
        print!("{HELP}");
        return ExitCode::SUCCESS;
    };
    let args = match Args::parse(&raw[1..]) {
        Ok(a) => a,
        Err(e) => {
            eprintln!("{e}\n\n{HELP}");
            return ExitCode::from(64);
        }
    };
    let result = match cmd.as_str() {
        "-h" | "--help" | "help" => {
            print!("{HELP}");
            Ok(())
        }
        "validate" => return validate(args.positional.first().map(String::as_str)),
        "classify-tx" => cli::classify_tx(&args),
        "fetch-tx" => cli::fetch_tx(&args),
        "ingest" => cli::ingest(&args),
        "serve" => cli::serve(&args),
        "mcp" => cli::mcp(&args),
        "candidates" => cli::candidates(&args),
        "export" => cli::export(&args),
        other => Err(format!("unknown command: {other}\n\n{HELP}")),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("error: {e}");
            ExitCode::FAILURE
        }
    }
}

fn validate(path: Option<&str>) -> ExitCode {
    let Some(path) = path else {
        eprintln!("usage: tollbooth-classify validate <file.json>");
        return ExitCode::from(64);
    };
    let text = match std::fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) => {
            eprintln!("cannot read {path}: {e}");
            return ExitCode::FAILURE;
        }
    };
    let parsed: Result<Vec<ClassifiedPayment>, _> = if text.trim_start().starts_with('[') {
        serde_json::from_str(&text)
    } else {
        serde_json::from_str::<ClassifiedPayment>(&text).map(|p| vec![p])
    };
    match parsed {
        Ok(items) => {
            println!("{path}: {} valid ClassifiedPayment(s)", items.len());
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("{path}: INVALID: {e}");
            ExitCode::FAILURE
        }
    }
}
