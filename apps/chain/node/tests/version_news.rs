use neuron_node::{
    sync::Info,
    version::{Oldest, Version},
    version_news::{last_day_or_newer_version, newer_version},
};

const NEWER: &str = "the network runs neuron-node 0.10.0, and this machine runs 0.9.4. The newest release is at https://github.com/NeuronNetwork-AI/neuron-network/releases/latest";
const LAST_DAY: &str = "from 2027-01-15 on, the network gives work only to neuron-node 0.10.0 or newer, and this machine runs 0.9.4. Stop it, get the newest release at https://github.com/NeuronNetwork-AI/neuron-network/releases/latest and start it again with the same data dir";
const JANUARY_14_LAST_SECOND: i64 = 1_799_971_199;

fn said(software: &str, oldest: Option<&str>) -> Info {
    let mut info = serde_json::json!({
        "version": 1,
        "software": software,
        "genesis": {"blockhash": "a", "stateRoot": "b"},
        "tip": {"slot": 1, "blockhash": "c", "stateRoot": "d"},
        "snapshots": [],
        "settlement": null,
        "follows": false,
    });
    if let Some(oldest) = oldest {
        info["oldest"] = oldest.into();
    }
    serde_json::from_value(info).unwrap()
}

fn version(text: &str) -> Version {
    text.parse().unwrap()
}

#[test]
fn a_machine_behind_the_network_is_told_both_versions_and_where_to_get_the_newer_one() {
    let news = newer_version(version("0.9.4"), &said("neuron-node 0.10.0", None));

    assert_eq!(news.as_deref(), Some(NEWER));
}

#[test]
fn a_machine_as_new_as_the_network_or_newer_hears_nothing() {
    for mine in ["0.10.0", "0.10.1", "1.0.0"] {
        let info = said("neuron-node 0.10.0", Some("0.10.0 from 2027-01-15"));

        assert_eq!(last_day_or_newer_version(version(mine), &info), None);
    }
}

#[test]
fn a_server_that_names_no_version_tells_a_machine_nothing() {
    for software in [
        "",
        "neuron-node",
        "neuron-node 0.10",
        "neuron-node 0.10.0.1",
        "neuron-node 0.+9.9",
        "neuron-node 0.10.0 at evil.example",
        "other 9.9.9",
        "neuron-node 0.99999999999.0",
    ] {
        let info = said(software, Some("evil.example from 2027-01-15"));

        assert_eq!(last_day_or_newer_version(version("0.9.4"), &info), None);
    }
}

#[test]
fn a_writing_machine_that_will_be_too_old_is_told_from_which_day() {
    let info = said("neuron-node 0.10.0", Some("0.10.0 from 2027-01-15"));

    let news = last_day_or_newer_version(version("0.9.4"), &info);

    assert_eq!(news.as_deref(), Some(LAST_DAY));
}

#[test]
fn a_machine_that_stays_new_enough_only_hears_of_the_newer_version() {
    let info = said("neuron-node 0.10.0", Some("0.9.0 from 2027-01-15"));

    let news = last_day_or_newer_version(version("0.9.4"), &info);

    assert_eq!(news.as_deref(), Some(NEWER));
}

#[test]
fn a_machine_is_turned_away_from_the_day_named_and_not_a_second_before() {
    let oldest: Oldest = "0.10.0 from 2027-01-15".parse().unwrap();
    let old = Some(version("0.9.4"));

    assert!(!oldest.turns_away(old, JANUARY_14_LAST_SECOND));
    assert!(oldest.turns_away(old, JANUARY_14_LAST_SECOND + 1));
    assert!(oldest.turns_away(None, JANUARY_14_LAST_SECOND + 1));
    assert!(!oldest.turns_away(Some(version("0.10.0")), JANUARY_14_LAST_SECOND + 1));
}

#[test]
fn a_setting_that_is_no_version_and_day_is_refused() {
    for text in [
        "",
        "0.10.0",
        "0.10 from 2027-01-15",
        "0.10.0 from",
        "0.10.0 from soon",
        "0.10.0 from 2027-1-15",
        "0.10.0 from 2027-13-15",
        "0.10.0 from 2027-01-32",
        "0.10.0 from 2027-01-15 on",
    ] {
        let refused = text.parse::<Oldest>().unwrap_err().to_string();

        assert_eq!(
            refused,
            format!("{text:?} isn't a version and a day, such as \"0.2.0 from 2027-01-15\"")
        );
    }
}
