mod card_reporting;
mod scratch;

use {
    card_reporting::{card, report, row},
    neuron_node::{
        card_reports::{
            AnswerCards, BesideAnswers, CardReport, Found, ANSWER_CARDS_FILE, MOST_WAITING,
            OLDER_ANSWER_CARDS_FILE,
        },
        lane::Fate,
    },
    scratch::Scratch,
    serde_json::{json, Value},
    solana_pubkey::Pubkey,
};

const NOW: i64 = 1_800_000_000;

fn address(n: u8) -> Pubkey {
    Pubkey::new_from_array([n; 32])
}

fn answered(slot: u64, said: Option<&CardReport>) -> AnswerCards {
    AnswerCards::new(&address(1), &(address(2), slot), Fate::Taken, said, NOW)
}

fn rows_in(dir: &Scratch, name: &str) -> Vec<Value> {
    let text = std::fs::read_to_string(dir.path().join(name)).unwrap_or_default();
    text.lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

fn slots_in(dir: &Scratch, name: &str) -> Vec<u64> {
    let rows = rows_in(dir, name);
    rows.iter()
        .map(|row| row["requestSlot"].as_u64().unwrap())
        .collect()
}

#[test]
fn a_row_names_the_request_the_machine_and_each_kind_of_card_that_passed_once() {
    let dir = Scratch::new();
    let (arc, rtx) = (card("Intel Arc A770", "26.1"), card("RTX 3060", "570.1"));
    let failed = card("RX 580", "24.0");
    let rows = vec![
        row(rtx.clone(), Found::Passed),
        row(arc, Found::Passed),
        row(rtx, Found::Passed),
        row(failed, Found::Stopped),
    ];
    let beside = BesideAnswers::open(dir.path());

    beside.add(answered(7, Some(&report(rows))));
    beside.save();

    let expected = json!({
        "at": NOW,
        "conversation": address(2).to_string(),
        "requestSlot": 7,
        "machine": address(1).to_string(),
        "answer": "taken",
        "software": "0.2.0",
        "kinds": [
            { "system": "linux", "cards": [{ "name": "Intel Arc A770", "driver": "26.1" }] },
            { "system": "linux", "cards": [{ "name": "RTX 3060", "driver": "570.1" }] },
        ],
    });
    assert_eq!(rows_in(&dir, ANSWER_CARDS_FILE), [expected]);
}

#[test]
fn an_answer_by_a_machine_that_never_said_which_cards_it_has_is_kept_without_any() {
    let dir = Scratch::new();
    let beside = BesideAnswers::open(dir.path());

    beside.add(answered(7, None));
    beside.save();

    let kept = rows_in(&dir, ANSWER_CARDS_FILE).remove(0);
    assert_eq!(
        (&kept["software"], &kept["kinds"]),
        (&Value::Null, &json!([]))
    );
}

#[test]
fn a_full_file_becomes_the_older_one_and_only_two_are_kept() {
    let dir = Scratch::new();
    let beside = BesideAnswers::open_with(dir.path(), 1);

    for slot in 1..=3 {
        beside.add(answered(slot, None));
        beside.save();
        beside.save();
    }

    assert_eq!(slots_in(&dir, ANSWER_CARDS_FILE), [3]);
    assert_eq!(slots_in(&dir, OLDER_ANSWER_CARDS_FILE), [2]);
}

#[test]
fn a_node_opened_again_adds_to_what_was_kept() {
    let dir = Scratch::new();

    for slot in 1..=2 {
        let beside = BesideAnswers::open(dir.path());
        beside.add(answered(slot, None));
        beside.save();
    }

    assert_eq!(slots_in(&dir, ANSWER_CARDS_FILE), [1, 2]);
}

#[test]
fn a_node_too_busy_to_write_them_down_forgets_the_oldest() {
    let dir = Scratch::new();
    let beside = BesideAnswers::open(dir.path());

    for slot in 0..=MOST_WAITING as u64 {
        beside.add(answered(slot, None));
    }
    beside.save();

    let slots = slots_in(&dir, ANSWER_CARDS_FILE);
    assert_eq!((slots.len(), slots[0]), (10_000, 1));
}
