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
const SIXTY_FOUR_TIB: u64 = 70_368_744_177_664;
const TWENTY_FOUR_GIB: u64 = 25_769_803_776;

fn open(dir: &Scratch) -> Outside {
    let config: OutsideConfig = toml::from_str("").unwrap();
    Outside::open(&config, dir.path(), "").unwrap()
}

fn kept_as(record: &str) -> SaidCards {
    let dir = Scratch::new();
    let file = format!(r#"{{"{ADDRESS}":{record}}}"#);
    std::fs::write(dir.path().join(CARDS_FILE), file).unwrap();
    open(&dir).cards(&machine())
}

fn said_in(call: &str) -> SaidCards {
    let take: Take = serde_json::from_str(call).unwrap();
    SaidCards::of(&take)
}

fn machine() -> Pubkey {
    ADDRESS.parse().unwrap()
}

fn shared_card() -> SaidCards {
    SaidCards {
        cards: 1,
        card_bytes: Some(TWENTY_FOUR_GIB),
        shared: true,
    }
}

#[test]
fn a_machines_memory_and_that_its_cards_share_it_are_still_known_after_the_node_restarts() {
    let dir = Scratch::new();
    open(&dir).note_cards(&machine(), shared_card());

    assert_eq!(open(&dir).cards(&machine()), shared_card());
}

#[test]
fn a_machine_whose_memory_changes_while_its_count_stays_is_kept_with_the_new_memory() {
    let dir = Scratch::new();
    let outside = open(&dir);
    outside.note_cards(&machine(), shared_card());
    let grown = SaidCards {
        card_bytes: Some(2 * TWENTY_FOUR_GIB),
        ..shared_card()
    };

    outside.note_cards(&machine(), grown);

    assert_eq!(open(&dir).cards(&machine()), grown);
}

#[test]
fn a_call_that_says_no_cards_keeps_the_memory_said_before() {
    let dir = Scratch::new();
    let outside = open(&dir);
    outside.note_cards(&machine(), shared_card());

    outside.note_cards(
        &machine(),
        said_in(r#"{"models":[],"room":0,"holding":[],"waitMs":0}"#),
    );

    assert_eq!(outside.cards(&machine()), shared_card());
}

#[test]
fn memory_of_exactly_sixty_four_tib_is_kept_and_one_byte_more_is_not() {
    let call = |bytes: u64| {
        format!(r#"{{"models":[],"room":0,"holding":[],"waitMs":0,"cards":2,"cardBytes":{bytes}}}"#)
    };

    let most = said_in(&call(SIXTY_FOUR_TIB));
    let past = said_in(&call(SIXTY_FOUR_TIB + 1));

    assert_eq!(most.card_bytes, Some(SIXTY_FOUR_TIB));
    assert_eq!((past.cards, past.card_bytes), (2, None));
}

#[test]
fn memory_past_the_most_in_the_file_is_left_out_and_so_is_that_it_is_shared() {
    let read = kept_as(r#"{"cards":2,"cardBytes":70368744177665,"shared":true}"#);

    assert_eq!((read.cards, read.card_bytes, read.shared), (2, None, false));
}

#[test]
fn a_count_past_sixty_four_kept_beside_its_memory_is_read_as_sixty_four() {
    let read = kept_as(r#"{"cards":65,"cardBytes":25769803776}"#);

    assert_eq!((read.cards, read.card_bytes), (64, Some(TWENTY_FOUR_GIB)));
}

#[test]
fn a_call_from_a_machine_that_knows_no_memory_does_not_name_it() {
    let call = Take {
        models: Vec::new(),
        room: 0,
        holding: Vec::new(),
        wait_ms: 0,
        checks: 0,
        cards: 2,
        card_bytes: None,
        shared: false,
    };

    let sent = serde_json::to_value(&call).unwrap();

    assert_eq!(
        sent,
        serde_json::json!({"models":[],"room":0,"holding":[],"waitMs":0,"cards":2})
    );
}
