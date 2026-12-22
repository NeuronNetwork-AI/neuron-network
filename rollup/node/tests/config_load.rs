mod scratch;

use {neuron_node::config::Config, scratch::Scratch};

fn load_file(dir: &Scratch, name: &str, text: &str) -> Result<Config, String> {
    let path = dir.path().join(name);
    std::fs::write(&path, text).unwrap();
    Config::load(&path).map_err(|e| format!("{e:#}"))
}

#[test]
fn a_config_file_that_is_missing_is_named_in_the_error() {
    let dir = Scratch::new();

    let err = Config::load(&dir.path().join("absent.toml")).unwrap_err();

    let said = format!("{err:#}");
    assert!(said.contains("reading config"), "{said}");
    assert!(said.contains("absent.toml"), "{said}");
}

#[test]
fn an_unknown_top_level_key_is_refused_by_name() {
    let dir = Scratch::new();

    let err = load_file(&dir, "node.toml", "data_dir = \"d\"\nblock_time = 400\n").unwrap_err();

    assert!(err.contains("unknown field `block_time`"), "{err}");
}

#[test]
fn a_config_without_a_data_dir_is_refused() {
    let dir = Scratch::new();

    let err = load_file(&dir, "node.toml", "block_time_ms = 400\n").unwrap_err();

    assert!(err.contains("missing field `data_dir`"), "{err}");
}

#[test]
fn a_file_not_named_toml_is_read_as_json() {
    let dir = Scratch::new();

    let err = load_file(&dir, "node.conf", "data_dir = \"d\"\n").unwrap_err();

    assert!(err.contains("parsing"), "{err}");
    assert!(err.contains("expected value"), "{err}");
}

#[test]
fn a_config_file_with_only_a_data_dir_gets_the_documented_defaults() {
    let dir = Scratch::new();

    let config = load_file(&dir, "node.json", r#"{"data_dir":"d"}"#).unwrap();

    assert_eq!(config.rpc_addr.to_string(), "127.0.0.1:8999");
    assert_eq!(config.block_time_ms, 400);
    assert_eq!(config.empty_block_ms, 2000);
    assert_eq!(config.airdrop_max_lamports, 10_000_000_000);
}

#[test]
fn relative_paths_are_taken_from_the_folder_the_config_file_is_in() {
    let dir = Scratch::new();

    let config = load_file(
        &dir,
        "node.toml",
        r#"
data_dir = "./state"
[genesis]
faucet_keypair = "keys/faucet.json"
[[genesis.programs]]
program_id = "p"
path = "sub/../program.so"
"#,
    )
    .unwrap();

    assert_eq!(config.data_dir, dir.path().join("state"));
    assert_eq!(
        config.genesis.faucet_keypair,
        Some(dir.path().join("keys/faucet.json"))
    );
    assert_eq!(
        config.genesis.programs[0].path,
        dir.path().join("program.so")
    );
}
