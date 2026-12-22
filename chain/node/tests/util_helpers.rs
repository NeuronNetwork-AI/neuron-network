mod scratch;

use {
    neuron_node::util::{expand_env, parse_hex32, read_keypair, resolve_path, unb64},
    scratch::Scratch,
    std::path::{Path, PathBuf},
};

const HEX_32: &str = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";

#[test]
fn hex_of_32_bytes_is_read() {
    let bytes = parse_hex32(HEX_32).unwrap();

    assert_eq!((bytes[0], bytes[1], bytes[31]), (0, 1, 31));
}

#[test]
fn hex_of_31_or_33_bytes_is_refused() {
    for text in [&HEX_32[2..], &format!("{HEX_32}00"), ""] {
        let err = parse_hex32(text).unwrap_err().to_string();

        assert!(err.starts_with("expected 32 bytes of hex"), "{err}");
    }
}

#[test]
fn text_that_is_not_hex_is_refused() {
    let err = parse_hex32("zz").unwrap_err().to_string();

    assert_eq!(err, "not hex: zz");
}

#[test]
fn base64_is_read_and_text_that_is_not_base64_is_refused() {
    assert_eq!(unb64("AQID").unwrap(), [1, 2, 3]);
    assert!(unb64("AQI*").is_err());
    assert!(unb64("AQI").is_err());
}

#[test]
fn a_keypair_file_that_is_missing_is_named_in_the_error() {
    let dir = Scratch::new();

    let err = read_keypair(&dir.path().join("nobody.json")).unwrap_err();

    assert!(err.to_string().contains("nobody.json"), "{err}");
}

#[test]
fn a_keypair_file_that_holds_something_else_is_refused() {
    let dir = Scratch::new();
    let path = dir.path().join("key.json");
    std::fs::write(&path, "[1,2,3]").unwrap();

    let err = read_keypair(&path).unwrap_err();

    assert!(err.to_string().starts_with("reading keypair"), "{err}");
}

#[test]
fn an_absolute_path_is_kept_whatever_the_folder() {
    let path = resolve_path(Path::new("/base"), Path::new("/etc/x/../y"));

    assert_eq!(path, PathBuf::from("/etc/y"));
}

#[test]
fn leading_parent_folders_of_a_relative_path_are_not_lost() {
    let path = resolve_path(Path::new(""), Path::new("../../keys/./k.json"));

    assert_eq!(path, PathBuf::from("../../keys/k.json"));
}

#[test]
fn a_path_from_the_home_folder_is_taken_from_home() {
    let home = PathBuf::from(std::env::var_os("HOME").unwrap());

    let path = resolve_path(Path::new("/base"), Path::new("~/k.json"));

    assert_eq!(path, home.join("k.json"));
}

#[test]
fn an_empty_variable_name_is_refused() {
    let err = expand_env("a${}b").unwrap_err().to_string();

    assert_eq!(err, "invalid environment variable reference `${}`");
}

#[test]
fn a_dollar_sign_without_a_brace_is_left_as_it_is() {
    let text = expand_env("cost $5 or $HOME").unwrap();

    assert_eq!(text, "cost $5 or $HOME");
}

#[test]
fn a_variable_holding_a_reference_is_not_expanded_again() {
    std::env::set_var("NEURON_UTIL_OUTER", "${NEURON_UTIL_INNER}");

    let text = expand_env("<${NEURON_UTIL_OUTER}>").unwrap();

    assert_eq!(text, "<${NEURON_UTIL_INNER}>");
}
