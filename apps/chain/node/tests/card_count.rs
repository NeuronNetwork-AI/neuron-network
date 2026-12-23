mod scratch;

use {
    neuron_node::{
        config::LaneConfig,
        genesis::{Genesis, Upgrades},
        lane::Runner,
    },
    scratch::Scratch,
};

fn cards_counted(cards: &str) -> usize {
    let genesis = Genesis {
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
    };
    let config = LaneConfig {
        cards: Some(cards.into()),
        ..Default::default()
    };
    Runner::new(&genesis, Scratch::new().path(), config)
        .unwrap()
        .cards()
}

#[test]
fn a_machine_that_writes_on_its_processor_counts_no_graphics_card() {
    assert_eq!(cards_counted("processor,processor"), 0);
}

#[cfg(feature = "gpu")]
#[test]
fn one_card_beside_the_processor_counts_as_one() {
    assert_eq!(cards_counted("0,processor"), 1);
}

#[cfg(feature = "gpu")]
#[test]
#[should_panic(expected = "one card is counted once for each copy on it")]
fn two_copies_on_one_card_count_as_one_card() {
    assert_eq!(
        cards_counted("0,0"),
        1,
        "one card is counted once for each copy on it"
    );
}
