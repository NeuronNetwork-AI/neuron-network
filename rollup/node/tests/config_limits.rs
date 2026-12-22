mod scratch;

use {neuron_node::config::Config, scratch::Scratch};

fn load(rest: &str) -> Result<Config, String> {
    let dir = Scratch::new();
    let path = dir.path().join("node.toml");
    std::fs::write(&path, format!("data_dir = \"d\"\n{rest}\n")).unwrap();
    Config::load(&path).map_err(|e| format!("{e:#}"))
}

fn refusal(rest: &str) -> String {
    load(rest).expect_err("the config is refused")
}

const SETTLEMENT: &str = "[settlement]\nsolana_rpc_url = \"http://127.0.0.1:1\"\nchain_id = 1\nsequencer_keypair = \"s.json\"\n";

#[test]
fn a_block_time_of_zero_is_refused_and_one_millisecond_is_taken() {
    let err = refusal("block_time_ms = 0");

    assert!(err.contains("block_time_ms must be > 0"), "{err}");
    assert_eq!(load("block_time_ms = 1").unwrap().block_time_ms, 1);
}

#[test]
fn the_last_port_is_refused_for_leaving_no_websocket_port() {
    let err = refusal("rpc_addr = \"127.0.0.1:65535\"");

    assert!(err.contains("websocket port"), "{err}");
    assert_eq!(
        load("rpc_addr = \"127.0.0.1:65534\"")
            .unwrap()
            .rpc_addr
            .port(),
        65534
    );
}

#[test]
fn an_auth_token_of_15_characters_is_refused_and_16_is_taken() {
    let err = refusal("rpc_auth_token = \"123456789012345\"");

    assert!(err.contains("at least 16 characters"), "{err}");
    assert!(load("rpc_auth_token = \"1234567890123456\"").is_ok());
}

#[test]
fn a_cors_origin_that_cannot_be_a_header_is_refused() {
    let err = refusal("rpc_cors_origins = [\"https://a.example\\n\"]");

    assert!(err.contains("invalid origin"), "{err}");
    assert!(load("rpc_cors_origins = [\"*\"]").is_ok());
}

#[test]
fn a_genesis_account_with_both_a_pubkey_and_a_keypair_is_refused() {
    let err = refusal("[[genesis.accounts]]\npubkey = \"a\"\nkeypair = \"k.json\"\nlamports = 1");

    assert!(
        err.contains("exactly one of `pubkey` or `keypair`"),
        "{err}"
    );
}

#[test]
fn a_genesis_account_with_neither_a_pubkey_nor_a_keypair_is_refused() {
    let err = refusal("[[genesis.accounts]]\nlamports = 1");

    assert!(
        err.contains("exactly one of `pubkey` or `keypair`"),
        "{err}"
    );
}

#[test]
fn storage_that_snapshots_every_zero_slots_is_refused() {
    let err = refusal("[storage]\nsnapshot_every_slots = 0");

    assert!(err.contains("must be > 0"), "{err}");
}

#[test]
fn storage_that_keeps_zero_snapshots_is_refused() {
    let err = refusal("[storage]\nsnapshots_keep = 0");

    assert!(err.contains("storage.snapshots_keep must be > 0"), "{err}");
}

#[test]
fn a_bridge_without_settlement_is_refused() {
    let err = refusal("[bridge]\nrelayer_keypair = \"r.json\"");

    assert!(
        err.contains("[bridge] needs a [settlement] section"),
        "{err}"
    );
}

#[test]
fn a_bridge_that_never_waits_between_looks_is_refused() {
    let err = refusal(&format!(
        "{SETTLEMENT}[bridge]\nrelayer_keypair = \"r.json\"\npoll_ms = 0"
    ));

    assert!(err.contains("bridge.poll_ms must be > 0"), "{err}");
}

#[test]
fn settlement_every_zero_blocks_is_refused() {
    let err = refusal(&format!("{SETTLEMENT}every_blocks = 0"));

    assert!(err.contains("settlement.every_blocks must be > 0"), "{err}");
}

#[test]
fn a_settlement_header_name_with_a_space_is_refused() {
    let err = refusal(&format!("{SETTLEMENT}headers = {{ \"x key\" = \"v\" }}"));

    assert!(err.contains("invalid header name \"x key\""), "{err}");
}

#[test]
fn a_bad_settlement_header_value_is_refused_without_repeating_it() {
    let err = refusal(&format!(
        "{SETTLEMENT}headers = {{ \"x-api-key\" = \"sekret\\nvalue\" }}"
    ));

    assert!(
        err.contains("settlement.headers.x-api-key: invalid header value"),
        "{err}"
    );
    assert!(!err.contains("sekret"), "{err}");
}
