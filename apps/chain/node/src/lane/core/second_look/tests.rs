use super::*;

const IDLE: Share = Share::All;
const BUSY: Share = Share::Of(1, 10);

fn drawn(look: &mut SecondLook, is_idle: bool, count: usize) -> Vec<bool> {
    (0..count).map(|_| look.picks(is_idle)).collect()
}

#[test]
fn every_answer_is_picked_while_cards_are_idle() {
    let mut look = SecondLook::new([1; 32], IDLE, BUSY);
    assert!(drawn(&mut look, true, 500).iter().all(|&picked| picked));
}

#[test]
fn about_one_answer_in_ten_is_picked_while_every_card_is_busy() {
    let mut look = SecondLook::new([1; 32], IDLE, BUSY);
    let picked = drawn(&mut look, false, 10_000)
        .into_iter()
        .filter(|&picked| picked)
        .count();
    assert!((850..=1_150).contains(&picked), "{picked} of 10000");
}

#[test]
fn the_shares_are_the_settings() {
    let mut look = SecondLook::new([1; 32], Share::None, Share::All);
    assert!(drawn(&mut look, true, 200).iter().all(|&picked| !picked));
    assert!(drawn(&mut look, false, 200).iter().all(|&picked| picked));
    let mut look = SecondLook::new([1; 32], Share::Of(1, 2), Share::Of(9, 10));
    let idle = drawn(&mut look, true, 4_000).into_iter().filter(|&p| p);
    let busy = drawn(&mut look, false, 4_000).into_iter().filter(|&p| p);
    assert!((1_800..=2_200).contains(&idle.count()));
    assert!((3_400..=3_800).contains(&busy.count()));
}

#[test]
fn which_answers_are_picked_follows_the_secret_and_nothing_a_reader_can_see() {
    let run = |secret| drawn(&mut SecondLook::new(secret, IDLE, BUSY), false, 400);
    assert_eq!(run([1; 32]), run([1; 32]));
    assert_ne!(run([1; 32]), run([2; 32]));
    let first = run([1; 32]);
    assert_ne!(first[..200], first[200..], "the picks don't repeat");
}

#[test]
fn it_counts_the_answers_read_again_the_wrong_ones_and_the_cards_taken_out() {
    let mut look = SecondLook::new([1; 32], IDLE, BUSY);
    assert_eq!(
        look.numbers(),
        LookNumbers {
            read: 0,
            wrong: 0,
            out: vec![]
        }
    );
    look.read(3);
    look.read(2);
    look.wrong_card(1);
    look.wrong_card(1);
    look.wrong_card(0);
    assert_eq!(
        look.numbers(),
        LookNumbers {
            read: 5,
            wrong: 3,
            out: vec![0, 1]
        }
    );
}

#[test]
fn an_answer_can_be_read_on_a_card_other_than_its_writer_while_one_works() {
    assert!(can_check(2, false));
    assert!(!can_check(1, false));
    assert!(!can_check(0, false));
    assert!(can_check(1, true));
    assert!(!can_check(0, true));
}

#[test]
fn an_answer_from_a_card_already_taken_out_is_always_picked() {
    let mut look = SecondLook::new([1; 32], Share::None, Share::None);
    assert!(drawn_after(&mut look, true, false, 100).iter().all(|&p| !p));
    assert!(drawn_after(&mut look, false, true, 100).iter().all(|&p| p));
    assert!(drawn_after(&mut look, true, true, 100).iter().all(|&p| p));
}

fn drawn_after(look: &mut SecondLook, is_idle: bool, out: bool, count: usize) -> Vec<bool> {
    (0..count).map(|_| look.picks_after(is_idle, out)).collect()
}

#[test]
fn a_node_that_has_no_second_card_says_so_and_says_whether_cards_were_taken_out() {
    let none = LookNumbers {
        read: 0,
        wrong: 0,
        out: vec![],
    };
    let lost = LookNumbers {
        read: 4,
        wrong: 1,
        out: vec![0],
    };
    assert_eq!(note(true, &none), None);
    assert_eq!(note(true, &lost), None);
    assert!(note(false, &none).unwrap().contains("one card"));
    let after = note(false, &lost).unwrap();
    assert!(
        after.contains("taken out") && after.contains("no longer read again"),
        "{after}"
    );
}

#[test]
fn a_level_1_answer_is_always_picked_and_a_level_0_or_no_level_one_follows_the_shares() {
    let mut look = SecondLook::new([1; 32], Share::None, Share::None);
    assert!((0..100).all(|_| look.picks_for(Some(1), true, false)));
    assert!((0..100).all(|_| look.picks_for(Some(1), false, false)));
    assert!((0..100).all(|_| !look.picks_for(Some(0), true, false)));
    assert!((0..100).all(|_| !look.picks_for(Some(0), false, false)));
    assert!((0..100).all(|_| !look.picks_for(None, false, false)));
    assert!(
        look.picks_for(Some(0), false, true),
        "a card taken out is always read again"
    );
    let mut look = SecondLook::new([1; 32], Share::All, Share::All);
    assert!((0..100).all(|_| look.picks_for(Some(0), false, false)));
}
