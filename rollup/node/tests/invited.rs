//! The list of keys that may take work (`neuron_node::outside`): where it starts, how it
//! changes, and that it stays as it is across a restart. Needs no model.

mod common;

use {
    common::temp_dir,
    neuron_node::{
        config::OutsideConfig,
        outside::{Outside, INVITED_FILE},
    },
    solana_pubkey::Pubkey,
};

fn config(keys: &[Pubkey]) -> OutsideConfig {
    OutsideConfig {
        keys: keys.iter().map(Pubkey::to_string).collect(),
        chances: 3,
        write_here: false,
        job_ms: 30_000,
        word_ms: 500,
        follow_ms: 0,
        late_cut_pct: 25,
        late_floor_pct: 10,
        late_recover: 2,
        invite_key: None,
        open: false,
    }
}

fn key(n: u8) -> Pubkey {
    Pubkey::new_from_array([n; 32])
}

#[test]
fn the_settings_give_the_first_list_and_a_machine_is_let_in_and_out_without_a_restart() {
    let dir = temp_dir("invited-change");
    let outside = Outside::open(&config(&[key(1)]), &dir, "").unwrap();
    assert_eq!(outside.invited(), [key(1)]);
    assert!(outside.lists(&key(1)) && !outside.lists(&key(2)));

    let gone = outside.invite(&[key(2)], &[key(1), key(3)]).unwrap();
    assert_eq!(gone, [key(1)]);
    assert!(outside.lists(&key(2)) && !outside.lists(&key(1)));
}

#[test]
fn the_list_is_kept_and_the_settings_do_not_put_a_removed_key_back() {
    let dir = temp_dir("invited-restart");
    let outside = Outside::open(&config(&[key(1)]), &dir, "").unwrap();
    outside.invite(&[key(2)], &[key(1)]).unwrap();
    drop(outside);
    assert!(dir.join(INVITED_FILE).exists());

    let again = Outside::open(&config(&[key(1)]), &dir, "").unwrap();
    assert_eq!(again.invited(), [key(2)]);
}

#[test]
fn a_node_starts_with_no_keys_and_takes_them_later() {
    let dir = temp_dir("invited-empty");
    let outside = Outside::open(&config(&[]), &dir, "").unwrap();
    assert!(outside.invited().is_empty() && !outside.lists(&key(1)));
    outside.invite(&[key(1)], &[]).unwrap();
    let again = Outside::open(&config(&[]), &dir, "").unwrap();
    assert!(again.lists(&key(1)));
}

#[test]
fn with_joining_open_the_list_is_not_looked_at() {
    let dir = temp_dir("invited-open");
    let open = OutsideConfig {
        open: true,
        ..config(&[])
    };
    let outside = Outside::open(&open, &dir, "").unwrap();
    assert!(outside.lists(&key(9)));
}

#[test]
fn only_the_key_the_settings_name_changes_the_list() {
    let dir = temp_dir("invited-admin");
    let named = OutsideConfig {
        invite_key: Some(key(7).to_string()),
        ..config(&[key(1)])
    };
    let outside = Outside::open(&named, &dir, "").unwrap();
    assert!(outside.is_invite_key(&key(7)));
    assert!(!outside.is_invite_key(&key(1)) && !outside.lists(&key(7)));
    let none = Outside::open(&config(&[]), &temp_dir("invited-no-admin"), "").unwrap();
    assert!(!none.is_invite_key(&key(7)));
}
