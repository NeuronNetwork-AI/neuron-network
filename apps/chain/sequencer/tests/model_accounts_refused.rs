use {
    neuron_sequencer::models::{fingerprint, model_accounts, needs_wide_models, part_address},
    solana_pubkey::Pubkey,
};

fn refusal(blob: &[u8], lens: &[usize]) -> String {
    let who = Pubkey::new_from_array([1; 32]);
    model_accounts(&who, &who, &who, blob, lens, false).expect_err("refused")
}

#[test]
fn a_model_in_no_parts_is_refused() {
    let err = refusal(b"", &[]);

    assert_eq!(err, "0 parts of 0 bytes in all for a 0-byte blob");
}

#[test]
fn parts_that_do_not_add_up_to_the_file_are_refused() {
    let err = refusal(b"abcd", &[1, 2]);

    assert_eq!(err, "2 parts of 3 bytes in all for a 4-byte blob");
}

#[test]
fn a_model_in_129_parts_is_refused() {
    let err = refusal(&[0; 129], &[1; 129]);

    assert_eq!(err, "129 parts of 129 bytes in all for a 129-byte blob");
}

#[test]
fn a_file_that_is_not_a_model_is_refused() {
    let err = refusal(&[0; 200], &[200]);

    assert!(err.starts_with("not a model"), "{err}");
}

#[test]
fn a_file_that_is_not_a_model_does_not_ask_for_wide_models() {
    assert!(!needs_wide_models(b""));
    assert!(!needs_wide_models(&[0xff; 200]));
}

#[test]
fn a_model_in_one_account_is_known_by_the_sha256_of_its_file() {
    assert_eq!(
        hex::encode(fingerprint(b"abc", 1)),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
}

#[test]
fn a_model_in_several_accounts_is_known_by_its_chained_hash() {
    assert_eq!(
        hex::encode(fingerprint(b"abc", 2)),
        "365aa7d8f7f9402c4b9434502b4cc89ddb09fe50d7cd95b493b834c62d5a5370"
    );
}

#[test]
fn a_parts_address_comes_from_the_model_its_number_and_the_program() {
    let model = Pubkey::new_from_array([1; 32]);
    let program = Pubkey::new_from_array([2; 32]);

    let address = part_address(&model, 1, &program);

    assert_eq!(
        hex::encode(address.as_ref()),
        "83c92b9beac3db55050372e03167ae1aec7596a0178132c7e7b13926d21b7fb9"
    );
}
