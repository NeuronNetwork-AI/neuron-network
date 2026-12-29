mod card_reporting;
mod scratch;

use {
    card_reporting::*,
    neuron_node::card_reports::{CardReports, Found, Sender, REPORTS_FILE, REPORT_KEPT_SECS},
    scratch::Scratch,
    serde_json::Value,
    solana_pubkey::Pubkey,
};

const WRONG: Found = Found::Differs {
    session: 0,
    turn: 4,
};
const NOW: i64 = 1_800_000_000;

fn key(n: u8) -> Pubkey {
    Pubkey::new_from_array([n; 32])
}

fn its_own(key: &Pubkey) -> Option<Sender> {
    Some(Sender {
        owner: *key,
        is_proven: false,
    })
}

fn kept_in(dir: &Scratch) -> Value {
    serde_json::from_slice(&std::fs::read(dir.path().join(REPORTS_FILE)).unwrap()).unwrap()
}

fn arc() -> neuron_node::card_reports::NamedCard {
    card("Intel Arc A770", "Mesa 26.1")
}

#[test]
fn a_report_is_kept_with_each_card_its_driver_and_what_was_found() {
    let dir = Scratch::new();

    CardReports::open(dir.path())
        .hear(&key(1), report(vec![row(arc(), WRONG)]), NOW, its_own)
        .unwrap();

    let expected = serde_json::json!({
        "machines": { key(1).to_string(): {
            "at": NOW,
            "system": "linux",
            "software": "0.2.0",
            "checks": [{
                "model": MODEL,
                "cards": [{ "name": "Intel Arc A770", "driver": "Mesa 26.1" }],
                "copies": 1,
                "found": "differs",
                "session": 0,
                "turn": 4,
            }],
        }},
        "refused": [],
    });
    assert_eq!(kept_in(&dir), expected);
}

#[test]
fn the_second_machine_to_fail_hears_its_card_is_refused_and_so_does_the_file() {
    let dir = Scratch::new();
    let failed = report(vec![row(arc(), WRONG)]);
    CardReports::open(dir.path())
        .hear(&key(1), failed.clone(), NOW, its_own)
        .unwrap();

    let said = CardReports::open(dir.path())
        .hear(&key(2), failed, NOW, its_own)
        .unwrap();

    assert_eq!(said.refused, [kind(arc())]);
    assert_eq!(kept_in(&dir)["refused"][0]["cards"][0]["name"], arc().name);
}

#[test]
fn a_machine_hears_only_of_its_own_cards() {
    let dir = Scratch::new();
    let reports = CardReports::open(dir.path());
    for n in [1, 2] {
        reports
            .hear(&key(n), report(vec![row(arc(), WRONG)]), NOW, its_own)
            .unwrap();
    }
    let other = report(vec![row(card("Apple M4 Pro", "macOS 26.5"), Found::Passed)]);

    let said = reports.hear(&key(3), other, NOW, its_own).unwrap();

    assert_eq!(said.refused, []);
}

#[test]
fn a_machine_the_team_took_off_the_list_no_longer_counts_against_a_card() {
    let dir = Scratch::new();
    let reports = CardReports::open(dir.path());
    let failed = report(vec![row(arc(), WRONG)]);
    for n in [1, 2] {
        reports.hear(&key(n), failed.clone(), NOW, its_own).unwrap();
    }
    let without_the_first = |sender: &Pubkey| its_own(sender).filter(|_| *sender != key(1));

    let said = reports
        .hear(&key(2), failed, NOW, without_the_first)
        .unwrap();

    assert_eq!(said.refused, []);
    assert_eq!(kept_in(&dir)["refused"], serde_json::json!([]));
}

#[test]
fn what_a_machine_last_said_a_month_ago_is_forgotten() {
    let dir = Scratch::new();
    let reports = CardReports::open(dir.path());
    let failed = report(vec![row(arc(), WRONG)]);
    reports.hear(&key(1), failed.clone(), NOW, its_own).unwrap();

    let later = NOW + REPORT_KEPT_SECS + 1;
    let said = reports.hear(&key(2), failed, later, its_own).unwrap();

    assert_eq!(said.refused, []);
    assert_eq!(kept_in(&dir)["machines"].as_object().unwrap().len(), 1);
}

#[test]
fn the_same_report_an_hour_later_is_not_written_again_and_a_day_later_is() {
    let dir = Scratch::new();
    let reports = CardReports::open(dir.path());
    let passed = report(vec![row(arc(), Found::Passed)]);
    let kept_at = |at: i64| {
        reports.hear(&key(1), passed.clone(), at, its_own).unwrap();
        kept_in(&dir)["machines"][key(1).to_string()]["at"]
            .as_i64()
            .unwrap()
    };
    let (hour, day) = (NOW + 3_600, NOW + 86_400);

    assert_eq!([kept_at(NOW), kept_at(hour), kept_at(day)], [NOW, NOW, day]);
}

#[test]
fn a_damaged_file_does_not_stop_the_node() {
    let dir = Scratch::new();
    std::fs::write(dir.path().join(REPORTS_FILE), "{ not json").unwrap();

    let said = CardReports::open(dir.path()).hear(
        &key(1),
        report(vec![row(arc(), Found::Passed)]),
        NOW,
        its_own,
    );

    assert_eq!(said.unwrap().refused, []);
}
