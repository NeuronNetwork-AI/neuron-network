mod waiting;

use {
    neuron_node::{
        lane::Job,
        outside::{Given, JobRecord, Named},
    },
    neuron_sequencer::lane::Conversation,
    std::time::Duration,
    waiting::waiting,
};

const ADDRESS: &str = "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi";

fn record(state: Conversation) -> JobRecord {
    JobRecord::new(&Job {
        conversation: ADDRESS.parse().unwrap(),
        state,
        within: Duration::from_millis(1500),
    })
}

#[test]
fn a_job_record_reads_back_as_the_conversation_it_was_made_from() {
    let sent = record(waiting());

    let (conversation, state) = sent.decode().unwrap();

    assert_eq!(conversation.to_string(), ADDRESS);
    assert_eq!(state, waiting());
    assert_eq!(sent.within_ms, 1500);
}

#[test]
fn a_job_for_a_conversation_that_waits_on_nothing_is_not_read() {
    let sent = record(Conversation {
        waiting: false,
        ..waiting()
    });

    assert_eq!(sent.decode(), None);
}

#[test]
fn a_job_naming_another_request_than_its_account_holds_is_not_read() {
    let sent = JobRecord {
        request_slot: 7,
        ..record(waiting())
    };

    assert_eq!(sent.decode(), None);
}

#[test]
fn a_job_whose_account_is_not_base64_or_is_cut_short_is_not_read() {
    for account in ["***", "", "TkxDMQ=="] {
        let sent = JobRecord {
            account: account.into(),
            ..record(waiting())
        };

        assert_eq!(sent.decode(), None, "{account:?}");
    }
}

#[test]
fn a_job_whose_conversation_is_not_an_address_is_not_read() {
    let sent = JobRecord {
        conversation: "nobody!".into(),
        ..record(waiting())
    };

    assert_eq!(sent.decode(), None);
}

#[test]
fn a_named_request_gives_its_conversation_and_slot() {
    let named = Named {
        conversation: ADDRESS.into(),
        request_slot: 6,
    };

    let (conversation, slot) = named.key().unwrap();

    assert_eq!((conversation.to_string().as_str(), slot), (ADDRESS, 6));
}

#[test]
fn a_named_request_with_a_bad_address_has_no_key() {
    for text in ["", "nobody!", &format!(" {ADDRESS}"), &ADDRESS[1..]] {
        let named = Named {
            conversation: text.into(),
            request_slot: 6,
        };

        assert_eq!(named.key(), None, "{text:?}");
    }
}

#[test]
fn work_from_a_node_with_a_field_this_machine_does_not_know_is_refused() {
    let said = r#"{"jobs":[],"standing":{"written":0,"late":0,"wrong":0},"chances":3,"sharePct":100,"pay":1}"#;

    let err = serde_json::from_str::<Given>(said).unwrap_err();

    assert!(err.to_string().contains("unknown field `pay`"), "{err}");
}

#[test]
fn work_from_a_node_that_hands_out_no_checks_has_none() {
    let said =
        r#"{"jobs":[],"standing":{"written":0,"late":0,"wrong":0},"chances":3,"sharePct":100}"#;

    let given: Given = serde_json::from_str(said).unwrap();

    assert_eq!(given.checks, []);
}
