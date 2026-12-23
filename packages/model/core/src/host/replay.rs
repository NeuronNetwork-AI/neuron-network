//! A story's session run again from the model's bytes: what `neuron-llm replay` prints and
//! packages/model/scripts/replay.cjs compares with what a chain recorded.

use crate::{
    forward::{step, Scratch, Step},
    layout::{Config, Model, Sampling, Session, SessionLayout},
    matmul::Packed,
};
use std::{format, string::String, vec, vec::Vec};

/// What running a session gave.
pub struct Replay {
    pub trace: String,
    pub tokens: Vec<u32>,
    pub pieces: Vec<Vec<u8>>,
    /// The prompt's text, as llama2.c decodes it.
    pub prompt: Vec<u8>,
    pub done: u32,
    pub pos: usize,
    pub n_tokens: usize,
    pub cfg: Config,
    pub layout: SessionLayout,
    pub session: Vec<u8>,
}

/// A session with its cache in the order the program used when it wrote its first story on
/// Solana (2026-11-21, before commit ade1d90): each kind of entry for all the layers together
/// (every layer's keys, then every layer's values, then the three tables of numbers for each
/// position), where a session now keeps each layer's five regions together so that a long
/// one can be split between accounts. The header, the residual and the tokens are where they
/// are today, and no byte is changed: a session's account from that time is these bytes.
pub fn cache_by_kind(session: &[u8], cfg: &Config, lay: &SessionLayout) -> Vec<u8> {
    let slots = cfg.n_kv_heads * lay.max_seq;
    let sizes = [
        slots * cfg.head_size(),
        slots * cfg.head_size(),
        slots * 4,
        slots * 4,
        slots * 4,
    ];
    let mut out = session[..lay.kv].to_vec();
    let mut within = 0;
    for size in sizes {
        for l in 0..cfg.n_layers {
            let at = lay.kv_block(l) + within;
            out.extend_from_slice(&session[at..at + size]);
        }
        within += size;
    }
    out
}

/// Starts a session the way StartSession does and runs the program's unit loop on it, with the
/// kernel the Solana build uses: to the end, or for `units` units.
pub fn replay(
    blob: &[u8],
    tag: &[u8; 32],
    max_seq: usize,
    prompt: &[u32],
    sampling: Sampling,
    units: Option<usize>,
) -> Result<Replay, String> {
    let model = Model::parse(blob).map_err(|e| format!("the model's bytes don't parse: {e:?}"))?;
    let layout = SessionLayout::new(&model.cfg, max_seq)
        .map_err(|e| format!("a session of {max_seq} positions doesn't fit this model: {e:?}"))?;
    let mut session = vec![0u8; layout.len];
    let mut ss = Session::init(model.cfg, &mut session, max_seq, prompt, sampling, tag)
        .map_err(|e| format!("the prompt doesn't start a session: {e:?}"))?;
    let (ni, nb) = Scratch::sizes(&model.cfg, max_seq);
    let (mut i32s, mut i8s) = (vec![0i32; ni], vec![0i8; nb]);
    let mut s = Scratch::new(&model.cfg, max_seq, &mut i32s, &mut i8s);
    let prompt_text = super::decode(
        &model,
        prompt[0] as u32,
        &prompt[1..].iter().map(|&t| t as u32).collect::<Vec<_>>(),
    );
    let (mut trace, mut tokens, mut pieces) = (String::new(), Vec::new(), Vec::new());
    while units != Some(trace.len()) {
        match step(&model, &mut ss, &mut s, &mut Packed) {
            Step::Done => break,
            Step::Layer => trace.push('L'),
            Step::Logits => trace.push('C'),
            Step::Prompt => trace.push('P'),
            Step::Token(t) => {
                // What Step logs: the token's bytes, without their leading space right after BOS.
                let prev = ss.token(ss.pos() - 1);
                let piece = model.piece(t);
                let piece = if prev == model.cfg.bos && piece.first() == Some(&b' ') {
                    &piece[1..]
                } else {
                    piece
                };
                trace.push('T');
                tokens.push(t);
                pieces.push(piece.to_vec());
            }
        }
    }
    let (done, pos, n_tokens) = (ss.done(), ss.pos(), ss.n_tokens());
    Ok(Replay {
        trace,
        tokens,
        pieces,
        prompt: prompt_text,
        done,
        pos,
        n_tokens,
        cfg: model.cfg,
        layout,
        session,
    })
}
