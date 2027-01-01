use super::{
    llama2c::{Checkpoint, Shape},
    tokenizer::TextTokenizer,
    write::{model_len, write_model, FromCheckpoint},
};
use crate::{
    fixed::Q8_SQ,
    layout::{regions, Config, Model, Rules, MAX_PARTS, MODEL_HEADER, OWN_CLASSIFIER, QK_NORM},
};
use std::vec::Vec;

/// The feed-forward width rounded up to a multiple of 8, so the packed kernel never falls
/// back to its one-column-at-a-time tail. The extra units have zero weights in and out
/// (silu(0)·0 = 0), so the model computes exactly the same function.
pub fn padded_hidden(hidden: usize) -> usize {
    (hidden + 7) / 8 * 8
}

/// Columns per classifier block: one block (0) unless the classifier is over 10 MB, when blocks
/// of at most 8 MiB let it span several accounts (a Solana account holds 10 MiB). A vocabulary
/// over 65,535 (Qwen's) has blocks as big as an account takes, with their scales and a part's
/// 48-byte header: Qwen3-1.7B's 311 MB classifier is then 30 accounts rather than 38, and
/// Qwen3-4B's 390 MB 38 rather than 47.
pub fn emb_block_cols(dim: usize, vocab: usize) -> u32 {
    if dim * vocab <= 10_000_000 {
        0
    } else if vocab > 65535 {
        // Weights, multipliers and sums: dim + 8 bytes a column.
        (((MAX_ACCOUNT - 48) / (dim + 8)) / 8 * 8) as u32
    } else {
        ((8 * 1024 * 1024 / dim) / 8 * 8) as u32
    }
}

/// The most multiply-adds one unit of a classifier does: one unit's work fits a transaction on
/// a chain with big models (3,000,000 compute units, at 64 multiply-adds a unit), with room
/// for the rest of the Step. A bigger classifier runs over several units.
pub const CLASSIFIER_UNIT_MACS: usize = 110_000_000;

/// Classifier blocks per unit of work ([`Config::emb_blocks_per_unit`]): 0 (the whole classifier
/// in one unit) unless it's over [`CLASSIFIER_UNIT_MACS`] multiply-adds.
pub fn emb_blocks_per_unit(dim: usize, vocab: usize, block_cols: u32) -> u32 {
    let cols = if block_cols == 0 {
        vocab
    } else {
        block_cols as usize
    };
    let blocks = vocab.div_ceil(cols);
    let per = (CLASSIFIER_UNIT_MACS / (dim * cols)).max(1);
    if dim * vocab <= CLASSIFIER_UNIT_MACS || per >= blocks {
        0
    } else {
        per as u32
    }
}

pub struct Described {
    pub shape: Shape,
    pub bos: u32,
    pub eos: u32,
    pub qk_norm: bool,
    pub own_classifier: bool,
    pub eps: f64,
}

pub fn config_of(ck: &Checkpoint) -> Config {
    config_for(&Described {
        shape: ck.shape,
        bos: ck.bos,
        eos: ck.eos,
        qk_norm: !ck.q_norm.is_empty(),
        own_classifier: ck.wcls != ck.token_embedding,
        eps: ck.eps,
    })
}

pub fn config_for(m: &Described) -> Config {
    let s = m.shape;
    let hs = s.head_size() as f64;
    let emb_block_cols = emb_block_cols(s.dim, s.vocab);
    Config {
        dim: s.dim,
        hidden: padded_hidden(s.hidden),
        n_layers: s.n_layers,
        n_heads: s.n_heads,
        n_kv_heads: s.n_kv_heads,
        vocab: s.vocab,
        seq_len: s.seq_len,
        attn_mult: (4294967296.0 / (Q8_SQ as f64 * hs.sqrt())).round() as i32,
        bos: m.bos,
        eos: if m.eos == m.bos { 0 } else { m.eos },
        emb_block_cols,
        head_dim: if s.head_size() * s.n_heads == s.dim {
            0
        } else {
            s.head_size() as u32
        },
        features: if m.qk_norm { QK_NORM } else { 0 }
            | if m.own_classifier { OWN_CLASSIFIER } else { 0 },
        eps_q32: if (m.eps - 1e-5).abs() < 1e-12 {
            0
        } else {
            (m.eps * 4294967296.0).round() as u32
        },
        emb_blocks_per_unit: emb_blocks_per_unit(s.dim, s.vocab, emb_block_cols),
    }
}

pub fn pieces_of(cfg: &Config, tok: &dyn TextTokenizer) -> Vec<Vec<u8>> {
    (0..cfg.vocab as u32)
        .map(|t| tok.decoded_piece(t))
        .collect()
}

pub fn convert(ck: &Checkpoint, tok: &dyn TextTokenizer) -> Vec<u8> {
    convert_with(ck, tok, None)
}

pub fn convert_with(
    ck: &Checkpoint,
    tok: &dyn TextTokenizer,
    emb_block_cols: Option<u32>,
) -> Vec<u8> {
    let mut cfg = config_of(ck);
    if let Some(cols) = emb_block_cols {
        cfg.emb_block_cols = cols;
    }
    cfg.validate_for(Rules::Machine)
        .expect("checkpoint shape fits the model file");
    let pieces = pieces_of(&cfg, tok);
    let mut blob = std::vec![0u8; model_len(&cfg, &pieces)];
    write_model(
        &cfg,
        ck.shape.hidden,
        ck.rope_theta,
        &mut FromCheckpoint(ck),
        &pieces,
        &mut blob,
    )
    .expect("the checkpoint holds every weight its shape names");
    blob
}

/// How to store `blob` in parts of at most `first` bytes (the first part) and `rest` bytes
/// (each later one), cutting only where a region starts, so no matrix, vector or table is
/// split. Returns each part's length; one part if the blob fits in `first`.
pub fn part_lens(
    blob: &[u8],
    first: usize,
    rest: usize,
) -> Result<Vec<usize>, std::string::String> {
    let m = Model::parse(blob).map_err(|e| std::format!("bad blob: {e:?}"))?;
    let total = blob.len();
    let mut cuts: Vec<usize> = regions(&m.cfg, &m.lay, total).map(|(at, _)| at).collect();
    cuts.push(total);
    cuts.sort_unstable();
    cuts.dedup();
    let (mut lens, mut start) = (Vec::new(), 0usize);
    while start < total {
        let cap = if lens.is_empty() { first } else { rest };
        let end = cuts
            .iter()
            .copied()
            .filter(|&c| c > start && c - start <= cap)
            .max()
            .ok_or_else(|| {
                std::format!("the region at byte {start} doesn't fit in a part of {cap} bytes")
            })?;
        lens.push(end - start);
        start = end;
    }
    if lens.len() > MAX_PARTS {
        return Err(std::format!("{} parts; at most {MAX_PARTS}", lens.len()));
    }
    Ok(lens)
}

/// The largest account on Solana, and for every account a program is handed on the rollup.
pub const MAX_ACCOUNT: usize = 10 * 1024 * 1024;
/// The largest account that holds one unit of a big model (`genesis_part_lens_big`).
pub const MAX_BIG_ACCOUNT: usize = 128 * 1024 * 1024;

/// How a model is stored when it's placed at genesis: in the model account if it fits (a
/// 96-byte header, at most 10 MiB in all), otherwise cut between whole units
/// ([`part_lens_by_region`]) into parts of at most 10 MiB with their 48-byte headers.
pub fn genesis_part_lens(blob: &[u8]) -> Result<Vec<usize>, std::string::String> {
    if 96 + blob.len() <= MAX_ACCOUNT {
        return Ok(std::vec![blob.len()]);
    }
    part_lens_by_region(blob, MAX_ACCOUNT - 48)
}

/// [`genesis_part_lens`] on a chain with room for big models: a unit that's too big for a
/// 10 MiB account (a layer of a model of a billion parameters or more) gets an account of its
/// own, of at most [`MAX_BIG_ACCOUNT`]. Everything else is cut exactly as before, so a model
/// whose units all fit is stored the same way on either kind of chain.
pub fn genesis_part_lens_big(blob: &[u8]) -> Result<Vec<usize>, std::string::String> {
    if 96 + blob.len() <= MAX_ACCOUNT {
        return Ok(std::vec![blob.len()]);
    }
    part_lens_by_unit(blob, MAX_ACCOUNT - 48, MAX_BIG_ACCOUNT - 48)
}

/// Whether the parts `lens` of `blob` need a chain with room for big models: one of them is
/// more than a 10 MiB account holds.
pub fn needs_big_accounts(lens: &[usize]) -> bool {
    lens.len() > 1 && lens.iter().skip(1).any(|&l| l > MAX_ACCOUNT - 48)
}

/// Parts for a big model whose Steps bring only what they need (a transaction holds at most
/// 64 MiB of accounts). The blob is cut only between units: the header, each layer, the final
/// norm, each classifier block (its weights and both scale tables: embedding a token needs
/// them together), the RoPE table and the vocabulary. The header goes alone in the model
/// account; each big unit (a quarter of `cap` or more) gets its own part; a small unit just before a big one
/// joins it (the final norm with the first classifier block), and the small units after the
/// big ones (the RoPE table and the vocabulary, which every layer reads) go together. At most
/// `cap` bytes each. Returns each part's length.
pub fn part_lens_by_region(blob: &[u8], cap: usize) -> Result<Vec<usize>, std::string::String> {
    part_lens_by_unit(blob, cap, cap)
}

pub fn part_lens_by_unit(
    blob: &[u8],
    cap: usize,
    big_cap: usize,
) -> Result<Vec<usize>, std::string::String> {
    let m = Model::parse(blob).map_err(|e| std::format!("bad blob: {e:?}"))?;
    let (c, lay, total) = (m.cfg, m.lay, blob.len());
    let mut units: Vec<(usize, usize)> = std::vec![(0, MODEL_HEADER)];
    units.extend((0..c.n_layers).map(|l| (lay.layer_base(l), lay.layer_stride)));
    units.push((lay.rms_final, c.dim * 4));
    units.extend(lay.all_blocks().map(|e| (e.w, e.s + e.n * 4 - e.w)));
    units.push((lay.rope, c.seq_len * (c.head_size() / 2) * 8));
    units.push((lay.vocab_off, (c.vocab + 1) * 4));
    units.push((lay.vocab_bytes, total.saturating_sub(lay.vocab_bytes)));
    units.sort_unstable();
    let spans: Vec<(usize, usize, bool)> = units
        .iter()
        .enumerate()
        .map(|(i, &(at, len))| (at, units.get(i + 1).map_or(total, |n| n.0), len * 4 >= cap))
        .collect();
    if units.windows(2).any(|w| w[0].0 + w[0].1 > w[1].0) {
        return Err("units overlap".into());
    }
    let mut lens = std::vec![spans[0].1];
    let (mut cur_start, mut cur_big) = (spans[1].0, spans[1].2);
    let fits = |at: usize, cur_start: usize, end: usize| {
        end - cur_start
            <= if at == cur_start {
                big_cap.max(cap)
            } else {
                cap
            }
    };
    if !fits(spans[1].0, cur_start, spans[1].1) {
        return Err(std::format!(
            "the unit at byte {} doesn't fit in a part of {} bytes",
            spans[1].0,
            big_cap.max(cap)
        ));
    }
    for &(at, end, big) in &spans[2..] {
        if !cur_big && end - cur_start <= cap {
            cur_big = big;
        } else {
            lens.push(at - cur_start);
            (cur_start, cur_big) = (at, big);
        }
        if !fits(at, cur_start, end) {
            return Err(std::format!(
                "the unit at byte {at} doesn't fit in a part of {} bytes",
                if at == cur_start {
                    big_cap.max(cap)
                } else {
                    cap
                }
            ));
        }
    }
    lens.push(total - cur_start);
    if lens.len() > MAX_PARTS {
        return Err(std::format!("{} parts; at most {MAX_PARTS}", lens.len()));
    }
    Ok(lens)
}
