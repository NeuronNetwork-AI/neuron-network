mod common;
mod lane_chain;

use {
    common::*,
    lane_chain::{chain, model},
    neuron_sequencer::{
        added::Announcement,
        lane::{self, instruction, LaneError, Sampling},
        Rollup,
    },
    solana_instruction::Instruction,
    solana_instruction_error::InstructionError,
    solana_keypair::Keypair,
    solana_signer::Signer,
    solana_transaction_error::TransactionError,
};

fn each_instruction(me: &Keypair) -> Vec<(&'static str, Instruction)> {
    let me = me.pubkey();
    let conversation = lane::conversation_address(&me, 1).0;
    let announced = Announcement {
        sha256: [9; 32],
        length: 1,
        read_price: 1,
        write_price: 1,
        from_slot: 9,
    };
    vec![
        (
            "open",
            instruction::open(&me, &model(), 1, 8, Sampling::default(), 0),
        ),
        ("ask", instruction::ask(&me, &conversation, &model(), 1, 1)),
        ("cancel", instruction::cancel(&me, &conversation)),
        ("rewind", instruction::rewind(&me, &conversation, 0)),
        ("withdraw", instruction::withdraw(&me, &conversation, 1)),
        ("close", instruction::close(&me, &conversation)),
        ("announce", instruction::announce(&me, &announced)),
        ("retract", instruction::retract(&me, &model())),
        ("set authority", instruction::set_authority(&me, None)),
    ]
}

fn malformed() -> Result<(), TransactionError> {
    Err(TransactionError::InstructionError(
        0,
        InstructionError::Custom(LaneError::Malformed as u32),
    ))
}

fn sent(r: &mut Rollup, me: &Keypair, ix: Instruction) -> Result<(), TransactionError> {
    let transaction = tx(r, me, &[ix], &[]);
    let block = r.produce_block(vec![transaction]);
    block.transactions[0].status.clone()
}

fn resized(ix: &Instruction, length: usize) -> Instruction {
    let mut ix = ix.clone();
    ix.data.resize(length, 0);
    ix
}

#[test]
fn every_instruction_cut_short_at_any_length_is_refused_as_malformed() {
    let me = keypair(1);
    let mut r = chain(Some(keypair(1).pubkey()));

    for (name, whole) in each_instruction(&me) {
        for length in 0..whole.data.len() {
            let outcome = sent(&mut r, &me, resized(&whole, length));

            assert_eq!(outcome, malformed(), "{name} cut to {length} bytes");
        }
    }
}

#[test]
fn every_instruction_with_one_byte_too_many_is_refused_as_malformed() {
    let me = keypair(1);

    for (name, whole) in each_instruction(&me) {
        let mut r = chain(Some(keypair(1).pubkey()));
        let longer = resized(&whole, whole.data.len() + 1 + usize::from(name == "open"));

        let outcome = sent(&mut r, &me, longer);

        assert_eq!(outcome, malformed(), "{name}");
    }
}

#[test]
fn a_whole_instruction_is_not_refused_as_malformed() {
    let me = keypair(1);

    for (name, whole) in each_instruction(&me) {
        let mut r = chain(Some(keypair(1).pubkey()));

        let outcome = sent(&mut r, &me, whole);

        assert_ne!(outcome, malformed(), "{name}");
    }
}

#[test]
fn an_add_of_no_tokens_or_part_of_one_is_refused_as_malformed() {
    let me = keypair(1);
    let conversation = lane::conversation_address(&me.pubkey(), 1).0;
    let whole = instruction::add(&me.pubkey(), &conversation, &[1, 2]);
    let mut r = chain(Some(keypair(1).pubkey()));

    for length in [1, 2, 3, 4, 6, 7, 8] {
        let outcome = sent(&mut r, &me, resized(&whole, length));

        assert_eq!(outcome, malformed(), "cut to {length} bytes");
    }
}

#[test]
fn an_unknown_tag_is_refused_as_malformed() {
    let me = keypair(1);
    let conversation = lane::conversation_address(&me.pubkey(), 1).0;
    let mut r = chain(Some(keypair(1).pubkey()));
    let mut unknown = instruction::cancel(&me.pubkey(), &conversation);
    unknown.data = vec![10];

    let outcome = sent(&mut r, &me, unknown);

    assert_eq!(outcome, malformed());
}

#[test]
fn an_open_asking_for_level_255_is_refused_as_malformed() {
    let me = keypair(1);
    let mut r = chain(Some(keypair(1).pubkey()));
    r.schedule_answer_levels(1).unwrap();
    let open =
        instruction::open_at_level(&me.pubkey(), &model(), 1, 8, Sampling::default(), 0, 255);

    let outcome = sent(&mut r, &me, open);

    assert_eq!(outcome, malformed());
}
