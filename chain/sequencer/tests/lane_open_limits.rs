mod common;
mod lane_chain;

use {
    common::*,
    lane_chain::{chain, model},
    neuron_sequencer::{
        lane::{self, instruction, Conversation, LaneError, Sampling},
        Rollup,
    },
    solana_instruction::Instruction,
    solana_instruction_error::InstructionError,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_transaction_error::TransactionError,
};

fn sent(r: &mut Rollup, ix: Instruction) -> Result<(), TransactionError> {
    let transaction = tx(r, &keypair(1), &[ix], &[]);
    let block = r.produce_block(vec![transaction]);
    block.transactions[0].status.clone()
}

fn open(capacity: u32, sampling: Sampling) -> Instruction {
    instruction::open(&keypair(1).pubkey(), &model(), 1, capacity, sampling, 0)
}

fn conversation_key() -> Pubkey {
    lane::conversation_address(&keypair(1).pubkey(), 1).0
}

fn stored(r: &Rollup) -> Conversation {
    Conversation::of(&r.get_account(&conversation_key()).unwrap()).unwrap()
}

#[test]
fn a_capacity_equal_to_the_models_context_is_opened() {
    let mut r = chain(None);

    let outcome = sent(&mut r, open(32, Sampling::default()));

    assert_eq!(outcome, Ok(()));
    assert_eq!(stored(&r).capacity, 32);
}

#[test]
fn a_repetition_window_of_256_and_a_min_p_of_one_are_opened() {
    let mut r = chain(None);
    let edge = Sampling {
        repeat_window: 256,
        min_p_q16: 65536,
        ..Sampling::default()
    };

    let outcome = sent(&mut r, open(8, edge));

    assert_eq!(outcome, Ok(()));
}

#[test]
fn a_repetition_window_of_257_is_refused() {
    let mut r = chain(None);
    let wide = Sampling {
        repeat_window: 257,
        ..Sampling::default()
    };

    let outcome = sent(&mut r, open(8, wide));

    assert_eq!(
        outcome,
        Err(TransactionError::InstructionError(
            0,
            InstructionError::Custom(LaneError::BadSampling as u32)
        ))
    );
}

#[test]
fn tokens_that_fill_a_conversation_to_its_capacity_are_added() {
    let mut r = chain(None);
    let me = keypair(1).pubkey();
    sent(&mut r, open(3, Sampling::default())).unwrap();

    let outcome = sent(
        &mut r,
        instruction::add(&me, &conversation_key(), &[1, 2, 511]),
    );

    assert_eq!(outcome, Ok(()));
    assert_eq!(stored(&r).tokens, [1, 2, 511]);
}

#[test]
fn an_ask_on_a_full_conversation_is_refused() {
    let mut r = chain(None);
    let me = keypair(1).pubkey();
    sent(&mut r, open(2, Sampling::default())).unwrap();
    sent(&mut r, instruction::add(&me, &conversation_key(), &[1, 2])).unwrap();

    let outcome = sent(
        &mut r,
        instruction::ask(&me, &conversation_key(), &model(), 1, u64::MAX),
    );

    assert_eq!(
        outcome,
        Err(TransactionError::InstructionError(
            0,
            InstructionError::Custom(LaneError::BadAsk as u32)
        ))
    );
}

#[test]
fn an_open_with_no_seed_still_gets_a_seed_that_can_draw() {
    let mut r = chain(None);

    sent(&mut r, open(8, Sampling::default())).unwrap();

    assert_ne!(stored(&r).rng, 0);
}
