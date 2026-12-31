use neuron_private_machine::{read_question, Refusal};
use serde_json::{json, Value};

const THIRTY_TWO_BYTES: &str = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=";

fn a_question() -> Value {
    json!({
        "model": "ab".repeat(32),
        "conversation": { "kind": "tokens", "tokens": [1, 2, 3] },
        "seed": "7",
        "sampling": { "temp": 0.5, "minP": 1, "repeat": 1, "repeatWindow": 256 },
        "longestAnswer": 1,
        "salt": THIRTY_TWO_BYTES,
        "requestId": THIRTY_TWO_BYTES,
    })
}

fn read(question: &Value) -> Result<(), Refusal> {
    read_question(question.to_string().as_bytes()).map(|_| ())
}

#[test]
fn a_question_at_the_edge_of_every_limit_is_read() {
    assert_eq!(read(&a_question()), Ok(()));
}

#[test]
fn anything_that_could_make_two_machines_disagree_or_fall_over_is_refused() {
    let unreadable = [
        ("/model", json!("AB".repeat(32))),
        ("/model", json!("ab".repeat(31))),
        ("/conversation", json!({ "kind": "picture" })),
        ("/conversation/tokens/0", json!(-1)),
        ("/conversation/tokens/0", json!(4_294_967_296_u64)),
        ("/seed", json!("18446744073709551616")),
        ("/seed", json!("+7")),
        ("/seed", json!("000000000000000000007")),
        ("/seed", json!("")),
        ("/sampling/temp", json!(-0.1)),
        ("/sampling/temp", json!(65_536)),
        ("/sampling/minP", json!(1.000001)),
        ("/sampling/minP", json!(-0.1)),
        ("/sampling/repeat", json!(0)),
        ("/sampling/repeat", json!(65_536)),
        ("/sampling/repeatWindow", json!(257)),
        ("/longestAnswer", json!(0)),
        ("/salt", json!("Bwc=")),
        ("/requestId", json!("not base64")),
    ];
    for (place, value) in unreadable {
        let mut question = a_question();
        *question.pointer_mut(place).unwrap() = value.clone();
        assert_eq!(read(&question), Err(Refusal::Damaged), "{place} as {value}");
    }
}

#[test]
fn what_is_no_question_at_all_is_refused() {
    for sent in [&b""[..], b"{}", b"[]", b"\xff\xfe", b"{\"model\":"] {
        assert_eq!(read_question(sent), Err(Refusal::Damaged));
    }
}
