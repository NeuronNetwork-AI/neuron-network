//! A running chain changes without starting again: the model lane starts at a slot of a chain that
//! was made without it, and models are announced and added to a chain with the lane
//! (`neuron_sequencer::added`). What runs the models is the node's (apps/chain/node/tests/upgrade.rs).

mod common;

use {
    common::*,
    neuron_llm_core::host::{
        convert::convert,
        llama2c::{Checkpoint, Shape},
        tokenizer::TextTokenizer,
    },
    neuron_sequencer::{
        added::{
            model_address, weights_address, Announcement, ModelRecord, Outline, Prepared,
            WeightsSource, WEIGHTS_ACCOUNT,
        },
        lane::{
            self, instruction, Answer, Conversation, LaneError, LaneWork, ModelTerms, Named,
            Refused, Rules, Sampling, ENDED_TURN,
        },
        rent_exempt_minimum, Block, Rollup, RollupConfig, LAMPORTS_PER_SIGNATURE,
    },
    sha2::{Digest, Sha256},
    solana_account::{AccountSharedData, ReadableAccount},
    solana_instruction::{AccountMeta, Instruction},
    solana_instruction_error::InstructionError,
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_system_interface::instruction::transfer,
    solana_transaction_error::TransactionError,
    std::{
        collections::{BTreeMap, HashMap},
        sync::Arc,
    },
};

const START: u64 = 5;

/// The key that adds models.
fn authority() -> Keypair {
    keypair(7)
}

fn rules() -> Rules {
    Rules {
        expiry_slots: 10,
        max_positions: 4_096,
        authority: Some(authority().pubkey()),
    }
}

/// The terms of a model the chain has had since genesis.
fn old_terms() -> ModelTerms {
    ModelTerms {
        model: Pubkey::new_from_array([0x4d; 32]),
        read_price: 100,
        write_price: 1_000,
        vocab: 512,
        bos: 1,
        context: 32,
    }
}

/// A chain without the lane, alice, bob and the authority with 100 SOL each.
fn plain() -> Rollup {
    let mut r = Rollup::new(GENESIS);
    for k in [keypair(1), keypair(2), authority()] {
        r.airdrop(&k.pubkey(), 100 * SOL);
    }
    r
}

/// `plain`, with the lane scheduled for START.
fn scheduled() -> Rollup {
    let mut r = plain();
    r.schedule_model_lane(START, &rules(), &[old_terms()])
        .unwrap();
    r
}

/// `scheduled`, past START.
fn with_the_lane() -> Rollup {
    let mut r = scheduled();
    while r.slot() < START {
        r.produce_block(vec![]);
    }
    r
}

fn run(
    r: &mut Rollup,
    payer: &Keypair,
    ixs: &[Instruction],
    extra: &[&Keypair],
) -> Result<(), TransactionError> {
    let t = tx(r, payer, ixs, extra);
    r.produce_block(vec![t]).transactions[0].status.clone()
}

fn with_lane(r: &mut Rollup, work: LaneWork) -> (Block, Vec<Refused>) {
    let t = r.unix_timestamp() + 1;
    r.produce_block_with_lane(vec![], t, work)
}

fn add(model: Pubkey) -> LaneWork {
    LaneWork {
        added: vec![model],
        ..LaneWork::default()
    }
}

fn custom(e: LaneError) -> Result<(), TransactionError> {
    Err(TransactionError::InstructionError(
        0,
        InstructionError::Custom(e as u32),
    ))
}

struct Numbered;

impl TextTokenizer for Numbered {
    fn encode(&self, _: &str, _: bool) -> Vec<u32> {
        unimplemented!("tokens are given as ids")
    }
    fn decoded_piece(&self, tok: u32) -> Vec<u8> {
        format!("<{tok}>").into_bytes()
    }
}

/// A made-up model of `vocab` words and a width of `dim`: its embedding alone is about
/// `vocab × dim` bytes.
fn model_file(dim: usize, vocab: usize, seed: u64) -> Vec<u8> {
    let shape = Shape {
        dim,
        hidden: 2 * dim,
        n_layers: 1,
        n_heads: 4,
        n_kv_heads: 2,
        vocab,
        seq_len: 64,
        head_dim: 0,
    };
    let mut x = seed;
    let mut rnd = |n: usize, scale: f32, base: f32| -> Vec<f32> {
        (0..n)
            .map(|_| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                base + ((x >> 40) as f32 / (1u64 << 24) as f32 - 0.5) * scale
            })
            .collect()
    };
    let (d, h, l, v, q, kv) = (
        shape.dim,
        shape.hidden,
        shape.n_layers,
        shape.vocab,
        shape.q_dim(),
        shape.n_kv_heads * shape.head_size(),
    );
    let emb = rnd(v * d, 0.4, 0.0);
    let ck = Checkpoint {
        shape,
        token_embedding: emb.clone(),
        rms_att: rnd(l * d, 0.2, 1.0),
        wq: rnd(l * d * q, 0.4, 0.0),
        wk: rnd(l * d * kv, 0.4, 0.0),
        wv: rnd(l * d * kv, 0.4, 0.0),
        wo: rnd(l * q * d, 0.4, 0.0),
        rms_ffn: rnd(l * d, 0.2, 1.0),
        w1: rnd(l * d * h, 0.4, 0.0),
        w2: rnd(l * h * d, 0.4, 0.0),
        w3: rnd(l * d * h, 0.4, 0.0),
        rms_final: rnd(d, 0.2, 1.0),
        wcls: emb,
        rope_theta: 10_000.0,
        bos: 1,
        eos: 2,
        q_norm: vec![],
        k_norm: vec![],
        eps: 1e-5,
    };
    convert(&ck, &Numbered)
}

fn small_model() -> Vec<u8> {
    model_file(32, 300, 11)
}

fn announcement(blob: &[u8], from_slot: u64) -> Announcement {
    Announcement {
        sha256: Sha256::digest(blob).into(),
        length: blob.len() as u64,
        read_price: 7,
        write_price: 70,
        from_slot,
    }
}

/// `blob` announced by the authority, for the second slot after the one that lands in. Its
/// address.
fn announced(r: &mut Rollup, blob: &[u8]) -> Pubkey {
    let a = announcement(blob, r.slot() + 3);
    assert_eq!(
        run(
            r,
            &authority(),
            &[instruction::announce(&authority().pubkey(), &a)],
            &[]
        ),
        Ok(())
    );
    model_address(&a.sha256)
}

fn record(r: &Rollup, model: &Pubkey) -> ModelRecord {
    ModelRecord::of(&r.get_account(model).expect("a record")).expect("a record")
}

fn hash(parts: &[&[u8]]) -> [u8; 32] {
    let mut h = Sha256::new();
    for p in parts {
        h.update(p);
    }
    h.finalize().into()
}

fn accounts_of(r: &Rollup) -> HashMap<Pubkey, AccountSharedData> {
    let mut out = HashMap::new();
    r.scan_accounts(|k, a| {
        out.insert(*k, a.clone());
    });
    out
}

/// Every account in the state, the added models' weights with their bytes among them: what the
/// state root was a hash of when every node kept every byte.
fn every_account(r: &Rollup) -> BTreeMap<Pubkey, AccountSharedData> {
    let mut all = BTreeMap::from_iter(accounts_of(r));
    for weights in r.added_models().values() {
        for (key, _) in weights {
            all.insert(*key, r.read_weights(key).unwrap().expect("readable"));
        }
    }
    all
}

/// A model's file in memory, where a rollup reads its weights from.
struct File(Vec<u8>);

impl WeightsSource for File {
    fn read(&self, _: &Pubkey, offset: u64, len: usize) -> Result<Vec<u8>, String> {
        self.0
            .get(offset as usize..offset as usize + len)
            .map(<[u8]>::to_vec)
            .ok_or_else(|| "past the end of the file".to_string())
    }
}

fn reads(r: &mut Rollup, blob: &[u8]) {
    r.set_weights_source(Arc::new(File(blob.to_vec())));
}

// ----- the lane starts on a chain made without it -----

/// Until its slot the chain is byte for byte the chain it was: the same genesis, the same
/// blockhashes, the same transactions refused. The block at the slot brings in the program, the
/// rules and the terms, hashes as a lane block, and its own transactions can already ask.
#[test]
fn the_lane_starts_at_its_slot_and_nothing_before_it_changes() {
    let alice = keypair(1);
    let me = alice.pubkey();
    let (mut old, mut new) = (plain(), scheduled());
    assert_eq!(
        old.latest_blockhash(),
        new.latest_blockhash(),
        "the genesis is the one it was"
    );
    let (conv, _) = lane::conversation_address(&me, 1);
    let open = || instruction::open(&me, &old_terms().model, 1, 16, Sampling::default(), 0);
    for slot in 1..START {
        // Ordinary work, and (too early) a transaction for the lane: it fails on both.
        let txs = |r: &Rollup| {
            vec![
                tx(r, &alice, &[transfer(&me, &keypair(2).pubkey(), slot)], &[]),
                tx(r, &alice, &[open()], &[]),
            ]
        };
        let (a, b) = (old.produce_block(txs(&old)), new.produce_block(txs(&new)));
        assert_ok(&a, 0);
        assert!(a.transactions[1].status.is_err());
        assert_eq!(
            (a.blockhash, a.state_root, a.lane_root),
            (b.blockhash, b.state_root, b.lane_root),
            "slot {slot}"
        );
        let v2 = hash(&[
            b"neuron-block-v2",
            b.parent_blockhash.as_ref(),
            &b.slot.to_le_bytes(),
            &b.unix_timestamp.to_le_bytes(),
            &b.state_root,
            &b.transactions_root,
        ]);
        assert_eq!(b.blockhash.to_bytes(), v2);
        assert!(
            new.get_account(&lane::PROGRAM_ID).is_none()
                && new.get_account(&lane::rules_address()).is_none()
        );
    }
    // Lane work in a block before its slot is refused.
    let mut early = scheduled();
    let (b, refused) = with_lane(&mut early, add(Pubkey::new_unique()));
    assert!(
        b.lane.is_empty() && refused[0].reason.contains("no model lane"),
        "{refused:?}"
    );

    let ask = vec![
        open(),
        instruction::add(&me, &conv, &[1, 5]),
        instruction::ask(&me, &conv, &old_terms().model, 2, 10_000),
    ];
    let b = new.produce_block(vec![tx(&new, &alice, &ask, &[])]);
    assert_eq!(b.slot, START);
    assert_ok(&b, 0);
    let v3 = hash(&[
        b"neuron-block-v3",
        b.parent_blockhash.as_ref(),
        &b.slot.to_le_bytes(),
        &b.unix_timestamp.to_le_bytes(),
        &b.state_root,
        &b.transactions_root,
        &b.lane_root,
    ]);
    assert_eq!(b.blockhash.to_bytes(), v3);
    assert!(new.get_account(&lane::PROGRAM_ID).unwrap().executable());
    assert_eq!(
        Rules::of(&new.get_account(&lane::rules_address()).unwrap()),
        Some(rules())
    );
    let a = Answer {
        conversation: conv,
        request_slot: START,
        tokens: vec![9],
        ended: ENDED_TURN,
        rng: 5,
        fingerprint: [1; 32],
        positions_read: 2,
        positions_written: 1,
    };
    let (b, refused) = with_lane(
        &mut new,
        LaneWork {
            answers: vec![a],
            ..LaneWork::default()
        },
    );
    assert!(refused.is_empty(), "{refused:?}");
    assert_eq!(b.lane.answers.len(), 1);
    assert_eq!(
        Conversation::of(&new.get_account(&conv).unwrap())
            .unwrap()
            .tokens,
        vec![1, 5, 9]
    );

    // Once on, or once past, it can't be scheduled.
    assert!(new
        .schedule_model_lane(50, &rules(), &[])
        .unwrap_err()
        .contains("already starts at slot 5"));
    let slot = old.slot();
    assert!(old
        .schedule_model_lane(slot, &rules(), &[])
        .unwrap_err()
        .contains("after the tip"));
}

/// Someone who sends lamports to the lane's addresses beforehand changes nothing.
#[test]
fn lamports_at_the_lanes_addresses_do_not_stop_it() {
    let mut r = scheduled();
    let alice = keypair(1);
    let to = [
        lane::PROGRAM_ID,
        lane::rules_address(),
        lane::model_terms_address(&old_terms().model),
    ];
    let ixs: Vec<Instruction> = to
        .iter()
        .map(|k| transfer(&alice.pubkey(), k, SOL))
        .collect();
    assert_eq!(run(&mut r, &alice, &ixs, &[]), Ok(()));
    while r.slot() < START {
        r.produce_block(vec![]);
    }
    let clean = with_the_lane();
    for key in to {
        assert_eq!(r.get_account(&key), clean.get_account(&key), "{key}");
    }
    let me = alice.pubkey();
    assert_eq!(
        run(
            &mut r,
            &alice,
            &[instruction::open(
                &me,
                &old_terms().model,
                1,
                16,
                Sampling::default(),
                0
            )],
            &[]
        ),
        Ok(())
    );
}

// ----- announcing a model -----

#[test]
fn only_the_authority_announces_and_only_for_later() {
    let mut r = with_the_lane();
    let (alice, boss) = (keypair(1), authority());
    let blob = small_model();
    let good = announcement(&blob, r.slot() + 10);
    let model = model_address(&good.sha256);
    let announce = |a: &Announcement| instruction::announce(&boss.pubkey(), a);

    // Not alice, and not alice naming the authority without its signature.
    assert_eq!(
        run(
            &mut r,
            &alice,
            &[instruction::announce(&alice.pubkey(), &good)],
            &[]
        ),
        custom(LaneError::NotAuthority)
    );
    let mut unsigned = announce(&good);
    unsigned.accounts[1].is_signer = false;
    unsigned.accounts[1].is_writable = false;
    assert_eq!(
        run(&mut r, &alice, &[unsigned], &[]),
        custom(LaneError::NotAuthority)
    );
    // Not with other rules than the chain's: the account at the rules' place must be the rules.
    let mut forged = instruction::announce(&alice.pubkey(), &good);
    forged.accounts[2].pubkey = lane::model_terms_address(&old_terms().model);
    assert_eq!(
        run(&mut r, &alice, &[forged], &[]),
        custom(LaneError::Malformed)
    );
    // Not at another address, of no length, too long, or for this slot or an earlier one.
    let mut elsewhere = announce(&good);
    elsewhere.accounts[0].pubkey = model_address(&[9; 32]);
    assert_eq!(
        run(&mut r, &boss, &[elsewhere], &[]),
        custom(LaneError::WrongAddress)
    );
    for bad in [
        Announcement { length: 0, ..good },
        Announcement {
            length: (64 << 30) + 1,
            ..good
        },
        Announcement {
            from_slot: r.slot(),
            ..good
        },
        Announcement {
            from_slot: 0,
            ..good
        },
    ] {
        assert_eq!(
            run(&mut r, &boss, &[announce(&bad)], &[]),
            custom(LaneError::BadAnnouncement),
            "{bad:?}"
        );
    }
    let this = Announcement {
        from_slot: r.slot() + 1,
        ..good
    };
    assert_eq!(
        run(&mut r, &boss, &[announce(&this)], &[]),
        custom(LaneError::BadAnnouncement),
        "the slot it lands in"
    );
    assert!(r.get_account(&model).is_none());

    let before = r.balance(&boss.pubkey());
    let soon = Announcement {
        from_slot: r.slot() + 10,
        ..good
    };
    assert_eq!(run(&mut r, &boss, &[announce(&soon)], &[]), Ok(()));
    let at = r.slot();
    assert_eq!(
        record(&r, &model),
        ModelRecord {
            live: false,
            weights_accounts: 0,
            sha256: good.sha256,
            length: blob.len() as u64,
            read_price: 7,
            write_price: 70,
            from_slot: soon.from_slot,
            announced_slot: at,
            live_slot: 0
        }
    );
    let rent = rent_exempt_minimum(128);
    assert_eq!(
        before - r.balance(&boss.pubkey()),
        rent + LAMPORTS_PER_SIGNATURE,
        "the authority pays for the record"
    );
    // Not twice, and no conversation can be opened with it yet.
    assert_eq!(
        run(
            &mut r,
            &boss,
            &[announce(&Announcement {
                from_slot: soon.from_slot + 1,
                ..soon
            })],
            &[]
        ),
        custom(LaneError::AlreadyAnnounced)
    );
    assert_eq!(
        run(
            &mut r,
            &alice,
            &[instruction::open(
                &alice.pubkey(),
                &model,
                1,
                16,
                Sampling::default(),
                0
            )],
            &[]
        ),
        custom(LaneError::NoModel)
    );

    // Only the authority takes it back, and gets the rent.
    assert_eq!(
        run(
            &mut r,
            &alice,
            &[instruction::retract(&alice.pubkey(), &model)],
            &[]
        ),
        custom(LaneError::NotAuthority)
    );
    let before = r.balance(&boss.pubkey());
    assert_eq!(
        run(
            &mut r,
            &boss,
            &[instruction::retract(&boss.pubkey(), &model)],
            &[]
        ),
        Ok(())
    );
    assert_eq!(
        r.balance(&boss.pubkey()) - before,
        rent - LAMPORTS_PER_SIGNATURE
    );
    assert!(r.get_account(&model).is_none());
    assert_eq!(
        run(
            &mut r,
            &boss,
            &[instruction::retract(&boss.pubkey(), &model)],
            &[]
        ),
        custom(LaneError::NotAnnounced)
    );
    // It can't be pointed at anything else the program owns.
    for other in [
        lane::rules_address(),
        lane::model_terms_address(&old_terms().model),
    ] {
        assert_eq!(
            run(
                &mut r,
                &boss,
                &[instruction::retract(&boss.pubkey(), &other)],
                &[]
            )
            .is_err(),
            true
        );
        assert!(r.get_account(&other).is_some());
    }
    // A model taken back can be announced again, over lamports sent to its address meanwhile.
    assert_eq!(
        run(
            &mut r,
            &alice,
            &[transfer(&alice.pubkey(), &model, SOL)],
            &[]
        ),
        Ok(())
    );
    let again = Announcement {
        from_slot: r.slot() + 10,
        ..good
    };
    assert_eq!(run(&mut r, &boss, &[announce(&again)], &[]), Ok(()));
    assert_eq!(record(&r, &model).from_slot, again.from_slot);
}

#[test]
fn the_authority_is_handed_over_and_given_up() {
    let mut r = with_the_lane();
    let (alice, bob, boss) = (keypair(1), keypair(2), authority());
    let set = |from: &Keypair, to: Option<&Keypair>| {
        instruction::set_authority(&from.pubkey(), to.map(|k| k.pubkey()).as_ref())
    };
    let who = |r: &Rollup| {
        Rules::of(&r.get_account(&lane::rules_address()).unwrap())
            .unwrap()
            .authority
    };

    assert_eq!(
        run(&mut r, &alice, &[set(&alice, Some(&alice))], &[]),
        custom(LaneError::NotAuthority)
    );
    // The new one signs too.
    let mut typo = set(&boss, Some(&bob));
    typo.accounts[2].is_signer = false;
    assert_eq!(
        run(&mut r, &boss, &[typo], &[]),
        Err(TransactionError::InstructionError(
            0,
            InstructionError::MissingRequiredSignature
        ))
    );
    assert_eq!(who(&r), Some(boss.pubkey()));
    assert_eq!(
        run(&mut r, &boss, &[set(&boss, Some(&bob))], &[&bob]),
        Ok(())
    );
    assert_eq!(who(&r), Some(bob.pubkey()));
    let a = announcement(&small_model(), r.slot() + 10);
    assert_eq!(
        run(
            &mut r,
            &boss,
            &[instruction::announce(&boss.pubkey(), &a)],
            &[]
        ),
        custom(LaneError::NotAuthority)
    );
    assert_eq!(
        run(
            &mut r,
            &bob,
            &[instruction::announce(&bob.pubkey(), &a)],
            &[]
        ),
        Ok(())
    );
    // Given up for good: no one adds models after that. The rest of the rules are untouched.
    assert_eq!(run(&mut r, &bob, &[set(&bob, None)], &[]), Ok(()));
    assert_eq!(
        Rules::of(&r.get_account(&lane::rules_address()).unwrap()),
        Some(Rules {
            authority: None,
            ..rules()
        })
    );
    for k in [&boss, &bob] {
        assert_eq!(
            run(
                &mut r,
                k,
                &[instruction::retract(&k.pubkey(), &model_address(&a.sha256))],
                &[]
            ),
            custom(LaneError::NotAuthority)
        );
        assert_eq!(
            run(&mut r, k, &[set(k, Some(k))], &[]),
            custom(LaneError::NotAuthority)
        );
    }

    // A lane that never had one (every lane made before authorities existed) can't get one, and
    // whatever is sent fails there as it did then, when these weren't instructions: how a
    // transaction failed is part of its block.
    let mut none = plain();
    none.schedule_model_lane(
        1,
        &Rules {
            authority: None,
            ..rules()
        },
        &[old_terms()],
    )
    .unwrap();
    none.produce_block(vec![]);
    assert_eq!(
        run(&mut none, &boss, &[set(&boss, Some(&boss))], &[]),
        custom(LaneError::Malformed)
    );
    let announce = instruction::announce(&boss.pubkey(), &a);
    let retract = instruction::retract(&boss.pubkey(), &model_address(&a.sha256));
    for ix in [&announce, &retract] {
        assert_eq!(
            run(&mut none, &boss, &[ix.clone()], &[]),
            custom(LaneError::Malformed)
        );
        for keep in 0..ix.accounts.len() {
            let mut short = ix.clone();
            short.accounts.truncate(keep);
            assert_eq!(
                run(&mut none, &boss, &[short], &[]),
                custom(LaneError::Malformed),
                "{keep} accounts"
            );
        }
    }
}

// ----- the block that adds it -----

/// A model of more than one account's weights goes live: the block stores every byte, its state
/// root is the one a full rehash gives, and the model can be asked from the next block.
#[test]
fn a_block_adds_an_announced_model_and_it_can_be_asked() {
    let mut r = with_the_lane();
    let alice = keypair(1);
    let me = alice.pubkey();
    let blob = model_file(128, 90_000, 23);
    assert!(blob.len() > WEIGHTS_ACCOUNT, "{} bytes", blob.len());
    let model = announced(&mut r, &blob);
    let from = record(&r, &model).from_slot;

    // Not before this node has the file, nor before its slot.
    let (b, refused) = with_lane(&mut r, add(model));
    assert!(b.slot < from && b.lane.is_empty());
    assert_eq!(refused[0].what, Named::Model(model));
    assert!(
        refused[0].reason.contains("doesn't hold its file"),
        "{refused:?}"
    );
    assert!(!r.holds_model(&model));
    let mut early = with_the_lane();
    announced(&mut early, &blob);
    early.provide_model(Prepared::from_blob(&blob).unwrap());
    let (b, refused) = with_lane(&mut early, add(model));
    assert!(
        b.lane.is_empty() && refused[0].reason.contains("announced for slot"),
        "{refused:?}"
    );
    assert!(early.holds_model(&model), "it is kept for later");

    let prepared = Prepared::from_blob(&blob).unwrap();
    let file = prepared.file();
    assert_eq!(
        (
            prepared.model(),
            file.length,
            file.vocab,
            file.bos,
            file.context,
            prepared.accounts()
        ),
        (model, blob.len() as u64, 90_000, 1, 64, 2)
    );
    r.provide_model(prepared);
    let supply = |r: &Rollup| {
        let weights: usize = r.added_models().values().map(Vec::len).sum();
        accounts_of(r)
            .values()
            .map(|a| a.lamports() as u128)
            .sum::<u128>()
            + weights as u128
    };
    let before = supply(&r);
    // Naming it twice adds it once.
    let (b, refused) = with_lane(
        &mut r,
        LaneWork {
            added: vec![model, model],
            ..LaneWork::default()
        },
    );
    assert_eq!((b.lane.added.clone(), b.slot), (vec![model], from));
    assert_eq!(refused.len(), 1);
    assert_eq!(b.lane_root, lane::lane_root(&b.lane));
    assert_ne!(b.lane_root, [0; 32]);
    assert_eq!(
        supply(&r) - before,
        rent_exempt_minimum(72) as u128 + 2,
        "the terms' rent and a lamport for each of the weights' accounts"
    );

    // The weights are the file, in order, owned by the model's address, which is no program. The
    // rollup keeps their leaves, not their bytes: those are read from the file when asked for, and
    // a rollup with nowhere to read them from says so.
    let weights = weights_address(&model, 0);
    assert!(r.get_account(&weights).is_none());
    let e = r.read_weights(&weights).unwrap().unwrap_err();
    assert!(e.contains("nowhere to read"), "{e}");
    reads(&mut r, &blob);
    let mut stored = Vec::new();
    for i in 0..2 {
        let a = r
            .read_weights(&weights_address(&model, i))
            .unwrap()
            .unwrap();
        assert_eq!(
            (*a.owner(), a.lamports(), a.executable()),
            (model, 1, false)
        );
        stored.extend_from_slice(a.data());
    }
    assert_eq!(
        Sha256::digest(&stored).as_slice(),
        record(&r, &model).sha256
    );
    assert!(r.read_weights(&weights_address(&model, 2)).is_none());
    assert_eq!(r.balance(&weights), 1);
    assert_eq!(
        (
            record(&r, &model).live,
            record(&r, &model).live_slot,
            record(&r, &model).weights_accounts
        ),
        (true, from, 2)
    );
    // The leaves prepared beforehand are the ones a hash of every account, bytes and all, gives.
    assert_eq!(
        b.state_root,
        neuron_sequencer::state_root::state_root(&every_account(&r))
    );

    // It is a model on the lane like any other.
    let terms = r.get_account(&lane::model_terms_address(&model)).unwrap();
    assert_eq!(
        ModelTerms::at(
            &lane::model_terms_address(&model),
            terms.owner(),
            terms.data()
        ),
        Some(ModelTerms {
            model,
            read_price: 7,
            write_price: 70,
            vocab: 90_000,
            bos: 1,
            context: 64
        })
    );
    let (conv, _) = lane::conversation_address(&me, 1);
    let ask = [
        instruction::open(&me, &model, 1, 64, Sampling::default(), 0),
        instruction::add(&me, &conv, &[1, 70_000]),
        instruction::ask(&me, &conv, &model, 2, 1_000),
    ];
    assert_eq!(run(&mut r, &alice, &ask, &[]), Ok(()));
    assert_eq!(
        Conversation::of(&r.get_account(&conv).unwrap())
            .unwrap()
            .held,
        2 * 7 + 2 * 70
    );

    // A live model stays: it can't be taken back, announced again or added again.
    let boss = authority();
    assert_eq!(
        run(
            &mut r,
            &boss,
            &[instruction::retract(&boss.pubkey(), &model)],
            &[]
        ),
        custom(LaneError::NotAnnounced)
    );
    let again = announcement(&blob, r.slot() + 5);
    assert_eq!(
        run(
            &mut r,
            &boss,
            &[instruction::announce(&boss.pubkey(), &again)],
            &[]
        ),
        custom(LaneError::AlreadyAnnounced)
    );
    r.provide_model(Prepared::from_blob(&blob).unwrap());
    let (b, refused) = with_lane(&mut r, add(model));
    assert!(
        b.lane.is_empty() && refused[0].reason.contains("already live"),
        "{refused:?}"
    );
}

/// What doesn't match what was announced isn't added.
#[test]
fn only_what_was_announced_is_added() {
    let mut r = with_the_lane();
    let boss = authority();
    let (blob, other) = (small_model(), model_file(32, 300, 12));
    let model = announced(&mut r, &blob);
    r.produce_block(vec![]);
    // Another file is another model, and that one isn't announced.
    let stranger = Prepared::from_blob(&other).unwrap();
    let strange = stranger.model();
    r.provide_model(stranger);
    let (b, refused) = with_lane(&mut r, add(strange));
    assert!(
        b.lane.is_empty() && refused[0].reason.contains("isn't announced"),
        "{refused:?}"
    );
    // An address that holds something else of the program's is no announcement.
    let (_, refused) = with_lane(&mut r, add(lane::rules_address()));
    assert!(
        refused[0].reason.contains("doesn't hold its file"),
        "{refused:?}"
    );

    // Announced with the wrong length: the file is refused.
    let wrong = Announcement {
        length: other.len() as u64 + 1,
        ..announcement(&other, r.slot() + 2)
    };
    assert_eq!(
        run(
            &mut r,
            &boss,
            &[instruction::announce(&boss.pubkey(), &wrong)],
            &[]
        ),
        Ok(())
    );
    r.produce_block(vec![]);
    let (b, refused) = with_lane(&mut r, add(strange));
    assert!(
        b.lane.is_empty() && refused[0].reason.contains("were announced"),
        "{refused:?}"
    );

    // Taken back in the very block that would have added it: the block's transactions come first.
    r.provide_model(Prepared::from_blob(&blob).unwrap());
    let retract = tx(
        &r,
        &boss,
        &[instruction::retract(&boss.pubkey(), &model)],
        &[],
    );
    let t = r.unix_timestamp() + 1;
    let (b, refused) = r.produce_block_with_lane(vec![retract], t, add(model));
    assert_ok(&b, 0);
    assert!(
        b.lane.is_empty() && refused[0].reason.contains("isn't announced"),
        "{refused:?}"
    );
    assert!(r.weights_piece(&weights_address(&model, 0)).is_none());

    // A context longer than a block's answers may hold could never be answered.
    let mut tight = plain();
    tight
        .schedule_model_lane(
            1,
            &Rules {
                max_positions: 40,
                ..rules()
            },
            &[old_terms()],
        )
        .unwrap();
    tight.produce_block(vec![]);
    let model = announced(&mut tight, &blob);
    tight.produce_block(vec![]);
    tight.provide_model(Prepared::from_blob(&blob).unwrap());
    let (b, refused) = with_lane(&mut tight, add(model));
    assert!(
        b.lane.is_empty() && refused[0].reason.contains("more than one block's answers"),
        "{refused:?}"
    );
}

/// Nothing a transaction can do changes a live model's weights, its record or its terms: not a
/// transfer to them, not an instruction that takes them for something else.
#[test]
fn a_live_model_cannot_be_changed() {
    let mut r = with_the_lane();
    let (alice, boss) = (keypair(1), authority());
    let me = alice.pubkey();
    let blob = small_model();
    let model = announced(&mut r, &blob);
    r.provide_model(Prepared::from_blob(&blob).unwrap());
    r.produce_block(vec![]);
    let (b, _) = with_lane(&mut r, add(model));
    assert_eq!(b.lane.added, vec![model]);
    reads(&mut r, &blob);
    let weights = weights_address(&model, 0);
    let before = (
        r.read_weights(&weights).unwrap().unwrap(),
        r.get_account(&model).unwrap().data().to_vec(),
        r.get_account(&lane::model_terms_address(&model)),
    );

    // Not even a lamport more, whether or not it would pay the account's rent.
    for lamports in [1, 10 * SOL] {
        assert_eq!(
            run(&mut r, &alice, &[transfer(&me, &weights, lamports)], &[]),
            Err(TransactionError::InvalidWritableAccount)
        );
    }
    for key in [weights, model, lane::model_terms_address(&model)] {
        for ix in [
            instruction::add(&me, &key, &[1]),
            instruction::close(&me, &key),
            instruction::withdraw(&me, &key, 1),
            instruction::retract(&boss.pubkey(), &key),
        ] {
            let signer = if ix.accounts[1].pubkey == me {
                &alice
            } else {
                &boss
            };
            assert!(run(&mut r, signer, &[ix], &[]).is_err(), "{key}");
        }
    }
    assert_eq!(r.get_account(&model).unwrap().data(), before.1);
    assert_eq!(r.get_account(&lane::model_terms_address(&model)), before.2);
    assert_eq!(r.read_weights(&weights).unwrap().unwrap(), before.0);
    assert_eq!(r.balance(&weights), 1);
}

/// The same chain again from its blocks, and from a saved state that names the model instead of
/// carrying its weights: the same hashes, and the same next block.
#[test]
fn replay_and_snapshots_carry_the_model() {
    let blob = small_model();
    let mut r = scheduled();
    let boss = authority();
    let mut blocks = Vec::new();
    let mut step = |r: &mut Rollup, ixs: &[Instruction], work: LaneWork| {
        let txs = if ixs.is_empty() {
            vec![]
        } else {
            vec![tx(r, &boss, ixs, &[])]
        };
        let t = r.unix_timestamp() + 1;
        let (b, refused) = r.produce_block_with_lane(txs.clone(), t, work.clone());
        assert!(
            refused.is_empty() && b.transactions.iter().all(|t| t.status.is_ok()),
            "{refused:?}"
        );
        blocks.push((txs, t, work, b.blockhash));
    };
    while r.slot() < START {
        step(&mut r, &[], LaneWork::default());
    }
    let a = announcement(&blob, START + 3);
    let model = model_address(&a.sha256);
    step(
        &mut r,
        &[instruction::announce(&boss.pubkey(), &a)],
        LaneWork::default(),
    );
    step(&mut r, &[], LaneWork::default());
    r.provide_model(Prepared::from_blob(&blob).unwrap());
    step(&mut r, &[], add(model));
    step(&mut r, &[], LaneWork::default());

    let mut again = scheduled();
    for (txs, t, work, hash) in &blocks {
        if !work.added.is_empty() {
            // Without the file the block can't be run, and the caller can tell beforehand.
            assert!(!again.holds_model(&work.added[0]));
            again.provide_model(Prepared::from_blob(&blob).unwrap());
        }
        assert_eq!(
            again
                .produce_block_with_lane(txs.clone(), *t, work.clone())
                .0
                .blockhash,
            *hash
        );
    }

    // What a snapshot holds: everything that differs from genesis, but the weights.
    let weights: Vec<Pubkey> = r.added_models()[&model].iter().map(|(k, _)| *k).collect();
    assert_eq!(weights, vec![weights_address(&model, 0)]);
    let genesis = accounts_of(&scheduled());
    let changed: Vec<_> = accounts_of(&r)
        .into_iter()
        .filter(|(k, a)| genesis.get(k) != Some(a) && !weights.contains(k))
        .collect();
    let mut restored = scheduled();
    let missing = restored
        .restore(r.meta(), changed.clone(), &[], &[model])
        .unwrap_err();
    assert!(missing.contains("whose file isn't here"), "{missing}");
    let mut restored = scheduled();
    restored.provide_model(Prepared::from_blob(&blob).unwrap());
    restored
        .restore(r.meta(), changed.clone(), &[], &[model])
        .expect("restores");
    assert_eq!(restored.added_models(), r.added_models());
    assert_eq!(restored.state_root(), r.state_root());
    let alice = keypair(1);
    let next = tx(
        &r,
        &alice,
        &[instruction::open(
            &alice.pubkey(),
            &model,
            1,
            32,
            Sampling::default(),
            0,
        )],
        &[],
    );
    let (x, y) = (
        r.produce_block(vec![next.clone()]),
        restored.produce_block(vec![next]),
    );
    assert_ok(&x, 0);
    assert_eq!(x.blockhash, y.blockhash);

    // Another model's file under that name doesn't restore, and neither does a state with the
    // lane under rules without it, or under another start.
    let mut wrong = scheduled();
    wrong.provide_model(Prepared::from_blob(&blob).unwrap());
    let e = wrong
        .restore(r.meta(), changed.clone(), &[], &[])
        .unwrap_err();
    assert!(e.contains("state root"), "{e}");
    let e = plain()
        .restore(r.meta(), changed.clone(), &[], &[])
        .unwrap_err();
    assert!(e.contains("has the model lane program"), "{e}");
    let mut later = plain();
    later
        .schedule_model_lane(r.slot() + 1, &rules(), &[old_terms()])
        .unwrap();
    assert!(later
        .restore(r.meta(), changed, &[], &[])
        .unwrap_err()
        .contains("has the model lane program"));
}

/// A node that doesn't run a model needs only its outline, the facts of its file and the leaves of
/// its weights, to keep the same chain: the block that adds it has the same hashes, and a
/// transaction that reads its weights runs once their bytes are handed over and match their leaf.
/// An outline that lies gives another state root, so the block that adds the model shows it.
#[test]
fn a_node_without_the_file_keeps_the_chain_from_the_outline() {
    let blob = model_file(128, 90_000, 23);
    let prepared = Prepared::from_blob(&blob).unwrap();
    let outline = Outline::from_bytes(&prepared.outline().to_bytes()).unwrap();
    assert_eq!(outline, prepared.outline());
    assert_eq!(outline.leaves.len(), 2);
    let bytes = prepared.outline().to_bytes();
    assert!(Outline::from_bytes(&bytes[..bytes.len() - 1]).is_err());
    let mut long = bytes.clone();
    long.extend_from_slice(&[0; 32]);
    assert!(Outline::from_bytes(&long).is_err());

    let (mut holder, mut other, mut liar) = (with_the_lane(), with_the_lane(), with_the_lane());
    let model = announced(&mut holder, &blob);
    announced(&mut other, &blob);
    announced(&mut liar, &blob);
    reads(&mut holder, &blob);
    holder.provide_model(prepared);
    other.provide_model(Prepared::from_outline(&outline));
    let mut wrong = outline.clone();
    wrong.leaves[1][0] ^= 1;
    liar.provide_model(Prepared::from_outline(&wrong));
    while holder.slot() + 1 < record(&holder, &model).from_slot {
        for r in [&mut holder, &mut other, &mut liar] {
            r.produce_block(vec![]);
        }
    }
    let t = holder.unix_timestamp() + 1;
    let (a, _) = holder.produce_block_with_lane(vec![], t, add(model));
    let (b, _) = other.produce_block_with_lane(vec![], t, add(model));
    let (c, _) = liar.produce_block_with_lane(vec![], t, add(model));
    assert_eq!(a.lane.added, vec![model]);
    assert_eq!((a.blockhash, a.state_root), (b.blockhash, b.state_root));
    assert_ne!(
        a.state_root, c.state_root,
        "the outline's lie shows in the state root"
    );
    assert_eq!(other.added_models(), holder.added_models());

    // A transaction that reads the weights: the holder reads them from the file, the other node
    // can't until they are handed over, and only the right bytes are taken.
    let alice = keypair(1);
    let weights = weights_address(&model, 1);
    let mut pay = transfer(&alice.pubkey(), &keypair(2).pubkey(), 5);
    pay.accounts.push(AccountMeta::new_readonly(weights, false));
    let t = tx(&holder, &alice, &[pay], &[]);
    let sim = other.simulate(&t, true).outcome;
    assert!(sim.status.is_err(), "{sim:?}");
    assert_eq!(holder.simulate(&t, true).outcome.status, Ok(()));
    assert_eq!(other.weights_named(&[t.clone()]).len(), 1);
    let missing = other.gather_weights(&[t.clone()]).unwrap_err();
    assert_eq!(missing[0].0.account, weights);
    assert!(missing[0].1.contains("nowhere to read"), "{missing:?}");
    let piece = holder.weights_piece(&weights).unwrap();
    let right = blob[piece.offset as usize..][..piece.len].to_vec();
    let mut changed = right.clone();
    changed[7] ^= 1;
    assert!(other.lend_weights(&weights, &changed).is_err());
    assert!(other.lend_weights(&weights, &right[1..]).is_err());
    assert!(other.lend_weights(&keypair(2).pubkey(), &right).is_err());
    other.lend_weights(&weights, &right).unwrap();
    assert!(other.weights_named(&[t.clone()]).is_empty());
    holder.gather_weights(&[t.clone()]).unwrap();
    let (x, y) = (
        holder.produce_block(vec![t.clone()]),
        other.produce_block(vec![t]),
    );
    assert_ok(&x, 0);
    assert_eq!(x.blockhash, y.blockhash);
    // What was handed over was for that block.
    assert!(other.read_weights(&weights).unwrap().is_err());
    // A file that doesn't match is caught when it is read.
    let mut bad = blob.clone();
    bad[piece.offset as usize + 3] ^= 1;
    reads(&mut other, &bad);
    let e = other.read_weights(&weights).unwrap().unwrap_err();
    assert!(e.contains("aren't the ones the chain holds"), "{e}");
    reads(&mut other, &blob);
    assert_eq!(
        other.read_weights(&weights).unwrap().unwrap(),
        holder.read_weights(&weights).unwrap().unwrap()
    );
}

#[test]
#[should_panic(expected = "is scheduled")]
fn a_later_start_is_scheduled_not_configured() {
    Rollup::with_config(
        GENESIS,
        RollupConfig {
            model_lane_activation_slot: Some(4),
            ..RollupConfig::default()
        },
    );
}
