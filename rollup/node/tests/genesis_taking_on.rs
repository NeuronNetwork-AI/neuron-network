use neuron_node::{
    genesis::{LaneRecord, ProgramRecord, Upgrades},
    Genesis,
};

fn plain() -> Genesis {
    Genesis {
        version: 2,
        genesis_time: 100,
        accounts: Vec::new(),
        programs: vec![ProgramRecord {
            program_id: "p".into(),
            source: "/here/p.so".into(),
            file: "programs/p.so".into(),
            sha256: "00".into(),
            upgrade_authority: None,
        }],
        faucet: None,
        genesis_blockhash: "h".into(),
        genesis_state_root: "r".into(),
        models: Vec::new(),
        upgrades: Upgrades::default(),
        lane: None,
    }
}

fn upgraded(upgrades: Upgrades) -> Genesis {
    Genesis {
        version: 3,
        upgrades,
        lane: upgrades.model_lane.map(|_| LaneRecord {
            expiry_slots: 10,
            max_positions: 40,
            authority: None,
        }),
        ..plain()
    }
}

fn keys_from(slot: u64) -> Genesis {
    upgraded(Upgrades {
        post_quantum_keys: Some(slot),
        ..Upgrades::default()
    })
}

fn refusal(mine: &Genesis, theirs: &Genesis, tip: u64) -> String {
    mine.taking_on(theirs, tip)
        .expect_err("refused")
        .to_string()
}

#[test]
fn the_same_genesis_file_has_nothing_to_take_on() {
    let taken = plain().taking_on(&plain(), 9).unwrap();

    assert_eq!(taken, None);
}

#[test]
fn every_upgrade_a_genesis_can_hold_is_taken_on_one_slot_past_the_tip() {
    let slot = Some(10);
    let none = Upgrades::default();
    let lane = Upgrades {
        model_lane: slot,
        ..none
    };
    for upgrades in [
        Upgrades {
            post_quantum_keys: slot,
            ..none
        },
        Upgrades {
            big_models: slot,
            ..none
        },
        Upgrades {
            wide_models: slot,
            ..none
        },
        lane,
        Upgrades {
            answer_levels: slot,
            ..lane
        },
    ] {
        let theirs = upgraded(upgrades);

        let taken = plain().taking_on(&theirs, 9).unwrap();

        assert_eq!(taken, Some(theirs), "{upgrades:?}");
    }
}

#[test]
fn an_upgrade_that_started_at_the_tip_cannot_be_taken_on() {
    let err = refusal(&plain(), &keys_from(10), 10);

    assert!(
        err.contains("post-quantum keys started at slot 10"),
        "{err}"
    );
}

#[test]
fn an_upgrade_here_that_is_missing_there_is_refused() {
    let err = refusal(&keys_from(10), &plain(), 3);

    assert!(err.contains("slot 10 here and never there"), "{err}");
}

#[test]
fn an_upgrade_from_another_slot_there_is_refused() {
    let err = refusal(&keys_from(10), &keys_from(11), 3);

    assert!(err.contains("slot 10 here and at slot 11 there"), "{err}");
}

#[test]
fn a_chain_that_started_at_another_time_is_refused() {
    let theirs = Genesis {
        genesis_time: 101,
        ..plain()
    };

    let err = refusal(&plain(), &theirs, 3);

    assert!(err.contains("how the chain started"), "{err}");
}

#[test]
fn a_program_read_from_another_folder_there_is_the_same_chain() {
    let mut theirs = keys_from(10);
    theirs.programs[0].source = "/there/p.so".into();

    let taken = plain().taking_on(&theirs, 3).unwrap();

    assert_eq!(taken, Some(theirs));
}

#[test]
fn a_lane_with_other_rules_there_is_refused() {
    let mine = upgraded(Upgrades {
        model_lane: Some(10),
        ..Upgrades::default()
    });
    let mut theirs = mine.clone();
    theirs.lane.as_mut().unwrap().expiry_slots = 11;

    let err = refusal(&mine, &theirs, 3);

    assert!(err.contains("other rules or prices"), "{err}");
}
