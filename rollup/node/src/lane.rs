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
//! Operators' machines can write answers too (`[lane.outside]`, `crate::outside`,
//! docs/outside-cards.md). The queue gives such a machine requests when it asks, for a limited
//! time. What it sends back isn't believed: one of this node's own cards reads the answer again
//! in one pass ([`Runner::read_again`]), and only an answer that is the model's to the byte is
//! ready for a block. A wrong or late one goes back in the queue for another card.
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
    crate::{config::LaneConfig, genesis::Genesis, outside::Outside},
    anyhow::{bail, Result},
    log::{info, warn},
    neuron_llm_core::layout::{
        Config, Model, Sampling, Session, SessionLayout, SessionShape, DONE_EOS, DONE_FULL,
        DONE_LIMIT,
    },
    neuron_llm_engine::{
        pool::{self, Place},
        Claim, EngineError, Next, Options, Pool, Text, Wrong,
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
        time::{Duration, Instant},
    },
    tokio::sync::{broadcast, futures::Notified, Notify},
};

/// The most requests one copy of a model runs at once.
pub const MAX_BATCH: usize = 16;
/// The most requests one operator's key holds at a time: four cards' worth.
pub const MAX_HELD: usize = 4 * MAX_BATCH;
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

/// `answer` at the end of `question`'s words, as a text to read in one pass
/// (`neuron_llm_engine::reread`): its one claim is the answer. `None` when the answer says it
/// ended in a way none does.
pub fn answer_text(question: &Conversation, answer: &Answer) -> Option<Text> {
    let ended = match answer.ended {
        ENDED_TURN => DONE_EOS,
        ENDED_FULL => DONE_FULL,
        ENDED_LIMIT => DONE_LIMIT,
        _ => return None,
    };
    Some(Text {
        tokens: question
            .tokens
            .iter()
            .chain(&answer.tokens)
            .copied()
            .collect(),
        max_seq: question.capacity as usize,
        temp_q16: question.temp_q16,
        min_p_q16: question.min_p_q16,
        repeat_q16: question.repeat_q16,
        repeat_window: question.repeat_window as usize,
        claims: vec![Claim {
            from: question.tokens.len(),
            len: answer.tokens.len(),
            max_new: question.max_new as usize,
            ended,
            rng: question.rng,
            rng_after: answer.rng,
        }],
    })
}

/// How an answer differs from what the model writes for its request.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Differs {
    /// A word, where it stops, or the sampling state after it.
    Text(Wrong),
    /// The words are the model's, and the fingerprint isn't that of the work that writes them.
    Fingerprint,
}

impl std::fmt::Display for Differs {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let next = |n: &Next| match n {
            Next::Word(token) => format!("token {token}"),
            Next::End(_) => "the end".to_string(),
        };
        match self {
            Differs::Text(Wrong::At {
                word,
                claimed,
                model,
            }) => write!(
                f,
                "word {} is {}, and the model writes {}",
                word + 1,
                next(claimed),
                next(model)
            ),
            Differs::Text(Wrong::Rng { .. }) => {
                f.write_str("the words are the model's, and the sampling state after them isn't")
            }
            Differs::Fingerprint => {
                f.write_str("the words are the model's, and the work's fingerprint isn't")
            }
        }
    }
}

/// What reading an answer again found.
#[derive(Debug, Clone)]
pub struct Reading {
    /// `None`: it is what the model writes for the request, to the byte.
    pub differs: Option<Differs>,
    /// The model's picks, as the trace of an answer written here has them: all of them for an
    /// answer that is the model's, and up to the first that differs for one that isn't.
    pub trace: Vec<TraceStep>,
}

/// Why `answer` can't be the answer to the request `question` waits on, whatever the model
/// writes. It costs nothing to see, so it is looked at before a card reads the answer.
pub fn misshapen(question: &Conversation, answer: &Answer) -> Option<&'static str> {
    let room = (question.capacity as usize).saturating_sub(question.tokens.len());
    if !matches!(answer.ended, ENDED_TURN | ENDED_FULL | ENDED_LIMIT) {
        Some("it ends in a way no answer does")
    } else if answer.tokens.len() > room {
        Some("it has more words than the conversation has room for")
    } else if question.max_new != 0 && answer.tokens.len() > question.max_new as usize {
        Some("it has more words than were asked for")
    } else if answer.tokens.iter().any(|&t| t >= question.vocab) {
        Some("it has a word the model doesn't have")
    } else if (answer.positions_read, answer.positions_written as usize)
        != (question.read, answer.tokens.len())
    {
        Some("it counts other positions than the request read and the answer wrote")
    } else {
        None
    }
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

    /// Reads `model` and starts its copies now, so the first request for it doesn't wait for
    /// that.
    pub fn warm(&self, model: &Pubkey) -> Result<(), String> {
        self.load(model).map(|_| ())
    }

    /// Reads answers again, each with the request it is said to answer, those for one model in
    /// one pass on one of its copies (`Pool::reread`): is this what the model writes? It takes a
    /// fraction of the work of writing them and leaves the kept sessions alone. An answer that
    /// can't be read gets the reason.
    pub fn read_again(&self, sent: &[(&Request, &Answer)]) -> Vec<Result<Reading, String>> {
        let mut out: Vec<Option<Result<Reading, String>>> = (0..sent.len()).map(|_| None).collect();
        let mut by_model: BTreeMap<Pubkey, Vec<usize>> = BTreeMap::new();
        for (i, (r, a)) in sent.iter().enumerate() {
            if (a.conversation, a.request_slot) != (r.conversation, r.state.request_slot) {
                out[i] = Some(Err("it answers another request".into()));
            } else {
                by_model.entry(r.state.model).or_default().push(i);
            }
        }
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
            let (mut which, mut texts) = (Vec::new(), Vec::new());
            for i in indices {
                let (r, a) = sent[i];
                match answer_text(&r.state, a) {
                    Some(text) => {
                        which.push(i);
                        texts.push(text);
                    }
                    None => out[i] = Some(Err(format!("an answer can't end {}", a.ended))),
                }
            }
            // A text the engine can't read stops the pass for all of them: it is left out, and
            // the others are read.
            while !texts.is_empty() {
                let mut fingerprints: Vec<[u8; 32]> = which
                    .iter()
                    .map(|&i| fingerprint_start(&sent[i].1.conversation, sent[i].1.request_slot))
                    .collect();
                let mut traces: Vec<Vec<TraceStep>> = vec![Vec::new(); texts.len()];
                let found = loaded.pool.reread(&texts, |_, p| {
                    let h = fingerprint_step(&fingerprints[p.session], p.pos, p.token, p.residual);
                    fingerprints[p.session] = h;
                    traces[p.session].push(TraceStep {
                        pos: p.pos as u32,
                        token: p.token,
                        written: p.written,
                        fingerprint: h,
                    });
                });
                loaded.report_lost();
                match found {
                    Ok(found) => {
                        for (k, &i) in which.iter().enumerate() {
                            let differs = found.claims[k][0].map(Differs::Text).or_else(|| {
                                (fingerprints[k] != sent[i].1.fingerprint)
                                    .then_some(Differs::Fingerprint)
                            });
                            out[i] = Some(Ok(Reading {
                                differs,
                                trace: std::mem::take(&mut traces[k]),
                            }));
                        }
                        break;
                    }
                    Err(EngineError::BadSession(k)) => {
                        out[which[k]] =
                            Some(Err("it can't be a conversation with this model".into()));
                        which.remove(k);
                        texts.remove(k);
                    }
                    Err(e) => {
                        for &i in &which {
                            out[i] = Some(Err(format!("the engine: {e:?}")));
                        }
                        break;
                    }
                }
            }
        }
        out.into_iter()
            .map(|o| o.expect("every answer has a result"))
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
pub type RequestKey = (Pubkey, Slot);

/// Where a waiting request is.
#[derive(Debug, Clone)]
enum Status {
    Queued(Conversation),
    /// On one of this node's cards.
    Running,
    /// With the machine of the operator `key`, until `until`.
    Out {
        state: Conversation,
        key: Pubkey,
        until: Instant,
    },
    /// That machine sent `answer`. No card of this node's has read it yet.
    Sent {
        state: Conversation,
        answer: Answer,
        key: Pubkey,
    },
    /// One of this node's cards is reading an operator's answer to it.
    Reading,
    Ready(Answer),
    /// The engine couldn't run it: it waits to expire.
    Failed,
}

/// A waiting request.
struct Entry {
    status: Status,
    /// The words of its answer sent to subscribers so far, whoever wrote them.
    told: Vec<u32>,
    /// Operators' keys that had it and were late or wrong: it isn't given to them again.
    spent: Vec<Pubkey>,
}

impl Entry {
    /// A request an operator's machine has, or has answered, is queued again for another card.
    fn requeue(&mut self) {
        self.status = match std::mem::replace(&mut self.status, Status::Failed) {
            Status::Out { state, .. } | Status::Sent { state, .. } => Status::Queued(state),
            other => other,
        };
    }
}

/// A request in the queue, as `getLaneQueue` shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueueEntry {
    pub conversation: Pubkey,
    pub request_slot: Slot,
    /// "queued", "running" (on one of this node's cards), "out" (with an operator's machine),
    /// "reading" (an operator's answer, until one of this node's cards has read it), "ready" or
    /// "failed".
    pub status: &'static str,
    pub positions: u64,
}

struct Queue {
    /// Waiting requests by (Ask slot, conversation): the order they run and land in.
    waiting: BTreeMap<(Slot, Pubkey), Entry>,
    /// Each conversation's waiting request.
    by_conversation: HashMap<Pubkey, Slot>,
    traces: VecDeque<(RequestKey, Arc<Vec<TraceStep>>)>,
    /// This node's threads looking for requests to write.
    idle: usize,
    /// Operators' machines waiting for requests to write.
    callers: usize,
    /// The node is shutting down: operators' machines get no more requests.
    closed: bool,
    stop: bool,
}

impl Queue {
    fn keep_trace(&mut self, request: RequestKey, trace: Vec<TraceStep>) {
        self.traces.push_back((request, Arc::new(trace)));
        while self.traces.len() > TRACES_KEPT {
            self.traces.pop_front();
        }
    }
}

/// How many of `queued` requests a thread takes when `idle` threads, itself included, are
/// looking for work: an even share, so that a few questions asked together don't pile onto one
/// card beside idle ones.
fn share(queued: usize, idle: usize) -> usize {
    queued.div_ceil(idle.max(1)).min(MAX_BATCH)
}

/// A request for an operator's machine to write.
#[derive(Debug, Clone)]
pub struct Job {
    pub conversation: Pubkey,
    /// The conversation as it waits.
    pub state: Conversation,
    /// What is left of the machine's time for it.
    pub within: Duration,
}

/// What became of an answer an operator's machine sent.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Taken {
    /// It waits for one of this node's cards to read it.
    Yes,
    /// The request isn't that machine's: its time was up, the request is gone from the queue, or
    /// the node has restarted since.
    NotYours,
    /// It can't be an answer to the request ([`misshapen`]), and counts as a wrong one.
    Wrong,
}

/// An operator's answer, taken from the queue to be read again.
struct Sent {
    request: Request,
    answer: Answer,
    key: Pubkey,
}

/// What one of the lane's threads does next.
enum Work {
    Write(Vec<Request>),
    Read(Vec<Sent>),
}

/// An operator's machine waiting for requests. It is counted while this lives, so that the
/// machines waiting share what is queued.
pub struct Caller<'a>(&'a Lane);

impl Drop for Caller<'_> {
    fn drop(&mut self) {
        self.0.queue().callers -= 1;
    }
}

/// The requests waiting on this chain, and the threads that run them.
pub struct Lane {
    runner: Arc<Runner>,
    rules: Rules,
    /// The operators whose machines write for this node, when it takes any.
    outside: Option<Outside>,
    queue: Mutex<Queue>,
    /// Wakes this node's threads: there is a request to write or an answer to read again.
    work: Condvar,
    /// Wakes the operators' machines that wait for requests.
    asked: Notify,
    events: broadcast::Sender<Arc<LaneEvent>>,
}

impl Lane {
    pub fn new(runner: Arc<Runner>, rules: Rules, outside: Option<Outside>) -> Arc<Lane> {
        Arc::new(Lane {
            runner,
            rules,
            outside,
            queue: Mutex::new(Queue {
                waiting: BTreeMap::new(),
                by_conversation: HashMap::new(),
                traces: VecDeque::new(),
                idle: 0,
                callers: 0,
                closed: false,
                stop: false,
            }),
            work: Condvar::new(),
            asked: Notify::new(),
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

    /// The operators whose machines write for this node, when it takes any (`[lane.outside]`).
    pub fn outside(&self) -> Option<&Outside> {
        self.outside.as_ref()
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

    /// Whoever can write a request that has just been queued looks for it.
    fn wake(&self) {
        self.work.notify_all();
        self.asked.notify_waiters();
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
            q.waiting.insert(
                (slot, conversation),
                Entry {
                    status: Status::Queued(c),
                    told: Vec::new(),
                    spent: Vec::new(),
                },
            );
            q.by_conversation.insert(conversation, slot);
            self.work.notify_one();
            self.asked.notify_waiters();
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
            .any(|e| matches!(e.status, Status::Ready(_)))
    }

    /// The lane's work for the block at `slot`: requests that have waited `expiry_slots` with
    /// no answer, then ready answers in the order their Asks landed, while they fit the
    /// block's `max_positions`. They stay queued until the block is in (`after_block`).
    pub fn take_work(&self, slot: Slot) -> LaneWork {
        let q = self.queue();
        let mut work = LaneWork::default();
        let mut positions = 0u64;
        for (&(request_slot, conversation), entry) in &q.waiting {
            match &entry.status {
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
        let asked = |c: &Conversation| c.read as u64 + c.max_new as u64;
        let q = self.queue();
        q.waiting
            .iter()
            .map(|(&(request_slot, conversation), entry)| {
                let (status, positions) = match &entry.status {
                    Status::Queued(c) => ("queued", asked(c)),
                    Status::Running => ("running", 0),
                    Status::Out { state, .. } => ("out", asked(state)),
                    Status::Sent { answer, .. } => ("reading", answer.positions()),
                    Status::Reading => ("reading", 0),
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

    /// The work trace of a recent answer: the picks of the card that wrote it here, or of the one
    /// that read an operator's answer again.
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
        self.wake();
    }

    /// Sends subscribers the `index`th word of the answer being written to a request, unless
    /// they have it. A word that differs from the one sent for its place takes that place, and
    /// the words sent after it are dropped: the machine that wrote them was wrong, and the answer
    /// is being written again.
    fn tell(
        &self,
        q: &mut Queue,
        (conversation, request_slot): RequestKey,
        index: u32,
        token: u32,
    ) {
        let Some(entry) = q.waiting.get_mut(&(request_slot, conversation)) else {
            return;
        };
        let at = index as usize;
        match entry.told.get(at) {
            Some(&told) if told == token => return,
            Some(_) => entry.told.truncate(at),
            None if at > entry.told.len() => return,
            None => {}
        }
        entry.told.push(token);
        let _ = self.events.send(Arc::new(LaneEvent::Token {
            conversation,
            request_slot,
            index,
            token,
        }));
    }

    // ----- operators' machines -----

    /// An operator's machine starts waiting for requests.
    pub fn caller(&self) -> Caller<'_> {
        self.queue().callers += 1;
        Caller(self)
    }

    /// Resolves when a request joins the queue, or the queue closes to operators' machines. Take
    /// it before looking ([`Lane::hand_out`]), so that what happens in between isn't missed.
    pub fn asked(&self) -> Notified<'_> {
        self.asked.notified()
    }

    /// The node is shutting down. Operators' machines get no more requests, and the calls they
    /// hold open for some end now: a server waits for its open calls before it closes.
    pub fn close(&self) {
        self.queue().closed = true;
        self.asked.notify_waiters();
    }

    /// Whether [`Lane::close`] has been called.
    pub fn is_closed(&self) -> bool {
        self.queue().closed
    }

    /// Requests whose machine has run out of time go back in the queue, for another card.
    fn reclaim(&self, q: &mut Queue, now: Instant) {
        let Some(outside) = &self.outside else {
            return;
        };
        let mut back = false;
        for (&(request_slot, conversation), entry) in q.waiting.iter_mut() {
            let key = match &entry.status {
                Status::Out { key, until, .. } if *until <= now => *key,
                _ => continue,
            };
            warn!(
                "lane: operator {key} is late with the {conversation} request at slot {request_slot}: \
                 it goes to another card"
            );
            outside.late(&key);
            entry.spent.push(key);
            entry.requeue();
            back = true;
        }
        if back {
            self.wake();
        }
    }

    /// The requests a key still holds go back in the queue: it has had its last chance.
    fn take_back(&self, q: &mut Queue, key: &Pubkey) {
        for entry in q.waiting.values_mut() {
            if matches!(&entry.status, Status::Out { key: k, .. } if k == key) {
                entry.spent.push(*key);
                entry.requeue();
            }
        }
    }

    /// What the machine of the operator `key` gets when it has room for `room` more requests and
    /// holds `models`: its share of the oldest queued for those models. Each is its own until the
    /// time it comes with is up.
    ///
    /// With `holding`, the requests it says it is writing, those it was given before that aren't
    /// among them come first: they were lost on the way to it. One it has no room for goes back
    /// in the queue for another card, and isn't counted against the key. That is also how a
    /// machine that leaves gives back what it had: no room, and nothing held.
    pub fn hand_out(
        &self,
        key: &Pubkey,
        models: &[Pubkey],
        room: usize,
        holding: Option<&[RequestKey]>,
    ) -> Vec<Job> {
        let Some(outside) = &self.outside else {
            return Vec::new();
        };
        let now = Instant::now();
        let mut q = self.queue();
        // Looked at with the queue held, as it is when a key's last chance goes: a machine that
        // was waiting for work when that happened gets none.
        if q.closed || outside.is_out(key) {
            return Vec::new();
        }
        self.reclaim(&mut q, now);
        let mut jobs = Vec::new();
        let (mut held, mut back) = (0, false);
        for (&(request_slot, conversation), entry) in q.waiting.iter_mut() {
            let Status::Out {
                state,
                key: k,
                until,
            } = &entry.status
            else {
                continue;
            };
            if k != key {
                continue;
            }
            if holding.is_none_or(|h| h.contains(&(conversation, request_slot))) {
                held += 1;
            } else if jobs.len() < room {
                held += 1;
                jobs.push(Job {
                    conversation,
                    state: state.clone(),
                    within: until.saturating_duration_since(now),
                });
            } else {
                entry.requeue();
                back = true;
            }
        }
        if back {
            self.wake();
        }
        let open = |entry: &Entry| {
            matches!(&entry.status, Status::Queued(c) if models.contains(&c.model))
                && !entry.spent.contains(key)
        };
        let queued = q.waiting.values().filter(|e| open(e)).count();
        let take = share(queued, q.callers)
            .min(room - jobs.len())
            .min(MAX_HELD.saturating_sub(held));
        for (&(_, conversation), entry) in q.waiting.iter_mut().filter(|(_, e)| open(e)).take(take)
        {
            let Status::Queued(state) = std::mem::replace(&mut entry.status, Status::Failed) else {
                unreachable!()
            };
            let within = outside.time_for(&state);
            jobs.push(Job {
                conversation,
                state: state.clone(),
                within,
            });
            entry.status = Status::Out {
                state,
                key: *key,
                until: now + within,
            };
        }
        if take > 0 {
            // This node's idle threads wait no longer than the new requests' time.
            self.work.notify_all();
        }
        jobs
    }

    /// Words the machine of the operator `key` has written of a request it holds, from the
    /// `from`th of the answer on: subscribers get them as not on chain. `false` when the request
    /// isn't that machine's.
    pub fn hear(
        &self,
        key: &Pubkey,
        (conversation, request_slot): RequestKey,
        from: u32,
        tokens: &[u32],
    ) -> bool {
        let mut q = self.queue();
        let Some(entry) = q.waiting.get(&(request_slot, conversation)) else {
            return false;
        };
        let room = match &entry.status {
            Status::Out { state, key: k, .. } if k == key => {
                (state.capacity as usize).saturating_sub(state.tokens.len())
            }
            _ => return false,
        };
        for (index, &token) in (from as usize..room).zip(tokens) {
            self.tell(&mut q, (conversation, request_slot), index as u32, token);
        }
        true
    }

    /// An answer from the machine of the operator `key`. One that is its to give waits for a card
    /// of this node's to read it again, and isn't used before.
    pub fn take_answer(&self, key: &Pubkey, answer: Answer) -> Taken {
        let Some(outside) = &self.outside else {
            return Taken::NotYours;
        };
        let mut q = self.queue();
        self.reclaim(&mut q, Instant::now());
        let Some(entry) = q
            .waiting
            .get_mut(&(answer.request_slot, answer.conversation))
        else {
            return Taken::NotYours;
        };
        let state = match std::mem::replace(&mut entry.status, Status::Failed) {
            Status::Out { state, key: k, .. } if k == *key => state,
            other => {
                entry.status = other;
                return Taken::NotYours;
            }
        };
        if let Some(why) = misshapen(&state, &answer) {
            warn!(
                "lane: operator {key} sent what can't be an answer to the {} request at slot {}: {why}",
                answer.conversation, answer.request_slot
            );
            entry.spent.push(*key);
            entry.status = Status::Queued(state);
            if outside.wrong(key) {
                self.take_back(&mut q, key);
            }
            self.wake();
            return Taken::Wrong;
        }
        entry.status = Status::Sent {
            state,
            answer,
            key: *key,
        };
        self.work.notify_one();
        Taken::Yes
    }

    // ----- this node's cards -----

    /// The threads that work the queue, one for each copy of a model the node runs. Each reads
    /// again the answers operators' machines have sent, or takes its share of the oldest requests
    /// to write, up to `MAX_BATCH` at a time.
    pub fn spawn(self: &Arc<Self>) -> Vec<JoinHandle<()>> {
        (0..self.runner.copies())
            .map(|i| {
                let lane = self.clone();
                std::thread::Builder::new()
                    .name(format!("lane-{i}"))
                    .spawn(move || {
                        while let Some(work) = lane.next_work() {
                            match work {
                                Work::Write(batch) => lane.run_batch(batch),
                                Work::Read(sent) => lane.read_batch(sent),
                            }
                        }
                        lane.keep_standing();
                    })
                    .expect("spawn a lane thread")
            })
            .collect()
    }

    /// What the operators' keys have done goes to disk from here, never from the block loop.
    fn keep_standing(&self) {
        if let Some(outside) = &self.outside {
            outside.save();
        }
    }

    /// Waits for work and takes some. `None` once the lane is stopped.
    fn next_work(&self) -> Option<Work> {
        // Whether this node's cards write, or only read what operators' machines wrote.
        let writes = self.outside.as_ref().is_none_or(|o| o.writes_here());
        let mut q = self.queue();
        loop {
            if q.stop {
                return None;
            }
            let now = Instant::now();
            self.reclaim(&mut q, now);
            // An answer to read comes first: it is nearer to a block than anything not written.
            let mut sent = Vec::new();
            for (&(_, conversation), entry) in q.waiting.iter_mut() {
                if sent.len() == MAX_BATCH {
                    break;
                }
                if matches!(entry.status, Status::Sent { .. }) {
                    let Status::Sent { state, answer, key } =
                        std::mem::replace(&mut entry.status, Status::Reading)
                    else {
                        unreachable!()
                    };
                    sent.push(Sent {
                        request: Request {
                            conversation,
                            state,
                        },
                        answer,
                        key,
                    });
                }
            }
            if !sent.is_empty() {
                return Some(Work::Read(sent));
            }
            let queued = q
                .waiting
                .values()
                .filter(|e| matches!(e.status, Status::Queued(_)))
                .count();
            if writes && queued > 0 {
                let take = share(queued, q.idle + 1);
                let mut batch = Vec::with_capacity(take);
                for (&(_, conversation), entry) in q.waiting.iter_mut() {
                    if batch.len() == take {
                        break;
                    }
                    if matches!(entry.status, Status::Queued(_)) {
                        let Status::Queued(state) =
                            std::mem::replace(&mut entry.status, Status::Running)
                        else {
                            unreachable!()
                        };
                        batch.push(Request {
                            conversation,
                            state,
                        });
                    }
                }
                if queued > take {
                    self.work.notify_one();
                }
                return Some(Work::Write(batch));
            }
            // Nothing to do: what the keys have done is put on disk while the queue is free.
            drop(q);
            self.keep_standing();
            q = self.queue();
            if q.stop {
                return None;
            }
            // Until there is work, or a machine's time for a request is up.
            let next = q
                .waiting
                .values()
                .filter_map(|e| match &e.status {
                    Status::Out { until, .. } => Some(*until),
                    _ => None,
                })
                .min();
            q.idle += usize::from(writes);
            q = match next {
                Some(until) => {
                    let wait = until.saturating_duration_since(Instant::now());
                    self.work
                        .wait_timeout(q, wait)
                        .unwrap_or_else(|e| e.into_inner())
                        .0
                }
                None => self.work.wait(q).unwrap_or_else(|e| e.into_inner()),
            };
            q.idle -= usize::from(writes);
        }
    }

    fn run_batch(&self, batch: Vec<Request>) {
        let started = Instant::now();
        let mut counts = vec![0u32; batch.len()];
        let keys: Vec<RequestKey> = batch
            .iter()
            .map(|r| (r.conversation, r.state.request_slot))
            .collect();
        let results = self.runner.run_batch(&batch, |i, token| {
            self.tell(&mut self.queue(), keys[i], counts[i], token);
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
            let request = (r.conversation, r.state.request_slot);
            let Some(entry) = q.waiting.get_mut(&(request.1, request.0)) else {
                continue;
            };
            if !matches!(entry.status, Status::Running) {
                continue;
            }
            match result {
                Ok(w) => {
                    entry.status = Status::Ready(w.answer);
                    q.keep_trace(request, w.trace);
                }
                Err(e) => {
                    warn!(
                        "lane: can't run the {} request at slot {}: {e}",
                        r.conversation, r.state.request_slot
                    );
                    entry.status = Status::Failed;
                }
            }
        }
    }

    /// Reads operators' answers again. One that is the model's is ready for a block. One that
    /// isn't counts against its key, and its request goes back in the queue for another card.
    fn read_batch(&self, sent: Vec<Sent>) {
        let outside = self
            .outside
            .as_ref()
            .expect("answers come only to a node that takes them");
        let started = Instant::now();
        let pairs: Vec<(&Request, &Answer)> =
            sent.iter().map(|s| (&s.request, &s.answer)).collect();
        let found = self.runner.read_again(&pairs);
        info!(
            "lane: {} answers from operators' machines read again in {:.1?}",
            sent.len(),
            started.elapsed()
        );
        let mut back = false;
        let mut q = self.queue();
        for (s, found) in sent.into_iter().zip(found) {
            let request = (s.request.conversation, s.request.state.request_slot);
            // Right or wrong, it is the key's answer, whatever has become of the request since.
            match &found {
                Ok(Reading { differs: None, .. }) => outside.right(&s.key),
                Ok(Reading {
                    differs: Some(how), ..
                }) => {
                    warn!(
                        "lane: operator {} sent a wrong answer to the {} request at slot {}: {how}",
                        s.key, request.0, request.1
                    );
                    if outside.wrong(&s.key) {
                        self.take_back(&mut q, &s.key);
                    }
                    back = true;
                }
                Err(e) => warn!(
                    "lane: can't read the answer to the {} request at slot {} again: {e}",
                    request.0, request.1
                ),
            }
            let Some(entry) = q.waiting.get_mut(&(request.1, request.0)) else {
                continue;
            };
            if !matches!(entry.status, Status::Reading) {
                continue;
            }
            match found {
                Ok(Reading {
                    differs: None,
                    trace,
                }) => {
                    entry.status = Status::Ready(s.answer);
                    q.keep_trace(request, trace);
                }
                Ok(_) => {
                    entry.spent.push(s.key);
                    entry.status = Status::Queued(s.request.state);
                }
                // Whatever an answer can do to be unreadable, `misshapen` refused when it came.
                // This is the request, or this node's cards: writing it here would fail as well.
                Err(_) => entry.status = Status::Failed,
            }
        }
        drop(q);
        if back {
            self.wake();
        }
        self.keep_standing();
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
