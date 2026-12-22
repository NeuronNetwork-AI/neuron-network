use {
    neuron_sequencer::lane::{Answer, Conversation, ENDED_TURN},
    solana_pubkey::Pubkey,
};

pub const CAPACITY: u32 = 10;
pub const VOCAB: u32 = 512;

pub fn waiting() -> Conversation {
    Conversation {
        waiting: true,
        last_ended: 0,
        bump: 0,
        owner: Pubkey::default(),
        model: Pubkey::default(),
        id: 0,
        capacity: CAPACITY,
        answered: 0,
        vocab: VOCAB,
        bos: 1,
        temp_q16: 0,
        min_p_q16: 0,
        repeat_q16: 0,
        repeat_window: 0,
        rng: 0,
        request_slot: 1,
        max_new: 5,
        read: 2,
        held: 0,
        last_answer_slot: 0,
        last_fingerprint: [0; 32],
        level: None,
        tokens: vec![1, 300],
    }
}

pub fn answer(tokens: &[u32]) -> Answer {
    Answer {
        conversation: Pubkey::default(),
        request_slot: 1,
        tokens: tokens.to_vec(),
        ended: ENDED_TURN,
        rng: 0,
        fingerprint: [0; 32],
        positions_read: 2,
        positions_written: tokens.len() as u32,
    }
}
