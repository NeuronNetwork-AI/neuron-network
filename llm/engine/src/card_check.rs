use crate::{
    check::{by_steps, compare_card, Mismatch, Spec},
    pool::panic_text,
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
    Silent(Duration),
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
            CardFault::Silent(limit) => {
                write!(
                    f,
                    "it stopped responding during the check: nothing for {limit:?}"
                )
            }
        }
    }
}

pub type Clock = Arc<dyn Fn() -> Instant + Send + Sync>;

#[derive(Clone)]
pub struct Silence {
    pub limit: Duration,
    pub clock: Clock,
}

impl Silence {
    pub fn of(limit: Duration) -> Silence {
        Silence {
            limit,
            clock: Arc::new(Instant::now),
        }
    }
}

#[derive(Clone)]
struct LastSign {
    at: Arc<Mutex<Option<Instant>>>,
    silence: Silence,
}

impl LastSign {
    fn set(&self, at: Option<Instant>) {
        *self.at.lock().unwrap_or_else(|e| e.into_inner()) = at;
    }

    fn given(&self) {
        self.set(Some((self.silence.clock)()));
    }

    fn expected_during<T>(&self, work: impl FnOnce() -> T) -> T {
        self.given();
        let done = work();
        self.set(None);
        done
    }

    fn is_overdue(&self) -> bool {
        let last = *self.at.lock().unwrap_or_else(|e| e.into_inner());
        let now = (self.silence.clock)();
        last.is_some_and(|last| now.saturating_duration_since(last) > self.silence.limit)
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
                    return Err(CardFault::Stopped("its thread ended".into()))
                }
                Err(RecvTimeoutError::Timeout)
                    if self.last_sign.is_overdue() && self.can_freeze =>
                {
                    return Err(CardFault::Silent(self.last_sign.silence.limit))
                }
                Err(RecvTimeoutError::Timeout) => {}
            }
        }
    }
}

pub fn check_each<C: RunsModel + Send + Sync + 'static>(
    model: &Model,
    cards: Vec<C>,
    specs: &[Spec],
    silence: Silence,
) -> Vec<Result<(), CardFault>> {
    let expected = Arc::new((by_steps(model, specs), specs.to_vec()));
    let running: Vec<Running> = cards
        .into_iter()
        .map(|card| {
            let (tell, verdict) = channel();
            let last_sign = LastSign {
                at: Arc::default(),
                silence: silence.clone(),
            };
            let can_freeze = card.can_freeze();
            let watched = Watched {
                card,
                last_sign: last_sign.clone(),
            };
            let expected = expected.clone();
            std::thread::spawn(move || {
                let (want, specs) = &*expected;
                let found = catch_unwind(AssertUnwindSafe(|| compare_card(&watched, specs, want)));
                let _ = tell.send(match found {
                    Ok(Ok(_)) => Ok(()),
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
