//! The list of keys that may take work (`neuron_node::outside`): where it starts, how it
//! changes, and that it stays as it is across a restart. Needs no model.

mod common;

use {
    common::temp_dir,
    neuron_node::{
        config::OutsideConfig,
        outside::{
            Joining, NotInvited, NotJoined, Outside, INVITED_FILE, MAX_REQUESTS, REQUESTS_FILE,
            REQUEST_KEEP_SECS,
        },
    },
    solana_pubkey::Pubkey,
};

fn config(keys: &[Pubkey]) -> OutsideConfig {
    OutsideConfig {
        keys: keys.iter().map(Pubkey::to_string).collect(),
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

    let gone = outside.invite(1, &[key(2)], &[key(1), key(3)]).unwrap();
    assert_eq!(gone, [key(1)]);
    assert!(outside.lists(&key(2)) && !outside.lists(&key(1)));
}

#[test]
fn the_list_is_kept_and_the_settings_do_not_put_a_removed_key_back() {
    let dir = temp_dir("invited-restart");
    let outside = Outside::open(&config(&[key(1)]), &dir, "").unwrap();
    outside.invite(1, &[key(2)], &[key(1)]).unwrap();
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
    outside.invite(1, &[key(1)], &[]).unwrap();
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
        gate_key: None,
        ..config(&[key(1)])
    };
    let outside = Outside::open(&named, &dir, "").unwrap();
    assert!(outside.is_invite_key(&key(7)));
    assert!(!outside.is_invite_key(&key(1)) && !outside.lists(&key(7)));
    let none = Outside::open(&config(&[]), &temp_dir("invited-no-admin"), "").unwrap();
    assert!(!none.is_invite_key(&key(7)));
}

#[test]
fn a_change_sent_again_after_a_later_one_is_refused_and_stays_refused_after_a_restart() {
    let dir = temp_dir("invited-replay");
    let outside = Outside::open(&config(&[]), &dir, "").unwrap();
    outside.invite(10, &[key(2)], &[]).unwrap();
    outside.invite(11, &[], &[key(2)]).unwrap();
    let again = outside.invite(10, &[key(2)], &[]);
    assert!(matches!(again, Err(NotInvited::Replayed)), "{again:?}");
    let same_time = outside.invite(11, &[key(2)], &[]);
    assert!(
        matches!(same_time, Err(NotInvited::Replayed)),
        "{same_time:?}"
    );
    assert!(outside.invited().is_empty());

    drop(outside);
    let reopened = Outside::open(&config(&[]), &dir, "").unwrap();
    let again = reopened.invite(10, &[key(2)], &[]);
    assert!(matches!(again, Err(NotInvited::Replayed)), "{again:?}");
    assert!(reopened.invited().is_empty());
}

#[test]
fn a_list_kept_as_only_its_keys_still_loads_and_takes_a_change() {
    let dir = temp_dir("invited-old");
    std::fs::write(dir.join(INVITED_FILE), format!("[\"{}\"]", key(1))).unwrap();
    let outside = Outside::open(&config(&[key(5)]), &dir, "").unwrap();
    assert_eq!(outside.invited(), [key(1)]);
    outside.invite(1, &[key(2)], &[]).unwrap();
    assert_eq!(outside.invited(), [key(1), key(2)]);
}

#[test]
fn the_key_that_changes_the_list_cannot_be_put_on_it() {
    let dir = temp_dir("invited-own");
    let named = OutsideConfig {
        invite_key: Some(key(7).to_string()),
        gate_key: None,
        ..config(&[])
    };
    let outside = Outside::open(&named, &dir, "").unwrap();
    let refused = outside.invite(1, &[key(2), key(7)], &[]);
    assert!(matches!(refused, Err(NotInvited::OwnKey)), "{refused:?}");
    assert!(outside.invited().is_empty());
}

#[test]
fn the_key_that_changes_the_list_never_takes_work_when_joining_is_open() {
    let open = OutsideConfig {
        open: true,
        invite_key: Some(key(7).to_string()),
        gate_key: None,
        ..config(&[])
    };
    let outside = Outside::open(&open, &temp_dir("invited-open-own"), "").unwrap();
    assert!(outside.lists(&key(9)) && !outside.lists(&key(7)));
}

#[test]
fn the_key_that_changes_the_list_never_takes_work_when_the_kept_list_holds_it() {
    let dir = temp_dir("invited-kept-own");
    std::fs::write(
        dir.join(INVITED_FILE),
        format!("[\"{}\", \"{}\"]", key(1), key(7)),
    )
    .unwrap();
    let named = OutsideConfig {
        invite_key: Some(key(7).to_string()),
        gate_key: None,
        ..config(&[])
    };
    let outside = Outside::open(&named, &dir, "").unwrap();
    assert!(outside.lists(&key(1)) && !outside.lists(&key(7)));
}

#[test]
fn a_list_that_cannot_be_read_stops_the_node_and_names_the_file() {
    let dir = temp_dir("invited-corrupt");
    std::fs::write(dir.join(INVITED_FILE), "[\"not a key\"").unwrap();
    let Err(error) = Outside::open(&config(&[key(1)]), &dir, "") else {
        panic!("a list that can't be read was taken");
    };
    let said = format!("{error:#}");
    assert!(said.contains(INVITED_FILE), "{said}");
    std::fs::write(dir.join(INVITED_FILE), "[\"nope\"]").unwrap();
    let Err(error) = Outside::open(&config(&[key(1)]), &dir, "") else {
        panic!("a key that isn't one was taken");
    };
    let said = format!("{error:#}");
    assert!(
        said.contains(INVITED_FILE) && said.contains("isn't a key"),
        "{said}"
    );
}

fn key_n(n: usize) -> Pubkey {
    let mut bytes = [0u8; 32];
    bytes[..8].copy_from_slice(&(n as u64 + 1).to_le_bytes());
    Pubkey::new_from_array(bytes)
}

#[test]
fn a_key_that_asks_to_join_waits_once_and_keeps_the_time_of_its_first_request() {
    let outside = Outside::open(&config(&[key(1)]), &temp_dir("join-once"), "").unwrap();
    assert_eq!(outside.ask_to_join(&key(2), 100).unwrap(), Joining::Waiting);
    assert_eq!(outside.ask_to_join(&key(2), 200).unwrap(), Joining::Waiting);
    assert_eq!(outside.ask_to_join(&key(3), 150).unwrap(), Joining::Waiting);
    assert_eq!(outside.requests(150), [(key(2), 100), (key(3), 150)]);
    assert!(!outside.lists(&key(2)), "asking lets nobody in");
}

#[test]
fn a_key_on_the_list_or_the_key_that_changes_it_is_not_kept_as_waiting() {
    let named = OutsideConfig {
        invite_key: Some(key(7).to_string()),
        gate_key: None,
        ..config(&[key(1)])
    };
    let outside = Outside::open(&named, &temp_dir("join-listed"), "").unwrap();
    assert_eq!(outside.ask_to_join(&key(1), 100).unwrap(), Joining::Listed);
    let own = outside.ask_to_join(&key(7), 100);
    assert!(matches!(own, Err(NotJoined::InviteKey)), "{own:?}");
    assert!(outside.requests(100).is_empty());
}

#[test]
fn no_more_than_the_most_requests_are_kept_and_a_waiting_key_still_hears_it_waits() {
    let outside = Outside::open(&config(&[]), &temp_dir("join-cap"), "").unwrap();
    for n in 0..MAX_REQUESTS {
        assert_eq!(
            outside.ask_to_join(&key_n(n), 100).unwrap(),
            Joining::Waiting
        );
    }
    let over = outside.ask_to_join(&key_n(MAX_REQUESTS), 100);
    assert!(matches!(over, Err(NotJoined::Full)), "{over:?}");
    assert_eq!(outside.requests(100).len(), MAX_REQUESTS);
    assert_eq!(
        outside.ask_to_join(&key_n(0), 101).unwrap(),
        Joining::Waiting
    );
}

#[test]
fn requests_that_are_old_enough_make_room_for_new_ones() {
    let outside = Outside::open(&config(&[]), &temp_dir("join-expire"), "").unwrap();
    for n in 0..MAX_REQUESTS {
        outside.ask_to_join(&key_n(n), 100).unwrap();
    }
    let later = 100 + REQUEST_KEEP_SECS + 1;
    assert_eq!(
        outside.ask_to_join(&key_n(MAX_REQUESTS), later).unwrap(),
        Joining::Waiting
    );
    assert_eq!(outside.requests(later), [(key_n(MAX_REQUESTS), later)]);
}

#[test]
fn letting_a_machine_in_takes_its_request_off_and_the_requests_survive_a_restart() {
    let dir = temp_dir("join-restart");
    let outside = Outside::open(&config(&[]), &dir, "").unwrap();
    outside.ask_to_join(&key(2), 100).unwrap();
    outside.ask_to_join(&key(3), 110).unwrap();
    drop(outside);
    assert!(dir.join(REQUESTS_FILE).exists());

    let again = Outside::open(&config(&[]), &dir, "").unwrap();
    assert_eq!(again.requests(110), [(key(2), 100), (key(3), 110)]);
    again.invite(1, &[key(2)], &[]).unwrap();
    assert_eq!(again.requests(110), [(key(3), 110)]);
    drop(again);
    let last = Outside::open(&config(&[]), &dir, "").unwrap();
    assert_eq!(last.requests(110), [(key(3), 110)]);
    assert!(last.lists(&key(2)));
}

#[test]
fn a_request_is_shown_as_a_utc_date() {
    assert_eq!(neuron_node::invite::utc(0), "1970-01-01 00:00:00Z");
    assert_eq!(
        neuron_node::invite::utc(1_782_041_445),
        "2026-06-21 11:30:45Z"
    );
}

#[test]
fn a_request_past_its_keep_time_is_not_listed_even_when_nobody_new_has_asked() {
    let outside = Outside::open(&config(&[]), &temp_dir("join-stale"), "").unwrap();
    outside.ask_to_join(&key(2), 100).unwrap();
    assert_eq!(outside.requests(100 + REQUEST_KEEP_SECS), [(key(2), 100)]);
    assert!(outside.requests(100 + REQUEST_KEEP_SECS + 1).is_empty());
}

#[test]
fn a_requests_file_that_cannot_be_read_starts_empty_and_is_replaced_by_the_next_request() {
    for (name, text) in [
        ("join-corrupt", "{\"not a key\""),
        ("join-bad-key", "{\"nope\": 5}"),
        ("join-bad-time", "[1, 2]"),
    ] {
        let dir = temp_dir(name);
        std::fs::write(dir.join(REQUESTS_FILE), text).unwrap();
        let opened = Outside::open(&config(&[]), &dir, "");
        assert!(opened.is_ok(), "{name}: {:?}", opened.err());
        let outside = opened.unwrap();
        assert!(outside.requests(100).is_empty(), "{name}");
        assert_eq!(outside.ask_to_join(&key(2), 100).unwrap(), Joining::Waiting);
        drop(outside);
        let again = Outside::open(&config(&[]), &dir, "").unwrap();
        assert_eq!(again.requests(100), [(key(2), 100)], "{name}");
    }
}
