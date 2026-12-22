mod scratch;

use {
    neuron_node::{
        config::OutsideConfig,
        outside::{Outside, SaidCards, Take, CARDS_FILE},
    },
    scratch::Scratch,
    solana_pubkey::Pubkey,
};

const ADDRESS: &str = "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi";

fn open(dir: &Scratch) -> Outside {
    let config: OutsideConfig = toml::from_str("").unwrap();
    Outside::open(&config, dir.path(), "").unwrap()
}

fn open_with(dir: &Scratch, cards: &str) -> Outside {
    std::fs::write(dir.path().join(CARDS_FILE), cards).unwrap();
    open(dir)
}

fn count_of(cards: usize) -> SaidCards {
    SaidCards {
        cards,
        ..SaidCards::default()
    }
}

fn machine() -> Pubkey {
    ADDRESS.parse().unwrap()
}

#[test]
fn a_machines_card_count_is_still_known_after_the_node_restarts() {
    let dir = Scratch::new();
    open(&dir).note_cards(&machine(), count_of(4));

    assert_eq!(open(&dir).cards(&machine()).cards, 4);
}

#[test]
fn a_machine_that_never_said_has_no_cards() {
    assert_eq!(open(&Scratch::new()).cards(&machine()).cards, 0);
}

#[test]
fn a_machine_that_loses_a_card_is_shown_with_fewer() {
    let dir = Scratch::new();
    let outside = open(&dir);
    outside.note_cards(&machine(), count_of(4));

    outside.note_cards(&machine(), count_of(3));

    assert_eq!(
        (
            outside.cards(&machine()).cards,
            open(&dir).cards(&machine()).cards
        ),
        (3, 3)
    );
}

#[test]
fn one_machines_count_leaves_anothers_alone() {
    let dir = Scratch::new();
    let other = Pubkey::new_from_array([7; 32]);
    let outside = open(&dir);
    outside.note_cards(&machine(), count_of(4));

    outside.note_cards(&other, count_of(1));

    let reopened = open(&dir);
    assert_eq!(
        (
            reopened.cards(&machine()).cards,
            reopened.cards(&other).cards
        ),
        (4, 1)
    );
}

#[test]
fn a_damaged_card_file_does_not_stop_the_node_and_the_next_count_replaces_it() {
    let dir = Scratch::new();
    let outside = open_with(&dir, "{ not json");
    assert_eq!(outside.cards(&machine()).cards, 0);

    outside.note_cards(&machine(), count_of(2));

    assert_eq!(open(&dir).cards(&machine()).cards, 2);
}

#[test]
fn a_card_file_naming_something_that_is_no_key_keeps_the_machines_it_can_read() {
    let outside = open_with(
        &Scratch::new(),
        &format!(r#"{{"someone":9,"{ADDRESS}":2}}"#),
    );

    assert_eq!(outside.cards(&machine()).cards, 2);
}

#[test]
fn a_count_past_sixty_four_in_the_file_is_read_as_sixty_four() {
    let outside = open_with(&Scratch::new(), &format!(r#"{{"{ADDRESS}":65}}"#));

    assert_eq!(outside.cards(&machine()).cards, 64);
}

#[test]
fn a_call_for_work_from_a_program_that_knows_nothing_of_cards_says_none() {
    let call = r#"{"models":[],"room":1,"holding":[],"waitMs":0}"#;

    let take: Take = serde_json::from_str(call).unwrap();

    assert_eq!(take.cards, 0);
}
