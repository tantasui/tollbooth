//! Keeps the Rust structs in step with shared/schemas and shared/fixtures.
//! Runs fully offline.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;
use tollbooth_classifier::registry::Registry;
use tollbooth_classifier::*;

fn shared() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../shared")
}

fn json_files(dir: &str) -> Vec<PathBuf> {
    let mut v: Vec<_> = fs::read_dir(shared().join("fixtures").join(dir))
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .collect();
    v.sort();
    assert!(!v.is_empty(), "no fixtures in {dir}");
    v
}

fn read(p: &Path) -> String {
    fs::read_to_string(p).unwrap()
}

#[test]
fn check_report_fixtures_round_trip() {
    for p in json_files("check-reports") {
        let original: Value = serde_json::from_str(&read(&p)).unwrap();
        let parsed: CheckReport = serde_json::from_value(original.clone())
            .unwrap_or_else(|e| panic!("{}: {e}", p.display()));
        assert_eq!(
            normalise(serde_json::to_value(&parsed).unwrap()),
            normalise(original),
            "{}",
            p.display()
        );
    }
}

#[test]
fn classified_payment_fixtures_round_trip() {
    for p in json_files("classified-payments") {
        let original: Value = serde_json::from_str(&read(&p)).unwrap();
        let parsed: ClassifiedPayment = serde_json::from_value(original.clone())
            .unwrap_or_else(|e| panic!("{}: {e}", p.display()));
        assert_eq!(
            serde_json::to_value(&parsed).unwrap(),
            original,
            "{}",
            p.display()
        );
    }
}

#[test]
fn invalid_fixtures_are_rejected() {
    for p in json_files("invalid") {
        let name = p.file_name().unwrap().to_string_lossy().to_string();
        let text = read(&p);
        let ok = if name.starts_with("check-report") {
            serde_json::from_str::<CheckReport>(&text).is_ok()
        } else {
            serde_json::from_str::<ClassifiedPayment>(&text).is_ok()
        };
        assert!(!ok, "{name} should be rejected");
    }
}

#[test]
fn facilitator_registry_loads() {
    let reg = Registry::from_json(&read(&shared().join("facilitators.json"))).unwrap();
    // The registry starts empty on purpose; entries are added only from verifiable sources.
    let _ = reg.len();
}

/// serde_json writes integral f64 timings as `120.0` where the fixture has `120`;
/// compare every number as f64.
fn normalise(v: Value) -> Value {
    match v {
        Value::Number(n) => serde_json::to_value(n.as_f64().unwrap()).unwrap(),
        Value::Array(a) => Value::Array(a.into_iter().map(normalise).collect()),
        Value::Object(o) => Value::Object(o.into_iter().map(|(k, v)| (k, normalise(v))).collect()),
        other => other,
    }
}

fn schema_enum(file: &str, pointer: &str) -> Vec<String> {
    let schema: Value = serde_json::from_str(&read(&shared().join("schemas").join(file))).unwrap();
    schema
        .pointer(pointer)
        .unwrap_or_else(|| panic!("{file}{pointer} missing"))
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap().to_owned())
        .collect()
}

fn names<T: Serialize>(variants: &[T]) -> Vec<String> {
    variants
        .iter()
        .map(|v| {
            serde_json::to_value(v)
                .unwrap()
                .as_str()
                .unwrap()
                .to_owned()
        })
        .collect()
}

fn same_set(mut a: Vec<String>, mut b: Vec<String>, what: &str) {
    a.sort();
    b.sort();
    assert_eq!(a, b, "{what}: Rust enum and JSON Schema enum differ");
}

#[test]
fn enums_match_schemas() {
    use CheckStatus as S;
    same_set(
        names(&[Network::Pubnet, Network::Testnet]),
        schema_enum("common.schema.json", "/definitions/Network/enum"),
        "Network",
    );
    same_set(
        names(&[Protocol::X402, Protocol::MppCharge, Protocol::MppSession]),
        schema_enum("check-report.schema.json", "/properties/protocol/enum"),
        "Protocol",
    );
    same_set(
        names(&[S::Pass, S::Warn, S::Fail, S::Skip]),
        schema_enum("check-report.schema.json", "/definitions/CheckStatus/enum"),
        "CheckStatus",
    );
    same_set(
        names(&[
            PaymentKind::X402,
            PaymentKind::MppCharge,
            PaymentKind::MppSessionOpen,
            PaymentKind::MppSessionClose,
        ]),
        schema_enum("classified-payment.schema.json", "/properties/kind/enum"),
        "PaymentKind",
    );
    same_set(
        names(&[Confidence::High, Confidence::Medium, Confidence::Low]),
        schema_enum(
            "classified-payment.schema.json",
            "/properties/confidence/enum",
        ),
        "Confidence",
    );
    same_set(
        names(&[
            FacilitatorRole::Facilitator,
            FacilitatorRole::Relayer,
            FacilitatorRole::ChannelAccount,
            FacilitatorRole::X402Payee,
            FacilitatorRole::MppService,
        ]),
        schema_enum(
            "facilitators.schema.json",
            "/definitions/FacilitatorEntry/properties/role/enum",
        ),
        "FacilitatorRole",
    );
}
