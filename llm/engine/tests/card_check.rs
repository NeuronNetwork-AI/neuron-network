use neuron_llm_core::{
    host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer},
    layout::Model,
};
use neuron_llm_engine::{
    card_check::{check_each, CardFault, OnClaimPick, OnPick, RunsModel, Silence},
    check::specs,
    reread_by_layer, Engine, EngineError, Options, Pick, Reread, Stats, Text,
};
use std::{
    path::Path,
    sync::{
        atomic::{AtomicUsize, Ordering::SeqCst},
        Arc, Condvar, Mutex,
    },
    time::{Duration, Instant},
};

const LIMIT: Duration = Duration::from_secs(120);
const LOOKS: usize = 2;
const GIVES_UP: Duration = Duration::from_secs(5);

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

    fn silence(self: &Arc<TestTime>) -> Silence {
        let time = self.clone();
        Silence {
            limit: LIMIT,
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
    WaitsLongForTheProcessorsReread,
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
        if self.acts == Acts::GivesASignJustInTime {
            self.time.pass(LIMIT * 9 / 10);
            if self.signs.fetch_add(1, SeqCst) == 2 {
                self.time.wait_until_looked_at();
            }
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

    fn reread_on_processor(
        &self,
        texts: &[Text],
        on_pick: OnClaimPick,
    ) -> Result<Reread, EngineError> {
        if self.acts == Acts::WaitsLongForTheProcessorsReread {
            self.takes_twice_the_limit_once();
        }
        reread_by_layer(self.model(), texts, self.options(), on_pick)
    }
}

fn small_model() -> Option<&'static Model<'static>> {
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
}

fn check(acts: &[Acts]) -> Option<Vec<Result<(), CardFault>>> {
    let model = small_model()?;
    let time = TestTime::new();
    let cards = acts
        .iter()
        .map(|&acts| TestCard {
            engine: Engine::new(model, Options::default()).unwrap(),
            acts,
            time: time.clone(),
            signs: AtomicUsize::new(0),
        })
        .collect();
    Some(check_each(model, cards, &specs(model, 1), time.silence()))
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
fn a_card_that_freezes_fails_once_it_has_been_silent_for_the_limit() {
    let Some(found) = check(&[Acts::Freezes]) else {
        return;
    };
    assert_eq!(
        found[0].as_ref().unwrap_err().to_string(),
        "it stopped responding during the check: nothing for 120s"
    );
}

#[cfg(feature = "gpu")]
#[test]
fn a_real_card_passes_and_the_same_card_taken_away_fails() {
    use neuron_llm_engine::gpu;
    let Some(model) = small_model() else {
        return;
    };
    let Some(&card) = gpu::usable(&gpu::cards()).first() else {
        return eprintln!("no graphics card the engine can use; skipped");
    };
    let open = || Engine::new_split(model, Options::default(), &[card]).unwrap();
    let lost = open();
    lost.lose_card();
    let found = check_each(
        model,
        vec![lost, open()],
        &specs(model, 1),
        Silence::of(LIMIT),
    );
    assert!(matches!(found[0], Err(CardFault::Stopped(_))), "{found:?}");
    assert!(found[1].is_ok(), "{found:?}");
}

#[test]
fn a_card_that_gives_a_sign_just_in_time_passes_however_long_it_takes_in_all() {
    let Some(found) = check(&[Acts::GivesASignJustInTime]) else {
        return;
    };
    assert!(found[0].is_ok(), "{found:?}");
}

#[test]
fn the_time_the_processor_takes_for_its_own_reread_is_not_the_cards_silence() {
    let Some(found) = check(&[Acts::WaitsLongForTheProcessorsReread]) else {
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
