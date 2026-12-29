#![cfg(feature = "gpu")]

use neuron_llm_core::{
    host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer},
    layout::{Model, Sampling},
};
use neuron_llm_engine::{
    check::{compare_with, new_session, specs, Spec},
    Engine, EngineError, Options,
};

const NO_TIME: f64 = 0.0;
const AN_HOUR: f64 = 3600.0;

fn small_model() -> Option<Vec<u8>> {
    let weights = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../weights");
    let checkpoint = std::fs::read(weights.join("stories260K.bin")).ok()?;
    let checkpoint = Checkpoint::parse(&checkpoint).unwrap();
    let words = std::fs::read(weights.join("tok512.bin")).ok()?;
    let words = Tokenizer::parse(&words, checkpoint.shape.vocab).unwrap();
    Some(convert(&checkpoint, &words))
}

fn on_a_card<'a>(model: &'a Model<'a>) -> Option<Engine<'a>> {
    match Engine::new_gpu(model, Options::default()) {
        Err(EngineError::Gpu(why)) if why.starts_with("no GPU") => None,
        engine => Some(engine.unwrap()),
    }
}

fn pieces_for_two_answers(engine: &Engine, model: &Model) -> usize {
    let question = Spec {
        prompt: vec![1, 403, 407],
        max_seq: 32,
        max_new: 4,
        sampling: Sampling::GREEDY,
        repeat_q16: 1 << 16,
        repeat_window: 0,
        turns: vec![],
    };
    let mut one = new_session(model, &question);
    let mut other = one.clone();
    let before = engine.card_pieces_sent();
    engine.run(&mut [&mut one[..], &mut other[..]]).unwrap();
    engine.card_pieces_sent() - before
}

#[test]
fn a_card_given_almost_no_time_gets_the_smallest_pieces_and_writes_the_same_bytes() {
    let Some(blob) = small_model() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let Some(mut engine) = on_a_card(&model) else {
        return eprintln!("no GPU; skipped");
    };
    engine.limit_card_pieces(AN_HOUR);
    pieces_for_two_answers(&engine, &model);
    let whole = pieces_for_two_answers(&engine, &model);

    engine.limit_card_pieces(NO_TIME);
    let cut = pieces_for_two_answers(&engine, &model);

    assert_eq!((whole, cut), (8, 28));
    let checked = compare_with(&engine, &specs(&model, 4)).unwrap();
    assert!(checked.tokens > 0);
}
