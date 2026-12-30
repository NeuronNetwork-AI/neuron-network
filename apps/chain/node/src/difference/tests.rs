use {super::*, serde_json::json};

fn named(index: Option<usize>) -> AnswerNamed {
    AnswerNamed {
        index,
        conversation: "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B".into(),
        request_slot: 41,
    }
}

#[test]
fn what_a_report_says_of_a_difference_is_a_name_addresses_and_numbers() {
    let words = WordsPart {
        at: Some(2),
        recorded: None,
        ran: Some(77),
    };
    let conversation = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
    let cases = [
        (
            Told::Answer {
                answer: named(Some(0)),
                words,
            },
            json!({"what": "answer", "index": 0, "conversation": conversation, "requestSlot": 41, "at": 2, "ran": 77}),
        ),
        (
            Told::NotAnAnswer {
                answer: named(None),
            },
            json!({"what": "not-an-answer", "conversation": conversation, "requestSlot": 41}),
        ),
        (
            Told::StateRoot {
                recorded: None,
                ran: "ab".repeat(32),
            },
            json!({"what": "state-root", "ran": "ab".repeat(32)}),
        ),
        (
            Told::Transaction { index: 3 },
            json!({"what": "transaction", "index": 3}),
        ),
        (Told::ParentBlockhash, json!({"what": "parent-blockhash"})),
    ];
    for (told, sent) in cases {
        assert_eq!(serde_json::to_value(&told).unwrap(), sent);
        assert_eq!(serde_json::from_value::<Told>(sent).unwrap(), told);
    }
}

#[test]
fn a_recorded_state_root_is_passed_on_only_when_it_is_one() {
    let root = "0f".repeat(32);
    assert_eq!(root_in(&root), Some(root.clone()));
    for other in [
        "",
        "/home/someone",
        &root[1..],
        &"0F".repeat(32),
        &"zz".repeat(32),
    ] {
        assert_eq!(root_in(other), None, "{other}");
    }
}
