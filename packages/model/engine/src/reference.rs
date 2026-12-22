//! The card check's right answers, worked out once for a model on the processor, so that a
//! machine checking its cards only runs its cards.
//!
//! A card passes when it does what the Step path does with the check's sessions ([`specs`]):
//! the same words and every session byte, together and each alone, the same answers with the same
//! picks, those answers read again as the model's, and altered ones read as the processor reads
//! them. None of that depends on the card, so a node works it out once for each of its models
//! and hands it to every machine that writes for it. Session bytes and residuals are kept as
//! digests: a card's are digested the same way and compared.
//!
//! Working it out runs every session of the check one unit at a time (the Step path, a thread
//! for each session), then reads the answers they gave, and the altered ones, a layer at a time.
//! [`work_out`] says how far it got as it goes and stops once its time is up.

use crate::{
    check::{altered_texts, new_session, turns, Answered, Heard, Mismatch, Run, Spec, Turn},
    reread_by_layer, Claim, Options, Reread, Text, Wrong,
};
use neuron_llm_core::{
    forward::{step, Scratch, Step},
    layout::{Model, Session},
    matmul::Reference as Exact,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use std::{
    sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed},
    time::{Duration, Instant},
};

/// What a reference is worked out from and how. A reference of another version isn't used.
pub const VERSION: u32 = 1;

/// The steps of [`work_out`], in order.
pub const STEPS: [&str; 3] = [
    "running the check's sessions one word at a time",
    "reading the answers again a layer at a time",
    "reading altered answers a layer at a time",
];

/// How often [`work_out`] says how far it got while it runs the sessions.
const PROGRESS_EVERY: Duration = Duration::from_secs(30);

/// A sha256 digest, written as hex.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Digest(pub [u8; 32]);

impl Digest {
    pub fn of(bytes: &[u8]) -> Digest {
        Digest(Sha256::digest(bytes).into())
    }

    fn of_words(words: &[i32]) -> Digest {
        let mut sha = Sha256::new();
        for w in words {
            sha.update(w.to_le_bytes());
        }
        Digest(sha.finalize().into())
    }
}

impl Serialize for Digest {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let hex: String = self.0.iter().map(|b| format!("{b:02x}")).collect();
        s.serialize_str(&hex)
    }
}

impl<'de> Deserialize<'de> for Digest {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Digest, D::Error> {
        let hex = String::deserialize(d)?;
        let byte = |i: usize| {
            hex.get(2 * i..2 * i + 2)
                .and_then(|pair| u8::from_str_radix(pair, 16).ok())
        };
        let bytes: Option<Vec<u8>> = (0..32).map(byte).collect();
        match bytes {
            Some(bytes) if hex.len() == 64 => Ok(Digest(bytes.try_into().expect("32 bytes"))),
            _ => Err(serde::de::Error::custom("a digest is 64 hex digits")),
        }
    }
}

/// What a session holds after a turn: the words it wrote and a digest of its bytes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Turned {
    pub tokens: Vec<u32>,
    pub bytes: Digest,
}

/// A pick as the writer reports it, its residual as a digest.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Picked {
    pub pos: usize,
    pub token: u32,
    pub written: bool,
    pub residual: Digest,
}

impl Picked {
    fn of(heard: &Heard) -> Picked {
        let (pos, token, written, residual) = heard;
        Picked {
            pos: *pos,
            token: *token,
            written: *written,
            residual: Digest::of_words(residual),
        }
    }
}

/// The answers the check's sessions give, as texts, and the picks behind each claim.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Written {
    pub texts: Vec<Text>,
    pub picks: Vec<Vec<Vec<Picked>>>,
    /// The session each text is from.
    pub session: Vec<usize>,
}

/// A text with one claim altered, and what the model makes of each of its claims.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Altered {
    /// The text it was made from, and the claim altered.
    pub from: usize,
    pub claim: usize,
    pub text: Text,
    pub verdicts: Vec<Option<Wrong>>,
}

/// The check's right answers for one model.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Reference {
    pub version: u32,
    /// A digest of the sessions it was worked out for ([`specs_digest`]).
    pub specs: Digest,
    /// For each turn, each session: what the Step path left.
    pub turns: Vec<Vec<Turned>>,
    pub written: Written,
    pub altered: Vec<Altered>,
}

/// Why a reference couldn't be worked out.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NotWorkedOut {
    /// A step was still running when the time was up.
    TookTooLong { step: &'static str, limit: Duration },
    /// The processor's reading doesn't agree with what the Step path wrote: the engine's
    /// processor code and the Step path part somewhere, and no card can be held to either.
    Disagrees(String),
}

impl std::fmt::Display for NotWorkedOut {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            NotWorkedOut::TookTooLong { step, limit } => {
                write!(f, "{step} took longer than {limit:?}")
            }
            NotWorkedOut::Disagrees(how) => write!(
                f,
                "the processor's reading doesn't agree with the Step path: {how}"
            ),
        }
    }
}

/// How far [`work_out`] got: the step it is on, and for the first step the positions run so far.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Progress {
    pub step: &'static str,
    pub positions: usize,
    pub sessions_done: usize,
    pub sessions: usize,
}

/// A digest of `specs`: every number that makes a session of the check.
pub fn specs_digest(specs: &[Spec]) -> Digest {
    let mut sha = Sha256::new();
    let mut put = |n: u64| sha.update(n.to_le_bytes());
    for s in specs {
        put(s.prompt.len() as u64);
        s.prompt.iter().for_each(|&t| put(t.into()));
        put(s.max_seq as u64);
        put(s.max_new as u64);
        put(s.sampling.temp_q16.into());
        put(s.sampling.min_p_q16.into());
        put(s.sampling.seed);
        put(s.repeat_q16.into());
        put(s.repeat_window as u64);
        put(s.turns.len() as u64);
        for turn in &s.turns {
            let (rewind, tokens, max_new) = match turn {
                Turn::Append(tokens, max_new) => (u64::MAX, tokens, max_new),
                Turn::RewindAppend(n, tokens, max_new) => (*n as u64, tokens, max_new),
            };
            put(rewind);
            put(tokens.len() as u64);
            tokens.iter().for_each(|&t| put(t.into()));
            put(*max_new as u64);
        }
    }
    Digest(sha.finalize().into())
}

/// Works out the check's right answers for `model` and `specs` on the processor. Each step has to
/// be done by `limit` from the start; `progress` hears how far it got.
pub fn work_out(
    model: &Model,
    specs: &[Spec],
    limit: Duration,
    progress: &(dyn Fn(Progress) + Sync),
) -> Result<Reference, NotWorkedOut> {
    let started = Instant::now();
    let [stepping, reading, altering] = STEPS;
    let in_time = |step: &'static str| {
        if started.elapsed() > limit {
            Err(NotWorkedOut::TookTooLong { step, limit })
        } else {
            Ok(())
        }
    };
    let runs =
        run_sessions(model, specs, started + limit, progress).ok_or(NotWorkedOut::TookTooLong {
            step: stepping,
            limit,
        })?;
    let total = turns(specs);
    let turned = (0..total)
        .map(|t| runs.iter().map(|r| r.turns[t].clone()).collect())
        .collect();
    let mut written = Answered::default();
    for (i, run) in runs.into_iter().enumerate() {
        for text in run.texts {
            written.texts.push(text);
            written.session.push(i);
        }
    }

    in_time(reading)?;
    progress(Progress {
        step: reading,
        positions: 0,
        sessions_done: specs.len(),
        sessions: specs.len(),
    });
    let mut picks: Vec<Vec<Vec<Picked>>> = written
        .texts
        .iter()
        .map(|t| vec![vec![]; t.claims.len()])
        .collect();
    let read = reread_by_layer(model, &written.texts, Options::default(), |claim, p| {
        picks[p.session][claim].push(Picked::of(&crate::check::heard(&p)))
    })
    .map_err(|e| NotWorkedOut::Disagrees(format!("{e:?}")))?;
    if let Some((i, j, wrong)) = first_wrong(&read) {
        return Err(NotWorkedOut::Disagrees(format!(
            "claim {j} of text {i} reads as {wrong:?}"
        )));
    }
    in_time(reading)?;

    progress(Progress {
        step: altering,
        positions: 0,
        sessions_done: specs.len(),
        sessions: specs.len(),
    });
    let mut altered = Vec::new();
    for some in altered_texts(&written.texts, model.cfg.vocab as u32, false)
        .chunks(crate::check::ALTERED_AT_ONCE)
    {
        in_time(altering)?;
        let texts: Vec<Text> = some.iter().map(|(_, _, t)| t.clone()).collect();
        let read = reread_by_layer(model, &texts, Options::default(), |_, _| {})
            .map_err(|e| NotWorkedOut::Disagrees(format!("{e:?}")))?;
        altered.extend(
            some.iter()
                .zip(read.claims)
                .map(|((from, claim, text), verdicts)| Altered {
                    from: *from,
                    claim: *claim,
                    text: text.clone(),
                    verdicts,
                }),
        );
    }
    in_time(altering)?;
    Ok(Reference {
        version: VERSION,
        specs: specs_digest(specs),
        turns: turned,
        written: Written {
            texts: written.texts,
            picks,
            session: written.session,
        },
        altered,
    })
}

fn first_wrong(read: &Reread) -> Option<(usize, usize, Wrong)> {
    read.claims.iter().enumerate().find_map(|(i, claims)| {
        claims
            .iter()
            .enumerate()
            .find_map(|(j, wrong)| wrong.map(|w| (i, j, w)))
    })
}

/// One session of the check, run the Step path's way.
struct SessionRun {
    turns: Vec<Turned>,
    texts: Vec<Text>,
}

/// Every session on a thread of its own, until each is done or `until` passes (`None`).
fn run_sessions(
    model: &Model,
    specs: &[Spec],
    until: Instant,
    progress: &(dyn Fn(Progress) + Sync),
) -> Option<Vec<SessionRun>> {
    let positions = AtomicUsize::new(0);
    let late = AtomicBool::new(false);
    let total = turns(specs);
    late.store(Instant::now() >= until, Relaxed);
    std::thread::scope(|scope| {
        let running: Vec<_> = specs
            .iter()
            .map(|spec| {
                let (positions, late) = (&positions, &late);
                scope.spawn(move || run_session(model, spec, total, positions, late))
            })
            .collect();
        let mut said = Instant::now();
        while !running.iter().all(|r| r.is_finished()) {
            std::thread::sleep(Duration::from_millis(50));
            if Instant::now() >= until {
                late.store(true, Relaxed);
            }
            if said.elapsed() >= PROGRESS_EVERY {
                said = Instant::now();
                progress(Progress {
                    step: STEPS[0],
                    positions: positions.load(Relaxed),
                    sessions_done: running.iter().filter(|r| r.is_finished()).count(),
                    sessions: specs.len(),
                });
            }
        }
        running
            .into_iter()
            .map(|r| r.join().expect("a session of the check runs to its end"))
            .collect()
    })
}

/// One session's turns, as `check::by_steps` runs them, with the texts `check::answered` keeps.
fn run_session(
    model: &Model,
    spec: &Spec,
    total: usize,
    positions: &AtomicUsize,
    late: &AtomicBool,
) -> Option<SessionRun> {
    let cfg = model.cfg;
    let mut buf = new_session(model, spec);
    let mut text = Text {
        tokens: vec![],
        max_seq: spec.max_seq,
        temp_q16: spec.sampling.temp_q16,
        min_p_q16: spec.sampling.min_p_q16,
        repeat_q16: spec.repeat_q16,
        repeat_window: spec.repeat_window,
        claims: vec![],
    };
    let mut run = SessionRun {
        turns: Vec::with_capacity(total),
        texts: vec![],
    };
    for t in 0..total {
        let max_new = match t.checked_sub(1).map(|t| spec.turns.get(t)) {
            None => Some(spec.max_new),
            Some(None) => None,
            Some(Some(turn)) => take_turn(model, &mut buf, turn, &mut text, &mut run.texts),
        };
        let Some(max_new) = max_new else {
            run.turns.push(Turned {
                tokens: vec![],
                bytes: Digest::of(&buf),
            });
            continue;
        };
        let ss = Session::open(cfg, &mut buf).expect("a session");
        let (from, rng) = (ss.n_tokens(), ss.rng());
        let tokens = step_until_done(model, &mut buf, positions, late)?;
        let ss = Session::open(cfg, &mut buf).expect("a session");
        text.tokens = (0..ss.n_tokens()).map(|i| ss.token(i)).collect();
        text.claims.push(Claim {
            from,
            len: ss.n_tokens() - from,
            max_new,
            ended: ss.done(),
            rng,
            rng_after: ss.rng(),
        });
        run.turns.push(Turned {
            tokens,
            bytes: Digest::of(&buf),
        });
    }
    run.texts.push(text);
    Some(run)
}

/// Applies `turn` to the session in `buf`: `None` if it can't take it. A rewind that goes through
/// keeps the text as it was, and drops the claims it cut into.
fn take_turn(
    model: &Model,
    buf: &mut [u8],
    turn: &Turn,
    text: &mut Text,
    kept: &mut Vec<Text>,
) -> Option<usize> {
    let mut ss = Session::open(model.cfg, buf).expect("a session");
    let (Turn::Append(tokens, max_new) | Turn::RewindAppend(_, tokens, max_new)) = turn;
    if let Turn::RewindAppend(n, ..) = turn {
        ss.rewind(*n).ok()?;
        kept.push(text.clone());
        let whole = text
            .claims
            .iter()
            .take_while(|c| c.from + c.len <= *n)
            .count();
        text.claims.truncate(whole);
    }
    ss.append(tokens, *max_new).ok()?;
    Some(*max_new)
}

/// [`crate::check::step_run`], counting positions into `positions` and giving up (`None`) once
/// `late` is set.
fn step_until_done(
    model: &Model,
    buf: &mut [u8],
    positions: &AtomicUsize,
    late: &AtomicBool,
) -> Option<Vec<u32>> {
    let mut ss = Session::open(model.cfg, buf).expect("a session");
    let (ni, nb) = Scratch::sizes(&model.cfg, ss.max_seq());
    let (mut i32s, mut i8s) = (vec![0i32; ni], vec![0i8; nb]);
    let mut s = Scratch::new(&model.cfg, ss.max_seq(), &mut i32s, &mut i8s);
    let mut out = vec![];
    loop {
        if late.load(Relaxed) {
            return None;
        }
        match step(model, &mut ss, &mut s, &mut Exact) {
            Step::Done => return Some(out),
            Step::Token(t) => {
                positions.fetch_add(1, Relaxed);
                out.push(t);
            }
            Step::Prompt => {
                positions.fetch_add(1, Relaxed);
            }
            _ => {}
        }
    }
}

impl Reference {
    /// Whether this reference is for `specs`, of this version.
    pub fn is_for(&self, specs: &[Spec]) -> bool {
        self.version == VERSION && self.specs == specs_digest(specs)
    }

    pub(crate) fn compare_turns(&self, got: &Run, name: &str) -> Result<(), Mismatch> {
        for (t, (want, (tokens, bufs))) in self
            .turns
            .iter()
            .zip(got.tokens.iter().zip(&got.bufs))
            .enumerate()
        {
            for (s, want) in want.iter().enumerate() {
                if tokens[s] != want.tokens {
                    return Err(Mismatch {
                        how: format!("{name}: tokens {:?} against {:?}", tokens[s], want.tokens),
                        session: s,
                        turn: t,
                        byte: None,
                    });
                }
                if Digest::of(&bufs[s]) != want.bytes {
                    return Err(Mismatch {
                        how: format!("{name}: session bytes differ"),
                        session: s,
                        turn: t,
                        byte: None,
                    });
                }
            }
        }
        Ok(())
    }

    pub(crate) fn compare_answers(&self, got: &Answered) -> Result<(), Mismatch> {
        let want = &self.written;
        for (i, (text, session)) in want.texts.iter().zip(&want.session).enumerate() {
            let differs = |how: &str, turn: usize| Mismatch {
                how: format!("the answers: {how}"),
                session: *session,
                turn,
                byte: None,
            };
            let Some(got_text) = got.texts.get(i) else {
                return Err(differs("fewer texts than the model's", 0));
            };
            if let Some(j) = (0..text.claims.len().max(got_text.claims.len()))
                .find(|&j| text.claims.get(j) != got_text.claims.get(j))
            {
                return Err(differs("an answer isn't the model's", j));
            }
            if got_text.tokens != text.tokens {
                return Err(differs("the words aren't the model's", 0));
            }
            let picks = got.picks[i].iter().map(|c| c.iter().map(Picked::of));
            if let Some(j) = picks
                .zip(&want.picks[i])
                .position(|(got, want)| !got.eq(want.iter().cloned()))
            {
                return Err(differs("the picks aren't the model's", j));
            }
        }
        Ok(())
    }

    pub(crate) fn compare_reread(
        &self,
        read: &Reread,
        picks: &[Vec<Vec<Heard>>],
    ) -> Result<(), Mismatch> {
        let want = &self.written;
        for (i, claims) in read.claims.iter().enumerate() {
            let differs = |how: String, turn: usize| Mismatch {
                how: format!("read again: {how}"),
                session: want.session[i],
                turn,
                byte: None,
            };
            if let Some(j) = claims.iter().position(Option::is_some) {
                return Err(differs(format!("{:?}", claims[j]), j));
            }
            let got = picks[i].iter().map(|c| c.iter().map(Picked::of));
            if let Some(j) = got
                .zip(&want.picks[i])
                .position(|(got, want)| !got.eq(want.iter().cloned()))
            {
                return Err(differs("the picks aren't the model's".into(), j));
            }
        }
        Ok(())
    }

    pub(crate) fn compare_altered(&self, some: &[Altered], read: &Reread) -> Result<(), Mismatch> {
        for (altered, got) in some.iter().zip(&read.claims) {
            if *got != altered.verdicts {
                return Err(Mismatch {
                    how: format!(
                        "read again: {got:?} against {:?} for {:?}",
                        altered.verdicts, altered.text
                    ),
                    session: self.written.session[altered.from],
                    turn: altered.claim,
                    byte: None,
                });
            }
        }
        Ok(())
    }
}
