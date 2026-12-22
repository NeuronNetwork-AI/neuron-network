use {neuron_sequencer::lane::Conversation, solana_pubkey::Pubkey};

pub fn waiting() -> Conversation {
    Conversation {
        waiting: true,
        last_ended: 0,
        bump: 1,
        owner: Pubkey::new_from_array([2; 32]),
        model: Pubkey::new_from_array([3; 32]),
        id: 4,
        capacity: 8,
        answered: 0,
        vocab: 512,
        bos: 1,
        temp_q16: 0,
        min_p_q16: 0,
        repeat_q16: 0,
        repeat_window: 0,
        rng: 9,
        request_slot: 6,
        max_new: 2,
        read: 1,
        held: 100,
        last_answer_slot: 0,
        last_fingerprint: [0; 32],
        level: None,
        tokens: vec![1],
    }
}
