use std::process::ExitCode;

use tollbooth_classifier::ClassifiedPayment;

const HELP: &str = "tollbooth-classify - find and classify x402 / MPP payments on Stellar

Usage:
  tollbooth-classify scan [--network stellar:pubnet]
      Scan recent ledgers and classify payments. (NOT IMPLEMENTED YET)
  tollbooth-classify validate <file.json>
      Check that a file holds a ClassifiedPayment or an array of them.
";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        None | Some("-h" | "--help") => {
            print!("{HELP}");
            ExitCode::SUCCESS
        }
        Some("scan") => {
            eprintln!("tollbooth-classify scan is not implemented yet. See README 'What's done / mocked'.");
            ExitCode::from(2)
        }
        Some("validate") => match args.get(1) {
            Some(path) => validate(path),
            None => {
                eprintln!("usage: tollbooth-classify validate <file.json>");
                ExitCode::from(64)
            }
        },
        Some(other) => {
            eprintln!("unknown command: {other}\n\n{HELP}");
            ExitCode::from(64)
        }
    }
}

fn validate(path: &str) -> ExitCode {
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
