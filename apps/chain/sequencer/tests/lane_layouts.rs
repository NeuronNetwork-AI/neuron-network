mod common;

use {
    common::changed,
    neuron_sequencer::lane::{Conversation, CONVERSATION_HEADER, LEVEL_OFFSET, PROGRAM_ID},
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
