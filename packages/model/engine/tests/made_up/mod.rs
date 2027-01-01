#![allow(dead_code)]

use neuron_llm_core::host::{
    convert::convert,
    llama2c::{Checkpoint, Shape},
    tokenizer::TextTokenizer,
};

pub struct OneBytePerToken;

impl TextTokenizer for OneBytePerToken {
    fn encode(&self, text: &str, _bos: bool) -> Vec<u32> {
        text.bytes().map(u32::from).collect()
    }

    fn decoded_piece(&self, token: u32) -> Vec<u8> {
        vec![(token % 256) as u8]
    }
}

pub fn noise(seed: &mut u64, n: usize, around: f32, spread: f32) -> Vec<f32> {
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

pub fn made_up_model(shape: Shape, has_head_norms: bool) -> Vec<u8> {
    convert(&made_up_checkpoint(shape, has_head_norms), &OneBytePerToken)
}

pub fn made_up_checkpoint(shape: Shape, has_head_norms: bool) -> Checkpoint {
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
    Checkpoint {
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
    }
}
