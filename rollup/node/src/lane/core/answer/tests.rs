use {super::*, solana_pubkey::Pubkey};

const CAPACITY: u32 = 10;
const VOCAB: u32 = 512;

fn question() -> Conversation {
    Conversation {
        waiting: true,
        last_ended: 0,
        bump: 0,
        owner: Pubkey::default(),
        model: Pubkey::default(),
        id: 0,
        capacity: CAPACITY,
        answered: 0,
        vocab: VOCAB,
        bos: 1,
        temp_q16: 11,
        min_p_q16: 12,
        repeat_q16: 13,
        repeat_window: 14,
        rng: 15,
        request_slot: 1,
        max_new: 5,
        read: 2,
        held: 0,
        last_answer_slot: 0,
        last_fingerprint: [0; 32],
        tokens: vec![1, 300],
    }
}

fn answer(tokens: &[u32]) -> Answer {
    Answer {
        conversation: Pubkey::default(),
        request_slot: 1,
        tokens: tokens.to_vec(),
        ended: ENDED_TURN,
        rng: 16,
        fingerprint: [0; 32],
        positions_read: 2,
        positions_written: tokens.len() as u32,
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
