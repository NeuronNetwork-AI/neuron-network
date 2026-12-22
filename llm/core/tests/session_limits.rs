mod common;

use common::{small_config, zero_model};
use neuron_llm_core::{
    forward::{step, Scratch, Step},
    layout::{
        Config, Error, Model, Sampling, Session, SessionLayout, SessionShape, DONE_EOS, DONE_FULL,
    },
    matmul::Reference,
};

fn buffer() -> Vec<u8> {
    vec![0; SessionLayout::new(&small_config(), 8).unwrap().len]
}

fn start(buf: &mut [u8], prompt: &[u32]) -> Result<(), Error> {
    Session::init(small_config(), buf, 8, prompt, Sampling::GREEDY, &[0; 32]).map(drop)
}

fn start_with(min_p_q16: u32, repeat_window: usize) -> Result<(), Error> {
    let shape = SessionShape {
        max_seq: 8,
        part_layers: 0,
        max_new: 0,
        repeat_q16: 0,
        repeat_window,
    };
    let sampling = Sampling {
        temp_q16: 1,
        min_p_q16,
        seed: 1,
    };
    let mut buf = buffer();
    Session::init_with(small_config(), &mut buf, shape, &[1], sampling, &[0; 32]).map(drop)
}

#[test]
fn a_context_of_nothing_or_past_the_models_is_refused() {
    let config = small_config();

    assert_eq!(SessionLayout::new(&config, 0), Err(Error::BadSession));
    assert_eq!(SessionLayout::new(&config, 9), Err(Error::BadSession));
    assert!(SessionLayout::new(&config, 8).is_ok());
}

#[test]
fn a_prompt_must_leave_room_for_one_more_token() {
    let mut buf = buffer();

    assert_eq!(start(&mut buf, &[1; 8]), Err(Error::BadPrompt));
    assert_eq!(start(&mut buf, &[1; 7]), Ok(()));
}

#[test]
fn an_empty_prompt_or_one_without_the_start_token_is_refused() {
    let mut buf = buffer();

    assert_eq!(start(&mut buf, &[]), Err(Error::BadPrompt));
    assert_eq!(start(&mut buf, &[2]), Err(Error::BadPrompt));
}

#[test]
fn a_prompt_token_outside_the_vocabulary_is_refused() {
    let mut buf = buffer();

    assert_eq!(start(&mut buf, &[1, 16]), Err(Error::BadPrompt));
    assert_eq!(start(&mut buf, &[1, 15]), Ok(()));
}

#[test]
fn a_session_buffer_one_byte_off_is_refused() {
    let mut long = buffer();
    long.push(0);
    let mut short = buffer();
    short.pop();

    assert_eq!(start(&mut long, &[1]), Err(Error::BadSession));
    assert_eq!(start(&mut short, &[1]), Err(Error::BadSession));
}

#[test]
fn a_cut_off_above_the_top_token_is_refused() {
    assert_eq!(start_with(65_537, 0), Err(Error::BadSession));
    assert_eq!(start_with(65_536, 0), Ok(()));
}

#[test]
fn a_repetition_window_past_256_positions_is_refused() {
    assert_eq!(start_with(0, 257), Err(Error::BadSession));
    assert_eq!(start_with(0, 256), Ok(()));
}

#[test]
fn opening_a_session_whose_context_is_longer_than_the_models_is_refused() {
    let longer = Config {
        seq_len: 16,
        ..small_config()
    };
    let mut buf = vec![0; SessionLayout::new(&longer, 9).unwrap().len];
    Session::init(longer, &mut buf, 9, &[1], Sampling::GREEDY, &[0; 32]).unwrap();

    assert!(Session::open(longer, &mut buf).is_ok());
    assert!(Session::open(small_config(), &mut buf).is_err());
}

#[test]
fn a_seed_of_zero_still_gives_the_generator_a_state() {
    let mut buf = buffer();
    start(&mut buf, &[1]).unwrap();

    let session = Session::open(small_config(), &mut buf).unwrap();

    assert_ne!(session.rng(), 0);
}

#[test]
fn a_turn_may_be_appended_up_to_one_short_of_the_context() {
    let mut buf = buffer();
    start(&mut buf, &[1, 2]).unwrap();
    let mut session = Session::open(small_config(), &mut buf).unwrap();
    session.set_done(DONE_EOS);

    assert_eq!(session.append(&[3; 6], 0), Err(Error::BadPrompt));
    assert_eq!(session.append(&[3; 5], 0), Ok(()));
    assert_eq!(session.n_tokens(), 7);
}

#[test]
fn appending_nothing_or_an_unknown_token_is_refused() {
    let mut buf = buffer();
    start(&mut buf, &[1]).unwrap();
    let mut session = Session::open(small_config(), &mut buf).unwrap();
    session.set_done(DONE_EOS);

    assert_eq!(session.append(&[], 0), Err(Error::BadPrompt));
    assert_eq!(session.append(&[16], 0), Err(Error::BadPrompt));
    assert_eq!(session.n_tokens(), 1);
}

#[test]
fn a_full_session_takes_no_more_turns() {
    let mut buf = buffer();
    start(&mut buf, &[1]).unwrap();
    let mut session = Session::open(small_config(), &mut buf).unwrap();
    session.set_done(DONE_FULL);

    assert_eq!(session.append(&[3], 0), Err(Error::BadSession));
}

#[test]
fn a_reply_stops_full_when_the_context_holds_its_last_token() {
    let blob = zero_model();
    let model = Model::parse(&blob).unwrap();
    let mut buf = buffer();
    start(&mut buf, &[1; 7]).unwrap();
    let mut session = Session::open(model.cfg, &mut buf).unwrap();
    let (words, bytes) = Scratch::sizes(&model.cfg, 8);
    let (mut words, mut bytes) = (vec![0; words], vec![0; bytes]);
    let mut scratch = Scratch::new(&model.cfg, 8, &mut words, &mut bytes);
    let mut written = vec![];

    loop {
        match step(&model, &mut session, &mut scratch, &mut Reference) {
            Step::Done => break,
            Step::Token(token) => written.push(token),
            _ => {}
        }
    }

    assert_eq!(written, [0]);
    assert_eq!((session.n_tokens(), session.done()), (8, DONE_FULL));
}
