#![allow(dead_code)]

use neuron_node::store::AnswerRecord;

pub const ADDRESS: &str = "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi";
pub const FINGERPRINT: &str = "0707070707070707070707070707070707070707070707070707070707070707";

pub fn answer() -> AnswerRecord {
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
