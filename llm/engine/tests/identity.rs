//! The engine leaves every session byte for byte where the Step path leaves it (see
//! `check`), for the small story models in llm/weights (llm/fetch.sh); skipped if they aren't
//! there. `NEURON_LANE_MODELS` names more converted models to check (paths to .nllm files,
//! separated by commas): `npm run llm:lane-check` runs every model there is.

use neuron_llm_core::{
    host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer},
    layout::Model,
};
use neuron_llm_engine::check::{compare, specs};

fn weights() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../weights")
}

fn converted(ckpt: &str, tok: &str) -> Option<Vec<u8>> {
    let ck = Checkpoint::parse(&std::fs::read(weights().join(ckpt)).ok()?).unwrap();
    let tok = Tokenizer::parse(&std::fs::read(weights().join(tok)).ok()?, ck.shape.vocab).unwrap();
    Some(convert(&ck, &tok))
}

fn check(name: &str, blob: &[u8], scale: usize) {
    let model = Model::parse(blob).unwrap();
    let checked = compare(&model, &specs(&model, scale)).unwrap_or_else(|m| panic!("{name}: {m:?}"));
    eprintln!("{name}: {checked:?}");
    assert!(checked.tokens > 0);
}

#[test]
fn stories260k_engine_matches_the_step_path() {
    let Some(blob) = converted("stories260K.bin", "tok512.bin") else { return eprintln!("no weights; skipped") };
    check("stories260K", &blob, 4);
}

#[test]
fn stories15m_engine_matches_the_step_path() {
    let Some(blob) = converted("stories15M.bin", "tokenizer.bin") else { return eprintln!("no weights; skipped") };
    check("stories15M", &blob, 1);
}

#[test]
fn named_models_engine_matches_the_step_path() {
    let Ok(list) = std::env::var("NEURON_LANE_MODELS") else { return };
    for path in list.split(',').filter(|p| !p.is_empty()) {
        let blob = std::fs::read(path).unwrap_or_else(|e| panic!("{path}: {e}"));
        check(path, &blob, 1);
    }
}
