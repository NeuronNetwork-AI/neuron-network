#![cfg(feature = "gpu")]

use neuron_llm_core::{
    host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer},
    layout::Model,
};
use neuron_llm_engine::{gpu, Engine, Options};
use std::path::Path;

fn stories260k() -> Option<Vec<u8>> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../weights");
    let checkpoint = Checkpoint::parse(&std::fs::read(dir.join("stories260K.bin")).ok()?).unwrap();
    let words = std::fs::read(dir.join("tok512.bin")).ok()?;
    let words = Tokenizer::parse(&words, checkpoint.shape.vocab).unwrap();
    Some(convert(&checkpoint, &words))
}

fn predicted_and_loaded(copies: usize) -> Option<(u64, u64)> {
    let blob = stories260k()?;
    let model = Model::parse_final(&blob).unwrap();
    let Some(&card) = gpu::usable(&gpu::cards()).first() else {
        eprintln!("no graphics card the engine can use; skipped");
        return None;
    };
    let cards = vec![card; copies];
    let predicted = gpu::shares(model.cfg.n_layers, 0, copies);
    let predicted = predicted
        .into_iter()
        .map(|share| gpu::weight_bytes_of(&model, share))
        .sum();
    let engine = Engine::new_split(&model, Options::default(), &cards).unwrap();
    Some((predicted, engine.weight_bytes() as u64))
}

#[test]
fn the_weights_foretold_for_a_card_are_what_it_holds_once_loaded() {
    let Some((predicted, loaded)) = predicted_and_loaded(1) else {
        return;
    };

    assert_eq!(predicted, loaded);
}

#[test]
fn the_weights_foretold_for_a_model_split_in_two_are_what_the_two_parts_hold() {
    let Some((predicted, loaded)) = predicted_and_loaded(2) else {
        return;
    };

    assert_eq!(predicted, loaded);
}
