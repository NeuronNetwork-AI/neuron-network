//! Several engines, each with its own full copy of one model: one for every card of a rig.
//!
//! A session runs on one card from start to end of a run, and it doesn't matter which. Every
//! engine leaves the same bytes (see `check`), so spreading sessions over cards changes when an
//! answer is ready and never what it says. The cards can be of different makes and speeds.
//!
//! [`Pool::run_picks`] spreads a set of sessions: each free card takes the next few, so a
//! faster card takes more of them. [`Pool::run_on_one`] runs a batch on the first free card,
//! for a caller that keeps a queue of its own and wants its batches to finish on their own.
//!
//! A card can fail in the middle of a run. The pool then stops using it, says so
//! ([`Pool::lost`]), and runs its sessions again on another card from where they started. The
//! words already reported are not reported twice. If the second card's words differ from them,
//! the first card was writing wrong words before it failed, and the run is an error.

use crate::{engine::EngineError, Engine, Pick, Stats};
use neuron_llm_core::layout::Session;
use std::{
    collections::VecDeque,
    hash::{DefaultHasher, Hash, Hasher},
    panic::{catch_unwind, resume_unwind, AssertUnwindSafe},
    sync::{Condvar, Mutex, MutexGuard},
};

#[derive(Debug, Clone, PartialEq, Eq)]
enum State {
    Free,
    Busy,
    Lost(String),
}

/// Engines for the same model, and which of them are free.
pub struct Pool<'a> {
    engines: Vec<Engine<'a>>,
    states: Mutex<Vec<State>>,
    freed: Condvar,
    /// The most sessions a card runs at once.
    batch: usize,
}

/// Locks a mutex whose holder may have panicked: what these protect is whole at every step.
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// An engine taken from the pool, free again when this is dropped.
struct Lease<'p, 'a> {
    pool: &'p Pool<'a>,
    i: usize,
}

impl Lease<'_, '_> {
    fn lose(&self, why: &str) {
        lock(&self.pool.states)[self.i] = State::Lost(why.to_string());
        // Whoever waits for a card has to look again: this may have been the last one.
        self.pool.freed.notify_all();
    }
}

impl Drop for Lease<'_, '_> {
    fn drop(&mut self) {
        let mut s = lock(&self.pool.states);
        if s[self.i] == State::Busy {
            s[self.i] = State::Free;
            drop(s);
            self.pool.freed.notify_one();
        }
    }
}

/// A pick already reported, kept small: the token, and a hash of the residual it came from.
#[derive(Clone, Copy, PartialEq, Eq)]
struct Told(u32, u64);

impl Told {
    fn of(p: &Pick) -> Told {
        let mut h = DefaultHasher::new();
        p.residual.hash(&mut h);
        Told(p.token, h.finish())
    }
}

impl<'a> Pool<'a> {
    /// A pool of `engines`, all made for the same model. Each runs at most `batch` sessions at
    /// once.
    pub fn new(engines: Vec<Engine<'a>>, batch: usize) -> Pool<'a> {
        assert!(!engines.is_empty(), "a pool has at least one engine");
        assert!(engines.iter().all(|e| std::ptr::eq(e.model(), engines[0].model())), "a pool's engines run one model");
        let states = Mutex::new(vec![State::Free; engines.len()]);
        Pool { engines, states, freed: Condvar::new(), batch: batch.max(1) }
    }

    /// The engines, lost ones included.
    pub fn engines(&self) -> &[Engine<'a>] {
        &self.engines
    }

    /// How many engines still run.
    pub fn working(&self) -> usize {
        lock(&self.states).iter().filter(|s| !matches!(s, State::Lost(_))).count()
    }

    /// The engines that failed, and what each said.
    pub fn lost(&self) -> Vec<(usize, String)> {
        let states = lock(&self.states);
        states.iter().enumerate().filter_map(|(i, s)| if let State::Lost(why) = s { Some((i, why.clone())) } else { None }).collect()
    }

    /// The first free engine, waiting for one if they are all busy. An error once they have all
    /// failed.
    fn take(&self) -> Result<Lease<'_, 'a>, EngineError> {
        let mut s = lock(&self.states);
        loop {
            if let Some(i) = s.iter().position(|s| *s == State::Free) {
                s[i] = State::Busy;
                return Ok(Lease { pool: self, i });
            }
            if !s.contains(&State::Busy) {
                let why: Vec<String> = s.iter().filter_map(|s| if let State::Lost(w) = s { Some(w.clone()) } else { None }).collect();
                return Err(EngineError::Gpu(format!("every card has failed: {}", why.join("; "))));
            }
            s = self.freed.wait(s).unwrap_or_else(|e| e.into_inner());
        }
    }

    /// Runs `sessions` together on the first card that is free, as [`Engine::run_picks`] does.
    /// If the card fails, they run again on another.
    pub fn run_on_one(&self, sessions: &mut [&mut [u8]], mut on_pick: impl FnMut(Pick) + Send) -> Result<Stats, EngineError> {
        let cfg = self.engines[0].model().cfg;
        // Everything in front of the caches, to start again from. A card's run writes the caches
        // back only when it ends, so after one that failed they are as they were.
        let mut heads = Vec::with_capacity(sessions.len());
        for (i, buf) in sessions.iter_mut().enumerate() {
            let kv = Session::open(cfg, buf).map_err(|_| EngineError::BadSession(i))?.lay.kv;
            heads.push(buf[..kv].to_vec());
        }
        let mut told: Vec<Vec<Told>> = vec![Vec::new(); sessions.len()];
        loop {
            let lease = self.take()?;
            let engine = &self.engines[lease.i];
            let mut at = vec![0usize; sessions.len()];
            let mut wrong = None;
            let mut caller = None;
            let ran = catch_unwind(AssertUnwindSafe(|| {
                engine.run_picks(sessions, |p| {
                    let (s, now) = (p.session, Told::of(&p));
                    at[s] += 1;
                    if let Some(before) = told[s].get(at[s] - 1) {
                        if *before != now {
                            wrong.get_or_insert((s, p.pos));
                        }
                        return;
                    }
                    told[s].push(now);
                    // A panic of the caller's own is passed on, not blamed on the card.
                    if let Err(e) = catch_unwind(AssertUnwindSafe(|| on_pick(p))) {
                        caller = Some(e);
                        resume_unwind(Box::new(()));
                    }
                })
            }));
            if let Some(e) = caller {
                resume_unwind(e);
            }
            match ran {
                Ok(r) => {
                    // Stopping before a word already reported is a difference too.
                    if r.is_ok() && wrong.is_none() {
                        wrong = (0..at.len()).find(|&s| at[s] < told[s].len()).map(|s| (s, at[s]));
                    }
                    if let Some((s, pos)) = wrong {
                        return Err(EngineError::Gpu(format!("a card that failed had written other words for session {s} (seen at {pos})")));
                    }
                    return r;
                }
                // A processor engine that panics is a bug, and would panic again.
                Err(e) if engine.device().is_none() => resume_unwind(e),
                Err(e) => {
                    let why = e.downcast_ref::<String>().cloned().or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_else(|| "it stopped".into());
                    lease.lose(&format!("card {} ({}): {}", lease.i, engine.device().unwrap_or("?"), why.lines().next().unwrap_or("")));
                    for (buf, head) in sessions.iter_mut().zip(&heads) {
                        buf[..head.len()].copy_from_slice(head);
                    }
                }
            }
        }
    }

    /// Runs `sessions` over every card: the longest first, each card taking the next few as it
    /// comes free. `on_pick` hears every pick, in order for each session, with the session's
    /// index in `sessions`; picks of sessions on different cards come as they are made.
    pub fn run_picks(&self, sessions: &mut [&mut [u8]], on_pick: impl FnMut(Pick) + Send) -> Result<Stats, EngineError> {
        let cards = self.working().max(1);
        if cards == 1 && sessions.len() <= self.batch {
            return self.run_on_one(sessions, on_pick);
        }
        let cfg = self.engines[0].model().cfg;
        let mut queue: Vec<(usize, usize, &mut [u8])> = Vec::with_capacity(sessions.len());
        for (i, buf) in sessions.iter_mut().enumerate() {
            let ss = Session::open(cfg, buf).map_err(|_| EngineError::BadSession(i))?;
            // The positions it has left: what it may grow to, less where it stands.
            let end = if ss.stop_at() == 0 { ss.max_seq() } else { ss.stop_at().min(ss.max_seq()) };
            let left = if ss.done() != 0 { 0 } else { end.max(ss.n_tokens()) - ss.pos() };
            queue.push((left, i, &mut **buf));
        }
        queue.sort_by_key(|&(left, i, _)| (std::cmp::Reverse(left), i));
        let queue = Mutex::new(VecDeque::from(queue));
        let on_pick = Mutex::new(on_pick);
        let total = Mutex::new((Stats::default(), None::<EngineError>));
        std::thread::scope(|scope| {
            for _ in 0..cards {
                scope.spawn(|| loop {
                    let (ids, mut group): (Vec<usize>, Vec<&mut [u8]>) = {
                        let mut q = lock(&queue);
                        if q.is_empty() || lock(&total).1.is_some() {
                            return;
                        }
                        let n = q.len().div_ceil(cards).min(self.batch);
                        q.drain(..n).map(|(_, i, buf)| (i, buf)).unzip()
                    };
                    let ran = self.run_on_one(&mut group, |p| {
                        let p = Pick { session: ids[p.session], ..p };
                        (lock(&on_pick))(p)
                    });
                    let mut t = lock(&total);
                    match ran {
                        Ok(s) => t.0 += s,
                        Err(e) => {
                            // Name the session by its place in the caller's list.
                            t.1.get_or_insert(match e {
                                EngineError::BadSession(k) => EngineError::BadSession(ids[k]),
                                EngineError::MidPosition(k) => EngineError::MidPosition(ids[k]),
                                e => e,
                            });
                        }
                    }
                });
            }
        });
        let (stats, err) = total.into_inner().unwrap_or_else(|e| e.into_inner());
        err.map_or(Ok(stats), Err)
    }

    /// [`Pool::run_picks`], calling `on_token(session, token)` for each token as it is written.
    pub fn run_with(&self, sessions: &mut [&mut [u8]], mut on_token: impl FnMut(usize, u32) + Send) -> Result<Stats, EngineError> {
        self.run_picks(sessions, |p| {
            if p.written {
                on_token(p.session, p.token)
            }
        })
    }
}

/// An engine for each of `groups`, set up at the same time: a group of one card holds the whole
/// model, and one of several splits it ([`Engine::new_split`]). Cards are indices in
/// [`crate::gpu::cards`]; one named twice is used twice. Gives the engines that started, and
/// what stopped the others.
#[cfg(feature = "gpu")]
pub fn open_cards<'a>(model: &'a neuron_llm_core::layout::Model<'a>, opts: crate::Options, groups: &[Vec<usize>]) -> (Vec<Engine<'a>>, Vec<(Vec<usize>, String)>) {
    let opened: Vec<(&Vec<usize>, Result<Engine<'a>, String>)> = std::thread::scope(|scope| {
        let open = |group: &[usize]| {
            catch_unwind(AssertUnwindSafe(|| Engine::new_split(model, opts, group)))
                .map_err(|_| "it failed while the model was loaded".to_string())
                .and_then(|r| r.map_err(|e| if let EngineError::Gpu(e) = e { e } else { format!("{e:?}") }))
        };
        let started: Vec<_> = groups.iter().map(|g| (g, scope.spawn(move || open(g)))).collect();
        started.into_iter().map(|(c, t)| (c, t.join().expect("panics are caught inside"))).collect()
    });
    let (mut engines, mut failed) = (vec![], vec![]);
    for (group, r) in opened {
        match r {
            Ok(e) => engines.push(e),
            Err(why) => failed.push((group.clone(), why)),
        }
    }
    (engines, failed)
}
