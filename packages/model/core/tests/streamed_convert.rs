#![cfg(feature = "host")]

use neuron_llm_core::{
    host::{
        balance::Balance,
        convert::convert,
        hf::{load, Hf},
        stream::convert_hf,
        tokenizer::TextTokenizer,
        write::Sink,
    },
    layout::{Model, Rules},
};
use std::path::PathBuf;

struct Folder(PathBuf);

impl Drop for Folder {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.0).ok();
    }
}

struct Shape {
    dim: usize,
    hidden: usize,
    layers: usize,
    heads: usize,
    kv_heads: usize,
    head_dim: usize,
    vocab: usize,
}

struct OneBytePerToken;

impl TextTokenizer for OneBytePerToken {
    fn encode(&self, text: &str, _bos: bool) -> Vec<u32> {
        text.bytes().map(u32::from).collect()
    }
    fn decoded_piece(&self, tok: u32) -> Vec<u8> {
        vec![(tok % 251) as u8; 1 + tok as usize % 3]
    }
}

struct Tensors {
    header: Vec<String>,
    data: Vec<u8>,
    bf16: bool,
    seed: u64,
}

impl Tensors {
    fn add(&mut self, name: &str, shape: &[usize], scale: f32) {
        let count: usize = shape.iter().product();
        let start = self.data.len();
        for _ in 0..count {
            self.seed = self
                .seed
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            let v = ((self.seed >> 40) as f32 / (1u64 << 24) as f32 - 0.5) * scale;
            if self.bf16 {
                self.data.extend(((v.to_bits() >> 16) as u16).to_le_bytes());
            } else {
                self.data.extend(v.to_le_bytes());
            }
        }
        let dims: Vec<String> = shape.iter().map(|d| d.to_string()).collect();
        self.header.push(format!(
            r#""{name}":{{"dtype":"{}","shape":[{}],"data_offsets":[{start},{}]}}"#,
            if self.bf16 { "BF16" } else { "F32" },
            dims.join(","),
            self.data.len()
        ));
    }

    fn copy(&mut self, from: &str, name: &str) {
        let at = self
            .header
            .iter()
            .find(|h| h.starts_with(&format!("\"{from}\"")))
            .unwrap()
            .replacen(&format!("\"{from}\""), &format!("\"{name}\""), 1);
        self.header.push(at);
    }

    fn file(&self) -> Vec<u8> {
        let header = format!("{{{}}}", self.header.join(","));
        let mut out = (header.len() as u64).to_le_bytes().to_vec();
        out.extend(header.as_bytes());
        out.extend(&self.data);
        out
    }
}

fn folder(name: &str, s: &Shape, qwen3: bool, bf16: bool, head: Option<bool>) -> Folder {
    let path = std::env::temp_dir().join(format!("nn-stream-{}-{name}", std::process::id()));
    std::fs::create_dir_all(&path).unwrap();
    let hs = if s.head_dim == 0 {
        s.dim / s.heads
    } else {
        s.head_dim
    };
    let (q, kv) = (s.heads * hs, s.kv_heads * hs);
    let mut t = Tensors {
        header: Vec::new(),
        data: Vec::new(),
        bf16,
        seed: 7,
    };
    for l in 0..s.layers {
        let n = |part: &str| format!("model.layers.{l}.{part}");
        t.add(&n("input_layernorm.weight"), &[s.dim], 2.0);
        t.add(&n("self_attn.q_proj.weight"), &[q, s.dim], 0.2);
        t.add(&n("self_attn.k_proj.weight"), &[kv, s.dim], 0.2);
        t.add(&n("self_attn.v_proj.weight"), &[kv, s.dim], 0.2);
        t.add(&n("self_attn.o_proj.weight"), &[s.dim, q], 0.2);
        t.add(&n("post_attention_layernorm.weight"), &[s.dim], 2.0);
        t.add(&n("mlp.gate_proj.weight"), &[s.hidden, s.dim], 0.2);
        t.add(&n("mlp.down_proj.weight"), &[s.dim, s.hidden], 0.2);
        t.add(&n("mlp.up_proj.weight"), &[s.hidden, s.dim], 0.2);
        if qwen3 {
            t.add(&n("self_attn.q_norm.weight"), &[hs], 2.0);
            t.add(&n("self_attn.k_norm.weight"), &[hs], 2.0);
        }
    }
    t.add("model.embed_tokens.weight", &[s.vocab, s.dim], 0.5);
    t.add("model.norm.weight", &[s.dim], 2.0);
    let tie = match head {
        None => "",
        Some(true) => {
            t.add("lm_head.weight", &[s.vocab, s.dim], 0.5);
            r#""tie_word_embeddings":false,"#
        }
        Some(false) => {
            t.copy("model.embed_tokens.weight", "lm_head.weight");
            r#""tie_word_embeddings":true,"#
        }
    };
    let head_dim = if s.head_dim == 0 {
        String::new()
    } else {
        format!(r#""head_dim":{},"#, s.head_dim)
    };
    let config = format!(
        r#"{{"model_type":"{}",{tie}{head_dim}"hidden_act":"silu","hidden_size":{},"intermediate_size":{},
        "num_hidden_layers":{},"num_attention_heads":{},"num_key_value_heads":{},"vocab_size":{},
        "max_position_embeddings":64,"rms_norm_eps":1e-6,"rope_theta":1000000.0,"bos_token_id":1,"eos_token_id":2}}"#,
        if qwen3 { "qwen3" } else { "llama" },
        s.dim,
        s.hidden,
        s.layers,
        s.heads,
        s.kv_heads,
        s.vocab
    );
    std::fs::write(path.join("config.json"), config).unwrap();
    std::fs::write(path.join("model.safetensors"), t.file()).unwrap();
    Folder(path)
}

fn both_ways(f: &Folder) -> (Vec<u8>, Vec<u8>) {
    let whole = convert(&load(&f.0, 32).unwrap().ck, &OneBytePerToken);
    let mut hf = Hf::open(&f.0, 32).unwrap();
    let mut streamed = vec![0u8; whole.len()];
    let done = convert_hf(&mut hf, None, &OneBytePerToken, &mut streamed).unwrap();
    assert_eq!(done.len, whole.len());
    (whole, streamed)
}

const SMALL: Shape = Shape {
    dim: 32,
    hidden: 44,
    layers: 2,
    heads: 4,
    kv_heads: 2,
    head_dim: 0,
    vocab: 300,
};

#[test]
fn a_llama_that_shares_its_embedding_streams_to_the_same_bytes() {
    let f = folder("llama", &SMALL, false, false, None);
    let (whole, streamed) = both_ways(&f);
    assert!(whole == streamed);
    assert!(Model::parse(&streamed).is_ok());
}

#[test]
fn a_qwen3_with_its_own_classifier_streams_to_the_same_bytes() {
    let shape = Shape {
        head_dim: 16,
        ..SMALL
    };
    let f = folder("qwen3", &shape, true, true, Some(true));
    let (whole, streamed) = both_ways(&f);
    assert!(whole == streamed);
    let model = Model::parse_for(&streamed, Rules::Machine).unwrap();
    assert!(model.cfg.own_classifier() && model.cfg.qk_norm());
}

#[test]
fn a_stored_head_that_is_the_embedding_is_not_a_classifier_of_its_own() {
    let f = folder("tied-head", &SMALL, false, true, Some(false));
    let (whole, streamed) = both_ways(&f);
    assert!(whole == streamed);
    assert!(!Model::parse(&streamed).unwrap().cfg.own_classifier());
}

#[test]
fn a_classifier_in_several_blocks_streams_to_the_same_bytes() {
    let shape = Shape {
        dim: 160,
        hidden: 64,
        layers: 1,
        heads: 4,
        kv_heads: 4,
        head_dim: 0,
        vocab: 70_000,
    };
    let f = folder("blocks", &shape, true, true, Some(true));
    let (whole, streamed) = both_ways(&f);
    assert!(whole == streamed);
    let model = Model::parse_for(&streamed, Rules::Machine).unwrap();
    assert!(model.lay.n_emb > 1);
}

#[test]
fn a_balanced_model_streams_to_the_bytes_of_the_model_balanced_whole() {
    let f = folder("balanced", &SMALL, false, true, None);
    let balance = Balance {
        n_layers: SMALL.layers,
        dim: SMALL.dim,
        exps: (0..SMALL.layers * 2 * SMALL.dim)
            .map(|i| (i % 5) as i8 - 2)
            .collect(),
    };
    let mut ck = load(&f.0, 32).unwrap().ck;
    balance.apply(&mut ck).unwrap();
    let whole = convert(&ck, &OneBytePerToken);
    let mut streamed = vec![0u8; whole.len()];
    let mut hf = Hf::open(&f.0, 32).unwrap();
    convert_hf(&mut hf, Some(&balance), &OneBytePerToken, &mut streamed).unwrap();
    assert!(whole == streamed);
    assert!(streamed != both_ways(&f).1);
}

#[test]
fn a_balance_for_another_shape_is_refused() {
    let f = folder("wrong-balance", &SMALL, false, true, None);
    let balance = Balance {
        n_layers: SMALL.layers + 1,
        dim: SMALL.dim,
        exps: vec![0; (SMALL.layers + 1) * 2 * SMALL.dim],
    };
    let mut hf = Hf::open(&f.0, 32).unwrap();
    let mut sink = vec![0u8; 0];
    assert!(convert_hf(&mut hf, Some(&balance), &OneBytePerToken, &mut sink).is_err());
}

struct InOrder {
    end: usize,
    regions: usize,
}

impl Sink for InOrder {
    fn put(&mut self, at: usize, bytes: &[u8]) -> Result<(), String> {
        assert!(at >= self.end, "a region at {at} after byte {}", self.end);
        self.end = at + bytes.len();
        self.regions += 1;
        Ok(())
    }
}

#[test]
fn a_streamed_model_is_written_front_to_back_in_pieces() {
    let shape = Shape {
        head_dim: 16,
        ..SMALL
    };
    let f = folder("order", &shape, true, false, Some(true));
    let mut hf = Hf::open(&f.0, 32).unwrap();
    let mut sink = InOrder { end: 0, regions: 0 };
    let done = convert_hf(&mut hf, None, &OneBytePerToken, &mut sink).unwrap();
    assert_eq!(sink.end, done.len);
    assert_eq!(sink.regions, 1 + shape.layers + 1 + 2 + 3);
}
