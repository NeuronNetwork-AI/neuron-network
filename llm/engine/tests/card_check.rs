use neuron_llm_core::{
    host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer},
    layout::Model,
};
use neuron_llm_engine::{
    card_check::{check_each, CardFault, Limits, OnClaimPick, OnPick, OnStep, RunsModel},
    check::{specs, CARD_STEPS},
    reference::{work_out, Digest, NotWorkedOut, Reference, STEPS},
    Engine, EngineError, Options, Pick, Reread, Stats, Text,
};
use std::{
    path::Path,
    sync::{
        atomic::{AtomicUsize, Ordering::SeqCst},
        Arc, Condvar, Mutex, OnceLock,
    },
    time::{Duration, Instant},
};

const LIMIT: Duration = Duration::from_secs(120);
/// Long enough that no test but the one about it reaches it.
const STEP_LIMIT: Duration = Duration::from_secs(120 * 1000);
const LOOKS: usize = 2;
const GIVES_UP: Duration = Duration::from_secs(5);
const NO_LIMIT: Duration = Duration::from_secs(24 * 3600);

struct TestTime {
    state: Mutex<(Instant, usize)>,
    looked: Condvar,
}

impl TestTime {
    fn new() -> Arc<TestTime> {
        Arc::new(TestTime {
            state: Mutex::new((Instant::now(), 0)),
            looked: Condvar::new(),
        })
    }

    fn limits(self: &Arc<TestTime>, step: Duration) -> Limits {
        let time = self.clone();
        Limits {
            silent: LIMIT,
            step,
            clock: Arc::new(move || {
                let mut state = time.state.lock().unwrap();
                state.1 += 1;
                time.looked.notify_all();
                state.0
            }),
        }
    }

    fn pass(&self, time: Duration) {
        self.state.lock().unwrap().0 += time;
    }

    fn wait_until_looked_at(&self) {
        let state = self.state.lock().unwrap();
        let enough = state.1 + LOOKS;
        drop(
            self.looked
                .wait_timeout_while(state, GIVES_UP, |s| s.1 < enough)
                .unwrap(),
        );
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Acts {
    Well,
    WritesAnotherWord,
    RereadsWrong,
    Panics,
    Freezes,
    GivesASignJustInTime,
    KeepsGivingSignsPastTheStepLimit,
    IsASlowProcessor,
}

struct TestCard {
    engine: Engine<'static>,
    acts: Acts,
    time: Arc<TestTime>,
    signs: AtomicUsize,
}

impl TestCard {
    fn takes_almost_the_limit(&self) {
        let signs = self.signs.fetch_add(1, SeqCst);
        match self.acts {
            Acts::GivesASignJustInTime => {
                self.time.pass(LIMIT * 9 / 10);
                if signs == 2 {
                    self.time.wait_until_looked_at();
                }
            }
            Acts::KeepsGivingSignsPastTheStepLimit if signs < 5 => {
                self.time.pass(LIMIT * 9 / 10);
                if signs == 4 {
                    self.time.wait_until_looked_at();
                }
            }
            _ => {}
        }
    }

    fn takes_twice_the_limit_once(&self) {
        if self.signs.fetch_add(1, SeqCst) == 0 {
            self.time.pass(LIMIT * 2);
            self.time.wait_until_looked_at();
        }
    }
}

impl RunsModel for TestCard {
    fn model(&self) -> &Model<'_> {
        self.engine.model()
    }

    fn options(&self) -> Options {
        self.engine.options()
    }

    fn can_freeze(&self) -> bool {
        self.acts != Acts::IsASlowProcessor
    }

    fn run_picks(&self, sessions: &mut [&mut [u8]], on_pick: OnPick) -> Result<Stats, EngineError> {
        match self.acts {
            Acts::Panics => panic!("Parent device is lost"),
            Acts::Freezes => {
                self.time.pass(LIMIT * 2);
                loop {
                    std::thread::park();
                }
            }
            Acts::IsASlowProcessor => self.takes_twice_the_limit_once(),
            _ => {}
        }
        self.engine.run_picks(sessions, |p| {
            self.takes_almost_the_limit();
            let token = p.token ^ (self.acts == Acts::WritesAnotherWord) as u32;
            on_pick(Pick { token, ..p })
        })
    }

    fn reread(&self, texts: &[Text], on_pick: OnClaimPick) -> Result<Reread, EngineError> {
        self.signs.store(0, SeqCst);
        self.engine.reread(texts, |claim, p| {
            self.takes_almost_the_limit();
            let token = p.token ^ (self.acts == Acts::RereadsWrong) as u32;
            on_pick(claim, Pick { token, ..p })
        })
    }

    fn reread_on_processor(&self, _: &[Text], _: OnClaimPick) -> Result<Reread, EngineError> {
        panic!("a card's check reads nothing on the processor")
    }
}

fn small_model() -> Option<&'static Model<'static>> {
    static MODEL: OnceLock<Option<&'static Model<'static>>> = OnceLock::new();
    *MODEL.get_or_init(|| {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../weights");
        let (Ok(weights), Ok(words)) = (
            std::fs::read(dir.join("stories260K.bin")),
            std::fs::read(dir.join("tok512.bin")),
        ) else {
            eprintln!("no weights; skipped");
            return None;
        };
        let checkpoint = Checkpoint::parse(&weights).unwrap();
        let words = Tokenizer::parse(&words, checkpoint.shape.vocab).unwrap();
        let blob = Box::leak(convert(&checkpoint, &words).into_boxed_slice());
        Some(Box::leak(Box::new(Model::parse_final(blob).unwrap())))
    })
}

fn reference() -> Option<(&'static Model<'static>, Arc<Reference>)> {
    static REFERENCE: OnceLock<Arc<Reference>> = OnceLock::new();
    let model = small_model()?;
    let reference = REFERENCE.get_or_init(|| {
        Arc::new(work_out(model, &specs(model, 1), NO_LIMIT, &|_| {}).expect("worked out"))
    });
    Some((model, reference.clone()))
}

fn quiet() -> OnStep {
    Arc::new(|_, _| {})
}

fn check_with(acts: &[Acts], step: Duration) -> Option<Vec<Result<(), CardFault>>> {
    let (model, reference) = reference()?;
    let time = TestTime::new();
    let cards: Vec<TestCard> = acts
        .iter()
        .map(|&acts| TestCard {
            engine: Engine::new(model, Options::default()).unwrap(),
            acts,
            time: time.clone(),
            signs: AtomicUsize::new(0),
        })
        .collect();
    Some(check_each(
        cards,
        &specs(model, 1),
        reference,
        time.limits(step),
        quiet(),
    ))
}

fn check(acts: &[Acts]) -> Option<Vec<Result<(), CardFault>>> {
    check_with(acts, STEP_LIMIT)
}

#[test]
fn a_card_that_writes_another_word_fails_and_the_cards_beside_it_pass() {
    let acts = [Acts::Well, Acts::WritesAnotherWord, Acts::Well];
    let Some(found) = check(&acts) else {
        return;
    };
    assert!(found[0].is_ok() && found[2].is_ok(), "{found:?}");
    let said = found[1].as_ref().unwrap_err().to_string();
    assert!(
        said.contains("isn't the model's: together: tokens")
            && said.contains("in session 0 after turn 0"),
        "{said}"
    );
}

#[test]
fn a_card_that_only_rereads_wrong_fails() {
    let Some(found) = check(&[Acts::RereadsWrong]) else {
        return;
    };
    assert!(
        matches!(&found[0], Err(CardFault::Differs(m)) if m.how.starts_with("read again")),
        "{found:?}"
    );
}

#[test]
fn a_card_that_panics_fails_with_what_it_said_and_the_one_beside_it_passes() {
    let Some(found) = check(&[Acts::Panics, Acts::Well]) else {
        return;
    };
    assert!(found[1].is_ok(), "{found:?}");
    assert_eq!(
        found[0].as_ref().unwrap_err().to_string(),
        "it stopped during the check: Parent device is lost"
    );
}

#[test]
fn a_card_that_freezes_fails_once_it_has_been_silent_for_the_limit_and_says_in_which_step() {
    let Some(found) = check(&[Acts::Freezes]) else {
        return;
    };
    assert_eq!(
        found[0].as_ref().unwrap_err().to_string(),
        "it stopped responding while writing the sessions together: nothing for 120s"
    );
}

#[test]
fn a_card_that_keeps_giving_signs_but_takes_longer_than_a_step_may_fails_naming_the_step() {
    let Some(found) = check_with(&[Acts::KeepsGivingSignsPastTheStepLimit], LIMIT * 3) else {
        return;
    };
    assert_eq!(
        found[0].as_ref().unwrap_err().to_string(),
        "it took longer than 360s writing the sessions together"
    );
}

#[cfg(feature = "gpu")]
#[test]
fn a_real_card_passes_and_the_same_card_taken_away_fails() {
    use neuron_llm_engine::gpu;
    let Some((model, reference)) = reference() else {
        return;
    };
    let Some(&card) = gpu::usable(&gpu::cards()).first() else {
        return eprintln!("no graphics card the engine can use; skipped");
    };
    let open = || Engine::new_split(model, Options::default(), &[card]).unwrap();
    let lost = open();
    lost.lose_card();
    let found = check_each(
        vec![lost, open()],
        &specs(model, 1),
        reference,
        Limits::of(LIMIT, STEP_LIMIT),
        quiet(),
    );
    assert!(matches!(found[0], Err(CardFault::Stopped(_))), "{found:?}");
    assert!(found[1].is_ok(), "{found:?}");
}

#[test]
fn a_card_that_gives_a_sign_just_in_time_passes_while_each_step_is_within_its_limit() {
    let Some(found) = check(&[Acts::GivesASignJustInTime]) else {
        return;
    };
    assert!(found[0].is_ok(), "{found:?}");
}

#[test]
fn a_card_checked_against_a_reference_reads_nothing_on_the_processor() {
    // Every test card panics if the check asks the processor to read; this one must pass.
    let Some(found) = check(&[Acts::Well]) else {
        return;
    };
    assert!(found[0].is_ok(), "{found:?}");
}

#[test]
fn a_slow_processor_is_never_taken_for_a_frozen_card() {
    let Some(found) = check(&[Acts::IsASlowProcessor]) else {
        return;
    };
    assert!(found[0].is_ok(), "{found:?}");
}

#[test]
fn each_card_is_heard_starting_every_step_in_order() {
    let Some((model, reference)) = reference() else {
        return;
    };
    let heard: Arc<Mutex<Vec<(usize, &'static str)>>> = Arc::default();
    let hears = heard.clone();
    let found = check_each(
        vec![Engine::new(model, Options::default()).unwrap()],
        &specs(model, 1),
        reference,
        Limits::of(LIMIT, STEP_LIMIT),
        Arc::new(move |card, step| hears.lock().unwrap().push((card, step))),
    );
    assert!(found[0].is_ok(), "{found:?}");
    let heard: Vec<&str> = heard.lock().unwrap().iter().map(|(_, s)| *s).collect();
    assert_eq!(heard, CARD_STEPS);
}

#[test]
fn a_card_held_to_a_reference_with_one_digest_changed_fails_on_that_session() {
    let Some((model, reference)) = reference() else {
        return;
    };
    let mut changed = (*reference).clone();
    changed.turns[1][2].bytes = Digest::of(b"another session");
    let found = check_each(
        vec![Engine::new(model, Options::default()).unwrap()],
        &specs(model, 1),
        Arc::new(changed),
        Limits::of(LIMIT, STEP_LIMIT),
        quiet(),
    );
    let said = found[0].as_ref().unwrap_err().to_string();
    assert!(
        said.contains("together: session bytes differ, in session 2 after turn 1"),
        "{said}"
    );
}

#[test]
fn a_reference_goes_through_json_unchanged_and_is_only_for_the_sessions_it_was_worked_out_for() {
    let Some((model, reference)) = reference() else {
        return;
    };
    let json = serde_json::to_string(&*reference).unwrap();
    let back: Reference = serde_json::from_str(&json).unwrap();
    assert_eq!(back, *reference);
    assert!(back.is_for(&specs(model, 1)));
    assert!(!back.is_for(&specs(model, 2)));
}

#[test]
fn working_a_reference_out_stops_once_its_time_is_up_and_names_the_step() {
    let Some(model) = small_model() else {
        return;
    };
    let found = work_out(model, &specs(model, 1), Duration::ZERO, &|_| {});
    assert_eq!(
        found,
        Err(NotWorkedOut::TookTooLong {
            step: STEPS[0],
            limit: Duration::ZERO
        })
    );
}
