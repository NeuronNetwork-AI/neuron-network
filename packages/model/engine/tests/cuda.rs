#![cfg(feature = "cuda")]

use neuron_llm_core::{
    host::{
        convert::convert,
        llama2c::{Checkpoint, Shape},
        tokenizer::TextTokenizer,
    },
    layout::Model,
};
use neuron_llm_engine::{
    check::{compare_by, specs},
    gpu, Engine,
};

struct OneBytePerToken;

impl TextTokenizer for OneBytePerToken {
    fn encode(&self, text: &str, _bos: bool) -> Vec<u32> {
        text.bytes().map(u32::from).collect()
    }

    fn decoded_piece(&self, token: u32) -> Vec<u8> {
        vec![(token % 256) as u8]
    }
}

fn first_cuda_card() -> Option<usize> {
    let cards = gpu::cards();
    let usable = gpu::usable(&cards);
    let found = usable
        .first()
        .copied()
        .filter(|&card| cards[card].driver.starts_with("CUDA"));
    if found.is_none() {
        eprintln!("no CUDA card the engine can use; skipped");
    }
    found
}

fn noise(seed: &mut u64, n: usize, around: f32, spread: f32) -> Vec<f32> {
    (0..n)
        .map(|_| {
            *seed = seed
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            let unit = (*seed >> 40) as f32 / (1u64 << 24) as f32;
            around + spread * (2.0 * unit - 1.0)
        })
        .collect()
}

fn made_up_model(shape: Shape, has_head_norms: bool) -> Vec<u8> {
    let mut seed = 0x0C0D_A000 ^ shape.dim as u64;
    let (l, dim, hid) = (shape.n_layers, shape.dim, shape.hidden);
    let (qd, kvd, hs) = (shape.q_dim(), shape.kv_dim(), shape.head_size());
    let mut weights = |n: usize| noise(&mut seed, n, 0.0, 0.08);
    let embedding = weights(shape.vocab * dim);
    let (wq, wk, wv, wo) = (
        weights(l * qd * dim),
        weights(l * kvd * dim),
        weights(l * kvd * dim),
        weights(l * dim * qd),
    );
    let (w1, w2, w3) = (
        weights(l * hid * dim),
        weights(l * dim * hid),
        weights(l * hid * dim),
    );
    let mut gains = |n: usize| noise(&mut seed, n, 1.0, 0.2);
    let (rms_att, rms_ffn, rms_final) = (gains(l * dim), gains(l * dim), gains(dim));
    let (q_norm, k_norm) = if has_head_norms {
        (gains(l * hs), gains(l * hs))
    } else {
        (vec![], vec![])
    };
    let checkpoint = Checkpoint {
        shape,
        wcls: embedding.clone(),
        token_embedding: embedding,
        rms_att,
        wq,
        wk,
        wv,
        wo,
        rms_ffn,
        w1,
        w2,
        w3,
        rms_final,
        rope_theta: 10_000.0,
        bos: 1,
        eos: 2,
        q_norm,
        k_norm,
        eps: 1e-6,
    };
    convert(&checkpoint, &OneBytePerToken)
}

fn writes_the_step_paths_bytes(name: &str, blob: &[u8]) {
    let Some(card) = first_cuda_card() else {
        return;
    };
    let model = Model::parse(blob).unwrap();
    let checked = compare_by(&model, &specs(&model, 1), |opts| {
        Engine::new_card(&model, opts, card).unwrap()
    })
    .unwrap_or_else(|m| panic!("{name} on CUDA: {m:?}"));
    eprintln!("{name} on CUDA: {checked:?}");
    assert!(checked.tokens > 0);
}

#[test]
fn every_card_on_a_machine_with_cuda_is_reached_through_cuda_once() {
    if first_cuda_card().is_none() {
        return;
    }
    let cards = gpu::cards();
    assert!(
        cards.iter().all(|c| c.driver.starts_with("CUDA")),
        "{cards:?}"
    );
    assert!(cards.iter().all(|c| !c.bus.is_empty()), "{cards:?}");
    let mut buses: Vec<&str> = cards.iter().map(|c| c.bus.as_str()).collect();
    buses.dedup();
    assert_eq!(buses.len(), cards.len(), "{cards:?}");
    assert!(
        cards.iter().all(|c| c
            .memory
            .is_some_and(|m| m.free.is_some_and(|f| f <= m.total))),
        "{cards:?}"
    );
}

#[test]
fn an_engine_asked_for_the_systems_card_runs_on_the_first_cuda_card() {
    let Some(card) = first_cuda_card() else {
        return;
    };
    let blob = made_up_model(
        Shape {
            dim: 64,
            hidden: 128,
            n_layers: 1,
            n_heads: 4,
            n_kv_heads: 2,
            vocab: 300,
            seq_len: 32,
            head_dim: 0,
        },
        false,
    );
    let model = Model::parse(&blob).unwrap();
    let engine = Engine::new_gpu(&model, Default::default()).unwrap();
    assert_eq!(engine.device(), Some(gpu::cards()[card].name.as_str()));
}

#[test]
fn a_model_wide_enough_to_split_its_products_writes_the_step_paths_bytes() {
    let blob = made_up_model(
        Shape {
            dim: 1024,
            hidden: 2816,
            n_layers: 2,
            n_heads: 8,
            n_kv_heads: 2,
            vocab: 999,
            seq_len: 128,
            head_dim: 128,
        },
        true,
    );
    writes_the_step_paths_bytes("a wide model with head norms", &blob);
}

#[test]
fn a_model_with_more_heads_than_a_row_has_threads_writes_the_step_paths_bytes() {
    let blob = made_up_model(
        Shape {
            dim: 512,
            hidden: 1024,
            n_layers: 1,
            n_heads: 64,
            n_kv_heads: 8,
            vocab: 301,
            seq_len: 64,
            head_dim: 16,
        },
        false,
    );
    writes_the_step_paths_bytes("72 heads of 16", &blob);
}
