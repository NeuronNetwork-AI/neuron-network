//! Hugging Face checkpoints (`config.json` and `model.safetensors`, or the files
//! `model.safetensors.index.json` lists): Llama-architecture models such as SmolLM2, and Qwen3,
//! loaded into the same [`Checkpoint`] as llama2.c files.
//!
//! Hugging Face's attention rotates the two halves of each head (`rotate_half`); llama2.c, and
//! this crate, rotate interleaved pairs. So the query and key rows of each head are reordered
//! the way llama2.c's `export.py` does: row `2i` takes row `i`, row `2i + 1` takes row
//! `i + head_size/2`. The model computes the same function.
//!
//! Qwen3 is a Llama with three more things, which the core knows: heads of a width of their
//! own (`head_dim`, 128 whatever the model's width), an RMSNorm over each head's query and key
//! before RoPE, with gains of its own, and an epsilon of 1e-6. The query and key norms' gains
//! are reordered like the rows they scale.

use super::llama2c::{Checkpoint, Shape};
use serde_json::Value;
use std::{
    collections::HashMap,
    format,
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    string::String,
    vec::Vec,
};

/// A loaded Hugging Face model: the checkpoint, and what its config says beyond it.
pub struct HfModel {
    pub ck: Checkpoint,
    /// The longest context the model was trained for.
    pub max_positions: usize,
    pub eos: u32,
}

fn num(cfg: &Value, key: &str) -> Result<usize, String> {
    cfg.get(key)
        .and_then(Value::as_u64)
        .map(|v| v as usize)
        .ok_or_else(|| format!("config.json: no {key}"))
}

/// The weight files: `model.safetensors`, or the shards its index lists. A tensor is read from
/// its file when it's asked for, so a model of several gigabytes is never held twice.
struct Weights {
    files: Vec<(PathBuf, File, Value, u64)>,
    /// Which file holds each tensor.
    holder: HashMap<String, usize>,
}

impl Weights {
    fn open(dir: &Path) -> Result<Weights, String> {
        let names: Vec<String> = if dir.join("model.safetensors").exists() {
            std::vec!["model.safetensors".into()]
        } else {
            let index = dir.join("model.safetensors.index.json");
            let idx: Value =
                serde_json::from_slice(&std::fs::read(&index).map_err(|e| {
                    format!("model.safetensors or model.safetensors.index.json: {e}")
                })?)
                .map_err(|e| format!("{}: {e}", index.display()))?;
            let mut v: Vec<String> = idx["weight_map"]
                .as_object()
                .ok_or("model.safetensors.index.json: no weight_map")?
                .values()
                .filter_map(|f| f.as_str().map(String::from))
                .collect();
            v.sort();
            v.dedup();
            v
        };
        let mut w = Weights {
            files: Vec::new(),
            holder: HashMap::new(),
        };
        for name in names {
            let path = dir.join(&name);
            let mut f = File::open(&path).map_err(|e| format!("{name}: {e}"))?;
            let mut len = [0u8; 8];
            f.read_exact(&mut len).map_err(|e| format!("{name}: {e}"))?;
            let n = u64::from_le_bytes(len) as usize;
            let mut header = std::vec![0u8; n];
            f.read_exact(&mut header)
                .map_err(|e| format!("{name}: bad header: {e}"))?;
            let header: Value =
                serde_json::from_slice(&header).map_err(|e| format!("{name} header: {e}"))?;
            for k in header
                .as_object()
                .ok_or("bad header")?
                .keys()
                .filter(|k| *k != "__metadata__")
            {
                w.holder.insert(k.clone(), w.files.len());
            }
            w.files.push((path, f, header, 8 + n as u64));
        }
        Ok(w)
    }

    fn has(&self, name: &str) -> bool {
        self.holder.contains_key(name)
    }

    /// Tensor `name` as f32, checked to have the shape `want`.
    fn tensor(&mut self, name: &str, want: &[usize]) -> Result<Vec<f32>, String> {
        let &i = self
            .holder
            .get(name)
            .ok_or_else(|| format!("the weights have no {name}"))?;
        let (path, f, header, start) = &mut self.files[i];
        let t = &header[name];
        let shape: Vec<usize> = t["shape"]
            .as_array()
            .ok_or("bad shape")?
            .iter()
            .map(|v| v.as_u64().unwrap_or(0) as usize)
            .collect();
        if shape != want {
            return Err(format!("{name}: shape {shape:?}, expected {want:?}"));
        }
        let off = t["data_offsets"].as_array().ok_or("bad offsets")?;
        let (a, b) = (off[0].as_u64().unwrap_or(0), off[1].as_u64().unwrap_or(0));
        let mut raw = std::vec![0u8; b.saturating_sub(a) as usize];
        f.seek(SeekFrom::Start(*start + a))
            .and_then(|_| f.read_exact(&mut raw))
            .map_err(|e| format!("{}: {name}: {e}", path.display()))?;
        let count: usize = want.iter().product();
        let v: Vec<f32> = match t["dtype"].as_str() {
            // bfloat16 is the top half of a float32.
            Some("BF16") => raw
                .chunks_exact(2)
                .map(|c| f32::from_bits((u16::from_le_bytes([c[0], c[1]]) as u32) << 16))
                .collect(),
            Some("F32") => raw
                .chunks_exact(4)
                .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
                .collect(),
            other => return Err(format!("{name}: dtype {other:?} isn't supported")),
        };
        if v.len() != count {
            return Err(format!("{name}: {} values, expected {count}", v.len()));
        }
        Ok(v)
    }
}

/// Loads `dir/config.json` and the weights with a context of `context` positions (at most the
/// model's own).
pub fn load(dir: &Path, context: usize) -> Result<HfModel, String> {
    let cfg: Value = serde_json::from_slice(
        &std::fs::read(dir.join("config.json")).map_err(|e| format!("config.json: {e}"))?,
    )
    .map_err(|e| format!("config.json: {e}"))?;
    let qwen3 = match cfg.get("model_type").and_then(Value::as_str) {
        Some("llama") => false,
        Some("qwen3") => true,
        _ => return Err("only Llama-architecture models and Qwen3 are supported".into()),
    };
    if cfg
        .get("attention_bias")
        .and_then(Value::as_bool)
        .unwrap_or(false)
        || cfg
            .get("mlp_bias")
            .and_then(Value::as_bool)
            .unwrap_or(false)
    {
        return Err("models with bias terms aren't supported".into());
    }
    if !cfg.get("rope_scaling").map_or(true, Value::is_null) {
        return Err("RoPE scaling isn't supported".into());
    }
    if cfg
        .get("use_sliding_window")
        .and_then(Value::as_bool)
        .unwrap_or(false)
    {
        return Err("sliding-window attention isn't supported".into());
    }
    if cfg.get("tie_word_embeddings").and_then(Value::as_bool) != Some(true) {
        return Err("only models whose classifier shares the token embedding are supported".into());
    }
    if cfg.get("hidden_act").and_then(Value::as_str) != Some("silu") {
        return Err("only SiLU (SwiGLU) feed-forwards are supported".into());
    }
    let (dim, hidden, n_layers, n_heads) = (
        num(&cfg, "hidden_size")?,
        num(&cfg, "intermediate_size")?,
        num(&cfg, "num_hidden_layers")?,
        num(&cfg, "num_attention_heads")?,
    );
    let n_kv_heads = num(&cfg, "num_key_value_heads").unwrap_or(n_heads);
    let vocab = num(&cfg, "vocab_size")?;
    let max_positions = num(&cfg, "max_position_embeddings")?;
    // A Llama's heads split its width; Qwen3's are a width of their own.
    let head_dim = match cfg.get("head_dim").and_then(Value::as_u64) {
        Some(hd) if hd as usize != dim / n_heads || dim % n_heads != 0 => {
            if !qwen3 {
                return Err(format!(
                    "head_dim {hd} isn't hidden_size / num_attention_heads"
                ));
            }
            hd as usize
        }
        _ => 0,
    };
    let eps = cfg
        .get("rms_norm_eps")
        .and_then(Value::as_f64)
        .unwrap_or(1e-5);
    let shape = Shape {
        dim,
        hidden,
        n_layers,
        n_heads,
        n_kv_heads,
        vocab,
        seq_len: context.min(max_positions),
        head_dim,
    };
    let (hs, kv, q) = (shape.head_size(), shape.kv_dim(), shape.q_dim());

    let mut w = Weights::open(dir)?;
    // Rows of each head from rotate_half order to interleaved pairs (see the module docs).
    let interleave = |w: Vec<f32>, heads: usize, row: usize| -> Vec<f32> {
        let mut out = std::vec![0.0f32; w.len()];
        for h in 0..heads {
            for i in 0..hs / 2 {
                for (j, src) in [i, i + hs / 2].into_iter().enumerate() {
                    let (to, from) = ((h * hs + 2 * i + j) * row, (h * hs + src) * row);
                    out[to..to + row].copy_from_slice(&w[from..from + row]);
                }
            }
        }
        out
    };
    let layer = |l: usize, part: &str| format!("model.layers.{l}.{part}");
    let (mut rms_att, mut wq, mut wk, mut wv, mut wo, mut rms_ffn, mut w1, mut w2, mut w3) = (
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
    );
    let (mut q_norm, mut k_norm) = (Vec::new(), Vec::new());
    for l in 0..n_layers {
        rms_att.extend(w.tensor(&layer(l, "input_layernorm.weight"), &[dim])?);
        wq.extend(interleave(
            w.tensor(&layer(l, "self_attn.q_proj.weight"), &[q, dim])?,
            n_heads,
            dim,
        ));
        wk.extend(interleave(
            w.tensor(&layer(l, "self_attn.k_proj.weight"), &[kv, dim])?,
            n_kv_heads,
            dim,
        ));
        wv.extend(w.tensor(&layer(l, "self_attn.v_proj.weight"), &[kv, dim])?);
        wo.extend(w.tensor(&layer(l, "self_attn.o_proj.weight"), &[dim, q])?);
        rms_ffn.extend(w.tensor(&layer(l, "post_attention_layernorm.weight"), &[dim])?);
        w1.extend(w.tensor(&layer(l, "mlp.gate_proj.weight"), &[hidden, dim])?);
        w2.extend(w.tensor(&layer(l, "mlp.down_proj.weight"), &[dim, hidden])?);
        w3.extend(w.tensor(&layer(l, "mlp.up_proj.weight"), &[hidden, dim])?);
        if qwen3 {
            // One gain per head dimension, shared by every head: reordered like one head's rows.
            q_norm.extend(interleave(
                w.tensor(&layer(l, "self_attn.q_norm.weight"), &[hs])?,
                1,
                1,
            ));
            k_norm.extend(interleave(
                w.tensor(&layer(l, "self_attn.k_norm.weight"), &[hs])?,
                1,
                1,
            ));
        } else if w.has(&layer(l, "self_attn.q_norm.weight")) {
            return Err("a Llama model with query and key norms isn't supported".into());
        }
    }
    let token_embedding = w.tensor("model.embed_tokens.weight", &[vocab, dim])?;
    // A tied model may store its classifier too (Qwen3 does); it has to be the embedding.
    if w.has("lm_head.weight") && w.tensor("lm_head.weight", &[vocab, dim])? != token_embedding {
        return Err("tie_word_embeddings, but lm_head.weight isn't the token embedding".into());
    }
    let rms_final = w.tensor("model.norm.weight", &[dim])?;
    let bos = num(&cfg, "bos_token_id").unwrap_or(0) as u32;
    let eos = num(&cfg, "eos_token_id").unwrap_or(bos as usize) as u32;
    let rope_theta = cfg
        .get("rope_theta")
        .and_then(Value::as_f64)
        .unwrap_or(10000.0);
    let wcls = token_embedding.clone();
    Ok(HfModel {
        ck: Checkpoint {
            shape,
            token_embedding,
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
            wcls,
            rope_theta,
            bos,
            eos,
            q_norm,
            k_norm,
            eps,
        },
        max_positions,
        eos,
    })
}

/// The weight files, in order: `model.safetensors`, or the shards its index lists (the
/// scorecard records each one's SHA-256 as the checkpoint it scored).
pub fn weight_files(dir: &Path) -> Result<Vec<PathBuf>, String> {
    Ok(Weights::open(dir)?
        .files
        .into_iter()
        .map(|(p, ..)| p)
        .collect())
}
