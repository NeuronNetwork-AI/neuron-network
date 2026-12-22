use {
    neuron_sequencer::{
        added::ModelRecord,
        lane::{Conversation, ModelTerms, Rules, CONVERSATION_HEADER, LEVEL_OFFSET, PROGRAM_ID},
    },
    solana_account::AccountSharedData,
    solana_pubkey::Pubkey,
};

fn conversation() -> Vec<u8> {
    let state = Conversation {
        waiting: false,
        last_ended: 0,
        bump: 1,
        owner: Pubkey::new_from_array([2; 32]),
        model: Pubkey::new_from_array([3; 32]),
        id: 4,
        capacity: 2,
        answered: 0,
        vocab: 512,
        bos: 1,
        temp_q16: 0,
        min_p_q16: 0,
        repeat_q16: 0,
        repeat_window: 0,
        rng: 9,
        request_slot: 0,
        max_new: 0,
        read: 0,
        held: 0,
        last_answer_slot: 0,
        last_fingerprint: [0; 32],
        level: None,
        tokens: vec![1],
    };
    let mut bytes = vec![0; 192 + 8];
    state.pack_into(&mut bytes);
    bytes
}

fn changed(mut bytes: Vec<u8>, at: usize, to: u8) -> Vec<u8> {
    bytes[at] = to;
    bytes
}

fn rules() -> Vec<u8> {
    Rules {
        expiry_slots: 3,
        max_positions: 4,
        authority: None,
    }
    .pack()
}

fn terms() -> Vec<u8> {
    ModelTerms {
        model: Pubkey::new_from_array([3; 32]),
        read_price: 1,
        write_price: 2,
        vocab: 512,
        bos: 1,
        context: 32,
    }
    .pack()
}

fn record() -> Vec<u8> {
    ModelRecord {
        live: true,
        weights_accounts: 1,
        sha256: [5; 32],
        length: 6,
        read_price: 7,
        write_price: 8,
        from_slot: 9,
        announced_slot: 10,
        live_slot: 11,
    }
    .pack()
    .to_vec()
}

#[test]
fn a_conversation_account_cut_short_at_any_length_is_not_one() {
    let bytes = conversation();
    assert!(Conversation::unpack(&bytes).is_some());

    for length in 0..bytes.len() {
        assert_eq!(Conversation::unpack(&bytes[..length]), None, "{length}");
    }
}

#[test]
fn a_conversation_that_says_it_holds_more_tokens_than_it_has_room_for_is_not_one() {
    let bytes = changed(conversation(), 84, 3);

    assert_eq!(Conversation::unpack(&bytes), None);
}

#[test]
fn a_conversation_of_another_layout_version_is_not_one() {
    let bytes = changed(conversation(), 4, 2);

    assert_eq!(Conversation::unpack(&bytes), None);
}

#[test]
fn a_conversation_with_other_first_bytes_is_not_one() {
    let bytes = changed(conversation(), 0, b'X');

    assert_eq!(Conversation::unpack(&bytes), None);
}

#[test]
fn a_stored_level_byte_past_level_1_is_not_a_conversation() {
    for byte in [3, 255] {
        let bytes = changed(conversation(), 116, byte);

        assert_eq!(Conversation::unpack(&bytes), None, "{byte}");
    }
}

#[test]
fn stored_level_bytes_0_1_and_2_are_no_level_level_0_and_level_1() {
    let level = |byte| {
        Conversation::unpack(&changed(conversation(), LEVEL_OFFSET, byte))
            .unwrap()
            .level
    };

    assert_eq!(level(0), None);
    assert_eq!(level(1), Some(0));
    assert_eq!(level(2), Some(1));
    assert_eq!(CONVERSATION_HEADER, 192);
}

#[test]
fn an_account_another_program_owns_is_not_a_conversation() {
    let owned_by = |owner| AccountSharedData::new_with_data(1, conversation(), &owner);
    assert!(Conversation::of(&owned_by(PROGRAM_ID)).is_some());

    let theirs = owned_by(Pubkey::new_from_array([8; 32]));

    assert_eq!(Conversation::of(&theirs), None);
}

#[test]
fn rules_cut_short_or_of_an_unknown_version_or_first_bytes_are_not_rules() {
    assert!(Rules::unpack(&rules()).is_some());

    assert_eq!(Rules::unpack(&rules()[..31]), None);
    assert_eq!(Rules::unpack(&changed(rules(), 4, 3)), None);
    assert_eq!(Rules::unpack(&changed(rules(), 4, 2)), None);
    assert_eq!(Rules::unpack(&changed(rules(), 0, b'X')), None);
    assert_eq!(Rules::unpack(&[]), None);
}

#[test]
fn model_terms_of_another_length_or_version_are_not_terms() {
    assert!(ModelTerms::unpack(&terms()).is_some());

    assert_eq!(ModelTerms::unpack(&terms()[..71]), None);
    assert_eq!(ModelTerms::unpack(&[terms(), vec![0]].concat()), None);
    assert_eq!(ModelTerms::unpack(&changed(terms(), 4, 2)), None);
}

#[test]
fn a_model_record_that_is_neither_live_nor_waiting_is_not_one() {
    assert!(ModelRecord::unpack(&record()).is_some());

    assert_eq!(ModelRecord::unpack(&changed(record(), 8, 2)), None);
}

#[test]
fn a_model_record_of_another_length_or_version_is_not_one() {
    assert_eq!(ModelRecord::unpack(&record()[..127]), None);
    assert_eq!(ModelRecord::unpack(&changed(record(), 4, 2)), None);
}
