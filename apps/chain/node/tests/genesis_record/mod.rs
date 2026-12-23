#![allow(dead_code)]

use neuron_node::{
    genesis::{LaneRecord, Upgrades},
    Genesis,
};

pub fn plain() -> Genesis {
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

pub fn upgraded(upgrades: Upgrades) -> Genesis {
    Genesis {
        version: 3,
        upgrades,
        ..plain()
    }
}

pub fn rules() -> LaneRecord {
    LaneRecord {
        expiry_slots: 10,
        max_positions: 40,
        authority: None,
    }
}

pub fn refusal(genesis: &Genesis) -> String {
    format!("{:#}", genesis.check("g").expect_err("refused"))
}
