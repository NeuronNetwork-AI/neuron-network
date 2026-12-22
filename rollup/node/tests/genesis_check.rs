mod scratch;

use {
    neuron_node::{
        genesis::{LaneRecord, ModelRecord, Upgrades},
        Genesis,
    },
    scratch::Scratch,
};

fn plain() -> Genesis {
    Genesis {
        version: 2,
        genesis_time: 0,
        accounts: Vec::new(),
        programs: Vec::new(),
        faucet: None,
        genesis_blockhash: String::new(),
        genesis_state_root: String::new(),
        models: Vec::new(),
        upgrades: Upgrades::default(),
        lane: None,
    }
}

fn upgraded(upgrades: Upgrades) -> Genesis {
    Genesis {
        version: 3,
        upgrades,
        ..plain()
    }
}

fn rules() -> LaneRecord {
    LaneRecord {
        expiry_slots: 10,
        max_positions: 40,
        authority: None,
    }
}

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

fn refusal(genesis: &Genesis) -> String {
    format!("{:#}", genesis.check("g").expect_err("refused"))
}

#[test]
fn big_models_from_a_later_slot_are_refused() {
    let genesis = upgraded(Upgrades {
        big_models: Some(1),
        ..Upgrades::default()
    });

    let err = refusal(&genesis);

    assert!(err.contains("big models start at slot 1"), "{err}");
}

#[test]
fn wide_models_from_a_later_slot_are_refused() {
    let genesis = upgraded(Upgrades {
        big_models: Some(0),
        wide_models: Some(4),
        ..Upgrades::default()
    });

    let err = refusal(&genesis);

    assert!(err.contains("wide models start at slot 4"), "{err}");
}

#[test]
fn a_file_with_wide_models_and_no_big_models_is_refused() {
    let genesis = upgraded(Upgrades {
        wide_models: Some(0),
        ..Upgrades::default()
    });

    let err = refusal(&genesis);

    assert!(err.contains("wide models without big models"), "{err}");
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

#[test]
fn a_data_dir_without_a_genesis_file_has_no_genesis() {
    let dir = Scratch::new();

    let loaded = Genesis::load(dir.path()).unwrap();

    assert_eq!(loaded, None);
}

#[test]
fn a_genesis_file_that_is_cut_short_is_an_error_naming_it() {
    let dir = Scratch::new();
    std::fs::write(dir.path().join("genesis.json"), "{\"version\": 2,").unwrap();

    let err = Genesis::load(dir.path()).unwrap_err();

    let said = format!("{err:#}");
    assert!(said.starts_with("parsing "), "{said}");
    assert!(said.contains("genesis.json"), "{said}");
}

#[test]
fn a_genesis_file_without_a_version_is_refused_as_unknown() {
    let dir = Scratch::new();
    std::fs::write(dir.path().join("genesis.json"), "{}").unwrap();

    let err = Genesis::load(dir.path()).unwrap_err();

    assert!(err.to_string().contains("genesis version unknown"), "{err}");
}
