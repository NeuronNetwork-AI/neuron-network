mod scratch;

use {neuron_node::Genesis, scratch::Scratch};

#[test]
fn a_data_dir_without_a_genesis_file_has_no_genesis() {
    let dir = Scratch::new();

    let loaded = Genesis::load(dir.path()).unwrap();

    assert_eq!(loaded, None);
}

#[test]
fn a_genesis_file_that_is_cut_short_is_an_error_naming_it() {
    let dir = Scratch::new();
    std::fs::write(dir.path().join("genesis.json"), "{\"version\": 2,").unwrap();

    let err = Genesis::load(dir.path()).unwrap_err();

    let said = format!("{err:#}");
    assert!(said.starts_with("parsing "), "{said}");
    assert!(said.contains("genesis.json"), "{said}");
}

#[test]
fn a_genesis_file_without_a_version_is_refused_as_unknown() {
    let dir = Scratch::new();
    std::fs::write(dir.path().join("genesis.json"), "{}").unwrap();

    let err = Genesis::load(dir.path()).unwrap_err();

    assert!(err.to_string().contains("genesis version unknown"), "{err}");
}
