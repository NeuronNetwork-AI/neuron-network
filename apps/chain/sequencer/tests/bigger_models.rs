mod common;

use {
    common::*,
    neuron_llm_core::{
        host::{
            convert::convert,
            llama2c::{Checkpoint, Shape},
            tokenizer::TextTokenizer,
        },
        layout::{Model, Rules as ModelRules, OWN_CLASSIFIER},
    },
    neuron_sequencer::{
        added::{model_address, Announcement, ModelRecord, Prepared},
        lane::{self, instruction, LaneWork, ModelTerms, Refused, Rules},
        Block, Rollup,
    },
    sha2::{Digest, Sha256},
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_system_interface::instruction::transfer,
};

const LANE_FROM: u64 = 1;
const BIGGER_FROM: u64 = 9;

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

fn genesis_terms() -> ModelTerms {
    ModelTerms {
        model: Pubkey::new_from_array([0x4d; 32]),
        read_price: 100,
        write_price: 1_000,
        vocab: 512,
        bos: 1,
        context: 32,
    }
}

fn chain(bigger_from: Option<u64>) -> Rollup {
    let mut r = Rollup::new(GENESIS);
    for k in [keypair(1), keypair(2), authority()] {
        r.airdrop(&k.pubkey(), 100 * SOL);
    }
    r.schedule_model_lane(LANE_FROM, &rules(), &[genesis_terms()])
        .unwrap();
    if let Some(slot) = bigger_from {
        r.schedule_bigger_models(slot).unwrap();
    }
    r.produce_block(vec![]);
    r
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

fn model_file(own_classifier: bool, seed: u64) -> Vec<u8> {
    let shape = Shape {
        dim: 32,
        hidden: 64,
        n_layers: 1,
        n_heads: 4,
        n_kv_heads: 2,
        vocab: 300,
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
    let wcls = match own_classifier {
        true => rnd(v * d, 0.4, 0.0),
        false => emb.clone(),
    };
    let ck = Checkpoint {
        shape,
        token_embedding: emb,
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
        wcls,
        rope_theta: 10_000.0,
        bos: 1,
        eos: 2,
        q_norm: vec![],
        k_norm: vec![],
        eps: 1e-5,
    };
    convert(&ck, &Numbered)
}

fn announce(r: &mut Rollup, blob: &[u8], from_slot: u64) -> Pubkey {
    let a = Announcement {
        sha256: Sha256::digest(blob).into(),
        length: blob.len() as u64,
        read_price: 7,
        write_price: 70,
        from_slot,
    };
    let boss = authority();
    let t = tx(r, &boss, &[instruction::announce(&boss.pubkey(), &a)], &[]);
    assert_ok(&r.produce_block(vec![t]), 0);
    model_address(&a.sha256)
}

fn add(r: &mut Rollup, model: Pubkey) -> (Block, Vec<Refused>) {
    let t = r.unix_timestamp() + 1;
    r.produce_block_with_lane(
        vec![],
        t,
        LaneWork {
            added: vec![model],
            ..LaneWork::default()
        },
    )
}

fn live_slot(r: &Rollup, model: &Pubkey) -> Option<u64> {
    let record = ModelRecord::of(&r.get_account(model)?)?;
    record.live.then_some(record.live_slot)
}

#[test]
fn the_chains_rules_refuse_its_own_classifier_and_the_bigger_ones_take_it() {
    let blob = model_file(true, 31);
    assert!(Model::parse(&blob).is_err());
    let m = Model::parse_final_for(&blob, ModelRules::Bigger).unwrap();
    assert_ne!(m.cfg.features & OWN_CLASSIFIER, 0);
    let prepared = Prepared::from_blob(&blob).unwrap();
    assert!(!prepared.fits(ModelRules::Chain));
    assert!(prepared.fits(ModelRules::Bigger));
    let plain = Prepared::from_blob(&model_file(false, 31)).unwrap();
    assert!(plain.fits(ModelRules::Chain) && plain.fits(ModelRules::Bigger));
}

#[test]
fn below_the_slot_a_file_with_its_own_classifier_is_refused_and_from_it_it_is_taken() {
    let mut r = chain(Some(BIGGER_FROM));
    let blob = model_file(true, 31);
    let model = announce(&mut r, &blob, 3);
    r.provide_model(Prepared::from_blob(&blob).unwrap());
    while r.slot() + 1 < BIGGER_FROM {
        let next = r.slot() + 1;
        assert!(!r.can_add_at(&model, next));
        assert_eq!(r.model_rules_at(next), ModelRules::Chain);
        let (b, refused) = add(&mut r, model);
        assert!(b.lane.added.is_empty(), "slot {}", b.slot);
        assert!(
            refused[0].reason.contains("rules for bigger models"),
            "{refused:?}"
        );
        assert!(r.holds_model(&model), "it is kept for the slot");
    }
    assert!(r.can_add_at(&model, BIGGER_FROM));
    assert_eq!(r.model_rules_at(BIGGER_FROM), ModelRules::Bigger);
    let (b, refused) = add(&mut r, model);
    assert!(refused.is_empty(), "{refused:?}");
    assert_eq!((b.slot, b.lane.added.clone()), (BIGGER_FROM, vec![model]));
    assert_eq!(live_slot(&r, &model), Some(BIGGER_FROM));
    assert!(r.get_account(&lane::model_terms_address(&model)).is_some());
}

#[test]
fn without_the_setting_a_file_with_its_own_classifier_is_never_taken() {
    let mut r = chain(None);
    let blob = model_file(true, 31);
    let model = announce(&mut r, &blob, 3);
    r.provide_model(Prepared::from_blob(&blob).unwrap());
    for _ in 0..20 {
        let (b, refused) = add(&mut r, model);
        assert!(b.lane.added.is_empty() && !refused.is_empty());
    }
    assert_eq!(live_slot(&r, &model), None);
    assert_eq!(r.model_rules_at(u64::MAX), ModelRules::Chain);
}

#[test]
fn a_file_the_chains_rules_take_is_taken_before_the_slot_as_it_always_was() {
    let mut r = chain(Some(BIGGER_FROM));
    let blob = model_file(false, 32);
    let model = announce(&mut r, &blob, 3);
    r.provide_model(Prepared::from_blob(&blob).unwrap());
    while r.slot() < 2 {
        r.produce_block(vec![]);
    }
    let (b, refused) = add(&mut r, model);
    assert!(refused.is_empty(), "{refused:?}");
    assert!(b.slot < BIGGER_FROM);
    assert_eq!(live_slot(&r, &model), Some(3));
}

#[test]
fn the_slot_is_set_once_and_after_the_tip() {
    let mut r = chain(None);
    r.produce_block(vec![]);
    r.produce_block(vec![]);
    assert!(r
        .schedule_bigger_models(2)
        .unwrap_err()
        .contains("after the tip"));
    r.schedule_bigger_models(5).unwrap();
    assert!(r
        .schedule_bigger_models(6)
        .unwrap_err()
        .contains("already start at slot 5"));
    let mut fresh = Rollup::new(GENESIS);
    fresh.schedule_bigger_models(0).unwrap();
    assert!(fresh.bigger_models_active_at(1));
}

fn history(mut r: Rollup) -> Vec<(u64, String, [u8; 32], [u8; 32])> {
    let (alice, bob) = (keypair(1), keypair(2));
    let plain = model_file(false, 41);
    let own = model_file(true, 42);
    let mut blocks = Vec::new();
    let mut keep =
        |b: Block| blocks.push((b.slot, b.blockhash.to_string(), b.state_root, b.lane_root));
    let pay = |r: &Rollup, n: u64| {
        tx(
            r,
            &alice,
            &[transfer(&alice.pubkey(), &bob.pubkey(), n)],
            &[],
        )
    };
    keep(r.produce_block(vec![pay(&r, 1)]));
    let plain_model = announce(&mut r, &plain, 6);
    let own_model = announce(&mut r, &own, 6);
    r.provide_model(Prepared::from_blob(&plain).unwrap());
    r.provide_model(Prepared::from_blob(&own).unwrap());
    for n in 0..6 {
        let t = r.unix_timestamp() + 1;
        let work = LaneWork {
            added: vec![plain_model, own_model],
            ..LaneWork::default()
        };
        let (b, _) = r.produce_block_with_lane(vec![pay(&r, 2 + n)], t, work);
        keep(b);
    }
    assert_eq!(live_slot(&r, &plain_model), Some(6));
    assert_eq!(live_slot(&r, &own_model), None);
    blocks
}

#[test]
fn every_block_before_the_slot_is_the_same_with_the_setting_off_or_set_later() {
    let off = history(chain(None));
    let later = history(chain(Some(100)));
    let just_after = history(chain(Some(off.last().unwrap().0 + 1)));
    assert_eq!(off.len(), 7);
    assert_eq!(off, later);
    assert_eq!(off, just_after);
}
