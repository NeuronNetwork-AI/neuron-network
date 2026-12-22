mod answer_record;

use {
    answer_record::{answer, FINGERPRINT},
    neuron_node::store::{AnswerRecord, ExpiredRecord},
    neuron_sequencer::lane::{Answer, Expired},
    solana_pubkey::Pubkey,
};

#[test]
fn an_answer_record_reads_back_as_the_answer_it_was_made_from() {
    let written = Answer {
        conversation: Pubkey::new_from_array([3; 32]),
        request_slot: 9,
        tokens: vec![4, 5],
        ended: 2,
        rng: u64::MAX,
        fingerprint: [7; 32],
        positions_read: 3,
        positions_written: 2,
    };
    let json = serde_json::to_string(&AnswerRecord::new(&written)).unwrap();

    let read: AnswerRecord = serde_json::from_str(&json).unwrap();

    assert_eq!(read.decode().unwrap(), written);
}

#[test]
fn an_answer_whose_conversation_is_not_an_address_is_refused() {
    let record = AnswerRecord {
        conversation: "nobody!".into(),
        ..answer()
    };

    assert!(record.decode().is_err());
}

#[test]
fn an_answer_with_a_fingerprint_of_31_bytes_is_refused() {
    let record = AnswerRecord {
        fingerprint: FINGERPRINT[2..].into(),
        ..answer()
    };

    let err = record.decode().unwrap_err();

    assert!(
        err.to_string().contains("expected 32 bytes of hex"),
        "{err}"
    );
}

#[test]
fn an_expiry_record_reads_back_as_the_expiry_it_was_made_from() {
    let expired = Expired {
        conversation: Pubkey::new_from_array([3; 32]),
        request_slot: 12,
    };

    let read = ExpiredRecord::new(&expired).decode().unwrap();

    assert_eq!(read, expired);
}
