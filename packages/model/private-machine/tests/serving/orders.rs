use crate::{
    device::{lock, lock_in_an_odd_size, with_other_words},
    host::{a_question, now, story_model, with_machine, Host, QUICK},
    PARTNER,
};
use neuron_private_machine::Pace;
use serde_json::json;
use std::time::Duration;

fn asking(pace: Pace, test: impl FnOnce(&mut Host)) {
    let Some(blob) = story_model() else {
        return eprintln!("no weights; skipped");
    };
    with_machine(&blob, pace, test).unwrap();
}

fn sign(host: &mut Host, id: &str, partner: &str, at: u64) -> serde_json::Value {
    let machines = [partner, &host.machine];
    host.order(
        json!({ "do": "sign", "question": id, "attempt": 0, "machines": machines, "at": at }),
    );
    host.hear()
}

#[test]
fn two_machines_sign_the_same_statement() {
    let mut statements = vec![];
    for _ in 0..2 {
        asking(QUICK, |host| {
            host.answer_to("q", &a_question(json!({})));
            let signed = sign(host, "q", PARTNER, now());
            assert_eq!(signed["tell"], "signed");
            statements.push(
                [
                    &signed["statement"]["question"],
                    &signed["statement"]["answer"],
                ]
                .map(|v| v.to_string()),
            );
        });
    }

    assert_eq!(statements.first(), statements.last());
}

#[test]
fn every_machine_has_its_own_keys_and_every_answer_its_own_nonce() {
    let mut drawn = vec![];
    for _ in 0..2 {
        asking(QUICK, |host| {
            let asked = host.ask("q", &a_question(json!({})));
            let nonce = host.nonce_of("q");
            host.pieces_of(&asked, &nonce);
            drawn.push([host.machine.clone(), host.lock_key.clone(), nonce]);
        });
    }

    if let [first, second] = &drawn[..] {
        assert!(first.iter().zip(second).all(|(one, other)| one != other));
    }
}

#[test]
fn a_stopped_answer_adds_nothing_to_the_next_one() {
    let long = json!({ "longestAnswer": 500, "conversation": { "kind": "tokens", "tokens": [1] } });
    asking(QUICK, |host| {
        let question = a_question(json!({}));
        let expected = host.answer_to("alone", &question).words;
        for _ in 0..10 {
            host.ask("stopped", &a_question(long.clone()));
            host.nonce_of("stopped");
            let next = lock(&question, &host.machine, &host.lock_key);
            let locked = next.question.to_string();
            host.order(json!({ "do": "stop", "question": "stopped" }));
            host.order(json!({ "do": "answer", "question": "next", "locked": locked }));
            let nonce = host.nonce_of("next");

            assert_eq!(host.pieces_of(&next, &nonce).words, expected);
        }
    });
}

#[test]
fn an_answer_that_takes_long_to_send_isnt_taken_for_silence() {
    let slow = Pace {
        piece_every: Duration::from_millis(40),
        longest_silence: Duration::from_secs(1),
    };
    asking(slow, |host| {
        assert_eq!(host.answer_to("q", &a_question(json!({}))).pieces, 40);
    });
}

#[test]
fn an_order_without_an_end_ends_the_program_before_it_fills_the_memory() {
    let Some(blob) = story_model() else {
        return eprintln!("no weights; skipped");
    };
    let ended = with_machine(&blob, QUICK, |host| {
        let endless = "A".repeat(3 << 20);
        host.order(json!({ "do": "answer", "question": "q", "locked": endless }));
        assert!(host.is_gone());
    });

    assert!(ended.is_err());
}

#[test]
fn a_replaced_partner_is_signed_for_again_without_writing_again() {
    asking(QUICK, |host| {
        host.answer_to("q", &a_question(json!({})));
        let at = now();
        let (first, second) = (
            sign(host, "q", PARTNER, at),
            sign(host, "q", PARTNER, at + 1),
        );

        assert_eq!(first["statement"]["answer"], second["statement"]["answer"]);
        assert_ne!(first["statement"]["rest"], second["statement"]["rest"]);
    });
}

#[test]
fn a_machine_signs_only_what_it_wrote_with_a_machine_of_the_group_and_at_the_right_time() {
    asking(QUICK, |host| {
        host.answer_to("q", &a_question(json!({})));
        let own = host.machine.clone();
        let refused = [
            sign(host, "another question", PARTNER, now()),
            sign(host, "q", &"ab".repeat(32), now()),
            sign(host, "q", &own, now()),
            sign(host, "q", PARTNER, now() - 120),
            sign(host, "q", PARTNER, now() + 120),
        ];

        assert_eq!(
            refused.map(|told| told["tell"].to_string()),
            ["\"not-signed\""; 5]
        );
        assert_eq!(sign(host, "q", PARTNER, now())["tell"], "signed");
    });
}

#[test]
fn a_question_it_cant_answer_is_refused_and_the_next_one_is_answered() {
    let unanswerable = [
        json!({ "model": "cd".repeat(32) }),
        json!({ "conversation": { "kind": "tokens", "tokens": [403, 407] } }),
        json!({ "conversation": { "kind": "tokens", "tokens": [1, 512] } }),
        json!({ "conversation": { "kind": "tokens", "tokens": vec![1; 512] } }),
        json!({ "conversation": { "kind": "text", "turns": [{ "from": "user", "text": "Hi" }] } }),
        json!({ "sampling": { "temp": -1, "minP": 0, "repeat": 1, "repeatWindow": 0 } }),
    ];
    asking(QUICK, |host| {
        for changes in unanswerable {
            host.ask("bad", &a_question(changes.clone()));
            let mut told = host.hear();
            while told["tell"] == "started" || told["tell"] == "piece" {
                told = host.hear();
            }
            assert_eq!(
                told,
                json!({ "tell": "refused", "question": "bad" }),
                "{changes}"
            );
        }
        assert_eq!(host.answer_to("good", &a_question(json!({}))).pieces, 40);
    });
}

#[test]
fn a_bad_machine_of_the_group_cant_put_other_words_under_the_same_seal() {
    asking(QUICK, |host| {
        let honest = lock(&a_question(json!({})), &host.machine, &host.lock_key);
        let other_words = a_question(json!({ "seed": "8" }));
        let swapped = with_other_words(honest.question, &other_words);

        host.order(json!({ "do": "answer", "question": "q", "locked": swapped.to_string() }));

        assert_eq!(host.hear()["tell"], "refused");
    });
}

#[test]
fn a_stranger_cant_stop_the_machine_with_a_question_that_makes_no_sense() {
    let nested = "[".repeat(5_000) + &"]".repeat(5_000);
    asking(QUICK, |host| {
        for nonsense in ["", "{", "null", r#"{"openings":7}"#, &nested] {
            host.order(json!({ "do": "answer", "question": "bad", "locked": nonsense }));
            assert_eq!(host.hear()["tell"], "refused");
        }
        assert_eq!(host.answer_to("good", &a_question(json!({}))).pieces, 40);
    });
}

#[test]
fn a_question_whose_size_gives_something_away_is_refused() {
    asking(QUICK, |host| {
        let odd = lock_in_an_odd_size(&a_question(json!({})), &host.machine, &host.lock_key);

        host.order(json!({ "do": "answer", "question": "q", "locked": odd.question.to_string() }));

        assert_eq!(host.hear()["tell"], "refused");
    });
}

#[test]
fn after_a_stop_nothing_more_is_sent_or_signed_and_the_next_question_is_answered() {
    let slow = Pace {
        piece_every: Duration::from_millis(100),
        ..QUICK
    };
    asking(slow, |host| {
        host.ask("stopped", &a_question(json!({})));
        assert_eq!(host.hear()["tell"], "started");
        host.order(json!({ "do": "stop", "question": "stopped" }));
        let mut told = sign(host, "stopped", PARTNER, now());
        while told["tell"] == "piece" {
            told = host.hear();
        }
        assert_eq!(told["tell"], "not-signed");
        host.ask("next", &a_question(json!({})));

        assert_eq!(host.hear()["tell"], "started");
        assert_eq!(host.hear()["question"], "next");
    });
}

#[test]
fn a_second_question_while_one_is_being_written_is_refused_and_the_first_goes_on() {
    let slow = Pace {
        piece_every: Duration::from_millis(5),
        ..QUICK
    };
    asking(slow, |host| {
        host.ask("one", &a_question(json!({})));
        host.ask("two", &a_question(json!({})));
        let mut told = vec![];
        while told
            .last()
            .is_none_or(|told: &serde_json::Value| told["tell"] != "written")
        {
            told.push(host.hear());
        }

        let refused: Vec<_> = told
            .iter()
            .filter(|told| told["tell"] == "refused")
            .collect();
        assert_eq!(refused, [&json!({ "tell": "refused", "question": "two" })]);
        assert_eq!(
            told.last(),
            Some(&json!({ "tell": "written", "question": "one" }))
        );
    });
}

#[test]
fn a_machine_whose_model_says_nothing_for_too_long_stops_sending() {
    let impatient = Pace {
        longest_silence: Duration::ZERO,
        ..QUICK
    };
    asking(impatient, |host| {
        host.ask("q", &a_question(json!({})));
        assert_eq!(host.hear()["tell"], "started");

        assert_eq!(sign(host, "q", PARTNER, now())["tell"], "not-signed");
    });
}

#[test]
fn a_line_that_is_no_order_ends_the_program_with_an_error() {
    let Some(blob) = story_model() else {
        return eprintln!("no weights; skipped");
    };
    let ended = with_machine(&blob, QUICK, |host| host.order(json!({ "do": "shutdown" })));

    assert!(ended.is_err());
}
