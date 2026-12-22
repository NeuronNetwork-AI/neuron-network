mod common;

use common::{buffer, small_config, start, zero_model};
use neuron_llm_core::{
    forward::{step, Scratch, Step},
    layout::{Error, Model, Session, DONE_EOS, DONE_FULL},
    matmul::Reference,
};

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
