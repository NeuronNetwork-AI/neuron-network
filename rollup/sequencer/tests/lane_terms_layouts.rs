mod common;

use {
    common::changed,
    neuron_sequencer::{
        added::ModelRecord,
        lane::{ModelTerms, Rules},
    },
    solana_pubkey::Pubkey,
};

fn rules() -> Vec<u8> {
    Rules {
        expiry_slots: 3,
        max_positions: 4,
        authority: None,
    }
    .pack()
}

fn terms() -> Vec<u8> {
    ModelTerms {
        model: Pubkey::new_from_array([3; 32]),
        read_price: 1,
        write_price: 2,
        vocab: 512,
        bos: 1,
        context: 32,
    }
    .pack()
}

fn record() -> Vec<u8> {
    ModelRecord {
        live: true,
        weights_accounts: 1,
        sha256: [5; 32],
        length: 6,
        read_price: 7,
        write_price: 8,
        from_slot: 9,
        announced_slot: 10,
        live_slot: 11,
    }
    .pack()
    .to_vec()
}

#[test]
fn rules_cut_short_or_of_an_unknown_version_or_first_bytes_are_not_rules() {
    assert!(Rules::unpack(&rules()).is_some());

    assert_eq!(Rules::unpack(&rules()[..31]), None);
    assert_eq!(Rules::unpack(&changed(rules(), 4, 3)), None);
    assert_eq!(Rules::unpack(&changed(rules(), 4, 2)), None);
    assert_eq!(Rules::unpack(&changed(rules(), 0, b'X')), None);
    assert_eq!(Rules::unpack(&[]), None);
}

#[test]
fn model_terms_of_another_length_or_version_are_not_terms() {
    assert!(ModelTerms::unpack(&terms()).is_some());

    assert_eq!(ModelTerms::unpack(&terms()[..71]), None);
    assert_eq!(ModelTerms::unpack(&[terms(), vec![0]].concat()), None);
    assert_eq!(ModelTerms::unpack(&changed(terms(), 4, 2)), None);
}

#[test]
fn a_model_record_that_is_neither_live_nor_waiting_is_not_one() {
    assert!(ModelRecord::unpack(&record()).is_some());

    assert_eq!(ModelRecord::unpack(&changed(record(), 8, 2)), None);
}

#[test]
fn a_model_record_of_another_length_or_version_is_not_one() {
    assert_eq!(ModelRecord::unpack(&record()[..127]), None);
    assert_eq!(ModelRecord::unpack(&changed(record(), 4, 2)), None);
}
