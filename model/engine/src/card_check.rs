use crate::{
    check::{compare_card_to, Mismatch, Spec},
    pool::panic_text,
    reference::Reference,
    reread_by_layer, Engine, EngineError, Options, Pick, Reread, Stats, Text,
};
use neuron_llm_core::layout::Model;
use std::{
    panic::{catch_unwind, AssertUnwindSafe},
    sync::{
        mpsc::{channel, Receiver, RecvTimeoutError},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

const LOOK_EVERY: Duration = Duration::from_millis(50);
const LONGEST_REASON: usize = 400;
/// The step named before a card has started its first.
const STARTING: &str = "starting the check";

pub type OnPick<'p> = &'p mut (dyn FnMut(Pick) + Send);
pub type OnClaimPick<'p> = &'p mut (dyn FnMut(usize, Pick) + Send);

pub trait RunsModel {
    fn model(&self) -> &Model<'_>;
    fn options(&self) -> Options;
    fn can_freeze(&self) -> bool;
    fn run_picks(&self, sessions: &mut [&mut [u8]], on_pick: OnPick) -> Result<Stats, EngineError>;
    fn reread(&self, texts: &[Text], on_pick: OnClaimPick) -> Result<Reread, EngineError>;

    fn reread_on_processor(
        &self,
        texts: &[Text],
        on_pick: OnClaimPick,
    ) -> Result<Reread, EngineError> {
        reread_by_layer(self.model(), texts, self.options(), on_pick)
    }
}

impl RunsModel for Engine<'_> {
    fn model(&self) -> &Model<'_> {
        Engine::model(self)
    }

    fn options(&self) -> Options {
        Engine::options(self)
    }

    fn can_freeze(&self) -> bool {
        self.device().is_some()
    }

    fn run_picks(&self, sessions: &mut [&mut [u8]], on_pick: OnPick) -> Result<Stats, EngineError> {
        Engine::run_picks(self, sessions, on_pick)
    }

    fn reread(&self, texts: &[Text], on_pick: OnClaimPick) -> Result<Reread, EngineError> {
        Engine::reread(self, texts, on_pick)
    }
}

#[derive(Debug)]
pub enum CardFault {
    Differs(Mismatch),
    Stopped(String),
    /// A card gave no sign of work for `limit` during `step`.
    Silent {
        step: &'static str,
        limit: Duration,
    },
    /// A step went on for longer than `limit`, signs or not.
    TooSlow {
        step: &'static str,
        limit: Duration,
    },
}

impl std::fmt::Display for CardFault {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            CardFault::Differs(m) => {
                let how: String = m.how.chars().take(LONGEST_REASON).collect();
                write!(
                    f,
                    "its work isn't the model's: {how}, in session {} after turn {}",
                    m.session, m.turn
                )?;
                match m.byte {
                    Some(byte) => write!(f, ", first at byte {byte}"),
                    None => Ok(()),
                }
            }
            CardFault::Stopped(why) => write!(f, "it stopped during the check: {why}"),
            CardFault::Silent { step, limit } => {
                write!(
                    f,
                    "it stopped responding while {step}: nothing for {limit:?}"
                )
            }
            CardFault::TooSlow { step, limit } => {
                write!(f, "it took longer than {limit:?} {step}")
            }
        }
    }
}

pub type Clock = Arc<dyn Fn() -> Instant + Send + Sync>;

/// How long a card may go without a sign of work (only a card can freeze; the processor is
/// slow, never frozen), and how long any step of the check may take in all.
#[derive(Clone)]
pub struct Limits {
    pub silent: Duration,
    pub step: Duration,
    pub clock: Clock,
}

impl Limits {
    pub fn of(silent: Duration, step: Duration) -> Limits {
        Limits {
            silent,
            step,
            clock: Arc::new(Instant::now),
        }
    }
}

/// Hears each card start each step of its check: the card's index and the step.
pub type OnStep = Arc<dyn Fn(usize, &'static str) + Send + Sync>;

#[derive(Default)]
struct Watch {
    /// The last sign of work, while a call is out to the card.
    sign: Option<Instant>,
    /// The step under way and when it started.
    step: Option<(&'static str, Instant)>,
}

#[derive(Clone)]
struct LastSign {
    watch: Arc<Mutex<Watch>>,
    limits: Limits,
}

impl LastSign {
    fn watch(&self) -> std::sync::MutexGuard<'_, Watch> {
        self.watch.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn set(&self, at: Option<Instant>) {
        self.watch().sign = at;
    }

    fn given(&self) {
        self.set(Some((self.limits.clock)()));
    }

    fn starts(&self, step: &'static str) {
        self.watch().step = Some((step, (self.limits.clock)()));
    }

    fn expected_during<T>(&self, work: impl FnOnce() -> T) -> T {
        self.given();
        let done = work();
        self.set(None);
        done
    }

    fn step(&self) -> &'static str {
        self.watch().step.map_or(STARTING, |(step, _)| step)
    }

    fn fault(&self, can_freeze: bool) -> Option<CardFault> {
        let watch = self.watch();
        let now = (self.limits.clock)();
        let step = watch.step.map_or(STARTING, |(step, _)| step);
        let longer = |since: Instant, limit: Duration| now.saturating_duration_since(since) > limit;
        if can_freeze && watch.sign.is_some_and(|at| longer(at, self.limits.silent)) {
            return Some(CardFault::Silent {
                step,
                limit: self.limits.silent,
            });
        }
        watch
            .step
            .filter(|(_, at)| longer(*at, self.limits.step))
            .map(|_| CardFault::TooSlow {
                step,
                limit: self.limits.step,
            })
    }
}

struct Watched<C> {
    card: C,
    last_sign: LastSign,
}

impl<C: RunsModel + Sync> RunsModel for Watched<C> {
    fn model(&self) -> &Model<'_> {
        self.card.model()
    }

    fn options(&self) -> Options {
        self.card.options()
    }

    fn can_freeze(&self) -> bool {
        self.card.can_freeze()
    }

    fn run_picks(&self, sessions: &mut [&mut [u8]], on_pick: OnPick) -> Result<Stats, EngineError> {
        self.last_sign.expected_during(|| {
            self.card.run_picks(sessions, &mut |p| {
                self.last_sign.given();
                on_pick(p)
            })
        })
    }

    fn reread(&self, texts: &[Text], on_pick: OnClaimPick) -> Result<Reread, EngineError> {
        self.last_sign.expected_during(|| {
            self.card.reread(texts, &mut |claim, p| {
                self.last_sign.given();
                on_pick(claim, p)
            })
        })
    }

    fn reread_on_processor(
        &self,
        texts: &[Text],
        on_pick: OnClaimPick,
    ) -> Result<Reread, EngineError> {
        self.card.reread_on_processor(texts, on_pick)
    }
}

struct Running {
    verdict: Receiver<Result<(), CardFault>>,
    last_sign: LastSign,
    can_freeze: bool,
}

impl Running {
    fn verdict(self) -> Result<(), CardFault> {
        loop {
            match self.verdict.recv_timeout(LOOK_EVERY) {
                Ok(verdict) => return verdict,
                Err(RecvTimeoutError::Disconnected) => {
                    return Err(CardFault::Stopped(format!(
                        "its thread ended while {}",
                        self.last_sign.step()
                    )))
                }
                Err(RecvTimeoutError::Timeout) => {
                    if let Some(fault) = self.last_sign.fault(self.can_freeze) {
                        return Err(fault);
                    }
                }
            }
        }
    }
}

/// Checks every card on its own, all at once, against `reference`: the check's right answers for
/// `specs`, worked out already, so no step runs on the processor. A card that gives no sign of
/// work for `limits.silent`, or spends longer than `limits.step` on one step, fails with that
/// step named, and its thread is left to itself.
pub fn check_each<C: RunsModel + Send + Sync + 'static>(
    cards: Vec<C>,
    specs: &[Spec],
    reference: Arc<Reference>,
    limits: Limits,
    on_step: OnStep,
) -> Vec<Result<(), CardFault>> {
    let specs = Arc::new(specs.to_vec());
    let running: Vec<Running> = cards
        .into_iter()
        .enumerate()
        .map(|(index, card)| {
            let (tell, verdict) = channel();
            let last_sign = LastSign {
                watch: Arc::default(),
                limits: limits.clone(),
            };
            let can_freeze = card.can_freeze();
            let watched = Watched {
                card,
                last_sign: last_sign.clone(),
            };
            let (specs, reference, on_step) = (specs.clone(), reference.clone(), on_step.clone());
            std::thread::spawn(move || {
                let found = catch_unwind(AssertUnwindSafe(|| {
                    compare_card_to(&watched, &specs, &reference, &mut |step| {
                        watched.last_sign.starts(step);
                        on_step(index, step);
                    })
                }));
                let _ = tell.send(match found {
                    Ok(Ok(())) => Ok(()),
                    Ok(Err(mismatch)) => Err(CardFault::Differs(mismatch)),
                    Err(panic) => Err(CardFault::Stopped(panic_text(&*panic))),
                });
            });
            Running {
                verdict,
                last_sign,
                can_freeze,
            }
        })
        .collect();
    running.into_iter().map(Running::verdict).collect()
}
