//! The engine: whole replies for many sessions at once.
//!
//! A session is the same bytes the program keeps on chain (`neuron_llm_core::layout::Session`,
//! in one buffer): its tokens, its sampling generator, its place, and the key/value cache in
//! the same layout. The engine reads and writes them through the same functions, and leaves a
//! session byte for byte where the Step path (`forward::step`, one unit at a time, which is what
//! the program runs) would leave it, whatever else ran beside it.
//!
//! Each round, every session that isn't finished brings the positions it can run now: the
//! next stretch of its question (as many words as the round has room for), or the one word it
//! is writing. All of them go through each layer together. Every word's own steps (norms,
//! rounding to 8 bits, RoPE, attention, SiLU, sampling) are the core's code, run once for each
//! word. Only the int8 products are shared, and their sums don't depend on what else is in the
//! batch (see `kernel`). A word's attention reads only its own session's cache, at the positions
//! before it, and those are written before any attention runs in that layer.

use crate::kernel::{gemm, Host, Mat};
use neuron_llm_core::{
    fixed::{as_i8, as_i8_mut, quantize, rd_i32, rescale, rmsnorm_eps, rmsnorm_in_place, sat32, silu, wr_i32, LOG2E_Q16},
    forward::{attend_head, penalize, pick, Head, MAX_REPEAT_WINDOW},
    layout::{Config, Model, Session, SessionLayout, DONE_EOS, DONE_FULL, DONE_LIMIT},
};
use rayon::prelude::*;

/// What can stop a run before it starts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EngineError {
    /// A model layer isn't in memory (a model in parts with some of them missing).
    MissingWeights,
    /// Session `i`'s bytes aren't a session of this model in one buffer.
    BadSession(usize),
    /// Session `i` stopped part way through a position's layers: only the Step path can
    /// finish that position.
    MidPosition(usize),
    /// The GPU couldn't be set up, or can't hold this run.
    Gpu(String),
}

/// How the engine runs.
#[derive(Debug, Clone, Copy)]
pub struct Options {
    /// The most positions one round takes through the layers, over all sessions. A question
    /// longer than this is read over several rounds.
    pub max_rows: usize,
}

impl Default for Options {
    fn default() -> Self {
        Options { max_rows: 256 }
    }
}

/// What a run did.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Stats {
    /// Rounds: one pass of a batch through the layers.
    pub rounds: usize,
    /// Positions taken through the layers.
    pub positions: usize,
    /// Tokens written.
    pub written: usize,
}

impl std::ops::AddAssign for Stats {
    fn add_assign(&mut self, o: Stats) {
        self.rounds += o.rounds;
        self.positions += o.positions;
        self.written += o.written;
    }
}

/// One pick of the classifier: what [`Engine::run_picks`] reports for each.
#[derive(Debug, Clone, Copy)]
pub struct Pick<'r> {
    /// The session's index in the run.
    pub session: usize,
    /// The position the classifier ran on: the token picked follows it.
    pub pos: usize,
    /// The token picked.
    pub token: u32,
    /// Whether it was written: false for the end of a turn and for a full context, where the
    /// session stops without keeping it.
    pub written: bool,
    /// The residual the pick came from: the last layer's output at `pos`, before the final norm.
    pub residual: &'r [i32],
}

/// One layer's weights, ready for the engine.
struct LayerW<'a> {
    rms_att: &'a [u8],
    rms_ffn: &'a [u8],
    q_norm: &'a [u8],
    k_norm: &'a [u8],
    /// q, k and v, side by side.
    qkv: Mat,
    wo: Mat,
    /// w1 and w3, side by side.
    w13: Mat,
    w2: Mat,
}

/// A model loaded for the engine: the blob it was parsed from, and its matrices turned (see
/// `kernel`). Turning them takes a few seconds for a model of billions of parameters, and as
/// much memory again as its weights.
pub struct Engine<'a> {
    model: &'a Model<'a>,
    layers: Vec<LayerW<'a>>,
    classifier: Mat,
    rope: &'a [u8],
    rms_final: &'a [u8],
    opts: Options,
    /// The card the layers run on, when the engine was made with [`Engine::new_gpu`], or the
    /// cards, in the order of the layers they hold ([`Engine::new_split`]). Empty for an engine
    /// on the processor; otherwise the turned matrices above are.
    #[cfg(feature = "gpu")]
    gpu: Vec<crate::gpu::Gpu>,
    /// Their names.
    #[cfg(feature = "gpu")]
    cards: String,
    /// The threads a card's runs use: its own, so that a run waiting for its card never holds
    /// up another card's. `None` takes the threads every processor engine shares.
    #[cfg(feature = "gpu")]
    threads: Option<rayon::ThreadPool>,
}

/// Threads beside each card: one that follows the run, one to share the sampling with.
#[cfg(feature = "gpu")]
const CARD_THREADS: usize = 2;

/// A position going through the layers this round: session `s`, position `pos`.
#[derive(Clone, Copy, Debug)]
struct Row {
    s: usize,
    pos: usize,
}

impl<'a> Engine<'a> {
    pub fn new(model: &'a Model<'a>, opts: Options) -> Result<Engine<'a>, EngineError> {
        let c = model.cfg;
        let lay = &model.lay;
        let ll = lay.layer;
        if !(0..c.n_layers).all(|l| model.has(lay.layer_base(l), lay.layer_stride)) {
            return Err(EngineError::MissingWeights);
        }
        let hs = c.head_size();
        let layers = (0..c.n_layers)
            .into_par_iter()
            .map(|l| {
                let base = lay.layer_base(l);
                let mat = |m| model.mat(base, m);
                LayerW {
                    rms_att: model.bytes(base + ll.rms_att, c.dim * 4),
                    rms_ffn: model.bytes(base + ll.rms_ffn, c.dim * 4),
                    q_norm: if c.qk_norm() { model.bytes(base + ll.q_norm, hs * 4) } else { &[] },
                    k_norm: if c.qk_norm() { model.bytes(base + ll.k_norm, hs * 4) } else { &[] },
                    qkv: Mat::from_views(&[mat(ll.wq), mat(ll.wk), mat(ll.wv)]),
                    wo: Mat::from_views(&[mat(ll.wo)]),
                    w13: Mat::from_views(&[mat(ll.w1), mat(ll.w3)]),
                    w2: Mat::from_views(&[mat(ll.w2)]),
                }
            })
            .collect();
        let blocks: Vec<_> = (0..lay.n_emb).map(|b| model.mat(0, lay.emb_block(b))).collect();
        let classifier = Mat::from_views(&blocks);
        assert_eq!(classifier.n, c.vocab, "the classifier's blocks cover the vocabulary");
        Ok(Engine {
            model,
            layers,
            classifier,
            rope: model.bytes(lay.rope, c.seq_len * (hs / 2) * 8),
            rms_final: model.bytes(lay.rms_final, c.dim * 4),
            opts,
            #[cfg(feature = "gpu")]
            gpu: Vec::new(),
            #[cfg(feature = "gpu")]
            cards: String::new(),
            #[cfg(feature = "gpu")]
            threads: None,
        })
    }

    /// The engine with every layer on a GPU (see `gpu`): the same bytes, the work on the card
    /// the system prefers.
    #[cfg(feature = "gpu")]
    pub fn new_gpu(model: &'a Model<'a>, opts: Options) -> Result<Engine<'a>, EngineError> {
        Self::on_cards(model, opts, &[None])
    }

    /// [`Engine::new_gpu`] on one card of several: `card` is its index in [`crate::gpu::cards`].
    #[cfg(feature = "gpu")]
    pub fn new_card(model: &'a Model<'a>, opts: Options, card: usize) -> Result<Engine<'a>, EngineError> {
        Self::on_cards(model, opts, &[Some(card)])
    }

    /// The engine with the model split over several cards, for one that doesn't fit on a single
    /// card: each holds the next stretch of layers, with those layers' caches, and hands what
    /// it worked out to the next, which is `dim` numbers a word. The cards take turns, so a
    /// split model isn't faster than one card that could hold it all.
    #[cfg(feature = "gpu")]
    pub fn new_split(model: &'a Model<'a>, opts: Options, cards: &[usize]) -> Result<Engine<'a>, EngineError> {
        Self::on_cards(model, opts, &cards.iter().map(|&c| Some(c)).collect::<Vec<_>>())
    }

    #[cfg(feature = "gpu")]
    fn on_cards(model: &'a Model<'a>, opts: Options, cards: &[Option<usize>]) -> Result<Engine<'a>, EngineError> {
        let c = model.cfg;
        let lay = &model.lay;
        if !(0..c.n_layers).all(|l| model.has(lay.layer_base(l), lay.layer_stride)) {
            return Err(EngineError::MissingWeights);
        }
        if cards.is_empty() || cards.len() > c.n_layers {
            return Err(EngineError::Gpu(format!("{} cards for a model of {} layers", cards.len(), c.n_layers)));
        }
        // The classifier's weights, counted in layers.
        let extra = (c.dim * c.vocab).div_ceil(lay.layer_stride.max(1));
        let gpu = crate::gpu::shares(c.n_layers, extra, cards.len())
            .into_iter()
            .zip(cards)
            .map(|(share, &card)| crate::gpu::Gpu::new(model, opts.max_rows.max(1), card, share).map_err(EngineError::Gpu))
            .collect::<Result<Vec<_>, _>>()?;
        let cards = gpu.iter().map(|g| g.name.as_str()).collect::<Vec<_>>().join(" + ");
        let threads = rayon::ThreadPoolBuilder::new().num_threads(CARD_THREADS).thread_name(|i| format!("card-{i}")).build().map_err(|e| EngineError::Gpu(e.to_string()))?;
        Ok(Engine {
            model,
            layers: Vec::new(),
            classifier: Mat { w: Vec::new(), m: Vec::new(), k: 0, n: 0 },
            rope: model.bytes(lay.rope, c.seq_len * (c.head_size() / 2) * 8),
            rms_final: model.bytes(lay.rms_final, c.dim * 4),
            opts,
            gpu,
            cards,
            threads: Some(threads),
        })
    }

    /// The GPU's name, when the engine runs on one, or the names of the several it is split over.
    pub fn device(&self) -> Option<&str> {
        #[cfg(feature = "gpu")]
        if !self.gpu.is_empty() {
            return Some(&self.cards);
        }
        None
    }

    /// Takes the engine's card away (its last one, if it is split over several), for tests
    /// (`gpu::Gpu::lose`).
    #[cfg(feature = "gpu")]
    pub fn lose_card(&self) {
        if let Some(g) = self.gpu.last() {
            g.lose();
        }
    }

    pub fn model(&self) -> &'a Model<'a> {
        self.model
    }

    /// Bytes of the turned matrices.
    pub fn weight_bytes(&self) -> usize {
        #[cfg(feature = "gpu")]
        if !self.gpu.is_empty() {
            return self.gpu.iter().map(|g| g.weight_bytes()).sum();
        }
        self.classifier.bytes() + self.layers.iter().map(|l| l.qkv.bytes() + l.wo.bytes() + l.w13.bytes() + l.w2.bytes()).sum::<usize>()
    }

    /// Runs every session until it stops (end of turn, its token limit, or full). Each is a
    /// whole session buffer (`SessionLayout::len`, the cache not in parts) that a Step could
    /// run next: a new session, one appended to or rewound, or one the Step path left between
    /// positions.
    pub fn run(&self, sessions: &mut [&mut [u8]]) -> Result<Stats, EngineError> {
        self.run_with(sessions, |_, _| {})
    }

    /// [`Engine::run`], calling `on_token(session, token)` for each token as it is written.
    pub fn run_with(&self, sessions: &mut [&mut [u8]], mut on_token: impl FnMut(usize, u32) + Send) -> Result<Stats, EngineError> {
        self.run_picks(sessions, |p| {
            if p.written {
                on_token(p.session, p.token)
            }
        })
    }

    /// [`Engine::run`], calling `on_pick` for every pick of the classifier, in order for each
    /// session: the tokens written, then the one that ended the turn or found the context full,
    /// if one did. A session that stops at its token limit ends on a token written.
    pub fn run_picks(&self, sessions: &mut [&mut [u8]], on_pick: impl FnMut(Pick) + Send) -> Result<Stats, EngineError> {
        // The whole run happens on one of the pool's threads. A parallel step started from
        // there is shared out by the pool's own scheduling, and a small one runs in place;
        // started from outside the pool, each step would wait for the pool to wake and hand
        // it back, a few hundred times a token.
        #[cfg(feature = "gpu")]
        if let Some(t) = &self.threads {
            return t.scope(|_| self.run_in_pool(sessions, on_pick));
        }
        rayon::scope(|_| self.run_in_pool(sessions, on_pick))
    }

    fn run_in_pool(&self, sessions: &mut [&mut [u8]], mut on_pick: impl FnMut(Pick)) -> Result<Stats, EngineError> {
        let cfg = self.model.cfg;
        let mut lays = Vec::with_capacity(sessions.len());
        for (i, buf) in sessions.iter_mut().enumerate() {
            let ss = Session::open(cfg, buf).map_err(|_| EngineError::BadSession(i))?;
            if ss.part_layers() != 0 {
                return Err(EngineError::BadSession(i));
            }
            let layer = ss.layer();
            if ss.done() == 0 && layer > 0 && layer < cfg.n_layers {
                return Err(EngineError::MidPosition(i));
            }
            lays.push(ss.lay);
        }
        #[cfg(feature = "gpu")]
        for g in &self.gpu {
            g.begin(sessions, &lays).map_err(EngineError::Gpu)?;
        }
        let mut stats = Stats::default();
        loop {
            let (rows, waiting) = self.plan(sessions);
            if rows.is_empty() && waiting.is_empty() {
                #[cfg(feature = "gpu")]
                for g in &self.gpu {
                    g.end(sessions, &lays);
                }
                return Ok(stats);
            }
            stats.rounds += 1;
            stats.positions += rows.len();
            let x = self.layers_for(&rows, sessions, &lays);
            // After the layers: positions whose next token is given move on; the last position
            // of each session, if its next token isn't known, goes to the classifier.
            let mut pick_rows: Vec<(usize, usize, Vec<i32>)> = Vec::new();
            let dim = cfg.dim;
            let mut i = 0;
            while i < rows.len() {
                let s = rows[i].s;
                let mut j = i;
                while j < rows.len() && rows[j].s == s {
                    j += 1;
                }
                let mut ss = Session::open(cfg, &mut *sessions[s]).expect("checked above");
                let last = &x[(j - 1) * dim..j * dim];
                ss.store_x(last);
                for (d, r) in rows[i..j].iter().enumerate() {
                    debug_assert_eq!(ss.pos(), r.pos);
                    if r.pos + 1 < ss.n_prompt() {
                        ss.set_pos(r.pos + 1);
                        ss.set_layer(0);
                    } else {
                        // Only a session's last known token goes to the classifier.
                        assert_eq!(i + d, j - 1, "a position past the question with tokens after it");
                        ss.set_layer(cfg.n_layers);
                        pick_rows.push((s, r.pos, last.to_vec()));
                    }
                }
                i = j;
            }
            // Sessions that were waiting for their classifier on the residual they stored.
            for s in waiting {
                let ss = Session::open(cfg, &mut *sessions[s]).expect("checked above");
                let mut xr = vec![0i32; dim];
                ss.load_x(&mut xr);
                pick_rows.push((s, ss.pos(), xr));
            }
            stats.written += self.classify(&pick_rows, sessions, &mut on_pick);
        }
    }

    /// This round's positions, in session order and position order within a session, and the
    /// sessions that only need their classifier run. Every session that is running gets at
    /// least one position while there is room; questions then share what is left.
    fn plan(&self, sessions: &mut [&mut [u8]]) -> (Vec<Row>, Vec<usize>) {
        let cfg = self.model.cfg;
        let mut want = vec![0usize; sessions.len()];
        let mut start = vec![0usize; sessions.len()];
        let mut waiting = Vec::new();
        for (s, buf) in sessions.iter_mut().enumerate() {
            let mut ss = Session::open(cfg, buf).expect("checked when the run started");
            if ss.done() != 0 {
                continue;
            }
            // Between positions: a position whose next token is given moves on, as a Step would.
            if ss.layer() >= cfg.n_layers {
                if ss.pos() + 1 < ss.n_prompt() {
                    ss.set_pos(ss.pos() + 1);
                    ss.set_layer(0);
                } else {
                    waiting.push(s);
                    continue;
                }
            }
            // Positions pos.. hold known tokens up to the last one written or given.
            start[s] = ss.pos();
            want[s] = ss.n_tokens() - ss.pos();
        }
        let mut take = vec![0usize; sessions.len()];
        let mut room = self.opts.max_rows.max(1);
        for s in 0..sessions.len() {
            if want[s] > 0 && room > 0 {
                take[s] = 1;
                room -= 1;
            }
        }
        for s in 0..sessions.len() {
            let more = (want[s] - take[s]).min(room);
            take[s] += more;
            room -= more;
        }
        let rows = (0..sessions.len()).flat_map(|s| (0..take[s]).map(|d| Row { s, pos: start[s] + d }).collect::<Vec<_>>()).collect();
        (rows, waiting)
    }

    /// Every layer for `rows`, writing each position's keys and values into its session's
    /// cache. Returns the residuals after the last layer (`dim` per row).
    fn layers_for(&self, rows: &[Row], sessions: &mut [&mut [u8]], lays: &[SessionLayout]) -> Vec<i32> {
        let m = self.model;
        let c = m.cfg;
        let (dim, hs, kvd, qd, hid) = (c.dim, c.head_size(), c.kv_dim(), c.q_dim(), c.hidden);
        let n = rows.len();
        #[cfg(feature = "gpu")]
        if !self.gpu.is_empty() {
            let mut x0 = vec![0i32; n * dim];
            for (r, xr) in rows.iter().zip(x0.chunks_mut(dim)) {
                let ss = Session::open(c, &mut *sessions[r.s]).expect("checked");
                embed(m, ss.token(r.pos), xr);
            }
            let at: Vec<(usize, usize)> = rows.iter().map(|r| (r.s, r.pos)).collect();
            return self.gpu.iter().fold(x0, |x, g| g.layers(&x, &at));
        }
        let mut x = vec![0i32; n * dim];
        for (r, xr) in rows.iter().zip(x.chunks_mut(dim)) {
            let ss = Session::open(c, &mut *sessions[r.s]).expect("checked");
            embed(m, ss.token(r.pos), xr);
        }
        let widest_in = dim.max(qd).max(hid);
        let mut xb = vec![0i32; n * dim];
        let mut qa = vec![0i8; n * widest_in];
        let mut amax = vec![0i32; n];
        let mut acc = vec![0i32; n * (qd + 2 * kvd).max(2 * hid).max(dim)];
        let mut q = vec![0i32; n * qd];
        let mut kv = vec![0i32; n * 2 * kvd];
        let mut att = vec![0i32; n * qd];
        let mut hb = vec![0i32; n * hid];
        let max_seq = rows.iter().map(|r| lays[r.s].max_seq).max().unwrap_or(1);
        for (l, lw) in self.layers.iter().enumerate() {
            // Attention's inputs: norm, round to 8 bits, then q, k and v in one product.
            self.norm_round(&x, lw.rms_att, &mut xb, &mut qa, &mut amax);
            gemm(&qa, n, &lw.qkv, &mut acc);
            let w = lw.qkv.n;
            (q.par_chunks_mut(qd), kv.par_chunks_mut(2 * kvd), acc[..n * w].par_chunks(w), amax.par_iter(), rows.par_iter()).into_par_iter().for_each(|(q, kv, acc, &a, r)| {
                let (k, v) = kv.split_at_mut(kvd);
                for j in 0..qd {
                    q[j] = rescale(acc[j], lw.qkv.m[j], a);
                }
                for j in 0..kvd {
                    k[j] = rescale(acc[qd + j], lw.qkv.m[qd + j], a);
                    v[j] = rescale(acc[qd + kvd + j], lw.qkv.m[qd + kvd + j], a);
                }
                if c.qk_norm() {
                    for h in 0..c.n_heads {
                        rmsnorm_in_place(&mut q[h * hs..(h + 1) * hs], lw.q_norm, c.eps());
                    }
                    for h in 0..c.n_kv_heads {
                        rmsnorm_in_place(&mut k[h * hs..(h + 1) * hs], lw.k_norm, c.eps());
                    }
                }
                self.rotate(q, k, r.pos);
            });
            // This layer's keys and values for every position, before any attention reads them.
            let attn2 = (c.attn_mult as i64 * LOG2E_Q16) >> 16;
            let mut tmp = [0i8; neuron_llm_core::layout::MAX_HEAD_SIZE];
            for (r, kvr) in rows.iter().zip(kv.chunks(2 * kvd)) {
                let (k, v) = kvr.split_at(kvd);
                let mut ss = Session::open(c, &mut *sessions[r.s]).expect("checked");
                let ms = ss.lay.max_seq;
                let cache = ss.layer_kv(l);
                for kvh in 0..c.n_kv_heads {
                    let base = kvh * ms;
                    let ka = quantize(&k[kvh * hs..(kvh + 1) * hs], &mut tmp[..hs]);
                    let mut ksum: i32 = 0;
                    for d in 0..hs {
                        cache.kt[base * hs + d * ms + r.pos] = tmp[d] as u8;
                        ksum += tmp[d] as i32;
                    }
                    wr_i32(cache.ks, base + r.pos, ksum);
                    wr_i32(cache.kam, base + r.pos, sat32((ka as i64 * attn2) >> 16));
                    let va = quantize(&v[kvh * hs..(kvh + 1) * hs], as_i8_mut(&mut cache.vc[(base + r.pos) * hs..(base + r.pos + 1) * hs]));
                    wr_i32(cache.va, base + r.pos, va);
                }
            }
            // Attention: every head of every position, each on its own.
            {
                let bufs: Vec<&[u8]> = sessions.iter().map(|b| &**b).collect();
                let heads = c.n_heads;
                att.par_chunks_mut(hs).enumerate().for_each_init(
                    || (vec![0i32; max_seq], vec![0i32; max_seq], [0i8; neuron_llm_core::layout::MAX_HEAD_SIZE]),
                    |(dots, sc, qh), (i, out)| {
                        let (ri, h) = (i / heads, i % heads);
                        let r = rows[ri];
                        let lay = &lays[r.s];
                        let ms = lay.max_seq;
                        let (kt, vc, ks, kam, va) = cache_of(bufs[r.s], lay, &c, l);
                        let base = (h / c.kv_mul()) * ms;
                        let t_len = r.pos + 1;
                        let aq = quantize(&q[ri * qd + h * hs..ri * qd + (h + 1) * hs], &mut qh[..hs]) as i64;
                        let head = Head {
                            q: &qh[..hs],
                            aq,
                            keys_t: as_i8(&kt[base * hs..(base + ms) * hs]),
                            ksums: &ks[base * 4..(base + ms) * 4],
                            kam: &kam[base * 4..(base + t_len) * 4],
                            vals: &vc[base * hs..(base + t_len) * hs],
                            vscale: &va[base * 4..(base + t_len) * 4],
                            hs,
                            ms,
                            t_len,
                        };
                        attend_head(&mut Host, &head, &mut dots[..ms], &mut sc[..ms], out);
                    },
                );
            }
            // Output projection and residual.
            (att.par_chunks(qd), qa.par_chunks_mut(qd), amax.par_iter_mut()).into_par_iter().for_each(|(a, qa, am)| *am = quantize(a, qa));
            gemm(&qa, n, &lw.wo, &mut acc);
            self.add_rescaled(&mut x, &acc, &lw.wo, &amax);
            // Feed-forward (SwiGLU) and residual.
            self.norm_round(&x, lw.rms_ffn, &mut xb, &mut qa, &mut amax);
            gemm(&qa, n, &lw.w13, &mut acc);
            let w = lw.w13.n;
            (hb.par_chunks_mut(hid), acc[..n * w].par_chunks(w), qa.par_chunks_mut(hid), amax.par_iter_mut()).into_par_iter().for_each(|(hb, acc, qa, am)| {
                let a = *am;
                for i in 0..hid {
                    let g = rescale(acc[i], lw.w13.m[i], a);
                    let u = rescale(acc[hid + i], lw.w13.m[hid + i], a);
                    hb[i] = sat32((silu(g) as i64 * u as i64) >> 16);
                }
                *am = quantize(hb, qa);
            });
            gemm(&qa, n, &lw.w2, &mut acc);
            self.add_rescaled(&mut x, &acc, &lw.w2, &amax);
        }
        x
    }

    /// For each row: `xb = rmsnorm(x)·w`, rounded to 8 bits into `qa` (rows of `dim`), its
    /// scale into `amax`.
    fn norm_round(&self, x: &[i32], w: &[u8], xb: &mut [i32], qa: &mut [i8], amax: &mut [i32]) {
        let c = self.model.cfg;
        let (dim, eps) = (c.dim, c.eps());
        (x.par_chunks(dim), xb.par_chunks_mut(dim), qa.par_chunks_mut(dim), amax.par_iter_mut()).into_par_iter().for_each(|(x, xb, qa, am)| {
            rmsnorm_eps(xb, x, w, eps);
            *am = quantize(xb, qa);
        });
    }

    /// `x += rescale(acc)` for each row (a residual add after a product).
    fn add_rescaled(&self, x: &mut [i32], acc: &[i32], w: &Mat, amax: &[i32]) {
        let dim = self.model.cfg.dim;
        (x.par_chunks_mut(dim), acc[..amax.len() * w.n].par_chunks(w.n), amax.par_iter()).into_par_iter().for_each(|(x, acc, &a)| {
            for i in 0..dim {
                x[i] = sat32(x[i] as i64 + rescale(acc[i], w.m[i], a) as i64);
            }
        });
    }

    /// RoPE: pairs of q (every head) and k (the kv heads) turned by the position.
    fn rotate(&self, q: &mut [i32], k: &mut [i32], pos: usize) {
        let c = self.model.cfg;
        let (hs, kvd) = (c.head_size(), c.kv_dim());
        for i in (0..c.q_dim()).step_by(2) {
            let at = (pos * (hs / 2) + (i % hs) / 2) * 2;
            let (cs, sn) = (rd_i32(self.rope, at) as i64, rd_i32(self.rope, at + 1) as i64);
            let (q0, q1) = (q[i] as i64, q[i + 1] as i64);
            q[i] = sat32((q0 * cs - q1 * sn) >> 30);
            q[i + 1] = sat32((q0 * sn + q1 * cs) >> 30);
            if i < kvd {
                let (k0, k1) = (k[i] as i64, k[i + 1] as i64);
                k[i] = sat32((k0 * cs - k1 * sn) >> 30);
                k[i + 1] = sat32((k0 * sn + k1 * cs) >> 30);
            }
        }
    }

    /// The final norm and the classifier for `n` residuals: the logits in Q16, `vocab` a row.
    fn logits(&self, x: &[i32], n: usize) -> Vec<i32> {
        #[cfg(feature = "gpu")]
        if let Some(g) = self.gpu.last() {
            return g.logits(x, n);
        }
        let c = self.model.cfg;
        let (dim, vocab) = (c.dim, c.vocab);
        let (mut xb, mut qa, mut amax) = (vec![0i32; n * dim], vec![0i8; n * dim], vec![0i32; n]);
        (x.par_chunks(dim), xb.par_chunks_mut(dim), qa.par_chunks_mut(dim), amax.par_iter_mut()).into_par_iter().for_each(|(x, xb, qa, am)| {
            rmsnorm_eps(xb, x, self.rms_final, c.eps());
            *am = quantize(xb, qa);
        });
        let mut logits = vec![0i32; n * vocab];
        gemm(&qa, n, &self.classifier, &mut logits);
        (logits.par_chunks_mut(vocab), amax.par_iter()).into_par_iter().for_each(|(row, &a)| {
            for (j, v) in row.iter_mut().enumerate() {
                *v = rescale(*v, self.classifier.m[j], a);
            }
        });
        logits
    }

    /// The final norm and the classifier for each `(session, position, residual)`, all in one
    /// product, then each session's pick, exactly as the Step path's last unit makes it.
    /// Returns how many tokens were written.
    fn classify(&self, picks: &[(usize, usize, Vec<i32>)], sessions: &mut [&mut [u8]], on_pick: &mut impl FnMut(Pick)) -> usize {
        if picks.is_empty() {
            return 0;
        }
        let m = self.model;
        let c = m.cfg;
        let vocab = c.vocab;
        let n = picks.len();
        let x: Vec<i32> = picks.iter().flat_map(|p| p.2.iter().copied()).collect();
        let mut logits = self.logits(&x, n);
        let tops: Vec<(usize, i32)> = logits
            .par_chunks(vocab)
            .map(|row| {
                // The first maximum wins ties, as in `forward::logits_slices`.
                let (mut best, mut best_v) = (0, i32::MIN);
                for (j, &v) in row.iter().enumerate() {
                    if v > best_v {
                        (best, best_v) = (j, v);
                    }
                }
                (best, best_v)
            })
            .collect();
        let mut written = 0;
        for (i, (s, pos, residual)) in picks.iter().enumerate() {
            let (s, pos) = (*s, *pos);
            let pick = |token: u32, written: bool| Pick { session: s, pos, token, written, residual };
            let mut ss = Session::open(c, &mut *sessions[s]).expect("checked");
            debug_assert_eq!(ss.pos(), pos);
            let row = &mut logits[i * vocab..(i + 1) * vocab];
            if c.logits_in_session() {
                // The Step path keeps a big classifier's logits in the session; so does this.
                let out = ss.logits_mut();
                for (j, &v) in row.iter().enumerate() {
                    wr_i32(out, j, v);
                }
            }
            let (temp, min_p) = ss.sampling();
            let (repeat_q16, _) = ss.repeat();
            let mut recent = [0u32; MAX_REPEAT_WINDOW];
            let nr = recent_tokens(m, &ss, &mut recent);
            let mut rng = ss.rng();
            let next = choose(row, tops[i].0, tops[i].1, &recent[..nr], repeat_q16, temp, min_p, &mut rng);
            ss.set_rng(rng);
            // Where the Step path stands after its last classifier unit.
            ss.set_layer(c.n_layers + c.classifier_units() - 1);
            if c.ends(next) {
                ss.set_done(DONE_EOS);
                on_pick(pick(next, false));
                continue;
            }
            if pos + 1 >= ss.max_seq() {
                ss.set_done(DONE_FULL);
                on_pick(pick(next, false));
                continue;
            }
            ss.set_token(pos + 1, next);
            ss.set_n_tokens(pos + 2);
            if ss.stop_at() != 0 && pos + 2 >= ss.stop_at() {
                ss.set_done(DONE_LIMIT);
            }
            ss.set_pos(pos + 1);
            ss.set_layer(0);
            written += 1;
            on_pick(pick(next, true));
        }
        written
    }
}

/// Layer `l`'s cache in a session buffer, read only: keys (turned), values, key sums, key
/// scales, value scales. The same split as `Session::layer_kv` for a session in one buffer.
fn cache_of<'b>(buf: &'b [u8], lay: &SessionLayout, c: &Config, l: usize) -> (&'b [u8], &'b [u8], &'b [u8], &'b [u8], &'b [u8]) {
    let (hs, slots) = (c.head_size(), c.n_kv_heads * lay.max_seq);
    let block = &buf[lay.kv_block(l)..lay.kv_block(l) + lay.kv_stride];
    let (kt, rest) = block.split_at(slots * hs);
    let (vc, rest) = rest.split_at(slots * hs);
    let (ks, rest) = rest.split_at(slots * 4);
    let (kam, rest) = rest.split_at(slots * 4);
    (kt, vc, ks, kam, &rest[..slots * 4])
}

/// `x` = the embedding of `tok` (a column of its classifier block), in Q16. The same as
/// `forward`'s `embed`.
fn embed(model: &Model, tok: u32, x: &mut [i32]) {
    let b = tok as usize / model.lay.emb_cols;
    let e = model.mat(0, model.lay.emb_block(b));
    let t = tok as usize - b * model.lay.emb_cols;
    let m = rd_i32(e.m, t) as i64;
    for (i, xi) in x.iter_mut().enumerate() {
        *xi = sat32((e.w[i * e.n + t] as i64 * m * 127) >> 16);
    }
}

/// The tokens the repetition penalty looks at. The same as `forward`'s `recent_tokens`.
fn recent_tokens(model: &Model, ss: &Session, recent: &mut [u32; MAX_REPEAT_WINDOW]) -> usize {
    let c = model.cfg;
    let (repeat_q16, window) = ss.repeat();
    let mut n = 0;
    if repeat_q16 > 1 << 16 {
        let pos = ss.pos();
        for i in (pos + 1).saturating_sub(window)..=pos {
            let t = ss.token(i);
            let piece = model.piece(t);
            let mark = !piece.is_empty() && piece.iter().all(|b| b.is_ascii_punctuation() || b.is_ascii_whitespace());
            if t != c.bos && t != c.eos && !mark {
                recent[n] = t;
                n += 1;
            }
        }
    }
    n
}

/// The pick from logits `acc` whose top is `best`: the repetition penalty, then `pick`. The
/// same as `forward`'s `choose`.
#[allow(clippy::too_many_arguments)]
fn choose(acc: &mut [i32], mut best: usize, mut best_v: i32, recent: &[u32], repeat_q16: u32, temp: u32, min_p: u32, rng: &mut u64) -> u32 {
    if repeat_q16 > 1 << 16 && !recent.is_empty() {
        penalize(acc, recent, repeat_q16);
        (best, best_v) = (0, i32::MIN);
        for (j, &v) in acc.iter().enumerate() {
            if v > best_v {
                (best, best_v) = (j, v);
            }
        }
    }
    pick(acc, best, best_v, temp, min_p, rng)
}
