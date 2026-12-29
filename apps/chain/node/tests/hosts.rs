//! How many of an operator's machines host each model (`Outside::hosts`): the count follows
//! machines as they ask for work and go quiet.

mod common;

use {
    common::*,
    neuron_node::{
        config::OutsideConfig,
        outside::{Outside, HOSTS_WITHIN_SECS},
    },
    solana_pubkey::Pubkey,
};

const NOW: i64 = 1_800_000_000;

fn book(name: &str) -> Outside {
    let dir = temp_dir(name);
    let config = OutsideConfig {
        keys: Vec::new(),
        chances: 3,
        write_here: false,
        keep_owners: Vec::new(),
        job_ms: 30_000,
        word_ms: 500,
        follow_ms: 0,
        late_cut_pct: 25,
        late_floor_pct: 10,
        late_recover: 2,
        invite_key: None,
        gate_key: None,
        site: None,
        open: false,
    };
    Outside::open(&config, &dir, "").unwrap()
}

fn key(n: u8) -> Pubkey {
    Pubkey::new_from_array([n; 32])
}

#[test]
fn a_model_no_machine_holds_has_no_count() {
    let outside = book("hosts-none");
    assert!(outside.hosts(NOW).is_empty());
    outside.note_take(&key(1), &[key(10)], NOW);
    assert_eq!(outside.hosts(NOW).get(&key(11)), None);
}

#[test]
fn each_machine_that_asked_counts_once_for_each_model_it_holds() {
    let outside = book("hosts-count");
    outside.note_take(&key(1), &[key(10), key(11)], NOW);
    outside.note_take(&key(2), &[key(10)], NOW);
    outside.note_take(&key(2), &[key(10)], NOW + 5);
    let hosts = outside.hosts(NOW + 5);
    assert_eq!(hosts.get(&key(10)), Some(&2));
    assert_eq!(hosts.get(&key(11)), Some(&1));
}

#[test]
fn a_machine_that_names_other_models_next_time_stops_counting_for_the_first() {
    let outside = book("hosts-change");
    outside.note_take(&key(1), &[key(10)], NOW);
    outside.note_take(&key(1), &[key(11)], NOW + 10);
    let hosts = outside.hosts(NOW + 10);
    assert_eq!(hosts.get(&key(10)), None);
    assert_eq!(hosts.get(&key(11)), Some(&1));
}

#[test]
fn a_machine_that_has_gone_quiet_stops_counting_and_one_that_returns_counts_again() {
    let outside = book("hosts-quiet");
    outside.note_take(&key(1), &[key(10)], NOW);
    assert_eq!(
        outside.hosts(NOW + HOSTS_WITHIN_SECS).get(&key(10)),
        Some(&1)
    );
    assert_eq!(
        outside.hosts(NOW + HOSTS_WITHIN_SECS + 1).get(&key(10)),
        None
    );
    outside.note_take(&key(1), &[key(10)], NOW + 1_000);
    assert_eq!(outside.hosts(NOW + 1_000).get(&key(10)), Some(&1));
}

#[test]
fn a_node_that_takes_no_operators_says_no_model_is_hosted() {
    let dir = temp_dir("hosts-rpc");
    let node = open_node(&dir);
    node.produce_block(GENESIS + 1);
    let listed = result(&node, "getLaneHosts", serde_json::json!([]));
    assert_eq!(listed["value"], serde_json::json!({}));
    assert_eq!(listed["withinSecs"], HOSTS_WITHIN_SECS);
}
