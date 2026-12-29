use super::*;
use crate::{
    answer_stream::Ending,
    question::read_question,
    refusal::Refusal,
    signer::{SignRequest, Signed, Signer},
    unsigned::Unsigned,
};

const PARTNER: &str = "8139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394";
const QUESTION: &str = r#"{
    "model": "abababababababababababababababababababababababababababababababab",
    "conversation": { "kind": "tokens", "tokens": [1] },
    "seed": "7",
    "sampling": { "temp": 0, "minP": 0, "repeat": 1, "repeatWindow": 0 },
    "longestAnswer": 1,
    "salt": "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=",
    "requestId": "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc="
}"#;
const CLOSING: Closing = Closing {
    ending: Ending::Finished,
    work: [0; 32],
};

fn writing(id: usize, signer: &Signer) -> Writing {
    let sent = QUESTION.as_bytes().to_vec();
    let question = read_question(&sent).unwrap();
    let opened = Opened {
        sent,
        answer_key: [0; 32],
        group: vec![signer.machine(), PARTNER.into()],
    };
    Writing::new(id.to_string(), 0, (question, opened), &[0; 32])
}

#[test]
fn an_answer_nobody_waits_for_any_more_frees_the_model() {
    let writing = writing(0, &Signer::from_secret(&[1; 32]));
    let goes_on = writing.goes_on.clone();
    assert!(goes_on.into_next_pass());

    drop(writing);

    assert!(!goes_on.into_next_pass());
}

#[test]
fn a_model_still_reading_a_long_question_isnt_taken_for_silent() {
    let pace = Pace {
        piece_every: Duration::ZERO,
        longest_silence: Duration::from_millis(500),
    };
    let writing = writing(0, &Signer::from_secret(&[1; 32]));
    std::thread::sleep(Duration::from_millis(510));
    assert!(writing.is_silent(&pace));

    writing.goes_on.into_next_pass();

    assert!(!writing.is_silent(&pace));
}

#[test]
fn only_the_last_256_answers_can_still_be_signed() {
    let signer = Signer::from_secret(&[1; 32]);
    let mut unsigned = Unsigned::default();
    for id in 0..257 {
        let mut writing = writing(id, &signer);
        writing.finish(CLOSING);
        unsigned.keep(writing.into_finished().unwrap());
    }
    let request = SignRequest {
        machines: [signer.machine(), PARTNER.into()],
        at: 0,
    };
    let sign = |id: &str| -> Result<Signed, Refusal> { unsigned.sign(&signer, id, &request, 0) };

    assert_eq!(sign("0"), Err(Refusal::NothingToSign));
    assert!(sign("1").is_ok());
    assert!(sign("256").is_ok());
}
