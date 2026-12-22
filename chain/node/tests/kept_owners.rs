mod scratch;

#[path = "../src/lane/core/fixtures.rs"]
#[allow(dead_code)]
mod fixtures;

use {
    neuron_node::{
        config::OutsideConfig,
        lane::Operators,
        outside::{Outside, HOSTS_WITHIN_SECS},
    },
    neuron_sequencer::lane::Conversation,
    scratch::Scratch,
    solana_pubkey::Pubkey,
    std::time::{SystemTime, UNIX_EPOCH},
};

const STORY: &str = "cGfHcZUHv1BYgnK6PoZmLL1FvWXPAJyGiFv6xvmcvcB";

fn story_owner() -> Pubkey {
    STORY.parse().unwrap()
}

fn machine() -> Pubkey {
    Pubkey::new_from_array([101; 32])
}

fn model() -> Pubkey {
    Pubkey::new_from_array([7; 32])
}

fn open(dir: &Scratch, settings: &str) -> anyhow::Result<Outside> {
    let config: OutsideConfig = toml::from_str(settings).unwrap();
    Outside::open(&config, dir.path(), "")
}

fn node(settings: &str) -> Outside {
    open(&Scratch::new(), settings).unwrap()
}

fn chat() -> Conversation {
    Conversation {
        model: model(),
        ..fixtures::waiting()
    }
}

fn story() -> Conversation {
    Conversation {
        owner: story_owner(),
        ..chat()
    }
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64
}

fn asked_for(outside: &Outside, hosted: Pubkey, seconds_ago: i64) {
    outside.note_take(&machine(), &[hosted], now() - seconds_ago);
}

#[test]
fn a_kept_owner_that_is_not_an_address_stops_the_node_and_is_named() {
    let settings = format!(r#"keep_owners = ["{STORY}", "story"]"#);

    let refused = open(&Scratch::new(), &settings).err().expect("refused");

    assert_eq!(
        refused.to_string(),
        r#"lane.outside.keep_owners: "story" isn't a key"#
    );
}

#[test]
fn an_owner_listed_twice_is_accepted_and_kept() {
    let outside = node(&format!(r#"keep_owners = ["{STORY}", "{STORY}"]"#));

    assert!(outside.keeps(&story()));
}

#[test]
fn nothing_is_kept_on_a_node_that_writes_nothing_itself() {
    let listed = format!(r#"keep_owners = ["{STORY}"]"#);

    let writes = node(&listed).keeps(&story());
    let only_reads = node(&format!("{listed}\nwrite_here = false")).keeps(&story());

    assert_eq!((writes, only_reads), (true, false));
}

#[test]
fn a_machine_that_asked_nearly_five_minutes_ago_still_comes_first() {
    let outside = node("open = true");

    asked_for(&outside, model(), HOSTS_WITHIN_SECS - 10);

    assert!(outside.lends_first(&chat()));
}

#[test]
fn a_machine_that_last_asked_over_five_minutes_ago_is_not_waited_for() {
    let outside = node("open = true");

    asked_for(&outside, model(), 301);

    assert!(!outside.lends_first(&chat()));
}

#[test]
fn a_machine_that_hosts_only_another_model_is_not_waited_for() {
    let outside = node("open = true");

    asked_for(&outside, Pubkey::new_from_array([8; 32]), 0);

    assert!(!outside.lends_first(&chat()));
    assert_eq!(outside.hosts(now()).len(), 1);
}

#[test]
fn a_machine_that_is_not_listed_is_not_waited_for() {
    let unlisted = node("");
    let listed = node(&format!(r#"keys = ["{}"]"#, machine()));

    asked_for(&unlisted, model(), 0);
    asked_for(&listed, model(), 0);

    assert_eq!(
        (listed.lends_first(&chat()), unlisted.lends_first(&chat())),
        (true, false)
    );
}

#[test]
fn a_machine_taken_out_for_wrong_answers_is_not_waited_for() {
    let outside = node("open = true\nchances = 1");
    asked_for(&outside, model(), 0);
    let before = outside.lends_first(&chat());

    outside.count_wrong(&machine());

    assert_eq!((before, outside.lends_first(&chat())), (true, false));
}
