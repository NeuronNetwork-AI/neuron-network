use {
    neuron_node::store::{AnswerRecord, BlockRecord, ExpiredRecord, TxRecord},
    neuron_sequencer::lane::{Answer, Expired},
    solana_pubkey::Pubkey,
};

const ADDRESS: &str = "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi";
const FINGERPRINT: &str = "0707070707070707070707070707070707070707070707070707070707070707";

fn answer() -> AnswerRecord {
    AnswerRecord {
        conversation: ADDRESS.into(),
        request_slot: 9,
        tokens: vec![4, 5],
        ended: 1,
        rng: 11,
        fingerprint: FINGERPRINT.into(),
        positions_read: 3,
        positions_written: 2,
    }
}

fn block() -> BlockRecord {
    BlockRecord {
        slot: 7,
        unix_timestamp: 0,
        parent_blockhash: String::new(),
        blockhash: String::new(),
        state_root: String::new(),
        transactions: Vec::new(),
        added: Vec::new(),
        expired: Vec::new(),
        answers: Vec::new(),
    }
}

fn transaction(tx: &str) -> TxRecord {
    TxRecord {
        signature: "1111111111111111111111111111111111111111111111111111111111111111".into(),
        tx: tx.into(),
        processed: true,
        err: None,
        fee: 0,
        compute_units: 0,
        logs: Vec::new(),
        pre_balances: Vec::new(),
        post_balances: Vec::new(),
        return_data: None,
        inner_instructions: Vec::new(),
    }
}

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

#[test]
fn a_block_with_a_bad_added_model_says_which_slot() {
    let record = BlockRecord {
        added: vec!["junk!".into()],
        ..block()
    };

    let err = record.lane_work().unwrap_err();

    assert!(
        format!("{err:#}").starts_with("slot 7: an added model"),
        "{err:#}"
    );
}

#[test]
fn a_block_with_a_bad_expiry_says_which_slot() {
    let record = BlockRecord {
        expired: vec![ExpiredRecord {
            conversation: "junk!".into(),
            request_slot: 1,
        }],
        ..block()
    };

    let err = record.lane_work().unwrap_err();

    assert!(
        format!("{err:#}").starts_with("slot 7: an expiry"),
        "{err:#}"
    );
}

#[test]
fn a_block_with_a_bad_answer_says_which_slot() {
    let record = BlockRecord {
        answers: vec![AnswerRecord {
            fingerprint: "zz".into(),
            ..answer()
        }],
        ..block()
    };

    let err = record.lane_work().unwrap_err();

    assert!(
        format!("{err:#}").starts_with("slot 7: an answer"),
        "{err:#}"
    );
}

#[test]
fn a_transaction_that_is_not_base64_is_refused_by_slot_and_place() {
    let record = BlockRecord {
        transactions: vec![transaction("%%%")],
        ..block()
    };

    let err = record.decode_transactions().unwrap_err();

    assert!(
        err.to_string().starts_with("slot 7 tx 0: bad base64"),
        "{err}"
    );
}

#[test]
fn a_transaction_that_is_cut_short_is_refused_by_slot_and_place() {
    let record = BlockRecord {
        transactions: vec![transaction("AQID")],
        ..block()
    };

    let err = record.decode_transactions().unwrap_err();

    assert!(
        err.to_string().starts_with("slot 7 tx 0: bad transaction"),
        "{err}"
    );
}

#[test]
fn a_record_with_a_bad_signature_gives_no_outcome() {
    let record = TxRecord {
        signature: "short".into(),
        ..transaction("")
    };

    let err = record.outcome().unwrap_err();

    assert!(err.to_string().starts_with("signature short"), "{err}");
}

#[test]
fn a_block_line_written_before_the_model_lane_has_no_lane_work() {
    let line = r#"{"slot":1,"unix_timestamp":0,"parent_blockhash":"","blockhash":"","state_root":"","transactions":[]}"#;

    let record: BlockRecord = serde_json::from_str(line).unwrap();

    assert!(record.lane_work().unwrap().is_empty());
}
