mod answer_record;

use {
    answer_record::answer,
    neuron_node::store::{AnswerRecord, BlockRecord, ExpiredRecord, TxRecord},
};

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
