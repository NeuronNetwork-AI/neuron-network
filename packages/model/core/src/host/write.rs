use super::llama2c::Checkpoint;
use crate::{
    fixed::{wr_i32, wr_u32, Q8_SQ},
    layout::{Config, Layout, Mat, MODEL_HEADER},
};
use std::{string::String, vec::Vec};

pub struct LayerWeights {
    pub rms_att: Vec<f32>,
    pub wq: Vec<f32>,
    pub wk: Vec<f32>,
    pub wv: Vec<f32>,
    pub wo: Vec<f32>,
    pub rms_ffn: Vec<f32>,
    pub w1: Vec<f32>,
    pub w2: Vec<f32>,
    pub w3: Vec<f32>,
    pub q_norm: Vec<f32>,
    pub k_norm: Vec<f32>,
}

pub trait Source {
    fn layer(&mut self, l: usize) -> Result<LayerWeights, String>;
    fn rms_final(&mut self) -> Result<Vec<f32>, String>;
    fn embedding(&mut self, first: usize, n: usize) -> Result<Vec<f32>, String>;
    fn classifier(&mut self, first: usize, n: usize) -> Result<Vec<f32>, String>;
}

pub trait Sink {
    fn put(&mut self, at: usize, bytes: &[u8]) -> Result<(), String>;
}

impl Sink for Vec<u8> {
    fn put(&mut self, at: usize, bytes: &[u8]) -> Result<(), String> {
        let end = at + bytes.len();
        if end > self.len() {
            return Err(std::format!("{end} bytes into a model of {}", self.len()));
        }
        self[at..end].copy_from_slice(bytes);
        Ok(())
    }
}

pub struct FromCheckpoint<'a>(pub &'a Checkpoint);

impl Source for FromCheckpoint<'_> {
    fn layer(&mut self, l: usize) -> Result<LayerWeights, String> {
        let ck = self.0;
        let s = ck.shape;
        let (d, h, kv, q, hs) = (s.dim, s.hidden, s.kv_dim(), s.q_dim(), s.head_size());
        let part = |v: &[f32], n: usize| v.get(l * n..(l + 1) * n).unwrap_or(&[]).to_vec();
        Ok(LayerWeights {
            rms_att: part(&ck.rms_att, d),
            wq: part(&ck.wq, d * q),
            wk: part(&ck.wk, d * kv),
            wv: part(&ck.wv, d * kv),
            wo: part(&ck.wo, d * q),
            rms_ffn: part(&ck.rms_ffn, d),
            w1: part(&ck.w1, d * h),
            w2: part(&ck.w2, h * d),
            w3: part(&ck.w3, d * h),
            q_norm: part(&ck.q_norm, hs),
            k_norm: part(&ck.k_norm, hs),
        })
    }

    fn rms_final(&mut self) -> Result<Vec<f32>, String> {
        Ok(self.0.rms_final.clone())
    }

    fn embedding(&mut self, first: usize, n: usize) -> Result<Vec<f32>, String> {
        let d = self.0.shape.dim;
        Ok(self.0.token_embedding[first * d..(first + n) * d].to_vec())
    }

    fn classifier(&mut self, first: usize, n: usize) -> Result<Vec<f32>, String> {
        let d = self.0.shape.dim;
        Ok(self.0.wcls[first * d..(first + n) * d].to_vec())
    }
}

pub fn q16(v: f32) -> i32 {
    (v as f64 * 65536.0).round() as i32
}

pub fn put_mat(blob: &mut [u8], base: usize, m: Mat, w: &[f32]) {
    let (k, n) = (m.k, m.n);
    assert_eq!(w.len(), k * n);
    for j in 0..n {
        let row = &w[j * k..(j + 1) * k];
        let amax = row.iter().fold(0.0f32, |a, &v| a.max(v.abs()));
        let mut sum: i32 = 0;
        for (t, &v) in row.iter().enumerate() {
            let q = if amax == 0.0 {
                0
            } else {
                (v / amax * 127.0).round().clamp(-127.0, 127.0) as i8
            };
            blob[base + m.w + t * n + j] = q as u8;
            sum += q as i32;
        }
        let mult = (amax as f64 / Q8_SQ as f64 * 4294967296.0).round();
        assert!(mult < i32::MAX as f64, "column scale too large");
        wr_i32(&mut blob[base + m.m..], j, mult as i32);
        wr_i32(&mut blob[base + m.s..], j, sum);
    }
}

pub fn model_len(cfg: &Config, pieces: &[Vec<u8>]) -> usize {
    Layout::new(cfg).vocab_bytes + pieces.iter().map(|p| p.len()).sum::<usize>()
}

pub fn write_model(
    cfg: &Config,
    hidden: usize,
    rope_theta: f64,
    src: &mut dyn Source,
    pieces: &[Vec<u8>],
    sink: &mut dyn Sink,
) -> Result<(), String> {
    let lay = Layout::new(cfg);
    let mut header = std::vec![0u8; MODEL_HEADER];
    cfg.write(&mut header);
    sink.put(0, &header)?;
    let (d, h, hp, hs) = (cfg.dim, hidden, cfg.hidden, cfg.head_size());
    let pad_rows = |w: &[f32]| {
        let mut v = w.to_vec();
        v.resize(hp * d, 0.0);
        v
    };
    let pad_cols = |w: &[f32]| {
        let mut v = std::vec![0.0f32; d * hp];
        for r in 0..d {
            v[r * hp..r * hp + h].copy_from_slice(&w[r * h..(r + 1) * h]);
        }
        v
    };
    let ll = lay.layer;
    for l in 0..cfg.n_layers {
        let w = src.layer(l)?;
        let mut buf = std::vec![0u8; lay.layer_stride];
        for i in 0..d {
            wr_i32(&mut buf[ll.rms_att..], i, q16(w.rms_att[i]));
            wr_i32(&mut buf[ll.rms_ffn..], i, q16(w.rms_ffn[i]));
        }
        put_mat(&mut buf, 0, ll.wq, &w.wq);
        put_mat(&mut buf, 0, ll.wk, &w.wk);
        put_mat(&mut buf, 0, ll.wv, &w.wv);
        put_mat(&mut buf, 0, ll.wo, &w.wo);
        if cfg.qk_norm() {
            for i in 0..hs {
                wr_i32(&mut buf[ll.q_norm..], i, q16(w.q_norm[i]));
                wr_i32(&mut buf[ll.k_norm..], i, q16(w.k_norm[i]));
            }
        }
        put_mat(&mut buf, 0, ll.w1, &pad_rows(&w.w1));
        put_mat(&mut buf, 0, ll.w3, &pad_rows(&w.w3));
        put_mat(&mut buf, 0, ll.w2, &pad_cols(&w.w2));
        sink.put(lay.layer_base(l), &buf)?;
    }
    let rms_final = src.rms_final()?;
    let mut buf = std::vec![0u8; d * 4];
    for (i, &g) in rms_final.iter().enumerate().take(d) {
        wr_i32(&mut buf, i, q16(g));
    }
    sink.put(lay.rms_final, &buf)?;
    for b in 0..lay.n_emb {
        let m = lay.emb_block(b);
        put_block(sink, m, &src.embedding(b * lay.emb_cols, m.n)?)?;
    }
    if cfg.own_classifier() {
        for b in 0..lay.n_emb {
            let m = lay.cls_block(b);
            put_block(sink, m, &src.classifier(b * lay.emb_cols, m.n)?)?;
        }
    }
    let mut rope = std::vec![0u8; cfg.seq_len * (hs / 2) * 8];
    for pos in 0..cfg.seq_len {
        for f in 0..hs / 2 {
            let freq = 1.0f64 / rope_theta.powf((2 * f) as f64 / hs as f64);
            let val = pos as f64 * freq;
            let i = (pos * (hs / 2) + f) * 2;
            wr_i32(&mut rope, i, (val.cos() * 1073741824.0).round() as i32);
            wr_i32(&mut rope, i + 1, (val.sin() * 1073741824.0).round() as i32);
        }
    }
    sink.put(lay.rope, &rope)?;
    let mut offsets = std::vec![0u8; (cfg.vocab + 1) * 4];
    let mut text = Vec::with_capacity(pieces.iter().map(|p| p.len()).sum());
    for (t, p) in pieces.iter().enumerate() {
        wr_u32(&mut offsets, t * 4, text.len() as u32);
        text.extend_from_slice(p);
    }
    wr_u32(&mut offsets, cfg.vocab * 4, text.len() as u32);
    sink.put(lay.vocab_off, &offsets)?;
    sink.put(lay.vocab_bytes, &text)
}

fn put_block(sink: &mut dyn Sink, m: Mat, w: &[f32]) -> Result<(), String> {
    let at = Mat {
        w: 0,
        m: m.m - m.w,
        s: m.s - m.w,
        ..m
    };
    let mut buf = std::vec![0u8; at.s + m.n * 4];
    put_mat(&mut buf, 0, at, w);
    sink.put(m.w, &buf)
}
