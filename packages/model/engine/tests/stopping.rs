use neuron_llm_core::{
    host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer},
    layout::{Model, Sampling, Session, SessionLayout, DONE_NO},
};
use neuron_llm_engine::{Engine, Options};
use std::{
    path::Path,
    sync::atomic::{AtomicUsize, Ordering},
};

fn story_model() -> Option<Vec<u8>> {
    let weights = Path::new(env!("CARGO_MANIFEST_DIR")).join("../weights");
    let checkpoint = std::fs::read(weights.join("stories260K.bin")).ok()?;
    let tokenizer = std::fs::read(weights.join("tok512.bin")).ok()?;
    let checkpoint = Checkpoint::parse(&checkpoint).unwrap();
    let tokenizer = Tokenizer::parse(&tokenizer, checkpoint.shape.vocab).unwrap();
    Some(convert(&checkpoint, &tokenizer))
}

fn new_session(model: &Model) -> Vec<u8> {
    let layout = SessionLayout::new(&model.cfg, 256).unwrap();
    let mut bytes = vec![0; layout.len];
    let prompt = [model.cfg.bos];
    Session::init(
        model.cfg,
        &mut bytes,
        256,
        &prompt,
        Sampling::GREEDY,
        &[0; 32],
    )
    .unwrap();
    bytes
}

#[test]
fn a_run_nobody_wants_any_more_stops_at_the_next_word_and_can_be_taken_up_again() {
    let Some(blob) = story_model() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let engine = Engine::new(&model, Options::default()).unwrap();
    let (mut whole, mut stopped) = (new_session(&model), new_session(&model));
    engine.run(&mut [&mut whole]).unwrap();
    let written = AtomicUsize::new(0);

    let on_pick = |_: neuron_llm_engine::Pick| {
        written.fetch_add(1, Ordering::Relaxed);
    };
    let goes_on = || written.load(Ordering::Relaxed) < 5;
    engine
        .run_while(&mut [&mut stopped], on_pick, goes_on)
        .unwrap();

    assert_eq!(written.load(Ordering::Relaxed), 5);
    assert_eq!(
        Session::open(model.cfg, &mut stopped).unwrap().done(),
        DONE_NO
    );
    engine.run(&mut [&mut stopped]).unwrap();
    assert!(whole == stopped);
}
