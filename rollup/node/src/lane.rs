//! The model lane on the node (docs/model-lane.md): the engine that writes answers, and the
//! queue that feeds it and hands finished answers to the next block.
//!
//! * [`Runner`] runs requests through `neuron-llm-engine`: each one a session built from its
//!   conversation, many at once. It writes the answers the block producer records, and it is
//!   what replay and followers use to run recorded answers again ([`Answers`]).
//! * [`Lane`] keeps the requests waiting on this chain, in the order their Asks landed, runs
//!   them on threads of its own, and gives the block producer what is ready ([`Lane::take_work`]).
//!   The block loop never waits for the engine.
//!
//! A node can keep a copy of each model on several cards (`[lane] cards`). There is a thread
//! for each copy, and each takes its own batch from the queue, so a long answer on one card
//! holds up nobody on another. Which card ran a request changes nothing about its answer. A
//! card that fails hands its batch to another and isn't used again until the node restarts
//! (`neuron_llm_engine::pool`).
//!
//! # The work fingerprint
//!
//! Each answer records a fingerprint of the work that wrote it. It starts as
//! `sha256("neuron-lane-work-v1" ‖ conversation ‖ request_slot LE)`, and every pick of the
//! classifier, in order, takes it to `sha256(h ‖ position u32 LE ‖ token u32 LE ‖ residual)`,
//! where the residual is the last layer's output at that position (`dim` i32 LE) the token was
//! picked from. The picks are the tokens written, then the one that ended the turn, if one did.
//! The node keeps every step for recent answers ([`Lane::trace`]): a checker whose run disagrees
//! can find the first position where the two differ.
//!
//! What a request's answer is depends only on its conversation as the Ask left it: its words,
//! sampling, rng and `max_new`. A conversation's words can't change while it waits, so the
//! answer can be run from any state of the chain where the conversation waits on that request.

use {
    crate::{config::LaneConfig, genesis::Genesis},
    anyhow::{bail, Result},
    log::{info, warn},
    neuron_llm_core::layout::{
        Config, Model, Sampling, Session, SessionLayout, SessionShape, DONE_EOS, DONE_FULL,
        DONE_LIMIT,
    },
    neuron_llm_engine::{
        pool::{self, Place},
        Options, Pool,
    },
    neuron_sequencer::lane::{
        self, Answer, Conversation, Expired, LaneWork, Named, Refused, Rules, ENDED_FULL,
        ENDED_LIMIT, ENDED_TURN,
    },
    sha2::{Digest, Sha256},
    solana_account::ReadableAccount,
    solana_clock::Slot,
    solana_pubkey::Pubkey,
    std::{
        collections::{BTreeMap, HashMap, VecDeque},
        path::{Path, PathBuf},
        str::FromStr,
        sync::{Arc, Condvar, Mutex, MutexGuard},
        thread::JoinHandle,
        time::Instant,
    },
    tokio::sync::broadcast,
};

/// The most requests one copy of a model runs at once.
pub const MAX_BATCH: usize = 16;
/// Recent answers whose work trace is kept for `getAnswerTrace`.
pub const TRACES_KEPT: usize = 1_024;

/// How an answer ended, as the RPC names it.
pub const ENDED_NAMES: [(u8, &str); 3] = [
    (ENDED_TURN, "turn"),
    (ENDED_FULL, "full"),
    (ENDED_LIMIT, "limit"),
];

/// The fingerprint before the first pick of `request_slot`'s answer in `conversation`.
pub fn fingerprint_start(conversation: &Pubkey, request_slot: Slot) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(b"neuron-lane-work-v1");
    h.update(conversation.as_ref());
    h.update(request_slot.to_le_bytes());
    h.finalize().into()
}

/// The fingerprint after one more pick.
pub fn fingerprint_step(h: &[u8; 32], pos: usize, token: u32, residual: &[i32]) -> [u8; 32] {
    let mut s = Sha256::new();
    s.update(h);
    s.update((pos as u32).to_le_bytes());
    s.update(token.to_le_bytes());
    let mut bytes = Vec::with_capacity(residual.len() * 4);
    for v in residual {
        bytes.extend_from_slice(&v.to_le_bytes());
    }
    s.update(&bytes);
    s.finalize().into()
}

/// One step of an answer's work: the classifier ran on `pos` and picked `token` (written, or
/// the one that ended the turn), and the fingerprint became `fingerprint`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TraceStep {
    pub pos: u32,
    pub token: u32,
    pub written: bool,
    pub fingerprint: [u8; 32],
}

/// A request to run: the conversation at `conversation`, waiting on it.
#[derive(Debug, Clone)]
pub struct Request {
    pub conversation: Pubkey,
    pub state: Conversation,
}

/// What the engine wrote for a request: the answer a block records, and its work's trace.
#[derive(Debug, Clone)]
pub struct Written {
    pub answer: Answer,
    pub trace: Vec<TraceStep>,
}

// ----- the engine -----

/// A conversation's session kept between turns: its working memory, so the next turn reads
/// only the words added since.
struct Cached {
    model: Pubkey,
    buf: Vec<u8>,
    used: u64,
}

#[derive(Default)]
struct SessionCache {
    entries: HashMap<Pubkey, Cached>,
    bytes: usize,
    clock: u64,
}

impl SessionCache {
    fn take(&mut self, conversation: &Pubkey) -> Option<Cached> {
        let c = self.entries.remove(conversation)?;
        self.bytes -= c.buf.len();
        Some(c)
    }

    fn put(&mut self, conversation: Pubkey, model: Pubkey, buf: Vec<u8>, limit: usize) {
        if buf.len() > limit {
            return;
        }
        self.clock += 1;
        self.bytes += buf.len();
        if let Some(old) = self.entries.insert(
            conversation,
            Cached {
                model,
                buf,
                used: self.clock,
            },
        ) {
            self.bytes -= old.buf.len();
        }
        while self.bytes > limit {
            let oldest = *self
                .entries
                .iter()
                .min_by_key(|(_, c)| c.used)
                .expect("over the limit, so not empty")
                .0;
            let c = self.entries.remove(&oldest).expect("present");
            self.bytes -= c.buf.len();
        }
    }
}

/// A model read for the node's life, and its copies.
struct Loaded {
    model: &'static Model<'static>,
    pool: Pool<'static>,
    /// How many copies have been reported lost in the log.
    lost: Mutex<usize>,
}

/// A model's place in the runner: empty until a request needs it. Whoever comes first loads it
/// with this locked, and only requests for the same model wait.
type ModelSlot = Arc<Mutex<Option<Arc<Loaded>>>>;

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Runs requests through the engine. Models are read from the data dir the first time a
/// request needs them, and kept.
pub struct Runner {
    /// Each genesis model's blob in the data dir.
    models: HashMap<Pubkey, PathBuf>,
    /// Where the file of a model added since is (`crate::models::path`). A conversation can only
    /// be opened with a model that is live, and a model only goes live on a node that checked
    /// its file there.
    data_dir: PathBuf,
    config: LaneConfig,
    /// Where each model's copies run: at least one place.
    places: Vec<Place>,
    /// Each lock here is held only for a moment, except a model's own while it loads: batches
    /// run on different copies at the same time.
    loaded: Mutex<HashMap<Pubkey, ModelSlot>>,
    cache: Mutex<SessionCache>,
    /// The models read so far, for decoding: locked only to look one up, never while a
    /// request runs.
    parsed: Mutex<HashMap<Pubkey, &'static Model<'static>>>,
    /// Requests that carried on a kept session, and that started a new one.
    carried: std::sync::atomic::AtomicU64,
    fresh: std::sync::atomic::AtomicU64,
}

impl Runner {
    /// For the models `genesis` placed in `data_dir`, and those added to the chain since.
    pub fn new(genesis: &Genesis, data_dir: &Path, config: LaneConfig) -> Result<Runner> {
        if config.gpu && !cfg!(feature = "gpu") {
            bail!("[lane] gpu = true needs a neuron-node built with --features gpu");
        }
        // Cards that aren't there stop the node here, not its first request.
        let places = match &config.cards {
            Some(list) => pool::places_here(list)
                .map_err(|e| anyhow::anyhow!("[lane] cards = {list:?}: {e}"))?,
            None if config.gpu => pool::places_here("all")
                .map_err(|e| anyhow::anyhow!("[lane] gpu = true: {e}"))?
                .into_iter()
                .take(1)
                .collect(),
            None => vec![Place::Processor],
        };
        let mut models = HashMap::new();
        for m in &genesis.models {
            models.insert(Pubkey::from_str(&m.address)?, data_dir.join(&m.file));
        }
        Ok(Runner {
            models,
            data_dir: data_dir.to_path_buf(),
            config,
            places,
            loaded: Mutex::new(HashMap::new()),
            cache: Mutex::new(SessionCache::default()),
            parsed: Mutex::new(HashMap::new()),
            carried: Default::default(),
            fresh: Default::default(),
        })
    }

    /// How many copies of a model the node is set up to run: batches that can run at once.
    pub fn copies(&self) -> usize {
        self.places.len()
    }

    /// How many requests each copy of `model` has run, for the copies that started. `None` until
    /// a request needs the model.
    pub fn ran(&self, model: &Pubkey) -> Option<Vec<u64>> {
        let slot = lock(&self.loaded).get(model)?.clone();
        let loaded = lock(&slot).clone()?;
        Some(loaded.pool.ran())
    }

    /// `model` and its copies, read and set up if this is the first request for it.
    fn load(&self, model: &Pubkey) -> Result<Arc<Loaded>, String> {
        let slot = lock(&self.loaded).entry(*model).or_default().clone();
        let mut slot = lock(&slot);
        if let Some(l) = &*slot {
            return Ok(l.clone());
        }
        // A model that was read but whose copies didn't start is kept for the next try.
        let known = lock(&self.parsed).get(model).copied();
        let parsed = match known {
            Some(m) => m,
            None => {
                let path = self
                    .models
                    .get(model)
                    .cloned()
                    .unwrap_or_else(|| crate::models::path(&self.data_dir, model));
                let started = Instant::now();
                let blob =
                    std::fs::read(&path).map_err(|e| format!("reading {}: {e}", path.display()))?;
                let parsed = Model::parse_final(Box::leak(blob.into_boxed_slice()))
                    .map_err(|e| format!("model {model}: {e:?}"))?;
                let parsed: &'static Model<'static> = Box::leak(Box::new(parsed));
                info!("lane: read model {model} in {:.1?}", started.elapsed());
                lock(&self.parsed).insert(*model, parsed);
                parsed
            }
        };
        let started = Instant::now();
        let (engines, failed) = pool::open(
            parsed,
            Options {
                max_rows: self.config.max_rows,
            },
            &self.places,
        );
        for (place, why) in &failed {
            warn!("lane: no copy of model {model} on {place}: {why}");
        }
        if engines.is_empty() {
            return Err(format!(
                "no copy of model {model} started: {}",
                failed
                    .iter()
                    .map(|(p, why)| format!("{p}: {why}"))
                    .collect::<Vec<_>>()
                    .join("; ")
            ));
        }
        info!(
            "lane: model {model} ready in {:.1?}, on {}",
            started.elapsed(),
            engines
                .iter()
                .map(|e| e.device().unwrap_or("the processor"))
                .collect::<Vec<_>>()
                .join(", ")
        );
        let loaded = Arc::new(Loaded {
            model: parsed,
            pool: Pool::new(engines, MAX_BATCH),
            lost: Mutex::new(0),
        });
        *slot = Some(loaded.clone());
        Ok(loaded)
    }

    /// How many requests carried on a kept session, and how many started a new one.
    pub fn sessions(&self) -> (u64, u64) {
        use std::sync::atomic::Ordering::Relaxed;
        (self.carried.load(Relaxed), self.fresh.load(Relaxed))
    }

    /// `tokens` as text, in `model`'s vocabulary (lossy where a word is part of a character).
    /// `None` until the model has been read for a request.
    pub fn decode(&self, model: &Pubkey, tokens: &[u32]) -> Option<String> {
        let m = *self
            .parsed
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(model)?;
        if tokens.iter().any(|&t| t as usize >= m.cfg.vocab) {
            return None;
        }
        Some(String::from_utf8_lossy(&neuron_llm_core::host::decode(m, 0, tokens)).into_owned())
    }

    /// Runs every request to its answer, spread over the copies of its model. `on_token(i,
    /// token)` hears each token of request `i` as it is written. A request that can't run gets
    /// the reason.
    pub fn run(
        &self,
        requests: &[Request],
        on_token: impl FnMut(usize, u32) + Send,
    ) -> Vec<Result<Written, String>> {
        self.run_on(requests, on_token, true)
    }

    /// [`Runner::run`] with the requests for one model kept together on one copy: the lane's
    /// threads each bring a batch of their own.
    pub fn run_batch(
        &self,
        requests: &[Request],
        on_token: impl FnMut(usize, u32) + Send,
    ) -> Vec<Result<Written, String>> {
        self.run_on(requests, on_token, false)
    }

    fn run_on(
        &self,
        requests: &[Request],
        mut on_token: impl FnMut(usize, u32) + Send,
        spread: bool,
    ) -> Vec<Result<Written, String>> {
        let mut out: Vec<Option<Result<Written, String>>> =
            (0..requests.len()).map(|_| None).collect();
        let mut by_model: BTreeMap<Pubkey, Vec<usize>> = BTreeMap::new();
        for (i, r) in requests.iter().enumerate() {
            by_model.entry(r.state.model).or_default().push(i);
        }
        let cache_limit = self.config.cache_mb.saturating_mul(1 << 20);
        for (model, indices) in by_model {
            let loaded = match self.load(&model) {
                Ok(l) => l,
                Err(e) => {
                    for i in indices {
                        out[i] = Some(Err(e.clone()));
                    }
                    continue;
                }
            };
            let cfg = loaded.model.cfg;
            // Sessions: from the cache when it holds the conversation, otherwise new.
            let mut runs = Vec::new();
            for i in indices {
                let r = &requests[i];
                let cached = lock(&self.cache)
                    .take(&r.conversation)
                    .filter(|c| c.model == model)
                    .map(|c| c.buf);
                match session_for(cfg, r, cached) {
                    Ok((buf, carried)) => {
                        let count = if carried { &self.carried } else { &self.fresh };
                        count.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        runs.push((i, buf));
                    }
                    Err(e) => out[i] = Some(Err(e)),
                }
            }
            if runs.is_empty() {
                continue;
            }
            let mut fingerprints: Vec<[u8; 32]> = runs
                .iter()
                .map(|(i, _)| {
                    fingerprint_start(&requests[*i].conversation, requests[*i].state.request_slot)
                })
                .collect();
            let mut traces: Vec<Vec<TraceStep>> = vec![Vec::new(); runs.len()];
            let mut written: Vec<Vec<u32>> = vec![Vec::new(); runs.len()];
            let order: Vec<usize> = runs.iter().map(|(i, _)| *i).collect();
            let result = {
                let mut bufs: Vec<&mut [u8]> =
                    runs.iter_mut().map(|(_, b)| b.as_mut_slice()).collect();
                let on_pick = |p: neuron_llm_engine::Pick| {
                    let h = fingerprint_step(&fingerprints[p.session], p.pos, p.token, p.residual);
                    fingerprints[p.session] = h;
                    traces[p.session].push(TraceStep {
                        pos: p.pos as u32,
                        token: p.token,
                        written: p.written,
                        fingerprint: h,
                    });
                    if p.written {
                        written[p.session].push(p.token);
                        on_token(order[p.session], p.token);
                    }
                };
                if spread {
                    loaded.pool.run_picks(&mut bufs, on_pick)
                } else {
                    loaded.pool.run_on_one(&mut bufs, on_pick)
                }
            };
            loaded.report_lost();
            if let Err(e) = result {
                for (i, _) in runs {
                    out[i] = Some(Err(format!("the engine: {e:?}")));
                }
                continue;
            }
            for (k, (i, mut buf)) in runs.into_iter().enumerate() {
                let r = &requests[i];
                let ss = Session::open(cfg, &mut buf).expect("the engine ran it");
                let ended = match ss.done() {
                    DONE_EOS => ENDED_TURN,
                    DONE_LIMIT => ENDED_LIMIT,
                    DONE_FULL => ENDED_FULL,
                    other => {
                        out[i] = Some(Err(format!("the session stopped with done {other}")));
                        continue;
                    }
                };
                let rng = ss.rng();
                let tokens = std::mem::take(&mut written[k]);
                let answer = Answer {
                    conversation: r.conversation,
                    request_slot: r.state.request_slot,
                    positions_read: r.state.read,
                    positions_written: tokens.len() as u32,
                    tokens,
                    ended,
                    rng,
                    fingerprint: fingerprints[k],
                };
                out[i] = Some(Ok(Written {
                    answer,
                    trace: std::mem::take(&mut traces[k]),
                }));
                lock(&self.cache).put(r.conversation, model, buf, cache_limit);
            }
        }
        out.into_iter()
            .map(|o| o.expect("every request has a result"))
            .collect()
    }
}

impl Loaded {
    /// Says in the log, once for each, which copies have failed since the last run.
    fn report_lost(&self) {
        let mut said = lock(&self.lost);
        let lost = self.pool.lost();
        if lost.len() > *said {
            *said = lost.len();
            let whys: Vec<String> = lost.into_iter().map(|(_, why)| why).collect();
            warn!(
                "lane: {} of {} copies have failed and aren't used until the node restarts: {}",
                whys.len(),
                self.pool.engines().len(),
                whys.join("; ")
            );
        }
    }
}

/// The session `r` runs in: `cached` carried on (rewound to what it shares with the
/// conversation, then the rest of the conversation appended) when it can be, or a new one.
/// Either way it is the session a new one would be: the engine's sums are exact, so a cache
/// written over several turns holds what one written in a single pass would.
fn session_for(
    cfg: Config,
    r: &Request,
    cached: Option<Vec<u8>>,
) -> Result<(Vec<u8>, bool), String> {
    let c = &r.state;
    let shape = SessionShape {
        max_seq: c.capacity as usize,
        part_layers: 0,
        max_new: c.max_new as usize,
        repeat_q16: c.repeat_q16,
        repeat_window: c.repeat_window as usize,
    };
    if let Some(mut buf) = cached {
        if carry_on(cfg, &mut buf, c, &shape).is_ok() {
            return Ok((buf, true));
        }
    }
    let lay = SessionLayout::new(&cfg, shape.max_seq)
        .map_err(|e| format!("the conversation's capacity: {e:?}"))?;
    let mut buf = vec![0u8; lay.len];
    let sampling = Sampling {
        temp_q16: c.temp_q16,
        min_p_q16: c.min_p_q16,
        seed: c.rng,
    };
    let mut ss = Session::init_with(
        cfg,
        &mut buf,
        shape,
        &c.tokens,
        sampling,
        &r.conversation.to_bytes(),
    )
    .map_err(|e| format!("the conversation as a session: {e:?}"))?;
    ss.set_rng(c.rng);
    Ok((buf, false))
}

fn carry_on(cfg: Config, buf: &mut [u8], c: &Conversation, shape: &SessionShape) -> Result<(), ()> {
    let mut ss = Session::open(cfg, buf).map_err(|_| ())?;
    if ss.max_seq() != shape.max_seq
        || ss.part_layers() != 0
        || ss.sampling() != (c.temp_q16, c.min_p_q16)
        || ss.repeat() != (shape.repeat_q16, shape.repeat_window)
    {
        return Err(());
    }
    let shared = (0..ss.n_tokens())
        .zip(&c.tokens)
        .take_while(|(i, &t)| ss.token(*i) == t)
        .count();
    // Positions whose cache entries are written: a turn that stopped at its limit picked its
    // last word without running it through the layers.
    let cached = if ss.layer() >= cfg.n_layers {
        ss.pos() + 1
    } else {
        ss.pos()
    };
    // At least one word is read again, so the session runs the classifier on the last one.
    let keep = shared.min(cached).min(c.tokens.len() - 1);
    if keep == 0 {
        return Err(());
    }
    ss.rewind(keep).map_err(|_| ())?;
    ss.append(&c.tokens[keep..], shape.max_new)
        .map_err(|_| ())?;
    ss.set_rng(c.rng);
    Ok(())
}

// ----- checking recorded answers -----

/// What replay and followers do with the answers recorded in blocks.
#[derive(Clone)]
pub enum Answers {
    /// Run each again from its conversation and compare: tokens, how it ended, the rng and
    /// the work fingerprint.
    Run(Arc<Runner>),
    /// Apply them as recorded (`[lane] trust_answers`).
    Trust,
}

/// Runs `recorded` again and lists every way they differ from the run. `conversation(key)` is
/// the conversation's account before the block.
pub fn check_answers(
    runner: &Runner,
    recorded: &[Answer],
    mut conversation: impl FnMut(&Pubkey) -> Option<Conversation>,
) -> Vec<String> {
    let mut details = Vec::new();
    let mut requests = Vec::new();
    let mut which = Vec::new();
    for (i, a) in recorded.iter().enumerate() {
        match conversation(&a.conversation) {
            Some(c) if c.waiting && c.request_slot == a.request_slot => {
                requests.push(Request {
                    conversation: a.conversation,
                    state: c,
                });
                which.push(i);
            }
            _ => details.push(format!(
                "answer {i} ({} at slot {}): the conversation isn't waiting on that request",
                a.conversation, a.request_slot
            )),
        }
    }
    for (k, result) in runner.run(&requests, |_, _| {}).into_iter().enumerate() {
        let i = which[k];
        let a = &recorded[i];
        match result {
            Err(e) => details.push(format!(
                "answer {i} ({}): can't run it: {e}",
                a.conversation
            )),
            Ok(w) if w.answer != *a => {
                let ran = &w.answer;
                let first = a.tokens.iter().zip(&ran.tokens).position(|(x, y)| x != y);
                let first = match first {
                    Some(k) => format!("first different token at {k}"),
                    None if a.tokens.len() != ran.tokens.len() => format!(
                        "first different token at {}",
                        a.tokens.len().min(ran.tokens.len())
                    ),
                    // The same words: the arithmetic under them differs (see getAnswerTrace).
                    None if a.ended == ran.ended && a.fingerprint != ran.fingerprint => {
                        "the same tokens, another fingerprint".to_string()
                    }
                    None => "the same tokens, recorded otherwise".to_string(),
                };
                details.push(format!(
                    "answer {i} ({} at slot {}): recorded {} tokens ended {} fingerprint {}, ran {} tokens ended {} fingerprint {}; {first}",
                    a.conversation,
                    a.request_slot,
                    a.tokens.len(),
                    a.ended,
                    hex::encode(&a.fingerprint[..8]),
                    ran.tokens.len(),
                    ran.ended,
                    hex::encode(&ran.fingerprint[..8]),
                ));
            }
            Ok(_) => {}
        }
    }
    details
}

// ----- the queue -----

/// What the lane tells subscribers (`laneSubscribe`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LaneEvent {
    /// A token of an answer being written: not on chain yet.
    Token {
        conversation: Pubkey,
        request_slot: Slot,
        index: u32,
        token: u32,
    },
    /// The answer is in the block at `slot`.
    Answered {
        conversation: Pubkey,
        request_slot: Slot,
        slot: Slot,
        tokens: Vec<u32>,
        ended: u8,
    },
    /// The request expired in the block at `slot`, refunded.
    Expired {
        conversation: Pubkey,
        request_slot: Slot,
        slot: Slot,
    },
}

impl LaneEvent {
    pub fn conversation(&self) -> &Pubkey {
        match self {
            LaneEvent::Token { conversation, .. }
            | LaneEvent::Answered { conversation, .. }
            | LaneEvent::Expired { conversation, .. } => conversation,
        }
    }
}

/// A request: its conversation and the slot of its Ask.
type RequestKey = (Pubkey, Slot);

/// Where a waiting request is.
#[derive(Debug, Clone)]
enum Status {
    Queued(Conversation),
    Running,
    Ready(Answer),
    /// The engine couldn't run it: it waits to expire.
    Failed,
}

/// A request in the queue, as `getLaneQueue` shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueueEntry {
    pub conversation: Pubkey,
    pub request_slot: Slot,
    /// "queued", "running", "ready" or "failed".
    pub status: &'static str,
    pub positions: u64,
}

struct Queue {
    /// Waiting requests by (Ask slot, conversation): the order they run and land in.
    waiting: BTreeMap<(Slot, Pubkey), Status>,
    /// Each conversation's waiting request.
    by_conversation: HashMap<Pubkey, Slot>,
    traces: VecDeque<(RequestKey, Arc<Vec<TraceStep>>)>,
    /// Threads looking for work.
    idle: usize,
    stop: bool,
}

/// How many of `queued` requests a thread takes when `idle` threads, itself included, are
/// looking for work: an even share, so that a few questions asked together don't pile onto one
/// card beside idle ones.
fn share(queued: usize, idle: usize) -> usize {
    queued.div_ceil(idle.max(1)).min(MAX_BATCH)
}

/// The requests waiting on this chain, and the threads that run them.
pub struct Lane {
    runner: Arc<Runner>,
    rules: Rules,
    queue: Mutex<Queue>,
    work: Condvar,
    events: broadcast::Sender<Arc<LaneEvent>>,
}

impl Lane {
    pub fn new(runner: Arc<Runner>, rules: Rules) -> Arc<Lane> {
        Arc::new(Lane {
            runner,
            rules,
            queue: Mutex::new(Queue {
                waiting: BTreeMap::new(),
                by_conversation: HashMap::new(),
                traces: VecDeque::new(),
                idle: 0,
                stop: false,
            }),
            work: Condvar::new(),
            events: broadcast::channel(4_096).0,
        })
    }

    fn queue(&self) -> MutexGuard<'_, Queue> {
        self.queue.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn runner(&self) -> &Arc<Runner> {
        &self.runner
    }

    pub fn rules(&self) -> Rules {
        self.rules
    }

    pub fn subscribe(&self) -> broadcast::Receiver<Arc<LaneEvent>> {
        self.events.subscribe()
    }

    /// Queue every waiting request in `rollup`'s state (when the node starts).
    pub fn scan(&self, rollup: &neuron_sequencer::Rollup) {
        let mut found = Vec::new();
        rollup.scan_accounts(|key, account| {
            if *account.owner() == lane::PROGRAM_ID {
                if let Some(c) = Conversation::unpack(account.data()).filter(|c| c.waiting) {
                    found.push((*key, c));
                }
            }
        });
        let n = found.len();
        for (key, c) in found {
            self.note(key, Some(c));
        }
        if n > 0 {
            info!("lane: {n} requests waiting");
        }
    }

    /// What the queue knows about `conversation` now: waiting on a request (`Some`, waiting),
    /// or not (anything else). A request it no longer waits on leaves the queue.
    fn note(&self, conversation: Pubkey, now: Option<Conversation>) {
        let mut q = self.queue();
        let waiting_on = now.as_ref().filter(|c| c.waiting).map(|c| c.request_slot);
        if let Some(&slot) = q.by_conversation.get(&conversation) {
            if Some(slot) == waiting_on {
                return;
            }
            q.waiting.remove(&(slot, conversation));
            q.by_conversation.remove(&conversation);
        }
        if let (Some(slot), Some(c)) = (waiting_on, now) {
            q.waiting.insert((slot, conversation), Status::Queued(c));
            q.by_conversation.insert(conversation, slot);
            self.work.notify_one();
        }
    }

    /// After a block: the requests its transactions made or ended, and the answers and
    /// expiries it recorded. `account(key)` reads the chain after the block.
    pub fn after_block(
        &self,
        block: &neuron_sequencer::Block,
        keys: impl IntoIterator<Item = Pubkey>,
        refused: &[Refused],
        account: impl Fn(&Pubkey) -> Option<Conversation>,
    ) {
        for r in refused {
            warn!(
                "lane: the block at slot {} left out {}: {}",
                block.slot, r.what, r.reason
            );
            let Named::Request {
                conversation,
                request_slot,
            } = r.what
            else {
                continue;
            };
            let mut q = self.queue();
            if q.waiting.remove(&(request_slot, conversation)).is_some() {
                q.by_conversation.remove(&conversation);
            }
        }
        let mut seen = std::collections::HashSet::new();
        let done = block
            .lane
            .answers
            .iter()
            .map(|a| a.conversation)
            .chain(block.lane.expired.iter().map(|e| e.conversation));
        for key in done.chain(keys) {
            if seen.insert(key) {
                self.note(key, account(&key));
            }
        }
        for a in &block.lane.answers {
            let _ = self.events.send(Arc::new(LaneEvent::Answered {
                conversation: a.conversation,
                request_slot: a.request_slot,
                slot: block.slot,
                tokens: a.tokens.clone(),
                ended: a.ended,
            }));
        }
        for e in &block.lane.expired {
            let _ = self.events.send(Arc::new(LaneEvent::Expired {
                conversation: e.conversation,
                request_slot: e.request_slot,
                slot: block.slot,
            }));
        }
    }

    /// Whether an answer is ready for the next block.
    pub fn has_ready(&self) -> bool {
        self.queue()
            .waiting
            .values()
            .any(|s| matches!(s, Status::Ready(_)))
    }

    /// The lane's work for the block at `slot`: requests that have waited `expiry_slots` with
    /// no answer, then ready answers in the order their Asks landed, while they fit the
    /// block's `max_positions`. They stay queued until the block is in (`after_block`).
    pub fn take_work(&self, slot: Slot) -> LaneWork {
        let q = self.queue();
        let mut work = LaneWork::default();
        let mut positions = 0u64;
        for (&(request_slot, conversation), status) in &q.waiting {
            match status {
                Status::Ready(a) if request_slot < slot => {
                    if positions + a.positions() <= self.rules.max_positions {
                        positions += a.positions();
                        work.answers.push(a.clone());
                    }
                }
                _ if slot >= request_slot.saturating_add(self.rules.expiry_slots) => {
                    work.expired.push(Expired {
                        conversation,
                        request_slot,
                    });
                }
                _ => {}
            }
        }
        work
    }

    /// The waiting requests, in the order they run.
    pub fn entries(&self) -> Vec<QueueEntry> {
        let q = self.queue();
        q.waiting
            .iter()
            .map(|(&(request_slot, conversation), status)| {
                let (status, positions) = match status {
                    Status::Queued(c) => ("queued", c.read as u64 + c.max_new as u64),
                    Status::Running => ("running", 0),
                    Status::Ready(a) => ("ready", a.positions()),
                    Status::Failed => ("failed", 0),
                };
                QueueEntry {
                    conversation,
                    request_slot,
                    status,
                    positions,
                }
            })
            .collect()
    }

    /// The work trace of a recent answer this node wrote.
    pub fn trace(&self, conversation: &Pubkey, request_slot: Slot) -> Option<Arc<Vec<TraceStep>>> {
        self.queue()
            .traces
            .iter()
            .rev()
            .find(|(k, _)| *k == (*conversation, request_slot))
            .map(|(_, t)| t.clone())
    }

    /// Stop the engine's threads (each after the batch it is running).
    pub fn stop(&self) {
        self.queue().stop = true;
        self.work.notify_all();
    }

    /// The threads that run queued requests, one for each copy of a model the node runs, each
    /// taking its share of the oldest, up to `MAX_BATCH`.
    pub fn spawn(self: &Arc<Self>) -> Vec<JoinHandle<()>> {
        (0..self.runner.copies())
            .map(|i| {
                let lane = self.clone();
                std::thread::Builder::new()
                    .name(format!("lane-{i}"))
                    .spawn(move || {
                        while let Some(batch) = lane.next_batch() {
                            lane.run_batch(batch);
                        }
                    })
                    .expect("spawn a lane thread")
            })
            .collect()
    }

    /// Waits for requests and takes a share of them. `None` once the lane is stopped.
    fn next_batch(&self) -> Option<Vec<Request>> {
        let mut q = self.queue();
        q.idle += 1;
        let queued = loop {
            if q.stop {
                q.idle -= 1;
                return None;
            }
            let queued = q
                .waiting
                .values()
                .filter(|s| matches!(s, Status::Queued(_)))
                .count();
            if queued > 0 {
                break queued;
            }
            q = self.work.wait(q).unwrap_or_else(|e| e.into_inner());
        };
        let take = share(queued, q.idle);
        q.idle -= 1;
        let mut batch = Vec::with_capacity(take);
        for (&(_, conversation), status) in q.waiting.iter_mut() {
            if batch.len() == take {
                break;
            }
            if matches!(status, Status::Queued(_)) {
                let Status::Queued(c) = std::mem::replace(status, Status::Running) else {
                    unreachable!()
                };
                batch.push(Request {
                    conversation,
                    state: c,
                });
            }
        }
        if queued > take {
            self.work.notify_one();
        }
        Some(batch)
    }

    fn run_batch(&self, batch: Vec<Request>) {
        let started = Instant::now();
        let events = &self.events;
        let mut counts = vec![0u32; batch.len()];
        let keys: Vec<(Pubkey, Slot)> = batch
            .iter()
            .map(|r| (r.conversation, r.state.request_slot))
            .collect();
        let results = self.runner.run_batch(&batch, |i, token| {
            let (conversation, request_slot) = keys[i];
            let _ = events.send(Arc::new(LaneEvent::Token {
                conversation,
                request_slot,
                index: counts[i],
                token,
            }));
            counts[i] += 1;
        });
        let written: u32 = counts.iter().sum();
        info!(
            "lane: {} requests, {written} tokens written in {:.1?}",
            batch.len(),
            started.elapsed()
        );
        let mut q = self.queue();
        for (r, result) in batch.iter().zip(results) {
            let key = (r.state.request_slot, r.conversation);
            let Some(status) = q.waiting.get_mut(&key) else {
                continue;
            };
            if !matches!(status, Status::Running) {
                continue;
            }
            match result {
                Ok(w) => {
                    *status = Status::Ready(w.answer);
                    q.traces
                        .push_back(((r.conversation, r.state.request_slot), Arc::new(w.trace)));
                    while q.traces.len() > TRACES_KEPT {
                        q.traces.pop_front();
                    }
                }
                Err(e) => {
                    warn!(
                        "lane: can't run the {} request at slot {}: {e}",
                        r.conversation, r.state.request_slot
                    );
                    *status = Status::Failed;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn idle_threads_share_what_is_queued() {
        assert_eq!(share(1, 11), 1);
        assert_eq!(share(22, 11), 2);
        assert_eq!(share(23, 11), 3);
        assert_eq!(share(5, 1), 5);
        assert_eq!(
            share(500, 11),
            MAX_BATCH,
            "never more than a copy runs at once"
        );
    }
}
