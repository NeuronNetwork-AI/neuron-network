//! The model lane (`neuron_sequencer::lane`): the lane program through real transactions, and
//! answers and expiries applied by `produce_block_with_lane`. The answers here are made up:
//! whether a reply is the model's is the node's check (apps/chain/node/tests/lane.rs).

mod common;

use {
    common::*,
    neuron_sequencer::{
        lane::{
            self, instruction, Answer, Conversation, Expired, LaneError, LaneWork, ModelTerms,
            Rules, Sampling, ENDED_FULL, ENDED_LIMIT, ENDED_TURN,
        },
        rent_exempt_minimum, Block, Rollup, RollupConfig, LAMPORTS_PER_SIGNATURE,
    },
    sha2::{Digest, Sha256},
    solana_account::ReadableAccount,
    solana_instruction::Instruction,
    solana_instruction_error::InstructionError,
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_system_interface::instruction::transfer,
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
const READ: u64 = 100;
const WRITE: u64 = 1_000;
const FEE: u64 = LAMPORTS_PER_SIGNATURE;

fn model() -> Pubkey {
    Pubkey::new_from_array([0x4d; 32])
}

fn terms() -> ModelTerms {
    ModelTerms {
        model: model(),
        read_price: READ,
        write_price: WRITE,
        vocab: 512,
        bos: 1,
        context: 32,
    }
}

/// A chain with the lane, its rules and one model's terms, and alice with 10 SOL.
fn chain() -> Rollup {
    let mut r = Rollup::with_config(GENESIS, LANE);
    for (key, account) in lane::accounts(&RULES, &[terms()]) {
        r.set_account(key, account);
    }
    r.airdrop(&keypair(1).pubkey(), 10 * SOL);
    r.airdrop(&keypair(2).pubkey(), 10 * SOL);
    r
}

fn block(r: &mut Rollup, txs: &[(&Keypair, Vec<Instruction>)]) -> Block {
    let txs = txs
        .iter()
        .map(|(payer, ixs)| tx(r, payer, ixs, &[]))
        .collect();
    r.produce_block(txs)
}

/// One transaction by `payer`: its outcome.
fn run(r: &mut Rollup, payer: &Keypair, ixs: Vec<Instruction>) -> Result<(), TransactionError> {
    let b = block(r, &[(payer, ixs)]);
    b.transactions[0].status.clone()
}

fn with_lane(r: &mut Rollup, work: LaneWork) -> (Block, Vec<lane::Refused>) {
    let t = r.unix_timestamp() + 1;
    r.produce_block_with_lane(vec![], t, work)
}

fn conversation(r: &Rollup, key: &Pubkey) -> Conversation {
    Conversation::of(&r.get_account(key).expect("the conversation exists")).expect("a conversation")
}

fn custom(e: LaneError, ix: u8) -> Result<(), TransactionError> {
    Err(TransactionError::InstructionError(
        ix,
        InstructionError::Custom(e as u32),
    ))
}

fn answer(
    conversation: Pubkey,
    request_slot: u64,
    tokens: Vec<u32>,
    ended: u8,
    read: u32,
) -> Answer {
    let written = tokens.len() as u32;
    Answer {
        conversation,
        request_slot,
        tokens,
        ended,
        rng: 0xABCD,
        fingerprint: [7; 32],
        positions_read: read,
        positions_written: written,
    }
}

fn sha256(parts: &[&[u8]]) -> [u8; 32] {
    let mut h = Sha256::new();
    for p in parts {
        h.update(p);
    }
    h.finalize().into()
}

#[test]
fn a_conversation_is_opened_asked_answered_and_charged() {
    let mut r = chain();
    let alice = keypair(1);
    let me = alice.pubkey();
    let (conv, bump) = lane::conversation_address(&me, 1);
    let sampling = Sampling {
        temp_q16: 1 << 16,
        min_p_q16: 3_000,
        repeat_q16: 70_000,
        repeat_window: 64,
    };
    let before = r.balance(&me);
    let b = block(
        &mut r,
        &[(
            &alice,
            vec![
                instruction::open(&me, &model(), 1, 16, sampling, 42),
                instruction::add(&me, &conv, &[1, 5, 6]),
                instruction::ask(&me, &conv, &model(), 4, 10_000),
            ],
        )],
    );
    assert_ok(&b, 0);
    let asked_at = b.slot;
    let len = lane::conversation_len(16);
    let rent = rent_exempt_minimum(len);
    let held = 3 * READ + 4 * WRITE;
    let c = conversation(&r, &conv);
    assert_eq!(
        (
            c.waiting,
            c.owner,
            c.model,
            c.id,
            c.bump,
            c.capacity,
            c.tokens.clone(),
            c.answered
        ),
        (true, me, model(), 1, bump, 16, vec![1, 5, 6], 0)
    );
    assert_eq!(
        (
            c.temp_q16,
            c.min_p_q16,
            c.repeat_q16,
            c.repeat_window,
            c.rng
        ),
        (1 << 16, 3_000, 70_000, 64, 42)
    );
    assert_eq!(
        (c.request_slot, c.max_new, c.read, c.held),
        (asked_at, 4, 3, held)
    );
    assert_eq!(r.balance(&conv), rent + held, "the rent and the fee held");
    assert_eq!(before - r.balance(&me), rent + held + FEE);

    // An answer can't land in the block of its Ask, nor apply twice.
    let a = answer(conv, asked_at, vec![7, 8], ENDED_TURN, 3);
    let (b, refused) = with_lane(
        &mut r,
        LaneWork {
            added: vec![],
            expired: vec![],
            answers: vec![a.clone(), a.clone()],
        },
    );
    assert_eq!(b.lane.answers, vec![a.clone()]);
    assert_eq!(refused.len(), 1, "the second copy");
    assert!(refused[0].reason.contains("isn't waiting"), "{refused:?}");

    // The block hash commits to the lane's work.
    assert_eq!(b.lane_root, lane::lane_root(&b.lane));
    assert_ne!(b.lane_root, [0; 32]);
    let v3 = sha256(&[
        b"neuron-block-v3",
        b.parent_blockhash.as_ref(),
        &b.slot.to_le_bytes(),
        &b.unix_timestamp.to_le_bytes(),
        &b.state_root,
        &b.transactions_root,
        &b.lane_root,
    ]);
    assert_eq!(b.blockhash.to_bytes(), v3);

    let c = conversation(&r, &conv);
    let charge = 3 * READ + 2 * WRITE;
    assert_eq!(
        (
            c.waiting,
            c.tokens.clone(),
            c.answered,
            c.rng,
            c.held,
            c.last_ended,
            c.last_answer_slot
        ),
        (false, vec![1, 5, 6, 7, 8], 5, 0xABCD, 0, ENDED_TURN, b.slot)
    );
    assert_eq!(c.last_fingerprint, [7; 32]);
    assert_eq!(
        r.balance(&conv),
        rent + held - charge,
        "the charge is burned, the rest is the balance"
    );
    assert_eq!(c.balance(r.balance(&conv), len), held - charge);

    // The next Ask spends the balance first: one token to read, two to write.
    let before = r.balance(&me);
    assert_eq!(
        run(
            &mut r,
            &alice,
            vec![
                instruction::add(&me, &conv, &[9]),
                instruction::ask(&me, &conv, &model(), 2, 2_100)
            ]
        ),
        Ok(())
    );
    let c = conversation(&r, &conv);
    assert_eq!((c.read, c.held), (1, READ + 2 * WRITE));
    assert_eq!(
        before - r.balance(&me),
        READ + 2 * WRITE - (held - charge) + FEE,
        "the owner pays what the balance doesn't"
    );

    // Withdraw: never the rent or the fee held.
    assert_eq!(
        run(&mut r, &alice, vec![instruction::withdraw(&me, &conv, 1)]),
        custom(LaneError::NotEnoughBalance, 0)
    );
    // A reply that reaches its limit.
    let a = answer(conv, c.request_slot, vec![10, 11], ENDED_LIMIT, 1);
    let (b, refused) = with_lane(
        &mut r,
        LaneWork {
            added: vec![],
            expired: vec![],
            answers: vec![a.clone()],
        },
    );
    assert_eq!((b.lane.answers.len(), refused.len()), (1, 0), "{refused:?}");
    assert_eq!(
        conversation(&r, &conv).tokens,
        vec![1, 5, 6, 7, 8, 9, 10, 11]
    );
    assert_eq!(r.balance(&conv), rent, "everything held was charged");

    // Close: every lamport back, and the account is gone.
    let before = r.balance(&me);
    assert_eq!(
        run(&mut r, &alice, vec![instruction::close(&me, &conv)]),
        Ok(())
    );
    assert!(r.get_account(&conv).is_none());
    assert_eq!(r.balance(&me), before + rent - FEE);
}

#[test]
fn answers_that_dont_agree_with_their_request_are_refused() {
    let mut r = chain();
    let alice = keypair(1);
    let me = alice.pubkey();
    let (conv, _) = lane::conversation_address(&me, 2);
    let b = block(
        &mut r,
        &[(
            &alice,
            vec![
                instruction::open(&me, &model(), 2, 10, Sampling::default(), 0),
                instruction::add(&me, &conv, &[1, 2, 3, 4]),
                instruction::ask(&me, &conv, &model(), 3, u64::MAX),
            ],
        )],
    );
    assert_ok(&b, 0);
    let slot = b.slot;
    assert_eq!(
        conversation(&r, &conv).rng,
        0x9E37_79B9_7F4A_7C15,
        "seed 0, as in a session"
    );
    let good = answer(conv, slot, vec![5, 6], ENDED_TURN, 4);
    let bad = [
        (
            "another request",
            Answer {
                request_slot: slot - 1,
                ..good.clone()
            },
        ),
        (
            "another conversation",
            Answer {
                conversation: Pubkey::new_unique(),
                ..good.clone()
            },
        ),
        (
            "reads what the request doesn't",
            Answer {
                positions_read: 3,
                ..good.clone()
            },
        ),
        (
            "counts what it doesn't write",
            Answer {
                positions_written: 3,
                ..good.clone()
            },
        ),
        (
            "past max_new",
            answer(conv, slot, vec![5, 6, 7, 8], ENDED_TURN, 4),
        ),
        (
            "a token outside the vocabulary",
            answer(conv, slot, vec![5, 512], ENDED_TURN, 4),
        ),
        (
            "a limit before max_new",
            answer(conv, slot, vec![5, 6], ENDED_LIMIT, 4),
        ),
        (
            "an end of turn at max_new",
            answer(conv, slot, vec![5, 6, 7], ENDED_TURN, 4),
        ),
        (
            "full with room left",
            answer(conv, slot, vec![5, 6], ENDED_FULL, 4),
        ),
        ("no ending", answer(conv, slot, vec![5, 6], 0, 4)),
    ];
    for (what, a) in bad {
        let (b, refused) = with_lane(
            &mut r,
            LaneWork {
                added: vec![],
                expired: vec![],
                answers: vec![a],
            },
        );
        assert!(
            b.lane.is_empty() && refused.len() == 1,
            "{what}: {refused:?}"
        );
        assert_eq!(b.lane_root, [0; 32]);
        assert!(conversation(&r, &conv).waiting, "{what}: nothing changed");
    }
    // Over the block's positions: 4 read + 2 written fit; the rules allow 40 in all.
    let (b, refused) = with_lane(
        &mut r,
        LaneWork {
            added: vec![],
            expired: vec![],
            answers: vec![good.clone()],
        },
    );
    assert_eq!((b.lane.answers.len(), refused.len()), (1, 0));

    let mut asks = Vec::new();
    for id in 10..14u64 {
        let (c, _) = lane::conversation_address(&me, id);
        let mut ixs = vec![
            instruction::open(&me, &model(), id, 32, Sampling::default(), 0),
            instruction::add(&me, &c, &[1; 12]),
        ];
        ixs.push(instruction::ask(&me, &c, &model(), 3, u64::MAX));
        assert_eq!(run(&mut r, &alice, ixs), Ok(()));
        asks.push((c, r.slot()));
    }
    // Each answer is 12 read + 3 written: two fit in 40, the third doesn't.
    let answers: Vec<Answer> = asks
        .iter()
        .map(|&(c, s)| answer(c, s, vec![2, 2, 2], ENDED_LIMIT, 12))
        .collect();
    let (b, refused) = with_lane(
        &mut r,
        LaneWork {
            added: vec![],
            expired: vec![],
            answers,
        },
    );
    assert_eq!((b.lane.answers.len(), refused.len()), (2, 2));
    assert!(
        refused.iter().all(|r| r.reason.contains("positions over")),
        "{refused:?}"
    );
}

#[test]
fn a_request_expires_after_the_rules_slots_and_is_refunded() {
    let mut r = chain();
    let alice = keypair(1);
    let me = alice.pubkey();
    let (conv, _) = lane::conversation_address(&me, 3);
    let ixs = vec![
        instruction::open(&me, &model(), 3, 8, Sampling::default(), 0),
        instruction::add(&me, &conv, &[1]),
        instruction::ask(&me, &conv, &model(), 2, u64::MAX),
    ];
    assert_eq!(run(&mut r, &alice, ixs), Ok(()));
    let asked = r.slot();
    let held = READ + 2 * WRITE;
    let e = Expired {
        conversation: conv,
        request_slot: asked,
    };
    while r.slot() + 1 < asked + RULES.expiry_slots {
        let (b, refused) = with_lane(
            &mut r,
            LaneWork {
                added: vec![],
                expired: vec![e.clone()],
                answers: vec![],
            },
        );
        assert!(
            b.lane.is_empty() && refused[0].reason.contains("expires"),
            "slot {}: {refused:?}",
            b.slot
        );
    }
    let (b, refused) = with_lane(
        &mut r,
        LaneWork {
            added: vec![],
            expired: vec![e.clone()],
            answers: vec![answer(conv, asked, vec![2], ENDED_TURN, 1)],
        },
    );
    assert_eq!(b.slot, asked + RULES.expiry_slots);
    assert_eq!(b.lane.expired, vec![e]);
    assert_eq!(
        refused.len(),
        1,
        "an answer after its request expired is refused"
    );
    let c = conversation(&r, &conv);
    assert!(!c.waiting);
    assert_eq!(
        c.balance(r.balance(&conv), lane::conversation_len(8)),
        held,
        "nothing was charged"
    );
    // The balance goes back to the owner.
    let before = r.balance(&me);
    assert_eq!(
        run(
            &mut r,
            &alice,
            vec![instruction::withdraw(&me, &conv, held)]
        ),
        Ok(())
    );
    assert_eq!(r.balance(&me), before + held - FEE);
}

#[test]
fn instructions_check_their_accounts_state_and_fees() {
    let mut r = chain();
    let alice = keypair(1);
    let bob = keypair(2);
    let me = alice.pubkey();
    let (conv, _) = lane::conversation_address(&me, 4);
    let open = |capacity| instruction::open(&me, &model(), 4, capacity, Sampling::default(), 0);

    // Open: the address, the model's terms, the capacity and the sampling are checked.
    let mut wrong_address = open(8);
    wrong_address.accounts[0].pubkey = lane::conversation_address(&me, 5).0;
    assert_eq!(
        run(&mut r, &alice, vec![wrong_address]),
        custom(LaneError::WrongAddress, 0)
    );
    let mut not_terms = open(8);
    not_terms.accounts[2].pubkey = lane::rules_address();
    assert_eq!(
        run(&mut r, &alice, vec![not_terms]),
        custom(LaneError::NoModel, 0)
    );
    assert_eq!(
        run(&mut r, &alice, vec![open(0)]),
        custom(LaneError::BadCapacity, 0)
    );
    assert_eq!(
        run(&mut r, &alice, vec![open(33)]),
        custom(LaneError::BadCapacity, 0),
        "over the model's context"
    );
    let bad_sampling = instruction::open(
        &me,
        &model(),
        4,
        8,
        Sampling {
            min_p_q16: (1 << 16) + 1,
            ..Sampling::default()
        },
        0,
    );
    assert_eq!(
        run(&mut r, &alice, vec![bad_sampling]),
        custom(LaneError::BadSampling, 0)
    );
    // Lamports sent to the address first count towards the rent (and Open still works: it
    // doesn't need the address to be empty).
    let len = lane::conversation_len(8);
    let gift = rent_exempt_minimum(0);
    assert_eq!(
        run(&mut r, &bob, vec![transfer(&bob.pubkey(), &conv, gift)]),
        Ok(())
    );
    let before = r.balance(&me);
    assert_eq!(run(&mut r, &alice, vec![open(8)]), Ok(()));
    assert_eq!(
        before - r.balance(&me),
        rent_exempt_minimum(len) - gift + FEE
    );
    assert_eq!(
        run(&mut r, &alice, vec![open(8)]),
        custom(LaneError::AlreadyOpen, 0)
    );

    // Add: the owner only, BOS first, in the vocabulary, while it fits.
    let mut by_bob = instruction::add(&bob.pubkey(), &conv, &[1]);
    by_bob.accounts[1].pubkey = bob.pubkey();
    assert_eq!(
        run(&mut r, &bob, vec![by_bob]),
        custom(LaneError::NotOwner, 0)
    );
    assert_eq!(
        run(&mut r, &alice, vec![instruction::add(&me, &conv, &[2])]),
        custom(LaneError::BadToken, 0),
        "BOS first"
    );
    assert_eq!(
        run(
            &mut r,
            &alice,
            vec![instruction::add(&me, &conv, &[1, 512])]
        ),
        custom(LaneError::BadToken, 0)
    );
    assert_eq!(
        run(&mut r, &alice, vec![instruction::add(&me, &conv, &[1; 9])]),
        custom(LaneError::TooManyTokens, 0)
    );
    assert_eq!(
        run(
            &mut r,
            &alice,
            vec![instruction::add(&me, &conv, &[1, 2, 3])]
        ),
        Ok(())
    );

    // Ask: room for max_new, a fee within max_fee, the conversation's own model.
    assert_eq!(
        run(
            &mut r,
            &alice,
            vec![instruction::ask(&me, &conv, &model(), 0, u64::MAX)]
        ),
        custom(LaneError::BadAsk, 0)
    );
    assert_eq!(
        run(
            &mut r,
            &alice,
            vec![instruction::ask(&me, &conv, &model(), 6, u64::MAX)]
        ),
        custom(LaneError::BadAsk, 0),
        "3 of 8 held"
    );
    assert_eq!(
        run(
            &mut r,
            &alice,
            vec![instruction::ask(
                &me,
                &conv,
                &model(),
                5,
                3 * READ + 5 * WRITE - 1
            )]
        ),
        custom(LaneError::FeeTooHigh, 0)
    );
    let mut other_model = instruction::ask(&me, &conv, &model(), 5, u64::MAX);
    other_model.accounts[2].pubkey = lane::rules_address();
    assert_eq!(
        run(&mut r, &alice, vec![other_model]),
        custom(LaneError::NoModel, 0)
    );
    assert_eq!(
        run(&mut r, &alice, vec![instruction::cancel(&me, &conv)]),
        custom(LaneError::NotWaiting, 0)
    );
    assert_eq!(
        run(
            &mut r,
            &alice,
            vec![instruction::ask(
                &me,
                &conv,
                &model(),
                5,
                3 * READ + 5 * WRITE
            )]
        ),
        Ok(())
    );

    // While it waits: no Add, Rewind or second Ask; Cancel returns the fee to the balance.
    assert_eq!(
        run(&mut r, &alice, vec![instruction::add(&me, &conv, &[4])]),
        custom(LaneError::Waiting, 0)
    );
    assert_eq!(
        run(&mut r, &alice, vec![instruction::rewind(&me, &conv, 1)]),
        custom(LaneError::Waiting, 0)
    );
    assert_eq!(
        run(
            &mut r,
            &alice,
            vec![instruction::ask(&me, &conv, &model(), 1, u64::MAX)]
        ),
        custom(LaneError::Waiting, 0)
    );
    assert_eq!(
        run(&mut r, &alice, vec![instruction::cancel(&me, &conv)]),
        Ok(())
    );
    let c = conversation(&r, &conv);
    assert_eq!((c.waiting, c.held), (false, 0));
    assert_eq!(
        c.balance(r.balance(&conv), len),
        3 * READ + 5 * WRITE,
        "the fee held is the balance again"
    );

    // Rewind keeps a prefix and what the fees count from.
    assert_eq!(
        run(&mut r, &alice, vec![instruction::rewind(&me, &conv, 4)]),
        custom(LaneError::BadRewind, 0)
    );
    assert_eq!(
        run(
            &mut r,
            &alice,
            vec![
                instruction::rewind(&me, &conv, 0),
                instruction::add(&me, &conv, &[1, 9])
            ]
        ),
        Ok(())
    );
    assert_eq!(conversation(&r, &conv).tokens, vec![1, 9]);

    // Withdraw and Close need the owner.
    let mut bobs = instruction::close(&bob.pubkey(), &conv);
    bobs.accounts[1].pubkey = bob.pubkey();
    assert_eq!(
        run(&mut r, &bob, vec![bobs]),
        custom(LaneError::NotOwner, 0)
    );
    assert_eq!(
        run(
            &mut r,
            &alice,
            vec![instruction::withdraw(&me, &conv, 1_000)]
        ),
        Ok(())
    );
    // A waiting conversation can be closed; its request goes with it.
    assert_eq!(
        run(
            &mut r,
            &alice,
            vec![instruction::ask(&me, &conv, &model(), 1, u64::MAX)]
        ),
        Ok(())
    );
    let asked = r.slot();
    assert_eq!(
        run(&mut r, &alice, vec![instruction::close(&me, &conv)]),
        Ok(())
    );
    let (b, refused) = with_lane(
        &mut r,
        LaneWork {
            added: vec![],
            expired: vec![],
            answers: vec![answer(conv, asked, vec![3], ENDED_LIMIT, 2)],
        },
    );
    assert!(
        b.lane.is_empty() && refused[0].reason.contains("no such conversation"),
        "{refused:?}"
    );
    // Not a conversation.
    assert_eq!(
        run(
            &mut r,
            &alice,
            vec![instruction::add(&me, &lane::rules_address(), &[1])]
        ),
        custom(LaneError::NotAConversation, 0)
    );
}

#[test]
fn a_chain_without_the_lane_keeps_its_block_hash_and_refuses_lane_work() {
    let mut plain = Rollup::new(GENESIS);
    let mut lane_chain = Rollup::with_config(GENESIS, LANE);
    assert!(plain.get_account(&lane::PROGRAM_ID).is_none());
    assert!(
        lane_chain
            .get_account(&lane::PROGRAM_ID)
            .is_some_and(|a| a.executable()),
        "the program is in the genesis state"
    );
    assert_ne!(plain.latest_blockhash(), lane_chain.latest_blockhash());

    let b = plain.produce_block(vec![]);
    let v2 = sha256(&[
        b"neuron-block-v2",
        b.parent_blockhash.as_ref(),
        &b.slot.to_le_bytes(),
        &b.unix_timestamp.to_le_bytes(),
        &b.state_root,
        &b.transactions_root,
    ]);
    assert_eq!(b.blockhash.to_bytes(), v2);
    let work = LaneWork {
        added: vec![],
        expired: vec![Expired {
            conversation: Pubkey::new_unique(),
            request_slot: 0,
        }],
        answers: vec![],
    };
    let (b, refused) = with_lane(&mut plain, work.clone());
    assert!(b.lane.is_empty() && refused[0].reason.contains("no model lane"));
    // A lane chain without its rules (not made from a lane genesis) applies nothing either.
    let (b, refused) = with_lane(&mut lane_chain, work);
    assert!(b.lane.is_empty() && refused[0].reason.contains("no lane rules"));

    // The lane program doesn't run where the lane isn't.
    let alice = keypair(1);
    plain.airdrop(&alice.pubkey(), SOL);
    let ix = instruction::open(&alice.pubkey(), &model(), 1, 8, Sampling::default(), 0);
    let b = plain.produce_block(vec![tx(&plain, &alice, &[ix], &[])]);
    assert!(b.transactions[0].status.is_err());
}

#[test]
fn the_lane_program_account_is_read_only() {
    let mut r = chain();
    let alice = keypair(1);
    // A transaction that names the program writable has it demoted to read-only, as on Solana for
    // builtins, so a transfer to it can't run.
    let ix = transfer(&alice.pubkey(), &lane::PROGRAM_ID, 1);
    let b = block(&mut r, &[(&alice, vec![ix])]);
    assert!(
        b.transactions[0].status.is_err(),
        "{:?}",
        b.transactions[0].status
    );
}
