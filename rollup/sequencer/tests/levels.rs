//! The level of a conversation (docs/checking-answers.md): an Open that names one is taken only
//! from the slot the chain's levels account is made at, and a chain before that slot is what it was.

mod common;

use {
    common::*,
    neuron_sequencer::{
        lane::{
            self, instruction, Conversation, LaneError, ModelTerms, Rules, Sampling, LEVEL_OFFSET,
        },
        transactions_root, Block, Rollup, RollupConfig,
    },
    solana_account::ReadableAccount,
    solana_instruction::Instruction,
    solana_instruction_error::InstructionError,
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_transaction_error::TransactionError,
};

const LANE: RollupConfig = RollupConfig {
    post_quantum_activation_slot: None,
    big_models: false,
    wide_models: false,
    model_lane_activation_slot: Some(0),
};
const RULES: Rules = Rules {
    expiry_slots: 10,
    max_positions: 40,
    authority: None,
};
const FROM: u64 = 4;
const NONE: Sampling = Sampling {
    temp_q16: 0,
    min_p_q16: 0,
    repeat_q16: 0,
    repeat_window: 0,
};

fn model() -> Pubkey {
    Pubkey::new_from_array([0x4d; 32])
}

fn terms() -> ModelTerms {
    ModelTerms {
        model: model(),
        read_price: 100,
        write_price: 1_000,
        vocab: 512,
        bos: 1,
        context: 32,
    }
}

fn chain(levels_from: Option<u64>) -> Rollup {
    let mut r = Rollup::with_config(GENESIS, LANE);
    for (key, account) in lane::accounts(&RULES, &[terms()]) {
        r.set_account(key, account);
    }
    r.airdrop(&keypair(1).pubkey(), 10 * SOL);
    if let Some(slot) = levels_from {
        r.schedule_answer_levels(slot).unwrap();
    }
    r
}

fn block(r: &mut Rollup, payer: &Keypair, ixs: Vec<Instruction>) -> Block {
    let t = tx(r, payer, &ixs, &[]);
    r.produce_block(vec![t])
}

fn empty_blocks(r: &mut Rollup, until: u64) {
    while r.slot() < until {
        r.produce_block(vec![]);
    }
}

fn stored(r: &Rollup, id: u64) -> (Option<u8>, u8, u8) {
    let (key, _) = lane::conversation_address(&keypair(1).pubkey(), id);
    let account = r.get_account(&key).expect("the conversation exists");
    let c = Conversation::of(&account).expect("a conversation");
    (c.level, c.level(), account.data()[LEVEL_OFFSET])
}

fn refused(b: &Block, e: LaneError) {
    assert_eq!(
        b.transactions[0].status,
        Err(TransactionError::InstructionError(
            0,
            InstructionError::Custom(e as u32)
        ))
    );
}

#[test]
fn an_open_naming_a_level_is_refused_before_the_levels_slot() {
    let mut r = chain(Some(FROM));
    let me = keypair(1).pubkey();
    let b = block(
        &mut r,
        &keypair(1),
        vec![instruction::open_at_level(&me, &model(), 1, 8, NONE, 1, 0)],
    );
    assert_eq!(b.slot, 1);
    refused(&b, LaneError::Malformed);
    assert!(r
        .get_account(&lane::conversation_address(&me, 1).0)
        .is_none());
}

#[test]
fn an_open_naming_a_level_is_refused_on_a_chain_that_never_schedules_levels() {
    let mut r = chain(None);
    let me = keypair(1).pubkey();
    empty_blocks(&mut r, FROM + 2);
    let b = block(
        &mut r,
        &keypair(1),
        vec![instruction::open_at_level(&me, &model(), 1, 8, NONE, 1, 1)],
    );
    refused(&b, LaneError::Malformed);
}

#[test]
fn from_the_levels_slot_a_conversation_keeps_the_level_it_opened_with() {
    let mut r = chain(Some(FROM));
    let me = keypair(1).pubkey();
    empty_blocks(&mut r, FROM - 1);
    for (id, level) in [(1, 0u8), (2, 1u8)] {
        let b = block(
            &mut r,
            &keypair(1),
            vec![instruction::open_at_level(
                &me,
                &model(),
                id,
                8,
                NONE,
                1,
                level,
            )],
        );
        assert_ok(&b, 0);
    }
    assert_eq!(r.slot(), FROM + 1);
    assert_eq!(stored(&r, 1), (Some(0), 0, 1));
    assert_eq!(stored(&r, 2), (Some(1), 1, 2));
    let (conv, _) = lane::conversation_address(&me, 1);
    let b = block(
        &mut r,
        &keypair(1),
        vec![instruction::add(&me, &conv, &[1, 5])],
    );
    assert_ok(&b, 0);
    assert_eq!(stored(&r, 1), (Some(0), 0, 1));
}

#[test]
fn an_open_that_names_no_level_is_level_1_before_and_after_the_levels_slot() {
    let mut r = chain(Some(FROM));
    let me = keypair(1).pubkey();
    let b = block(
        &mut r,
        &keypair(1),
        vec![instruction::open(&me, &model(), 1, 8, NONE, 1)],
    );
    assert_ok(&b, 0);
    empty_blocks(&mut r, FROM);
    let b = block(
        &mut r,
        &keypair(1),
        vec![instruction::open(&me, &model(), 2, 8, NONE, 1)],
    );
    assert_ok(&b, 0);
    assert_eq!(stored(&r, 1), (None, 1, 0));
    assert_eq!(stored(&r, 2), (None, 1, 0));
}

#[test]
fn a_level_above_1_is_refused_even_from_the_levels_slot() {
    let mut r = chain(Some(FROM));
    let me = keypair(1).pubkey();
    empty_blocks(&mut r, FROM);
    let mut ix = instruction::open_at_level(&me, &model(), 1, 8, NONE, 1, 1);
    *ix.data.last_mut().unwrap() = 2;
    let b = block(&mut r, &keypair(1), vec![ix]);
    refused(&b, LaneError::Malformed);
}

#[test]
fn a_chain_that_schedules_levels_replays_every_block_before_the_slot_as_a_chain_that_never_does() {
    let mut old = chain(None);
    let mut new = chain(Some(FROM));
    let me = keypair(1).pubkey();
    for r in [&mut old, &mut new] {
        let b = block(
            r,
            &keypair(1),
            vec![instruction::open(&me, &model(), 1, 8, NONE, 1)],
        );
        assert_ok(&b, 0);
        empty_blocks(r, FROM - 1);
    }
    assert_eq!(old.slot(), FROM - 1);
    assert_eq!(old.state_root(), new.state_root());
    assert_eq!(old.latest_blockhash(), new.latest_blockhash());
    assert_eq!(stored(&old, 1), stored(&new, 1));
    empty_blocks(&mut old, FROM);
    empty_blocks(&mut new, FROM);
    assert_ne!(old.state_root(), new.state_root());
    assert!(new.get_account(&lane::levels_address()).is_some());
    assert!(old.get_account(&lane::levels_address()).is_none());
}

#[test]
fn the_levels_slot_must_be_after_the_tip_and_on_a_chain_with_the_lane() {
    let mut r = chain(None);
    empty_blocks(&mut r, 2);
    assert!(r.schedule_answer_levels(2).is_err());
    assert!(r.schedule_answer_levels(3).is_ok());
    assert!(r.schedule_answer_levels(5).is_err());
    let mut plain = Rollup::with_config(GENESIS, RollupConfig::default());
    assert!(plain.schedule_answer_levels(3).is_err());
}

#[test]
fn an_open_naming_a_level_before_the_slot_fails_exactly_as_an_open_of_a_wrong_length_always_did() {
    for levels_from in [Some(FROM), None] {
        let mut r = chain(levels_from);
        let me = keypair(1).pubkey();
        let mut always_wrong = instruction::open(&me, &model(), 1, 8, NONE, 1);
        always_wrong.data.extend([0, 0]);
        let old = block(&mut r, &keypair(1), vec![always_wrong]);
        let new = block(
            &mut r,
            &keypair(1),
            vec![instruction::open_at_level(&me, &model(), 1, 8, NONE, 1, 1)],
        );
        refused(&old, LaneError::Malformed);
        refused(&new, LaneError::Malformed);
        let (old, mut new) = (old.transactions[0].clone(), new.transactions[0].clone());
        assert_eq!((new.compute_units, new.fee), (old.compute_units, old.fee));
        new.signature = old.signature;
        assert_eq!(
            transactions_root(&[new]),
            transactions_root(&[old]),
            "the leaf of the failed Open is what it was"
        );
    }
}

#[test]
fn lamports_sent_to_the_levels_address_before_the_slot_are_kept_in_the_account() {
    let mut r = chain(Some(FROM));
    let me = keypair(1).pubkey();
    r.airdrop(&lane::levels_address(), 12_345);
    empty_blocks(&mut r, FROM);
    let account = r.get_account(&lane::levels_address()).unwrap();
    let (_, plain) = lane::levels_account(FROM);
    assert_eq!(account.lamports(), plain.lamports() + 12_345);
    assert_eq!(account.data(), plain.data());
    assert_eq!(account.owner(), plain.owner());
    let b = block(
        &mut r,
        &keypair(1),
        vec![instruction::open_at_level(&me, &model(), 1, 8, NONE, 1, 0)],
    );
    assert_ok(&b, 0);
}

#[test]
fn answer_levels_are_not_scheduled_over_an_account_that_holds_more_than_lamports() {
    let mut r = chain(None);
    let (key, account) = lane::levels_account(1);
    r.set_account(key, account);
    let err = r.schedule_answer_levels(5).unwrap_err();
    assert!(err.contains("levels address"), "{err}");
    let mut r = chain(None);
    r.airdrop(&lane::levels_address(), 1_000);
    assert!(r.schedule_answer_levels(5).is_ok());
}
