use neuron_llm_core::layout::{Config, Layout, Model, Sampling, Session, SessionLayout, DONE_FULL};
use neuron_llm_engine::{pool::places, Engine, EngineError, Options, Stats};

fn config() -> Config {
    Config {
        dim: 16,
        hidden: 16,
        n_layers: 2,
        n_heads: 4,
        n_kv_heads: 2,
        vocab: 16,
        seq_len: 8,
        attn_mult: 1,
        bos: 1,
        eos: 0,
        emb_block_cols: 0,
        head_dim: 0,
        features: 0,
        eps_q32: 0,
        emb_blocks_per_unit: 0,
    }
}

fn zero_model() -> Vec<u8> {
    let config = config();
    let mut blob = vec![0; Layout::new(&config).vocab_bytes];
    config.write(&mut blob);
    blob
}

fn session(prompt_length: usize) -> Vec<u8> {
    let mut buf = vec![0; SessionLayout::new(&config(), 8).unwrap().len];
    let prompt = vec![1; prompt_length];
    Session::init(config(), &mut buf, 8, &prompt, Sampling::GREEDY, &[0; 32]).unwrap();
    buf
}

fn state(buf: &mut [u8]) -> (usize, u32) {
    let session = Session::open(config(), buf).unwrap();
    (session.n_tokens(), session.done())
}

#[test]
fn an_empty_batch_does_nothing() {
    let blob = zero_model();
    let model = Model::parse(&blob).unwrap();
    let engine = Engine::new(&model, Options::default()).unwrap();

    let stats = engine.run(&mut []).unwrap();

    assert_eq!(stats, Stats::default());
}

#[test]
fn a_question_one_short_of_the_context_gets_one_word_and_stops_full() {
    let blob = zero_model();
    let model = Model::parse(&blob).unwrap();
    let engine = Engine::new(&model, Options::default()).unwrap();
    let mut buf = session(7);
    let mut written = vec![];

    engine
        .run_with(&mut [&mut buf[..]], |_, token| written.push(token))
        .unwrap();

    assert_eq!(written, [0]);
    assert_eq!(state(&mut buf), (8, DONE_FULL));
}

#[test]
fn running_a_finished_session_again_changes_nothing() {
    let blob = zero_model();
    let model = Model::parse(&blob).unwrap();
    let engine = Engine::new(&model, Options::default()).unwrap();
    let mut buf = session(7);
    engine.run(&mut [&mut buf[..]]).unwrap();
    let finished = buf.clone();

    let stats = engine.run(&mut [&mut buf[..]]).unwrap();

    assert_eq!(stats, Stats::default());
    assert!(buf == finished);
}

#[test]
fn a_session_of_the_wrong_size_is_named_and_none_in_the_batch_is_run() {
    let blob = zero_model();
    let model = Model::parse(&blob).unwrap();
    let engine = Engine::new(&model, Options::default()).unwrap();
    let mut good = session(1);
    let untouched = good.clone();
    let mut short = session(1);
    short.pop();

    let error = engine
        .run(&mut [&mut good[..], &mut short[..]])
        .unwrap_err();

    assert_eq!(error, EngineError::BadSession(1));
    assert!(good == untouched);
}

#[test]
fn a_model_with_a_layer_missing_cannot_be_loaded() {
    let blob = zero_model();
    let model = Model::parse_present(vec![(0, &blob[..64])], blob.len()).unwrap();

    let error = Engine::new(&model, Options::default()).err();

    assert_eq!(error, Some(EngineError::MissingWeights));
}

#[test]
fn a_card_listed_twice_gets_two_copies() {
    let copies = places("0,0", &[0], 1).unwrap();

    let named: Vec<_> = copies.iter().map(ToString::to_string).collect();

    assert_eq!(named, ["0", "0"]);
}

#[cfg(not(feature = "gpu"))]
#[test]
fn a_build_without_a_card_backend_takes_only_the_processor() {
    use neuron_llm_engine::pool::places_here;

    let refused = places_here("processor,all").unwrap_err();

    assert_eq!(
        refused,
        "this was built without --features gpu, so it can't use a graphics card"
    );
    assert_eq!(places_here("processor").unwrap().len(), 1);
}
