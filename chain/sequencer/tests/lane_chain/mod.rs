use {
    crate::common::*,
    neuron_sequencer::{
        lane::{self, ModelTerms, Rules},
        Rollup, RollupConfig,
    },
    solana_pubkey::Pubkey,
    solana_signer::Signer,
};

pub fn model() -> Pubkey {
    Pubkey::new_from_array([0x4d; 32])
}

pub fn chain(authority: Option<Pubkey>) -> Rollup {
    let config = RollupConfig {
        post_quantum_activation_slot: None,
        big_models: false,
        wide_models: false,
        model_lane_activation_slot: Some(0),
    };
    let rules = Rules {
        expiry_slots: 10,
        max_positions: 40,
        authority,
    };
    let terms = ModelTerms {
        model: model(),
        read_price: 1,
        write_price: 1,
        vocab: 512,
        bos: 1,
        context: 32,
    };
    let mut r = Rollup::with_config(GENESIS, config);
    for (key, account) in lane::accounts(&rules, &[terms]) {
        r.set_account(key, account);
    }
    r.airdrop(&keypair(1).pubkey(), 10 * SOL);
    r
}
