//! Several engines, each with its own full copy of one model: one for every card of a rig.
//!
//! A session runs on one card from start to end of a run, and it doesn't matter which. Every
//! engine leaves the same bytes (see `check`), so spreading sessions over cards changes when an
//! answer is ready and never what it says. The cards can be of different makes and speeds.
//!
//! [`Pool::run_picks`] spreads a set of sessions: each free card takes the next few, so a
//! faster card takes more of them. [`Pool::run_on_one`] runs a batch on the first free card,
//! for a caller that keeps a queue of its own and wants its batches to finish on their own.
//! [`Pool::reread`] checks finished answers on the first free card (`crate::reread`).
//!
//! A card can fail in the middle of a run. The pool then stops using it, says so
//! ([`Pool::lost`]), and runs its sessions again on another card from where they started. The
//! words already reported are not reported twice. If the second card's words differ from them,
//! the first card was writing wrong words before it failed, and the run is an error.

use crate::{engine::EngineError, Engine, Options, Pick, Reread, Stats, Text};
use neuron_llm_core::layout::{Model, Session};
use std::{
    collections::VecDeque,
    hash::{DefaultHasher, Hash, Hasher},
    panic::{catch_unwind, resume_unwind, AssertUnwindSafe},
    sync::{
        atomic::{AtomicU64, Ordering::Relaxed},
        Condvar, Mutex, MutexGuard,
    },
};

#[derive(Debug, Clone, PartialEq, Eq)]
enum State {
    Free,
    Busy,
    Lost(String),
}

/// What one card needs for its share of a model, and what its driver says it has free.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Room {
    pub card: usize,
    pub name: String,
    pub needs: u64,
    /// `None`: the driver doesn't say, and the card is let try.
    pub free: Option<u64>,
}

impl Room {
    pub fn fits(&self) -> bool {
        self.free.is_none_or(|free| free >= self.needs)
    }

    /// Why it doesn't fit, when it doesn't.
    pub fn short(&self) -> Option<String> {
        let gb = |b: u64| b as f64 / 1e9;
        let free = self.free.filter(|_| !self.fits())?;
        Some(format!(
            "it needs {:.1} GB free on card {} ({}), and that card has {:.1} GB free",
            gb(self.needs),
            self.card,
            self.name,
            gb(free)
        ))
    }
}

/// What each card of `place` needs for its share of `model`, and has free now. Nothing for the
/// processor, whose memory is the machine's.
#[cfg(feature = "gpu")]
pub fn room(model: &Model, opts: Options, place: &Place) -> Vec<Room> {
    match place {
        Place::Cards(cards) => crate::gpu::room(model, opts.max_rows, cards),
        Place::Processor => Vec::new(),
    }
}

/// [`room`] in a build without `--features gpu`: there are no cards.
#[cfg(not(feature = "gpu"))]
pub fn room(_: &Model, _: Options, _: &Place) -> Vec<Room> {
    Vec::new()
}

pub fn machine_memory(model: &Model, place: &Place) -> u64 {
    match place {
        Place::Processor => crate::engine::turned_bytes(model),
        Place::Cards(_) => 0,
    }
}

/// Where one copy of a model runs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Place {
    Processor,
    /// Indices in `gpu::cards`: one card that holds the whole model, or several it is split over
    /// ([`Engine::new_split`]).
    Cards(Vec<usize>),
}

impl std::fmt::Display for Place {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        match self {
            Place::Processor => f.write_str("processor"),
            Place::Cards(c) => f.write_str(
                &c.iter()
                    .map(|i| i.to_string())
                    .collect::<Vec<_>>()
                    .join("+"),
            ),
        }
    }
}

/// The places a list names, one copy of the model each: `0,2` is a copy on card 0 and one on
/// card 2, `0+1,2+3` two copies split over two cards each, `processor` a copy on the processor,
/// and `all` every card in `usable`. A card named twice gets two copies. `found` is how many
/// cards the machine has.
pub fn places(list: &str, usable: &[usize], found: usize) -> Result<Vec<Place>, String> {
    let mut out = Vec::new();
    for name in list.split(',').map(str::trim) {
        match name {
            "all" if usable.is_empty() => {
                return Err(format!(
                    "no graphics card the engine can use ({found} found)"
                ))
            }
            "all" => out.extend(usable.iter().map(|&i| Place::Cards(vec![i]))),
            "processor" => out.push(Place::Processor),
            _ => {
                let cards: Result<Vec<usize>, _> =
                    name.split('+').map(|i| i.trim().parse::<usize>()).collect();
                let cards = cards.map_err(|_| {
                    format!("{name:?} isn't a card: name them as all, 0,1 or 0+1,2+3")
                })?;
                if let Some(i) = cards.iter().find(|&&i| i >= found) {
                    return Err(format!("no card {i}: this machine has {found}"));
                }
                out.push(Place::Cards(cards));
            }
        }
    }
    Ok(out)
}

/// [`places`] on this machine.
#[cfg(feature = "gpu")]
pub fn places_here(list: &str) -> Result<Vec<Place>, String> {
    let cards = crate::gpu::cards();
    places(list, &crate::gpu::usable(&cards), cards.len())
}

/// [`places`] in a build without `--features gpu`: the processor is all there is.
#[cfg(not(feature = "gpu"))]
pub fn places_here(list: &str) -> Result<Vec<Place>, String> {
    if list.split(',').any(|name| name.trim() != "processor") {
        return Err(
            "this was built without --features gpu, so it can't use a graphics card".into(),
        );
    }
    places(list, &[], 0)
}

/// Engines for the same model, and which of them are free.
pub struct Pool<'a> {
    engines: Vec<Engine<'a>>,
    /// Sessions each has run to their end.
    ran: Vec<AtomicU64>,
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
        self.pool.retire(self.i, why);
    }
}

pub(crate) fn panic_text(panic: &(dyn std::any::Any + Send)) -> String {
    let said = panic
        .downcast_ref::<String>()
        .map(String::as_str)
        .or_else(|| panic.downcast_ref::<&str>().copied())
        .unwrap_or("it stopped");
    said.lines().next().unwrap_or_default().to_string()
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

/// What the caller has heard of a piece of work, pick by pick. A card that takes the work over
/// from one that failed makes every pick again from the first: the caller doesn't hear those
/// twice, and one that differs shows the failed card had been writing other words.
struct Heard {
    told: Vec<Vec<Told>>,
    /// How far the card now working is in each session's picks.
    at: Vec<usize>,
    /// A session where it made another pick than the caller heard, and the position.
    other: Option<(usize, usize)>,
    /// A panic of the caller's own, kept to be passed on: it isn't the card's.
    caller: Option<Box<dyn std::any::Any + Send>>,
}

impl Heard {
    fn new(sessions: usize) -> Heard {
        Heard {
            told: vec![Vec::new(); sessions],
            at: vec![0; sessions],
            other: None,
            caller: None,
        }
    }

    /// A card starts on the work, from the first pick.
    fn start(&mut self) {
        self.at.fill(0);
        self.other = None;
    }

    /// Tells the caller of `p`, unless it has heard it.
    fn pass(&mut self, p: &Pick, tell: impl FnOnce()) {
        let (s, now) = (p.session, Told::of(p));
        self.at[s] += 1;
        if let Some(before) = self.told[s].get(self.at[s] - 1) {
            if *before != now {
                self.other.get_or_insert((s, p.pos));
            }
            return;
        }
        self.told[s].push(now);
        if let Err(e) = catch_unwind(AssertUnwindSafe(tell)) {
            self.caller = Some(e);
            resume_unwind(Box::new(()));
        }
    }

    /// Where the card's work differs from what the caller heard. For work that came to its end,
    /// stopping before a pick the caller heard is a difference too.
    fn differs(&self, ended: bool) -> Option<(usize, usize)> {
        self.other.or_else(|| {
            (0..self.at.len())
                .find(|&s| ended && self.at[s] < self.told[s].len())
                .map(|s| (s, self.at[s]))
        })
    }
}

impl<'a> Pool<'a> {
    /// A pool of `engines`, all made for the same model. Each runs at most `batch` sessions at
    /// once.
    pub fn new(engines: Vec<Engine<'a>>, batch: usize) -> Pool<'a> {
        assert!(!engines.is_empty(), "a pool has at least one engine");
        assert!(
            engines
                .iter()
                .all(|e| std::ptr::eq(e.model(), engines[0].model())),
            "a pool's engines run one model"
        );
        let states = Mutex::new(vec![State::Free; engines.len()]);
        let ran = engines.iter().map(|_| AtomicU64::new(0)).collect();
        Pool {
            engines,
            ran,
            states,
            freed: Condvar::new(),
            batch: batch.max(1),
        }
    }

    /// The engines, lost ones included.
    pub fn engines(&self) -> &[Engine<'a>] {
        &self.engines
    }

    /// How many sessions each engine has run, in the order of [`Pool::engines`].
    pub fn ran(&self) -> Vec<u64> {
        self.ran.iter().map(|n| n.load(Relaxed)).collect()
    }

    /// How many engines still run.
    pub fn working(&self) -> usize {
        lock(&self.states)
            .iter()
            .filter(|s| !matches!(s, State::Lost(_)))
            .count()
    }

    /// The engines that failed, and what each said.
    pub fn lost(&self) -> Vec<(usize, String)> {
        let states = lock(&self.states);
        states
            .iter()
            .enumerate()
            .filter_map(|(i, s)| {
                if let State::Lost(why) = s {
                    Some((i, why.clone()))
                } else {
                    None
                }
            })
            .collect()
    }

    /// The first free engine other than `avoid`, waiting for one if they are all busy. An error
    /// once they have all failed, or all but `avoid`.
    fn take(&self, avoid: Option<usize>) -> Result<Lease<'_, 'a>, EngineError> {
        let mut s = lock(&self.states);
        loop {
            let other = |i: &usize| Some(*i) != avoid;
            if let Some(i) = (0..s.len()).find(|&i| other(&i) && s[i] == State::Free) {
                s[i] = State::Busy;
                return Ok(Lease { pool: self, i });
            }
            if !(0..s.len()).any(|i| other(&i) && s[i] == State::Busy) {
                let avoided_works = avoid.is_some_and(|a| !matches!(s[a], State::Lost(_)));
                if avoided_works {
                    return Err(EngineError::Gpu("no other card works".into()));
                }
                let why: Vec<String> = s
                    .iter()
                    .filter_map(|s| {
                        if let State::Lost(w) = s {
                            Some(w.clone())
                        } else {
                            None
                        }
                    })
                    .collect();
                return Err(EngineError::Gpu(format!(
                    "every card has failed: {}",
                    why.join("; ")
                )));
            }
            s = self.freed.wait(s).unwrap_or_else(|e| e.into_inner());
        }
    }

    pub fn retire(&self, engine: usize, why: &str) {
        lock(&self.states)[engine] = State::Lost(why.to_string());
        self.freed.notify_all();
    }

    fn on_a_card<W, T>(
        &self,
        (sessions, avoid): (usize, Option<usize>),
        work: &mut W,
        mut run: impl FnMut(&Engine<'a>, &mut W, &mut Heard) -> Result<T, EngineError>,
        mut put_back: impl FnMut(&mut W),
    ) -> Result<(usize, T), EngineError> {
        let mut heard = Heard::new(sessions);
        loop {
            let lease = self.take(avoid)?;
            let engine = &self.engines[lease.i];
            heard.start();
            let ran = catch_unwind(AssertUnwindSafe(|| run(engine, work, &mut heard)));
            if let Some(e) = heard.caller.take() {
                resume_unwind(e);
            }
            match ran {
                Ok(r) => {
                    if let Some((s, pos)) = heard.differs(r.is_ok()) {
                        return Err(EngineError::Gpu(format!("a card that failed had written other words for session {s} (seen at {pos})")));
                    }
                    return r.map(|done| (lease.i, done));
                }
                Err(panic) if engine.device().is_none() => resume_unwind(panic),
                Err(panic) => {
                    lease.lose(&format!(
                        "card {} ({}): {}",
                        lease.i,
                        engine.device().unwrap_or("?"),
                        panic_text(&*panic)
                    ));
                    put_back(work);
                }
            }
        }
    }

    /// Runs `sessions` together on the first card that is free, as [`Engine::run_picks`] does.
    /// If the card fails, they run again on another.
    pub fn run_on_one(
        &self,
        sessions: &mut [&mut [u8]],
        on_pick: impl FnMut(Pick) + Send,
    ) -> Result<Stats, EngineError> {
        self.write_on_one(sessions, on_pick).map(|(_, stats)| stats)
    }

    /// [`Pool::run_on_one`], and which engine ran them.
    pub fn write_on_one(
        &self,
        sessions: &mut [&mut [u8]],
        on_pick: impl FnMut(Pick) + Send,
    ) -> Result<(usize, Stats), EngineError> {
        let cfg = self.engines[0].model().cfg;
        // Everything in front of the caches, to start again from. A card's run writes the caches
        // back only when it ends, so after one that failed they are as they were.
        let mut heads = Vec::with_capacity(sessions.len());
        for (i, buf) in sessions.iter_mut().enumerate() {
            let kv = Session::open(cfg, buf)
                .map_err(|_| EngineError::BadSession(i))?
                .lay
                .kv;
            heads.push(buf[..kv].to_vec());
        }
        let count = sessions.len();
        let (card, stats) = self.on_a_card(
            (count, None),
            &mut (sessions, on_pick),
            |engine, (sessions, on_pick), heard| {
                engine.run_picks(sessions, |p| heard.pass(&p, || on_pick(p)))
            },
            |(sessions, _)| {
                for (buf, head) in sessions.iter_mut().zip(&heads) {
                    buf[..head.len()].copy_from_slice(head);
                }
            },
        )?;
        self.ran[card].fetch_add(count as u64, Relaxed);
        Ok((card, stats))
    }

    /// [`Pool::reread`] on an engine other than `avoid`, and which engine read them. An error
    /// when every other engine has failed.
    pub fn reread_avoiding(
        &self,
        avoid: Option<usize>,
        texts: &[Text],
        on_pick: impl FnMut(usize, Pick) + Send,
    ) -> Result<(usize, Reread), EngineError> {
        let mut on_pick = on_pick;
        self.on_a_card(
            (texts.len(), avoid),
            &mut on_pick,
            |engine, on_pick, heard| {
                engine.reread(texts, |claim, p| heard.pass(&p, || on_pick(claim, p)))
            },
            |_| {},
        )
    }

    /// Reads `texts` on the first card that is free, as [`Engine::reread`] does: `on_pick` hears
    /// the same picks, with a text's index as the session. If the card fails, another reads them
    /// from the start, and `on_pick` hears none of them twice.
    pub fn reread(
        &self,
        texts: &[Text],
        on_pick: impl FnMut(usize, Pick) + Send,
    ) -> Result<Reread, EngineError> {
        self.reread_avoiding(None, texts, on_pick)
            .map(|(_, found)| found)
    }

    /// Runs `sessions` over every card: the longest first, each card taking the next few as it
    /// comes free. `on_pick` hears every pick, in order for each session, with the session's
    /// index in `sessions`; picks of sessions on different cards come as they are made.
    pub fn run_picks(
        &self,
        sessions: &mut [&mut [u8]],
        on_pick: impl FnMut(Pick) + Send,
    ) -> Result<Stats, EngineError> {
        let cards = self.working().max(1);
        if cards == 1 && sessions.len() <= self.batch {
            return self.run_on_one(sessions, on_pick);
        }
        let cfg = self.engines[0].model().cfg;
        let mut queue: Vec<(usize, usize, &mut [u8])> = Vec::with_capacity(sessions.len());
        for (i, buf) in sessions.iter_mut().enumerate() {
            let ss = Session::open(cfg, buf).map_err(|_| EngineError::BadSession(i))?;
            // The positions it has left: what it may grow to, less where it stands.
            let end = if ss.stop_at() == 0 {
                ss.max_seq()
            } else {
                ss.stop_at().min(ss.max_seq())
            };
            let left = if ss.done() != 0 {
                0
            } else {
                end.max(ss.n_tokens()) - ss.pos()
            };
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
                        let p = Pick {
                            session: ids[p.session],
                            ..p
                        };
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
    pub fn run_with(
        &self,
        sessions: &mut [&mut [u8]],
        mut on_token: impl FnMut(usize, u32) + Send,
    ) -> Result<Stats, EngineError> {
        self.run_picks(sessions, |p| {
            if p.written {
                on_token(p.session, p.token)
            }
        })
    }
}

/// An engine in each of `places`, set up at the same time. Gives the engines that started, and
/// what stopped the others.
pub fn open<'a>(
    model: &'a Model<'a>,
    opts: Options,
    places: &[Place],
) -> (Vec<Engine<'a>>, Vec<(Place, String)>) {
    let opened: Vec<(&Place, Result<Engine<'a>, String>)> = std::thread::scope(|scope| {
        let started: Vec<_> = places
            .iter()
            .map(|place| {
                let open = move || {
                    catch_unwind(AssertUnwindSafe(|| open_one(model, opts, place)))
                        .map_err(|_| "it failed while the model was loaded".to_string())
                        .and_then(|r| {
                            r.map_err(|e| {
                                if let EngineError::Gpu(e) = e {
                                    e
                                } else {
                                    format!("{e:?}")
                                }
                            })
                        })
                };
                (place, scope.spawn(open))
            })
            .collect();
        started
            .into_iter()
            .map(|(p, t)| (p, t.join().expect("panics are caught inside")))
            .collect()
    });
    let (mut engines, mut failed) = (vec![], vec![]);
    for (place, r) in opened {
        match r {
            Ok(e) => engines.push(e),
            Err(why) => failed.push((place.clone(), why)),
        }
    }
    (engines, failed)
}

fn open_one<'a>(
    model: &'a Model<'a>,
    opts: Options,
    place: &Place,
) -> Result<Engine<'a>, EngineError> {
    match place {
        Place::Processor => Engine::new(model, opts),
        #[cfg(feature = "gpu")]
        Place::Cards(cards) => {
            crate::gpu::room_for(model, opts.max_rows, cards).map_err(EngineError::Gpu)?;
            Engine::new_split(model, opts, cards)
        }
        #[cfg(not(feature = "gpu"))]
        Place::Cards(_) => Err(EngineError::Gpu(
            "this was built without --features gpu".into(),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_card_with_less_free_than_a_model_needs_is_refused_and_one_its_driver_says_nothing_of_may_try(
    ) {
        let room = |needs: u64, free: Option<u64>| Room {
            card: 2,
            name: "A".into(),
            needs,
            free,
        };
        assert_eq!(
            room(4_400_000_000, Some(3_100_000_000)).short(),
            Some("it needs 4.4 GB free on card 2 (A), and that card has 3.1 GB free".into())
        );
        assert!(room(3_000_000_000, Some(3_100_000_000)).fits());
        assert!(room(u64::MAX, None).fits());
        assert_eq!(room(u64::MAX, None).short(), None);
    }

    #[test]
    fn a_list_of_cards_names_places() {
        let named = |list: &str| {
            places(list, &[0, 1, 3], 4).map(|p| p.iter().map(|p| p.to_string()).collect::<Vec<_>>())
        };
        assert_eq!(named("all").unwrap(), ["0", "1", "3"]);
        assert_eq!(named("0, 2").unwrap(), ["0", "2"]);
        assert_eq!(named("0+1,2+3").unwrap(), ["0+1", "2+3"]);
        assert_eq!(
            named("all,processor").unwrap(),
            ["0", "1", "3", "processor"]
        );
        assert_eq!(named("4").unwrap_err(), "no card 4: this machine has 4");
        for bad in ["", "0,", "gpu", "0+", "-1"] {
            assert!(named(bad).is_err(), "{bad:?}");
        }
        assert_eq!(
            places("all", &[], 1).unwrap_err(),
            "no graphics card the engine can use (1 found)"
        );
    }
}
