use neuron_llm_core::{
    host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer},
    layout::Model,
};
use neuron_llm_engine::{
    card_check::{check_each, CardFault, OnClaimPick, OnPick, RunsModel},
    check::specs,
    Engine, EngineError, Options, Pick, Reread, Stats, Text,
};
use std::{path::Path, time::Duration};

const LONG_ENOUGH: Duration = Duration::from_secs(60);
const SOON: Duration = Duration::from_millis(500);

#[derive(Clone, Copy, PartialEq)]
enum Acts {
    Well,
    WritesAnotherWord,
    RereadsWrong,
    Panics,
    Freezes,
    TakesItsTimeOnTheProcessor,
}

struct TestCard {
    engine: Engine<'static>,
    acts: Acts,
}

impl RunsModel for TestCard {
    fn model(&self) -> &Model<'_> {
        self.engine.model()
    }

    fn options(&self) -> Options {
        self.engine.options()
    }

    fn can_freeze(&self) -> bool {
        self.acts != Acts::TakesItsTimeOnTheProcessor
    }

    fn run_picks(&self, sessions: &mut [&mut [u8]], on_pick: OnPick) -> Result<Stats, EngineError> {
        match self.acts {
            Acts::Panics => panic!("Parent device is lost"),
            Acts::Freezes => std::thread::sleep(Duration::from_secs(3_600)),
            Acts::TakesItsTimeOnTheProcessor => std::thread::sleep(SOON / 4),
            _ => {}
        }
        self.engine.run_picks(sessions, |p| {
            let token = p.token ^ (self.acts == Acts::WritesAnotherWord) as u32;
            on_pick(Pick { token, ..p })
        })
    }

    fn reread(&self, texts: &[Text], on_pick: OnClaimPick) -> Result<Reread, EngineError> {
        self.engine.reread(texts, |claim, p| {
            let token = p.token ^ (self.acts == Acts::RereadsWrong) as u32;
            on_pick(claim, Pick { token, ..p })
        })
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

fn check(acts: &[Acts], silence: Duration) -> Option<Vec<Result<(), CardFault>>> {
    let model = small_model()?;
    let cards = acts
        .iter()
        .map(|&acts| TestCard {
            engine: Engine::new(model, Options::default()).unwrap(),
            acts,
        })
        .collect();
    Some(check_each(model, cards, &specs(model, 1), silence))
}

#[test]
fn a_card_that_writes_another_word_fails_and_the_cards_beside_it_pass() {
    let acts = [Acts::Well, Acts::WritesAnotherWord, Acts::Well];
    let Some(found) = check(&acts, LONG_ENOUGH) else {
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
    let Some(found) = check(&[Acts::RereadsWrong], LONG_ENOUGH) else {
        return;
    };
    assert!(
        matches!(&found[0], Err(CardFault::Differs(m)) if m.how.starts_with("read again")),
        "{found:?}"
    );
}

#[test]
fn a_card_that_panics_fails_with_what_it_said_and_the_one_beside_it_passes() {
    let Some(found) = check(&[Acts::Panics, Acts::Well], LONG_ENOUGH) else {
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
    let Some(found) = check(&[Acts::Freezes], SOON) else {
        return;
    };
    assert_eq!(
        found[0].as_ref().unwrap_err().to_string(),
        "it stopped responding during the check: nothing for 500ms"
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
    let found = check_each(model, vec![lost, open()], &specs(model, 1), LONG_ENOUGH);
    assert!(matches!(found[0], Err(CardFault::Stopped(_))), "{found:?}");
    assert!(found[1].is_ok(), "{found:?}");
}

#[test]
fn a_slow_processor_is_never_taken_for_a_frozen_card() {
    let Some(found) = check(
        &[Acts::TakesItsTimeOnTheProcessor],
        Duration::from_millis(10),
    ) else {
        return;
    };
    assert!(found[0].is_ok(), "{found:?}");
}
