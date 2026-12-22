#![allow(dead_code)]

use neuron_llm_core::layout::{Config, Error, Layout, Sampling, Session, SessionLayout};

pub fn small_config() -> Config {
    Config {
        dim: 16,
        hidden: 16,
        n_layers: 2,
        n_heads: 4,
        n_kv_heads: 2,
        vocab: 16,
        seq_len: 8,
        attn_mult: 1,
        bos: 1,
        eos: 0,
        emb_block_cols: 0,
        head_dim: 0,
        features: 0,
        eps_q32: 0,
        emb_blocks_per_unit: 0,
    }
}

pub fn zero_model() -> Vec<u8> {
    let config = small_config();
    let mut blob = vec![0; Layout::new(&config).vocab_bytes];
    config.write(&mut blob);
    blob
}

pub fn buffer() -> Vec<u8> {
    vec![0; SessionLayout::new(&small_config(), 8).unwrap().len]
}

pub fn start(buf: &mut [u8], prompt: &[u32]) -> Result<(), Error> {
    Session::init(small_config(), buf, 8, prompt, Sampling::GREEDY, &[0; 32]).map(drop)
}
