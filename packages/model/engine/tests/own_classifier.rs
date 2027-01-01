mod made_up;

use made_up::{made_up_checkpoint, noise, OneBytePerToken};
use neuron_llm_core::{
    host::{convert::convert, llama2c::Shape},
    layout::{Model, Rules, OWN_CLASSIFIER},
};
use neuron_llm_engine::{
    check::{compare_by, specs},
    Engine,
};

const SHAPE: Shape = Shape {
    dim: 128,
    hidden: 256,
    n_layers: 2,
    n_heads: 4,
    n_kv_heads: 2,
    vocab: 700,
    seq_len: 64,
    head_dim: 0,
};

fn with_its_own_classifier() -> Vec<u8> {
    let mut checkpoint = made_up_checkpoint(SHAPE, true);
    let mut seed = 0x0C1A_55E5;
    checkpoint.wcls = noise(&mut seed, SHAPE.vocab * SHAPE.dim, 0.0, 0.08);
    convert(&checkpoint, &OneBytePerToken)
}

#[test]
fn a_model_with_its_own_classifier_is_the_machines_and_not_the_chains() {
    let blob = with_its_own_classifier();
    let model = Model::parse_for(&blob, Rules::Machine).unwrap();
    assert_ne!(model.cfg.features & OWN_CLASSIFIER, 0);
    assert!(Model::parse(&blob).is_err());
}

#[test]
fn the_engine_on_the_processor_writes_the_step_paths_bytes() {
    let blob = with_its_own_classifier();
    let model = Model::parse_for(&blob, Rules::Machine).unwrap();
    let checked = compare_by(&model, &specs(&model, 1), |opts| {
        Engine::new(&model, opts).unwrap()
    })
    .unwrap_or_else(|m| panic!("its own classifier on the processor: {m:?}"));
    assert!(checked.tokens > 0);
}

#[cfg(feature = "gpu")]
#[test]
fn the_engine_on_a_card_writes_the_step_paths_bytes() {
    use neuron_llm_engine::gpu;
    let Some(card) = gpu::usable(&gpu::cards()).first().copied() else {
        eprintln!("no card the engine can use; skipped");
        return;
    };
    let blob = with_its_own_classifier();
    let model = Model::parse_for(&blob, Rules::Machine).unwrap();
    let checked = compare_by(&model, &specs(&model, 1), |opts| {
        Engine::new_card(&model, opts, card).unwrap()
    })
    .unwrap_or_else(|m| panic!("its own classifier on {}: {m:?}", gpu::cards()[card].name));
    eprintln!(
        "its own classifier on {}: {checked:?}",
        gpu::cards()[card].name
    );
    assert!(checked.tokens > 0);
}
