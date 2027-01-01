#![cfg(feature = "host")]

use neuron_llm_core::{
    forward::{logits, Scratch},
    host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer},
    layout::{Model, Rules},
    matmul::Reference,
};

fn stories() -> Option<(Checkpoint, Tokenizer)> {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../weights");
    let ck = Checkpoint::parse(&std::fs::read(dir.join("stories260K.bin")).ok()?).unwrap();
    let tok =
        Tokenizer::parse(&std::fs::read(dir.join("tok512.bin")).ok()?, ck.shape.vocab).unwrap();
    Some((ck, tok))
}

fn with_another_embedding(mut ck: Checkpoint) -> Checkpoint {
    let mut seed = 0x0E3B_ED00u64;
    for v in ck.token_embedding.iter_mut() {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        *v = ((seed >> 40) as f32 / (1u64 << 24) as f32 - 0.5) * 0.2;
    }
    ck
}

fn logits_of(model: &Model, x: &[i32]) -> Vec<i32> {
    let (ni, nb) = Scratch::sizes(&model.cfg, 8);
    let (mut i32s, mut i8s) = (vec![0i32; ni], vec![0i8; nb]);
    let mut s = Scratch::new(&model.cfg, 8, &mut i32s, &mut i8s);
    s.x.copy_from_slice(x);
    logits(model, &mut s, &mut Reference, &mut ());
    s.acc[..model.cfg.vocab].to_vec()
}

#[test]
fn its_own_classifier_gives_the_logits_the_same_classifier_gave_as_the_embedding() {
    let Some((ck, tok)) = stories() else {
        return eprintln!("no weights; skipped");
    };
    let tied = convert(&ck, &tok);
    let own = convert(&with_another_embedding(ck), &tok);
    let (tied, own) = (
        Model::parse_for(&tied, Rules::Machine).unwrap(),
        Model::parse_for(&own, Rules::Machine).unwrap(),
    );
    assert!(!tied.cfg.own_classifier() && own.cfg.own_classifier());
    let x: Vec<i32> = (0..tied.cfg.dim as i32)
        .map(|i| (i * 7919 % 131) << 12)
        .collect();
    assert_eq!(logits_of(&tied, &x), logits_of(&own, &x));
    assert_ne!(
        own.bytes(own.lay.emb.w, 64),
        own.bytes(own.lay.cls_block(0).w, 64)
    );
}

#[test]
fn each_unit_brings_the_classifier_or_the_embedding_it_reads() {
    let Some((ck, tok)) = stories() else {
        return eprintln!("no weights; skipped");
    };
    let blob = convert(&with_another_embedding(ck), &tok);
    let m = Model::parse_for(&blob, Rules::Machine).unwrap();
    let (c, lay) = (m.cfg, m.lay);
    let first = lay.unit_regions(&c, 0, true, 3);
    let classifier = lay.unit_regions(&c, c.n_layers, true, 3);
    assert!(first.iter().any(|r| r.0 == lay.emb.w));
    assert!(!first.iter().any(|r| r.0 == lay.cls_block(0).w));
    assert!(classifier.iter().any(|r| r.0 == lay.cls_block(0).w));
    assert!(!classifier.iter().any(|r| r.0 == lay.emb.w));
}

#[test]
fn a_model_that_classifies_with_its_embedding_converts_to_the_bytes_it_always_did() {
    let Some((ck, tok)) = stories() else {
        return eprintln!("no weights; skipped");
    };
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../weights");
    let Ok(before) = std::fs::read(dir.join("stories260K.nllm")) else {
        return eprintln!("no stories260K.nllm converted before; skipped");
    };
    assert!(convert(&ck, &tok) == before);
}
