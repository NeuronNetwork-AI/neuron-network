use anchor_lang::prelude::Pubkey;
use neuron_settlement::state::{Checkpoint, RollupState};

fn new_rollup() -> RollupState {
    RollupState {
        admin: Pubkey::default(),
        sequencer: Pubkey::default(),
        chain_id: 1,
        genesis_blockhash: [0; 32],
        latest_slot: 0,
        latest_blockhash: [0; 32],
        latest_state_root: [0; 32],
        checkpoint_count: 0,
        chain: [0; 32],
        last_posted_at: 0,
        paused: false,
        recent: Default::default(),
        bump: 255,
        challenge_period: 0,
        pending_admin: Pubkey::default(),
    }
}

#[test]
fn an_empty_place_in_the_history_is_not_a_checkpoint() {
    let mut rollup = new_rollup();

    assert!(rollup.recent_checkpoint(0, &[0; 32]).is_none());

    rollup.recent[0] = Checkpoint {
        posted_at: 1,
        ..Checkpoint::default()
    };
    assert!(rollup.recent_checkpoint(0, &[0; 32]).is_some());
}
