mod card_reporting;

use {
    card_reporting::*,
    neuron_node::card_reports::{refused, CardReport, Found, Kind, NamedCard, Seen},
    solana_pubkey::Pubkey,
};

const WRONG_AT_2: Found = Found::Differs {
    session: 1,
    turn: 2,
};
const WRONG_AT_3: Found = Found::Differs {
    session: 1,
    turn: 3,
};

struct Machine {
    owner: u8,
    is_proven: bool,
    report: CardReport,
}

fn old_driver() -> NamedCard {
    card("RTX 3060", "570.1")
}

fn new_driver() -> NamedCard {
    card("RTX 3060", "580.2")
}

fn machine(owner: u8, card: NamedCard, found: Found) -> Machine {
    Machine {
        owner,
        is_proven: false,
        report: report(vec![row(card, found)]),
    }
}

fn refused_among(machines: &[Machine]) -> Vec<Kind> {
    refused(machines.iter().map(|machine| Seen {
        owner: Pubkey::new_from_array([machine.owner; 32]),
        is_proven: machine.is_proven,
        report: &machine.report,
    }))
}

#[test]
fn a_card_that_two_owners_machines_failed_the_same_way_is_refused() {
    let seen = [
        machine(1, old_driver(), WRONG_AT_2),
        machine(2, old_driver(), WRONG_AT_2),
    ];

    assert_eq!(refused_among(&seen), [kind(old_driver())]);
}

#[test]
fn one_owner_cannot_get_a_card_refused_with_two_machines() {
    let seen = [
        machine(1, old_driver(), WRONG_AT_2),
        machine(1, old_driver(), WRONG_AT_2),
    ];

    assert_eq!(refused_among(&seen), []);
}

#[test]
fn two_failures_at_different_places_do_not_refuse_a_card() {
    let seen = [
        machine(1, old_driver(), WRONG_AT_2),
        machine(2, old_driver(), WRONG_AT_3),
    ];

    assert_eq!(refused_among(&seen), []);
}

#[test]
fn a_machine_that_stopped_or_was_slow_says_nothing_against_its_kind_of_card() {
    let seen = [
        machine(1, old_driver(), Found::Stopped),
        machine(2, old_driver(), Found::Stopped),
        machine(3, new_driver(), Found::TooSlow),
        machine(4, new_driver(), Found::TooSlow),
    ];

    assert_eq!(refused_among(&seen), []);
}

#[test]
fn a_newer_driver_is_not_refused_with_the_old_one() {
    let seen = [
        machine(1, old_driver(), WRONG_AT_2),
        machine(2, old_driver(), WRONG_AT_2),
        machine(3, new_driver(), Found::Passed),
    ];

    assert_eq!(refused_among(&seen), [kind(old_driver())]);
}

#[test]
fn a_card_that_as_many_owners_pass_as_fail_is_not_refused() {
    let failed_by_two = |passed: &[u8]| {
        let mut seen = vec![
            machine(1, old_driver(), WRONG_AT_2),
            machine(2, old_driver(), WRONG_AT_2),
        ];
        seen.extend(
            passed
                .iter()
                .map(|&owner| machine(owner, old_driver(), Found::Passed)),
        );
        refused_among(&seen).len()
    };

    assert_eq!((failed_by_two(&[3]), failed_by_two(&[3, 4])), (1, 0));
}

#[test]
fn a_card_whose_answers_were_found_right_is_not_refused_on_others_word() {
    let mut proven = machine(9, old_driver(), Found::Passed);
    proven.is_proven = true;
    let mut seen: Vec<Machine> = (1..=5)
        .map(|owner| machine(owner, old_driver(), WRONG_AT_2))
        .collect();
    seen.push(proven);

    assert_eq!(refused_among(&seen), []);
}

#[test]
fn a_machine_that_passes_one_model_and_fails_another_does_not_speak_for_its_card() {
    let mut mixed = machine(3, old_driver(), Found::Passed);
    mixed.is_proven = true;
    mixed.report.checks.push(row(old_driver(), WRONG_AT_3));
    let seen = [
        machine(1, old_driver(), WRONG_AT_2),
        machine(2, old_driver(), WRONG_AT_2),
        mixed,
    ];

    assert_eq!(refused_among(&seen), [kind(old_driver())]);
}

#[test]
fn the_same_card_on_another_system_is_judged_on_its_own() {
    let mut on_windows = machine(2, old_driver(), WRONG_AT_2);
    on_windows.report.system = "windows".into();
    let seen = [machine(1, old_driver(), WRONG_AT_2), on_windows];

    assert_eq!(refused_among(&seen), []);
}
