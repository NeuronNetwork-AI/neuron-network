mod scratch;

use {
    neuron_node::{config::Config, lane::Share},
    scratch::Scratch,
};

const LANE: &str = "[upgrades]\nmodel_lane = true\n";
const MODEL: &str =
    "[[genesis.models]]\npath = \"m\"\naddress = \"a\"\nprogram_id = \"p\"\nauthority = \"u\"\n";

fn load(rest: &str) -> Result<Config, String> {
    let dir = Scratch::new();
    let path = dir.path().join("node.toml");
    std::fs::write(&path, format!("data_dir = \"d\"\n{rest}\n")).unwrap();
    Config::load(&path).map_err(|e| format!("{e:#}"))
}

fn refusal(rest: &str) -> String {
    load(rest).expect_err("the config is refused")
}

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

#[test]
fn check_answers_takes_auto_all_none_and_a_share() {
    let set = |text: &str| {
        load(&format!("[lane]\ncheck_answers = \"{text}\""))
            .unwrap()
            .lane
            .check_answers
    };

    assert_eq!(set("auto"), Share::Auto);
    assert_eq!(set("all"), Share::All);
    assert_eq!(set("none"), Share::None);
    assert_eq!(set("1/20"), Share::Of(1, 20));
    assert_eq!(set("20/20"), Share::Of(20, 20));
}

#[test]
fn check_answers_is_auto_when_the_config_does_not_say() {
    let lane = load("").unwrap().lane;

    assert_eq!(lane.check_answers, Share::Auto);
}

#[test]
fn a_check_answers_share_outside_nothing_to_everything_is_refused() {
    for text in [
        "0/20", "21/20", "1/0", "every", "", "Auto", "1/20 ", "+1/20",
    ] {
        let err = refusal(&format!("[lane]\ncheck_answers = \"{text}\""));

        assert!(
            err.contains("is not auto, all, none or a share such as 1/20"),
            "{text:?}: {err}"
        );
    }
}

#[test]
fn a_node_that_trusts_answers_checks_none_whatever_check_answers_says() {
    let lane = load("[lane]\ncheck_answers = \"all\"\ntrust_answers = true")
        .unwrap()
        .lane;

    assert_eq!(lane.share(), Share::None);
}
