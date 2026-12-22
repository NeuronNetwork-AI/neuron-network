mod lending_desk;
mod scratch;

#[path = "../src/lane/core/fixtures.rs"]
#[allow(dead_code)]
mod fixtures;

use {
    lending_desk::{machine, model, Desk, LONG_ENOUGH},
    neuron_sequencer::lane::Conversation,
    solana_pubkey::Pubkey,
};

const STORY: &str = "cGfHcZUHv1BYgnK6PoZmLL1FvWXPAJyGiFv6xvmcvcB";
const HOUR_LONG_WAIT: &str = "open = true\nfollow_ms = 3600000";

fn chat() -> Conversation {
    Conversation {
        model: model(),
        request_slot: 1,
        ..fixtures::waiting()
    }
}

#[test]
fn a_kept_owners_question_goes_to_a_machine_when_the_node_writes_nothing_itself() {
    let owner: Pubkey = STORY.parse().unwrap();
    let desk = Desk::open(&format!(
        "open = true\nwrite_here = false\nkeep_owners = [\"{STORY}\"]"
    ));

    desk.ask(Conversation { owner, ..chat() });

    assert_eq!(desk.jobs_taken(false, 4), 1);
}

#[test]
fn a_question_a_machine_hands_back_is_written_by_the_node_without_waiting_again() {
    let desk = Desk::open(HOUR_LONG_WAIT);
    desk.machine_asks();
    desk.lane.spawn();
    desk.ask(chat());
    assert_eq!(desk.jobs_taken(false, 4), 1);

    assert_eq!(desk.jobs_taken(true, 0), 0);

    desk.wait_until_the_node_tried_to_write_it();
    desk.lane.stop_within(LONG_ENOUGH);
}

#[test]
fn a_question_held_by_a_machine_that_is_taken_off_is_written_by_the_node_without_waiting_again() {
    let desk = Desk::open(HOUR_LONG_WAIT);
    desk.machine_asks();
    desk.lane.spawn();
    desk.ask(chat());
    assert_eq!(desk.jobs_taken(false, 4), 1);

    desk.lane.take_back(&machine());

    desk.wait_until_the_node_tried_to_write_it();
    desk.lane.stop_within(LONG_ENOUGH);
}
