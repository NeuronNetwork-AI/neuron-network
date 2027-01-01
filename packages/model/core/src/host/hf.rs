use super::llama2c::{Checkpoint, Shape};
use super::write::LayerWeights;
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

pub struct HfModel {
    pub ck: Checkpoint,
    pub max_positions: usize,
    pub eos: u32,
}

fn num(cfg: &Value, key: &str) -> Result<usize, String> {
    cfg.get(key)
        .and_then(Value::as_u64)
        .map(|v| v as usize)
        .ok_or_else(|| format!("config.json: no {key}"))
}

struct Weights {
    files: Vec<(PathBuf, File, Value, u64)>,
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

    fn tensor(&mut self, name: &str, want: &[usize]) -> Result<Vec<f32>, String> {
        self.rows(name, want, 0, want[0])
    }

    fn rows(
        &mut self,
        name: &str,
        want: &[usize],
        first: usize,
        n: usize,
    ) -> Result<Vec<f32>, String> {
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
        let size = match t["dtype"].as_str() {
            Some("BF16") => 2u64,
            Some("F32") => 4,
            other => return Err(format!("{name}: dtype {other:?} isn't supported")),
        };
        let off = t["data_offsets"].as_array().ok_or("bad offsets")?;
        let (a, b) = (off[0].as_u64().unwrap_or(0), off[1].as_u64().unwrap_or(0));
        let count: usize = want.iter().product();
        if b.saturating_sub(a) != count as u64 * size {
            return Err(format!(
                "{name}: {} values, expected {count}",
                b.saturating_sub(a) / size
            ));
        }
        let row: usize = want[1..].iter().product();
        let from = a + (first * row) as u64 * size;
        let mut raw = std::vec![0u8; n * row * size as usize];
        f.seek(SeekFrom::Start(*start + from))
            .and_then(|_| f.read_exact(&mut raw))
            .map_err(|e| format!("{}: {name}: {e}", path.display()))?;
        Ok(if size == 2 {
            raw.chunks_exact(2)
                .map(|c| f32::from_bits((u16::from_le_bytes([c[0], c[1]]) as u32) << 16))
                .collect()
        } else {
            raw.chunks_exact(4)
                .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
                .collect()
        })
    }
}

pub struct Hf {
    cfg: Value,
    w: Weights,
    qwen3: bool,
    pub shape: Shape,
    pub max_positions: usize,
    pub bos: u32,
    pub eos: u32,
    pub rope_theta: f64,
    pub eps: f64,
}

const EMBEDDING: &str = "model.embed_tokens.weight";
const CLASSIFIER: &str = "lm_head.weight";
const COMPARED_ROWS: usize = 4096;

impl Hf {
    pub fn open(dir: &Path, context: usize) -> Result<Hf, String> {
        let cfg: Value = serde_json::from_slice(
            &std::fs::read(dir.join("config.json")).map_err(|e| format!("config.json: {e}"))?,
        )
        .map_err(|e| format!("config.json: {e}"))?;
        let qwen3 = match cfg.get("model_type").and_then(Value::as_str) {
            Some("llama") => false,
            Some("qwen3") => true,
            _ => return Err("only Llama-architecture models and Qwen3 are supported".into()),
        };
        let flag = |key: &str| cfg.get(key).and_then(Value::as_bool).unwrap_or(false);
        if flag("attention_bias") || flag("mlp_bias") {
            return Err("models with bias terms aren't supported".into());
        }
        if !cfg.get("rope_scaling").map_or(true, Value::is_null) {
            return Err("RoPE scaling isn't supported".into());
        }
        if flag("use_sliding_window") {
            return Err("sliding-window attention isn't supported".into());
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
        let w = Weights::open(dir)?;
        let bos = num(&cfg, "bos_token_id").unwrap_or(0) as u32;
        let eos = num(&cfg, "eos_token_id").unwrap_or(bos as usize) as u32;
        let rope_theta = cfg
            .get("rope_theta")
            .and_then(Value::as_f64)
            .unwrap_or(10000.0);
        Ok(Hf {
            cfg,
            w,
            qwen3,
            shape,
            max_positions,
            bos,
            eos,
            rope_theta,
            eps,
        })
    }

    pub fn qk_norm(&self) -> bool {
        self.qwen3
    }

    pub fn layer(&mut self, l: usize) -> Result<LayerWeights, String> {
        let s = self.shape;
        let (dim, hidden, hs, kv, q) = (s.dim, s.hidden, s.head_size(), s.kv_dim(), s.q_dim());
        let name = |part: &str| format!("model.layers.{l}.{part}");
        let w = &mut self.w;
        let rms_att = w.tensor(&name("input_layernorm.weight"), &[dim])?;
        let wq = interleave(
            w.tensor(&name("self_attn.q_proj.weight"), &[q, dim])?,
            s.n_heads,
            dim,
            hs,
        );
        let wk = interleave(
            w.tensor(&name("self_attn.k_proj.weight"), &[kv, dim])?,
            s.n_kv_heads,
            dim,
            hs,
        );
        let wv = w.tensor(&name("self_attn.v_proj.weight"), &[kv, dim])?;
        let wo = w.tensor(&name("self_attn.o_proj.weight"), &[dim, q])?;
        let rms_ffn = w.tensor(&name("post_attention_layernorm.weight"), &[dim])?;
        let w1 = w.tensor(&name("mlp.gate_proj.weight"), &[hidden, dim])?;
        let w2 = w.tensor(&name("mlp.down_proj.weight"), &[dim, hidden])?;
        let w3 = w.tensor(&name("mlp.up_proj.weight"), &[hidden, dim])?;
        let (mut q_norm, mut k_norm) = (Vec::new(), Vec::new());
        if self.qwen3 {
            q_norm = interleave(w.tensor(&name("self_attn.q_norm.weight"), &[hs])?, 1, 1, hs);
            k_norm = interleave(w.tensor(&name("self_attn.k_norm.weight"), &[hs])?, 1, 1, hs);
        } else if w.has(&name("self_attn.q_norm.weight")) {
            return Err("a Llama model with query and key norms isn't supported".into());
        }
        Ok(LayerWeights {
            rms_att,
            wq,
            wk,
            wv,
            wo,
            rms_ffn,
            w1,
            w2,
            w3,
            q_norm,
            k_norm,
        })
    }

    pub fn rms_final(&mut self) -> Result<Vec<f32>, String> {
        self.w.tensor("model.norm.weight", &[self.shape.dim])
    }

    pub fn embedding(&mut self, first: usize, n: usize) -> Result<Vec<f32>, String> {
        let want = [self.shape.vocab, self.shape.dim];
        self.w.rows(EMBEDDING, &want, first, n)
    }

    pub fn classifier(&mut self, first: usize, n: usize) -> Result<Vec<f32>, String> {
        let want = [self.shape.vocab, self.shape.dim];
        self.w.rows(CLASSIFIER, &want, first, n)
    }

    pub fn own_classifier(&mut self) -> Result<bool, String> {
        let stored = self.w.has(CLASSIFIER);
        let tied = self
            .cfg
            .get("tie_word_embeddings")
            .and_then(Value::as_bool)
            .unwrap_or(!stored);
        if !stored {
            return match tied {
                true => Ok(false),
                false => Err("tie_word_embeddings is false, but there is no lm_head.weight".into()),
            };
        }
        let vocab = self.shape.vocab;
        let mut first = 0;
        while first < vocab {
            let n = COMPARED_ROWS.min(vocab - first);
            let head = self.classifier(first, n)?;
            if head != self.embedding(first, n)? {
                return match tied {
                    true => Err(
                        "tie_word_embeddings, but lm_head.weight isn't the token embedding".into(),
                    ),
                    false => Ok(true),
                };
            }
            first += n;
        }
        Ok(false)
    }
}

fn interleave(w: Vec<f32>, heads: usize, row: usize, hs: usize) -> Vec<f32> {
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
}

pub fn load(dir: &Path, context: usize) -> Result<HfModel, String> {
    let mut hf = Hf::open(dir, context)?;
    let shape = hf.shape;
    let mut ck = Checkpoint {
        shape,
        token_embedding: Vec::new(),
        rms_att: Vec::new(),
        wq: Vec::new(),
        wk: Vec::new(),
        wv: Vec::new(),
        wo: Vec::new(),
        rms_ffn: Vec::new(),
        w1: Vec::new(),
        w2: Vec::new(),
        w3: Vec::new(),
        rms_final: Vec::new(),
        wcls: Vec::new(),
        rope_theta: hf.rope_theta,
        bos: hf.bos,
        eos: hf.eos,
        q_norm: Vec::new(),
        k_norm: Vec::new(),
        eps: hf.eps,
    };
    for l in 0..shape.n_layers {
        let w = hf.layer(l)?;
        ck.rms_att.extend(w.rms_att);
        ck.wq.extend(w.wq);
        ck.wk.extend(w.wk);
        ck.wv.extend(w.wv);
        ck.wo.extend(w.wo);
        ck.rms_ffn.extend(w.rms_ffn);
        ck.w1.extend(w.w1);
        ck.w2.extend(w.w2);
        ck.w3.extend(w.w3);
        ck.q_norm.extend(w.q_norm);
        ck.k_norm.extend(w.k_norm);
    }
    ck.token_embedding = hf.embedding(0, shape.vocab)?;
    ck.wcls = match hf.own_classifier()? {
        true => hf.classifier(0, shape.vocab)?,
        false => ck.token_embedding.clone(),
    };
    ck.rms_final = hf.rms_final()?;
    Ok(HfModel {
        ck,
        max_positions: hf.max_positions,
        eos: hf.eos,
    })
}

pub fn weight_files(dir: &Path) -> Result<Vec<PathBuf>, String> {
    Ok(Weights::open(dir)?
        .files
        .into_iter()
        .map(|(p, ..)| p)
        .collect())
}
