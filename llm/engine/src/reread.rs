//! Checking answers by reading them: is this what the model writes?
//!
//! Writing goes a word at a time, because each word depends on the one before. A finished text
//! holds every word already, so all of it goes through the model in one pass, as a question
//! does. At each place where a word was picked the classifier runs on what the layers left there,
//! with the sampling generator where the writer's stood, and the pick has to be the word in the
//! text. If every pick is, the model writes that answer: the first word follows from the question,
//! the second from the question and the first word, and so on.
//!
//! [`Engine::reread`] does it with a model that is loaded, on the processor or on cards.
//! [`reread_by_layer`] needs no loaded model: the whole text goes through layer 0, then through
//! layer 1, so it holds one layer at a time, and the cache of one layer.
//!
//! Each pick is reported as the writer reports it ([`Pick`]), with the same residual, so a caller
//! can work out the answer's fingerprint and compare that too.

use crate::{
    engine::{
        choose, classifier, embed, has_layers, logits, recent_tokens, top, LayerW, Row, Work,
    },
    Engine, EngineError, Options, Pick,
};
use neuron_llm_core::{
    forward::MAX_REPEAT_WINDOW,
    layout::{xorshift_star, Config, Model, SessionLayout, DONE_EOS, DONE_FULL, DONE_LIMIT},
};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};

/// Picks the classifier makes together. Each takes a row of logits, 0.6 MB for Qwen's vocabulary.
const PICKS: usize = 64;

/// A finished text: a conversation up to the end of an answer, or of several.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Text {
    /// Every word, the question's and the answers'.
    pub tokens: Vec<u32>,
    /// The most words the conversation could hold. An answer that reached it ended full.
    pub max_seq: usize,
    /// The sampling: temperature and min-p, as in `layout::Sampling`.
    pub temp_q16: u32,
    pub min_p_q16: u32,
    /// The repetition penalty, as in `layout::SessionShape`.
    pub repeat_q16: u32,
    pub repeat_window: usize,
    /// The answers to check, in order.
    pub claims: Vec<Claim>,
}

/// An answer in a [`Text`] that is said to be the model's.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Claim {
    /// Its first word's place in the text, and how many it has. The word that ended the turn is
    /// not in the text, so an answer can have none.
    pub from: usize,
    pub len: usize,
    /// The most words it was allowed (0: no limit).
    pub max_new: usize,
    /// Why it stopped: `DONE_EOS`, `DONE_FULL` or `DONE_LIMIT`.
    pub ended: u32,
    /// The sampling generator's state before it and after it.
    pub rng: u64,
    pub rng_after: u64,
}

/// What comes next in an answer: a word, or its end and why (`DONE_*`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Next {
    Word(u32),
    End(u32),
}

/// How an answer differs from what the model writes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Wrong {
    /// The first place where they part, counted in words from the start of the answer.
    At {
        word: usize,
        claimed: Next,
        model: Next,
    },
    /// The same words, and the generator left in another state.
    Rng { claimed: u64, model: u64 },
}

/// What a check found.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Reread {
    /// Positions read.
    pub positions: usize,
    /// Places where the classifier ran.
    pub picks: usize,
    /// For each text, each of its claims: `None` when the model writes that answer.
    pub claims: Vec<Vec<Option<Wrong>>>,
}

impl Reread {
    /// Whether the model writes every answer.
    pub fn all_right(&self) -> bool {
        self.claims.iter().flatten().all(Option::is_none)
    }
}

/// One place where the writer ran the classifier: before word `word` of claim `claim`.
struct Place {
    text: usize,
    claim: usize,
    word: usize,
    pos: usize,
    /// The generator before this pick.
    rng: u64,
}

/// The work in a set of texts: which positions to read, and where words were picked.
struct Plan {
    rows: Vec<Row>,
    places: Vec<Place>,
    /// Positions read of each text.
    read: Vec<usize>,
}

impl Plan {
    fn new(cfg: &Config, texts: &[Text]) -> Result<Plan, EngineError> {
        let mut plan = Plan {
            rows: vec![],
            places: vec![],
            read: vec![],
        };
        for (i, t) in texts.iter().enumerate() {
            let n = t.tokens.len();
            let fits = n <= t.max_seq
                && t.max_seq <= cfg.seq_len
                && t.repeat_window <= MAX_REPEAT_WINDOW
                && t.min_p_q16 <= 1 << 16;
            if !fits || t.tokens.iter().any(|&w| w as usize >= cfg.vocab) {
                return Err(EngineError::BadSession(i));
            }
            let mut read = 0;
            // The word after the last answer: the next may start there or later.
            let mut free = 1;
            for (j, c) in t.claims.iter().enumerate() {
                if c.from < free || c.from > n || c.len > n - c.from {
                    return Err(EngineError::BadSession(i));
                }
                free = c.from + c.len;
                // The writer ran the classifier for each word, and once more for the pick that
                // ended the turn, unless the limit came first.
                let picks = if c.max_new == 0 {
                    c.len + 1
                } else {
                    (c.len + 1).min(c.max_new)
                };
                let mut rng = c.rng;
                for word in 0..picks {
                    plan.places.push(Place {
                        text: i,
                        claim: j,
                        word,
                        pos: c.from - 1 + word,
                        rng,
                    });
                    if t.temp_q16 != 0 {
                        xorshift_star(&mut rng);
                    }
                }
                read = c.from - 1 + picks;
            }
            plan.rows.extend((0..read).map(|pos| Row { s: i, pos }));
            plan.read.push(read);
        }
        Ok(plan)
    }

    /// The rows where words were picked, in the order of `places`: indices into `rows`, which
    /// never go down.
    fn picked_rows(&self) -> Vec<usize> {
        let mut first = Vec::with_capacity(self.read.len());
        let mut at = 0;
        for n in &self.read {
            first.push(at);
            at += n;
        }
        self.places.iter().map(|p| first[p.text] + p.pos).collect()
    }
}

/// The embeddings of `rows`.
fn embedded(model: &Model, texts: &[Text], rows: &[Row]) -> Vec<i32> {
    let dim = model.cfg.dim;
    let mut x = vec![0i32; rows.len() * dim];
    x.par_chunks_mut(dim)
        .zip(rows)
        .for_each(|(x, r)| embed(model, texts[r.s].tokens[r.pos], x));
    x
}

/// The texts through every layer on the processor, a layer at a time, each with the weights
/// `with_layer(l, run)` gives to `run`. Returns the residuals at `plan`'s places.
fn by_layer<'a>(
    model: &'a Model<'a>,
    texts: &[Text],
    plan: &Plan,
    max_rows: usize,
    mut with_layer: impl FnMut(usize, &mut dyn FnMut(&LayerW)),
) -> Result<Vec<i32>, EngineError> {
    let c = model.cfg;
    let mut x = embedded(model, texts, &plan.rows);
    // One layer's cache for each text, written over by every layer.
    let ms: Vec<usize> = plan.read.iter().map(|&n| n.max(1)).collect();
    let mut caches = Vec::with_capacity(texts.len());
    for (i, &ms) in ms.iter().enumerate() {
        caches.push(vec![
            0u8;
            SessionLayout::new(&c, ms)
                .map_err(|_| EngineError::BadSession(i))?
                .kv_stride
        ]);
    }
    let mut caches: Vec<&mut [u8]> = caches.iter_mut().map(|b| b.as_mut_slice()).collect();
    let mut work = Work::new(model, max_rows.min(plan.rows.len()));
    for l in 0..c.n_layers {
        with_layer(l, &mut |lw| {
            for (x, rows) in x
                .chunks_mut(max_rows * c.dim)
                .zip(plan.rows.chunks(max_rows))
            {
                work.layer(lw, x, rows, &mut caches, &ms);
            }
        });
    }
    Ok(plan
        .picked_rows()
        .into_iter()
        .flat_map(|r| x[r * c.dim..(r + 1) * c.dim].iter().copied())
        .collect())
}

/// Runs the classifier on the residuals `x` at `plan`'s places, with `logits(x, n)`, and compares
/// every pick with the texts.
fn compare(
    model: &Model,
    texts: &[Text],
    plan: &Plan,
    x: &[i32],
    mut logits: impl FnMut(&[i32], usize) -> Vec<i32>,
    on_pick: &mut impl FnMut(usize, Pick),
) -> Reread {
    let c = model.cfg;
    let mut claims: Vec<Vec<Option<Wrong>>> =
        texts.iter().map(|t| vec![None; t.claims.len()]).collect();
    for (places, x) in plan.places.chunks(PICKS).zip(x.chunks(PICKS * c.dim)) {
        let mut rows = logits(x, places.len());
        // Every pick, with the generator as it left it.
        let picks: Vec<(u32, u64)> = rows
            .par_chunks_mut(c.vocab)
            .zip(places)
            .map(|(row, p)| {
                let t = &texts[p.text];
                let mut recent = [0u32; MAX_REPEAT_WINDOW];
                let n = recent_tokens(
                    model,
                    (t.repeat_q16, t.repeat_window),
                    p.pos,
                    |i| t.tokens[i],
                    &mut recent,
                );
                let (best, best_v) = top(row);
                let mut rng = p.rng;
                (
                    choose(
                        row,
                        best,
                        best_v,
                        &recent[..n],
                        t.repeat_q16,
                        t.temp_q16,
                        t.min_p_q16,
                        &mut rng,
                    ),
                    rng,
                )
            })
            .collect();
        for ((p, (token, rng)), residual) in places.iter().zip(picks).zip(x.chunks(c.dim)) {
            let wrong = &mut claims[p.text][p.claim];
            if wrong.is_some() {
                continue;
            }
            let (t, claim) = (&texts[p.text], &texts[p.text].claims[p.claim]);
            let claimed = |word: usize| {
                if word < claim.len {
                    Next::Word(t.tokens[claim.from + word])
                } else {
                    Next::End(claim.ended)
                }
            };
            let differs = |word: usize, model: Next| {
                (claimed(word) != model).then(|| Wrong::At {
                    word,
                    claimed: claimed(word),
                    model,
                })
            };
            // What the writer does with this pick (`Engine::classify`).
            let model = if c.ends(token) {
                Next::End(DONE_EOS)
            } else if p.pos + 1 >= t.max_seq {
                Next::End(DONE_FULL)
            } else {
                Next::Word(token)
            };
            let written = matches!(model, Next::Word(_));
            on_pick(
                p.claim,
                Pick {
                    session: p.text,
                    pos: p.pos,
                    token,
                    written,
                    residual,
                },
            );
            *wrong = differs(p.word, model);
            let limit = written && p.word + 1 == claim.max_new;
            if wrong.is_none() && limit {
                *wrong = differs(p.word + 1, Next::End(DONE_LIMIT));
            }
            if wrong.is_none() && (limit || !written) && rng != claim.rng_after {
                *wrong = Some(Wrong::Rng {
                    claimed: claim.rng_after,
                    model: rng,
                });
            }
        }
    }
    Reread {
        positions: plan.rows.len(),
        picks: plan.places.len(),
        claims,
    }
}

impl Engine<'_> {
    /// Reads `texts` in one pass, all together, and says which of their answers the model writes.
    /// `on_pick(claim, pick)` hears the model's picks as [`Engine::run_picks`] reports them, with
    /// the text's index as the session: for each text in order, each claim's in order, up to the
    /// first that differs.
    ///
    /// A text has to fit the engine as a session does, and on a card all their caches together
    /// must fit it.
    pub fn reread(
        &self,
        texts: &[Text],
        mut on_pick: impl FnMut(usize, Pick) + Send,
    ) -> Result<Reread, EngineError> {
        let model = self.model();
        let plan = Plan::new(&model.cfg, texts)?;
        self.in_pool(|| {
            let max_rows = self.opts.max_rows.max(1);
            #[cfg(feature = "gpu")]
            if !self.gpu.is_empty() {
                return self.reread_on_gpu(texts, &plan, max_rows, &mut on_pick);
            }
            let x = by_layer(model, texts, &plan, max_rows, |l, run| run(&self.layers[l]))?;
            Ok(compare(
                model,
                texts,
                &plan,
                &x,
                |x, n| self.logits(x, n),
                &mut on_pick,
            ))
        })
    }

    /// On cards the layers are all there, and a round goes through them in one trip.
    #[cfg(feature = "gpu")]
    fn reread_on_gpu(
        &self,
        texts: &[Text],
        plan: &Plan,
        max_rows: usize,
        on_pick: &mut impl FnMut(usize, Pick),
    ) -> Result<Reread, EngineError> {
        let model = self.model();
        let dim = model.cfg.dim;
        let mut lays = Vec::with_capacity(texts.len());
        for (i, &n) in plan.read.iter().enumerate() {
            lays.push(
                SessionLayout::new(&model.cfg, n.max(1)).map_err(|_| EngineError::BadSession(i))?,
            );
        }
        for g in &self.gpu {
            g.begin_empty(&lays, PICKS).map_err(EngineError::Gpu)?;
        }
        let mut left = plan.picked_rows().into_iter().peekable();
        let mut kept = Vec::new();
        for (i, rows) in plan.rows.chunks(max_rows).enumerate() {
            let x = self.on_gpu(embedded(model, texts, rows), rows);
            while let Some(r) = left.next_if(|&r| r < (i + 1) * max_rows) {
                let r = r - i * max_rows;
                kept.extend_from_slice(&x[r * dim..(r + 1) * dim]);
            }
        }
        let found = compare(model, texts, plan, &kept, |x, n| self.logits(x, n), on_pick);
        for g in &self.gpu {
            g.forget();
        }
        Ok(found)
    }
}

/// [`Engine::reread`] on the processor without an engine: one layer's weights are turned, used for
/// every position and dropped before the next, so it takes the memory of a layer or of the
/// classifier, whichever is bigger, and not the model's. `model`'s bytes can be a file mapped
/// into memory, which the system reads as they are used.
pub fn reread_by_layer(
    model: &Model,
    texts: &[Text],
    opts: Options,
    mut on_pick: impl FnMut(usize, Pick) + Send,
) -> Result<Reread, EngineError> {
    if !has_layers(model) {
        return Err(EngineError::MissingWeights);
    }
    let plan = Plan::new(&model.cfg, texts)?;
    rayon::scope(|_| {
        let x = by_layer(model, texts, &plan, opts.max_rows.max(1), |l, run| {
            run(&LayerW::new(model, l))
        })?;
        let w = classifier(model);
        Ok(compare(
            model,
            texts,
            &plan,
            &x,
            |x, n| logits(model, &w, x, n),
            &mut on_pick,
        ))
    })
}
