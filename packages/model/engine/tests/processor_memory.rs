use {
    neuron_llm_core::{
        host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer},
        layout::{Model, MODEL_HEADER},
    },
    neuron_llm_engine::{
        pool::{machine_memory, Place},
        Engine, Options,
    },
    std::path::{Path, PathBuf},
};

fn weights(file: &str) -> PathBuf {
    let weights = Path::new(env!("CARGO_MANIFEST_DIR")).join("../weights");
    weights.join(file)
}

fn stories15m() -> Option<Vec<u8>> {
    let checkpoint = std::fs::read(weights("stories15M.bin")).ok()?;
    let checkpoint = Checkpoint::parse(&checkpoint).unwrap();
    let tokenizer = std::fs::read(weights("tokenizer.bin")).ok()?;
    let tokenizer = Tokenizer::parse(&tokenizer, checkpoint.shape.vocab).unwrap();
    Some(convert(&checkpoint, &tokenizer))
}

fn assert_said_from_the_header_as_held(blob: &[u8]) {
    let header = vec![(0, &blob[..MODEL_HEADER])];
    let unread = Model::parse_present(header, blob.len()).unwrap();
    let model = Model::parse(blob).unwrap();

    let said = machine_memory(&unread, &Place::Processor);

    let engine = Engine::new(&model, Options { max_rows: 1 }).unwrap();
    assert_eq!(said, engine.weight_bytes() as u64);
}

#[test]
fn a_story_models_header_says_the_memory_its_turned_weights_take_on_the_processor() {
    let Some(blob) = stories15m() else {
        return eprintln!("no weights; skipped");
    };
    assert_said_from_the_header_as_held(&blob);
}

#[test]
fn a_chat_models_header_says_the_memory_its_turned_weights_take_on_the_processor() {
    let Ok(blob) = std::fs::read(weights("smollm2-360m-instruct.nllm")) else {
        return eprintln!("no weights; skipped");
    };
    assert_said_from_the_header_as_held(&blob);
}
