mod node_config;
mod scratch;

use node_config::{load, refusal};

const LANE: &str = "[upgrades]\nmodel_lane = true\n";
const MODEL: &str =
    "[[genesis.models]]\npath = \"m\"\naddress = \"a\"\nprogram_id = \"p\"\nauthority = \"u\"\n";

#[test]
fn wide_models_without_big_models_are_refused() {
    let err = refusal("[upgrades]\nwide_models = true");

    assert!(err.contains("wide_models needs big_models"), "{err}");
}

#[test]
fn a_slot_for_answer_levels_without_the_levels_is_refused() {
    let err = refusal(&format!("{LANE}answer_levels_from = 5"));

    assert!(err.contains("add answer_levels = true"), "{err}");
}

#[test]
fn answer_levels_without_the_model_lane_are_refused() {
    let err = refusal("[upgrades]\nanswer_levels = true");

    assert!(err.contains("answer_levels needs model_lane"), "{err}");
}

#[test]
fn a_slot_for_bigger_models_without_bigger_models_is_refused() {
    let err = refusal(&format!("{LANE}bigger_models_from = 5"));

    assert!(err.contains("add bigger_models = true"), "{err}");
}

#[test]
fn bigger_models_without_the_model_lane_are_refused() {
    let err = refusal("[upgrades]\nbigger_models = true");

    assert!(err.contains("bigger_models needs model_lane"), "{err}");
}

#[test]
fn bigger_models_from_a_slot_are_taken() {
    let config = load(&format!(
        "{LANE}bigger_models = true\nbigger_models_from = 500"
    ))
    .unwrap();

    assert!(config.upgrades.bigger_models);
    assert_eq!(config.upgrades.bigger_models_from, Some(500));
}

#[test]
fn a_slot_for_the_model_lane_without_the_lane_is_refused() {
    let err = refusal("[upgrades]\nmodel_lane_from = 5");

    assert!(err.contains("model_lane_from says when"), "{err}");
}

#[test]
fn lane_rules_without_the_model_lane_are_refused() {
    let err = refusal("[genesis.lane]\nexpiry_slots = 5");

    assert!(err.contains("[genesis.lane] is for a chain"), "{err}");
}

#[test]
fn a_model_price_without_the_model_lane_is_refused() {
    let err = refusal(&format!("{MODEL}write_price = 1"));

    assert!(err.contains("read_price and write_price are for"), "{err}");
}

#[test]
fn an_empty_lane_section_gets_3000_expiry_slots_and_4096_positions() {
    let lane = load(&format!("{LANE}[genesis.lane]"))
        .unwrap()
        .genesis
        .lane
        .unwrap();

    assert_eq!(lane.expiry_slots, 3000);
    assert_eq!(lane.max_positions, 4096);
    assert_eq!(lane.authority, None);
}

#[test]
fn a_request_that_expires_after_zero_slots_is_refused() {
    let err = refusal(&format!("{LANE}[genesis.lane]\nexpiry_slots = 0"));

    assert!(err.contains("must be > 0"), "{err}");
}

#[test]
fn a_block_that_holds_zero_positions_is_refused() {
    let err = refusal(&format!("{LANE}[genesis.lane]\nmax_positions = 0"));

    assert!(err.contains("must be > 0"), "{err}");
}

#[test]
fn a_lane_authority_that_is_not_an_address_is_refused() {
    let err = refusal(&format!("{LANE}[genesis.lane]\nauthority = \"me\""));

    assert!(err.contains("authority isn't an address: \"me\""), "{err}");
}

#[test]
fn an_engine_round_of_zero_rows_is_refused() {
    let err = refusal("[lane]\nmax_rows = 0");

    assert!(err.contains("lane.max_rows must be > 0"), "{err}");
}

#[test]
fn a_late_cut_of_100_and_a_floor_of_1_or_100_are_taken() {
    let least = load("[lane.outside]\nlate_cut_pct = 100\nlate_floor_pct = 1").unwrap();
    let most = load("[lane.outside]\nlate_floor_pct = 100").unwrap();

    let least = least.lane.outside.unwrap();
    assert_eq!((least.late_cut_pct, least.late_floor_pct), (100, 1));
    assert_eq!(most.lane.outside.unwrap().late_floor_pct, 100);
}

#[test]
fn an_invite_key_that_is_not_a_key_is_refused() {
    let err = refusal("[lane.outside]\ninvite_key = \"admin\"");

    assert!(err.contains("invite_key: \"admin\" isn't a key"), "{err}");
}
