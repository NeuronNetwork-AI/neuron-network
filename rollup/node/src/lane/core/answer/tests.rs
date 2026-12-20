use {
    super::*,
    crate::lane::core::{
        fixtures::{self, waiting, VOCAB},
        request::request_of,
    },
};

fn question() -> Conversation {
    Conversation {
        temp_q16: 11,
        min_p_q16: 12,
        repeat_q16: 13,
        repeat_window: 14,
        rng: 15,
        ..waiting()
    }
}

fn answer(tokens: &[u32]) -> Answer {
    Answer {
        rng: 16,
        ..fixtures::answer(tokens)
    }
}

#[test]
fn a_reading_names_the_wrong_word_first_and_the_fingerprint_when_the_words_are_right() {
    let right = answer(&[4]);
    let wrong = Wrong::At {
        word: 0,
        claimed: Next::Word(4),
        model: Next::Word(5),
    };
    let work = || WorkTrace::start(request_of(&right));
    let same_work = Answer {
        fingerprint: work().fingerprint,
        ..right.clone()
    };
    let cases = [
        (&right, Some(wrong), Some(Differs::Text(wrong))),
        (&right, None, Some(Differs::Fingerprint)),
        (&same_work, None, None),
    ];
    for (answer, wrong, differs) in cases {
        assert_eq!(Reading::of(answer, wrong, work()).differs, differs);
    }
}

#[test]
fn an_answer_at_each_limit_has_the_right_shape() {
    let unlimited = Conversation {
        max_new: 0,
        ..question()
    };
    assert_eq!(misshapen(&question(), &answer(&[])), None);
    assert_eq!(misshapen(&question(), &answer(&[VOCAB - 1; 5])), None);
    assert_eq!(misshapen(&unlimited, &answer(&[4; 8])), None);
}

#[test]
fn an_answer_past_a_limit_is_misshapen() {
    let unlimited = Conversation {
        max_new: 0,
        ..question()
    };
    let no_ending = Answer {
        ended: 0,
        ..answer(&[4])
    };
    let read_more = Answer {
        positions_read: 3,
        ..answer(&[4])
    };
    let wrote_more = Answer {
        positions_written: 2,
        ..answer(&[4])
    };
    let cases = [
        (question(), no_ending, Misshapen::Ending),
        (unlimited, answer(&[4; 9]), Misshapen::OverCapacity),
        (question(), answer(&[4; 6]), Misshapen::OverAsked),
        (question(), answer(&[VOCAB]), Misshapen::UnknownWord),
        (question(), read_more, Misshapen::Positions),
        (question(), wrote_more, Misshapen::Positions),
    ];
    for (question, answer, why) in cases {
        assert_eq!(misshapen(&question, &answer), Some(why));
    }
}

#[test]
fn an_answer_is_read_as_the_claim_at_the_end_of_its_question() {
    let text = answer_text(&question(), &answer(&[4, 5, 6])).unwrap();
    assert_eq!(
        text,
        Text {
            tokens: vec![1, 300, 4, 5, 6],
            max_seq: 10,
            temp_q16: 11,
            min_p_q16: 12,
            repeat_q16: 13,
            repeat_window: 14,
            claims: vec![Claim {
                from: 2,
                len: 3,
                max_new: 5,
                ended: DONE_EOS,
                rng: 15,
                rng_after: 16,
            }],
        }
    );
    let no_ending = Answer {
        ended: 0,
        ..answer(&[4])
    };
    assert_eq!(answer_text(&question(), &no_ending), None);
}

#[test]
fn every_ending_keeps_its_name_and_its_engine_code() {
    let endings = [
        (ENDED_TURN, "turn", DONE_EOS),
        (ENDED_FULL, "full", DONE_FULL),
        (ENDED_LIMIT, "limit", DONE_LIMIT),
    ];
    for (recorded, name, engine) in endings {
        assert_eq!(ended_name(recorded), Some(name));
        assert_eq!(ended_named(name), Some(recorded));
        assert_eq!(ended_by(engine), Some(recorded));
    }
    assert_eq!(ended_name(0), None);
    assert_eq!(ended_named("other"), None);
    assert_eq!(ended_by(0), None);
}

#[test]
fn a_difference_names_the_first_word_that_differs_counted_from_one() {
    let differs = Differs::Text(Wrong::At {
        word: 4,
        claimed: Next::Word(7),
        model: Next::End(DONE_EOS),
    });
    assert_eq!(
        differs.to_string(),
        "word 5 is token 7, and the model writes the end"
    );
}
