//! Fingerprint tests against recorded testnet transactions in
//! shared/fixtures/rpc-txs (see each *.source.md). Offline.

use std::collections::HashMap;
use std::path::PathBuf;

use tollbooth_classifier::decode::{decode, RpcTx};
use tollbooth_classifier::fingerprint::{
    builtin_channel_wasm, classify, Knowledge, NoLookup, Outcome,
};
use tollbooth_classifier::registry::{Registry, BUILTIN};
use tollbooth_classifier::{ClassifiedPayment, Confidence, Network, PaymentKind};

fn fixture(name: &str) -> RpcTx {
    let p = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../shared/fixtures/rpc-txs")
        .join(format!("{name}.json"));
    let text = std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{}: {e}", p.display()));
    serde_json::from_str(&text).expect("fixture parses as an RPC transaction")
}

fn knowledge_with(extra: &str) -> Knowledge {
    // `extra` is a JSON array of testnet entries added to the built-in registry.
    let mut reg: serde_json::Value = serde_json::from_str(BUILTIN).expect("builtin registry");
    let add: Vec<serde_json::Value> = serde_json::from_str(extra).expect("extra entries");
    reg["networks"]["stellar:testnet"]
        .as_array_mut()
        .expect("testnet list")
        .extend(add);
    Knowledge {
        registry: Registry::from_json(&reg.to_string()).expect("registry"),
        channel_wasm: builtin_channel_wasm(),
    }
}

fn knowledge() -> Knowledge {
    knowledge_with("[]")
}

fn run(name: &str, k: &Knowledge) -> Outcome {
    let tx = fixture(name);
    let facts = decode(&tx, Network::Testnet).expect("decodes");
    classify(&facts, k, &NoLookup)
}

fn payment(o: &Outcome) -> &ClassifiedPayment {
    o.payment.as_ref().expect("expected a labelled payment")
}

/// Every label must carry reasons and satisfy the schema's patterns.
fn well_formed(p: &ClassifiedPayment) {
    assert!(!p.reasons.is_empty(), "label without reasons");
    assert!(
        p.amount.chars().all(|c| c.is_ascii_digit()),
        "amount {}",
        p.amount
    );
    assert_eq!(p.tx_hash.len(), 64);
    assert!(
        p.asset == "native"
            || p.asset.contains(':')
            || (p.asset.starts_with('C') && p.asset.len() == 56),
        "asset {}",
        p.asset
    );
    for a in [&p.payer, &p.payee, &p.submitter] {
        assert!(
            a.len() == 56 && (a.starts_with('G') || a.starts_with('C')),
            "address {a}"
        );
    }
    // Round-trips through the schema mirror.
    let v = serde_json::to_value(p).expect("serializes");
    let back: ClassifiedPayment = serde_json::from_value(v).expect("deserializes");
    assert_eq!(&back, p);
}

fn entry(id: &str, role: &str, address: &str) -> String {
    format!(
        r#"[{{"id":"{id}","name":"test","role":"{role}","address":"{address}","source":"https://example.test/","verified":false,"addedAt":"2026-12-20"}}]"#
    )
}

const DEMO_RELAYER: &str = "GA6THKUY2XJZOBRFMEQMMEADSCQLCZ2QMQWAWMMDXBTE7SARKAXVH7TL";

#[test]
fn x402_known_facilitator_is_high() {
    let o = run("recorded-x402-org-facilitator-testnet", &knowledge());
    let p = payment(&o);
    well_formed(p);
    assert_eq!(p.kind, PaymentKind::X402);
    assert_eq!(p.confidence, Confidence::High);
    assert_eq!(p.facilitator.as_deref(), Some("x402-org-facilitator-2"));
    assert_eq!(
        p.submitter,
        "GC5OLUZ4WANPN6VT7YGTK2SRMZG762KOVKJXHWIO4K57UBASO2FMNRET"
    );
    assert_ne!(p.payer, p.submitter);
    assert!(p
        .reasons
        .iter()
        .any(|r| r.contains("x402.org/facilitator/supported")));
    assert!(o.sponsored.is_some());
}

#[test]
fn x402_to_known_payee_with_unknown_submitter_is_medium() {
    let o = run("recorded-x402-demo-testnet", &knowledge());
    let p = payment(&o);
    well_formed(p);
    assert_eq!(p.kind, PaymentKind::X402);
    assert_eq!(p.confidence, Confidence::Medium);
    assert_eq!(p.facilitator, None);
    assert_eq!(
        p.payee,
        "GCHEI4PQEFJOA27MNZRPQNLGURS6KASW76X5UZCUZIXCOJLKXYCXOR2W"
    );
    // Fee bump: submitter is the fee source, not the inner source.
    assert_eq!(p.submitter, DEMO_RELAYER);
    assert_eq!(
        p.asset,
        "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"
    );
    assert_eq!(p.amount, "100000");
    assert!(p.reasons.iter().any(|r| r.contains("fee bump")));
}

/// Ground truth: a payment we made ourselves with `tollbooth pay` against Stellar's x402 demo.
/// The classifier sees only the chain and must still call it x402.
#[test]
fn our_own_x402_payment_is_labelled_x402() {
    let o = run("recorded-x402-tollbooth-pay-testnet", &knowledge());
    let p = payment(&o);
    well_formed(p);
    assert_eq!(p.kind, PaymentKind::X402);
    assert_eq!(p.confidence, Confidence::Medium);
    assert_eq!(
        p.payer,
        "GDEURLAVLD5X26LF6K66P3AWEHXAVW7HEBGYRUD2WPKMIYLWRHHWNCT3"
    );
    assert_eq!(
        p.payee,
        "GCHEI4PQEFJOA27MNZRPQNLGURS6KASW76X5UZCUZIXCOJLKXYCXOR2W"
    );
    assert_eq!(p.submitter, DEMO_RELAYER);
    assert_eq!(p.amount, "100000");
}

#[test]
fn x402_via_shared_relayer_is_medium_and_names_it() {
    let k = knowledge_with(&entry("test-relayer", "relayer", DEMO_RELAYER));
    let p = payment(&run("recorded-x402-demo-testnet", &k)).clone();
    well_formed(&p);
    assert_eq!(p.confidence, Confidence::Medium);
    assert_eq!(p.facilitator.as_deref(), Some("test-relayer"));
    assert!(p.reasons.iter().any(|r| r.contains("non-x402 traffic")));
}

#[test]
fn x402_via_registered_facilitator_fee_source_is_high() {
    let k = knowledge_with(&entry("test-facilitator", "facilitator", DEMO_RELAYER));
    let p = payment(&run("recorded-x402-demo-testnet", &k)).clone();
    assert_eq!(p.confidence, Confidence::High);
    assert_eq!(p.facilitator.as_deref(), Some("test-facilitator"));
}

#[test]
fn payee_submits_is_mpp_charge_medium() {
    let o = run("recorded-mpp-charge-shape-testnet", &knowledge());
    let p = payment(&o);
    well_formed(p);
    assert_eq!(p.kind, PaymentKind::MppCharge);
    assert_eq!(p.confidence, Confidence::Medium);
    assert_eq!(p.submitter, p.payee);
    assert_ne!(p.payer, p.payee);
}

#[test]
fn payee_submits_and_is_known_mpp_service_is_high() {
    let payee = "GDGSFRIUSLCCFJA2KTEIP37OCM6B77C5POKHQ3EPFIELYXTE2JGSGJBJ";
    let k = knowledge_with(&entry("test-mpp", "mpp-service", payee));
    let p = payment(&run("recorded-mpp-charge-shape-testnet", &k)).clone();
    assert_eq!(p.payee, payee);
    assert_eq!(p.kind, PaymentKind::MppCharge);
    assert_eq!(p.confidence, Confidence::High);
}

#[test]
fn sponsored_transfer_with_unknown_parties_is_not_labelled_but_counted() {
    let o = run("recorded-sponsored-unknown-testnet", &knowledge());
    assert!(o.payment.is_none(), "must not label: {:?}", o.payment);
    let s = o.sponsored.expect("counted for candidates");
    assert_ne!(s.payer, s.fee_source.clone().unwrap_or(s.source.clone()));
}

#[test]
fn sponsored_non_payment_is_ignored() {
    let o = run("recorded-sponsored-non-payment-testnet", &knowledge());
    assert_eq!(
        o,
        Outcome {
            payment: None,
            sponsored: None
        }
    );
}

#[test]
fn self_submitted_transfer_is_ignored() {
    // Tollbooth's own unsponsored MPP charge: indistinguishable from a normal
    // transfer, so it must not be labelled (documented false negative).
    let o = run("recorded-normal-transfer-testnet", &knowledge());
    assert_eq!(
        o,
        Outcome {
            payment: None,
            sponsored: None
        }
    );
}

#[test]
fn channel_deploy_is_session_open() {
    let o = run("recorded-mpp-session-open-testnet", &knowledge());
    let p = payment(&o);
    well_formed(p);
    assert_eq!(p.kind, PaymentKind::MppSessionOpen);
    // fa20901b… is matched by interface only, so medium.
    assert_eq!(p.confidence, Confidence::Medium);
    assert_eq!(
        p.payer,
        "GBPUKO4VSB624DLE3L536ZIW2JEGNA42W22H7QJ3WILUXPJLOMVSBUWY"
    );
    assert_eq!(
        p.payee,
        "CCSQ45C3XNQEGAROFZXCEZ5AJCAJ2IX3DAJPESXJLJMFU43UGCEORGXG"
    );
    assert_eq!(p.amount, "20000000");
    assert!(p.reasons[0].contains("fa20901b"));
}

#[test]
fn channel_close_is_session_close_and_counts_only_the_payout() {
    let o = run("recorded-mpp-session-close-testnet", &knowledge());
    let p = payment(&o);
    well_formed(p);
    assert_eq!(p.kind, PaymentKind::MppSessionClose);
    assert_eq!(p.confidence, Confidence::Medium);
    assert_eq!(
        p.payer,
        "CD5GFV2JEHH5PPEZ4NKDIHNYHJVR4P5A77AMLL3WPEELEKUPLIJNL4H4"
    );
    assert_eq!(
        p.payee,
        "GDODAA2W23KZMQOLMWY2CN2KHFXQEZXWDTWTSG7FXNF6A5BKRWGUNO75"
    );
    assert_eq!(p.amount, "88000");
    assert!(p.reasons.iter().any(|r| r.contains("refund")));
}

#[test]
fn close_on_another_contract_is_ignored() {
    let o = run("recorded-escrow-close-testnet", &knowledge());
    assert!(
        o.payment.is_none(),
        "escrow close() mislabelled: {:?}",
        o.payment
    );
}

#[test]
fn channel_unknown_without_the_hash_is_ignored() {
    let k = Knowledge {
        registry: Registry::from_json(BUILTIN).expect("registry"),
        channel_wasm: vec![],
    };
    assert!(run("recorded-mpp-session-open-testnet", &k)
        .payment
        .is_none());
    assert!(run("recorded-mpp-session-close-testnet", &k)
        .payment
        .is_none());
}

#[test]
fn close_without_meta_uses_the_wasm_lookup() {
    let mut tx = fixture("recorded-mpp-session-close-testnet");
    tx.result_meta_xdr = None;
    tx.events = None;
    let facts = decode(&tx, Network::Testnet).expect("decodes");
    let k = knowledge();
    assert!(classify(&facts, &k, &NoLookup).payment.is_none());
    let mut lookup = HashMap::new();
    lookup.insert(
        "CD5GFV2JEHH5PPEZ4NKDIHNYHJVR4P5A77AMLL3WPEELEKUPLIJNL4H4".to_owned(),
        "fa20901bbf72ffb32f8ffbf366b0b713191708ba93fac2e3127c18e6f7277bc4".to_owned(),
    );
    let o = classify(&facts, &k, &lookup);
    let p = payment(&o);
    assert_eq!(p.kind, PaymentKind::MppSessionClose);
    assert!(p.reasons[0].contains("getLedgerEntries"));
    // No transfer events without meta: amount unknown, reported as 0 with a reason.
    assert_eq!(p.amount, "0");
}

#[test]
fn failed_transactions_are_ignored() {
    let mut tx = fixture("recorded-x402-org-facilitator-testnet");
    tx.result_xdr = None;
    tx.status = "FAILED".into();
    let facts = decode(&tx, Network::Testnet).expect("decodes");
    assert!(classify(&facts, &knowledge(), &NoLookup).payment.is_none());
}

#[test]
fn registry_entries_apply_per_network() {
    // The same facilitator address on pubnet is not in the registry.
    let tx = fixture("recorded-x402-org-facilitator-testnet");
    let facts = decode(&tx, Network::Pubnet).expect("decodes");
    let o = classify(&facts, &knowledge(), &NoLookup);
    assert!(o.payment.is_none());
    assert!(o.sponsored.is_some());
}

#[test]
fn builtin_registry_entries_have_sources() {
    let reg: tollbooth_classifier::FacilitatorRegistry =
        serde_json::from_str(BUILTIN).expect("parses");
    for entries in reg.networks.values() {
        for e in entries {
            assert!(
                e.source.starts_with("https://"),
                "{} has no source URL",
                e.id
            );
        }
    }
}

#[test]
fn self_signed_transfer_in_someone_elses_fee_bump_is_counted_not_labelled() {
    let tx = fixture("recorded-fee-bump-self-transfer-pubnet");
    let facts = decode(&tx, Network::Pubnet).expect("decodes");
    let o = classify(&facts, &knowledge(), &NoLookup);
    assert!(o.payment.is_none());
    let s = o.sponsored.expect("counted");
    assert!(s.fee_bump_only);
    assert_eq!(s.payer, s.source);
    assert_ne!(s.fee_source.as_deref(), Some(s.payer.as_str()));
}

// Mainnet ground truth from Horizon (no result meta, so no contract events):
// Nirium's published x402 payments (see the fixtures' .source.md).

const NIRIUM_PAYEE: &str = "GCLBBPON256CV7ATEHM5B54BOKNC7GX53MBINJ42MHVXGDMMZ3ZWKBHP";

fn run_pubnet(name: &str, k: &Knowledge) -> Outcome {
    let tx = fixture(name);
    assert!(
        tx.result_meta_xdr.is_none(),
        "Horizon fixtures carry no meta"
    );
    let facts = decode(&tx, Network::Pubnet).expect("decodes");
    classify(&facts, k, &NoLookup)
}

fn knowledge_without_pubnet(id: &str) -> Knowledge {
    let mut reg: serde_json::Value = serde_json::from_str(BUILTIN).expect("builtin registry");
    let list = reg["networks"]["stellar:pubnet"]
        .as_array_mut()
        .expect("pubnet list");
    let before = list.len();
    list.retain(|e| e["id"] != id);
    assert_eq!(list.len() + 1, before, "{id} is in the built-in registry");
    Knowledge {
        registry: Registry::from_json(&reg.to_string()).expect("registry"),
        channel_wasm: builtin_channel_wasm(),
    }
}

#[test]
fn mainnet_x402_to_a_registered_payee_is_labelled_without_meta() {
    let o = run_pubnet("recorded-x402-nirium-horizon-pubnet", &knowledge());
    let p = payment(&o);
    well_formed(p);
    assert_eq!(p.kind, PaymentKind::X402);
    assert_eq!(p.confidence, Confidence::Medium);
    assert_eq!(p.network, Network::Pubnet);
    assert_eq!(p.payee, NIRIUM_PAYEE);
    assert_eq!(p.amount, "500000"); // 0.05 USDC
    assert!(p.payer.starts_with("GA7KZG5E") && p.payer.ends_with("AWKR"));
    assert_ne!(p.submitter, p.payer);
    assert!(p.reasons.iter().any(|r| r.contains("Nirium")));
}

#[test]
fn mainnet_x402_to_an_unregistered_payee_is_only_counted() {
    let k = knowledge_without_pubnet("nirium-billing-pubnet");
    let o = run_pubnet("recorded-x402-nirium-horizon-pubnet", &k);
    assert!(o.payment.is_none(), "must not label: {:?}", o.payment);
    let s = o.sponsored.expect("counted as a sponsored transfer");
    assert_eq!(s.payee, NIRIUM_PAYEE);
    assert_ne!(s.fee_source.as_deref(), Some(s.payer.as_str()));
}

#[test]
fn escrow_release_to_a_known_x402_payee_is_not_a_payment() {
    let o = run_pubnet(
        "recorded-escrow-release-to-x402-payee-horizon-pubnet",
        &knowledge(),
    );
    assert_eq!(
        o,
        Outcome {
            payment: None,
            sponsored: None
        }
    );
}
