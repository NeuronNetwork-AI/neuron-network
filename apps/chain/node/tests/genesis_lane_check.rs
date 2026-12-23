mod genesis_record;

use {
    genesis_record::{plain, refusal, rules, upgraded},
    neuron_node::{
        genesis::{LaneRecord, ModelRecord, Upgrades},
        Genesis,
    },
};

fn model(price: Option<u64>) -> ModelRecord {
    ModelRecord {
        address: String::new(),
        program_id: String::new(),
        authority: String::new(),
        source: String::new(),
        file: String::new(),
        sha256: String::new(),
        parts: Vec::new(),
        read_price: price,
        write_price: price,
    }
}

fn with_lane(slot: u64) -> Genesis {
    Genesis {
        lane: Some(rules()),
        ..upgraded(Upgrades {
            model_lane: Some(slot),
            ..Upgrades::default()
        })
    }
}

#[test]
fn a_model_lane_without_its_rules_is_refused() {
    let genesis = Genesis {
        lane: None,
        ..with_lane(0)
    };

    let err = refusal(&genesis);

    assert!(err.contains("without its rules"), "{err}");
}

#[test]
fn a_model_lane_with_an_unpriced_model_is_refused() {
    let genesis = Genesis {
        models: vec![model(Some(1)), model(None)],
        ..with_lane(0)
    };

    let err = refusal(&genesis);

    assert!(err.contains("every model's prices"), "{err}");
}

#[test]
fn lane_rules_without_the_lane_are_refused() {
    let genesis = Genesis {
        lane: Some(rules()),
        ..plain()
    };

    let err = refusal(&genesis);

    assert!(err.contains("without the model lane"), "{err}");
}

#[test]
fn a_priced_model_without_the_lane_is_refused() {
    let genesis = Genesis {
        models: vec![model(Some(1))],
        ..plain()
    };

    let err = refusal(&genesis);

    assert!(err.contains("without the model lane"), "{err}");
}

#[test]
fn a_lane_authority_that_is_not_an_address_is_refused() {
    let genesis = Genesis {
        lane: Some(LaneRecord {
            authority: Some("me".into()),
            ..rules()
        }),
        ..with_lane(0)
    };

    let err = refusal(&genesis);

    assert!(err.contains("the lane's authority"), "{err}");
}

#[test]
fn answer_levels_before_the_lane_starts_are_refused() {
    let mut genesis = with_lane(5);
    genesis.upgrades.answer_levels = Some(4);

    let err = refusal(&genesis);

    assert!(err.contains("answer levels from slot 4"), "{err}");
}

#[test]
fn answer_levels_from_the_slot_the_lane_starts_are_taken() {
    let mut genesis = with_lane(5);
    genesis.upgrades.answer_levels = Some(5);

    assert!(genesis.check("g").is_ok());
}
