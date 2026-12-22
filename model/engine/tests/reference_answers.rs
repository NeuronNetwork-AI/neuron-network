use neuron_llm_core::{
    host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer},
    layout::Model,
};
use neuron_llm_engine::{
    card_check::{check_each, Limits},
    check::specs,
    reference::{work_out, Digest, Reference},
    Engine, Options,
};
use std::{
    path::Path,
    sync::{Arc, OnceLock},
    time::Duration,
};

const NO_LIMIT: Duration = Duration::from_secs(24 * 3600);

fn small_model() -> Option<&'static Model<'static>> {
    static MODEL: OnceLock<Option<&'static Model<'static>>> = OnceLock::new();
    *MODEL.get_or_init(|| {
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
    })
}

fn right_answers() -> Option<(&'static Model<'static>, Reference)> {
    static REFERENCE: OnceLock<Reference> = OnceLock::new();
    let model = small_model()?;
    let reference = REFERENCE
        .get_or_init(|| work_out(model, &specs(model, 1), NO_LIMIT, &|_| {}).expect("worked out"));
    Some((model, reference.clone()))
}

fn said_of_a_card(model: &'static Model<'static>, held_to: Reference) -> String {
    let found = check_each(
        vec![Engine::new(model, Options::default()).unwrap()],
        &specs(model, 1),
        Arc::new(held_to),
        Limits::of(NO_LIMIT, NO_LIMIT),
        Arc::new(|_, _| {}),
    );
    match &found[0] {
        Ok(()) => "passed".into(),
        Err(fault) => fault.to_string(),
    }
}

#[test]
fn a_card_held_to_an_answer_that_ends_differently_fails_on_the_answers() {
    let Some((model, mut changed)) = right_answers() else {
        return;
    };
    changed.written.texts[0].claims[0].rng_after ^= 1;

    let said = said_of_a_card(model, changed);

    assert!(
        said.contains("the answers: an answer isn't the model's, in session 0 after turn 0"),
        "{said}"
    );
}

#[test]
fn a_card_held_to_another_residual_behind_a_pick_fails_on_the_picks() {
    let Some((model, mut changed)) = right_answers() else {
        return;
    };
    changed.written.picks[0][0][0].residual = Digest::of(b"another residual");

    let said = said_of_a_card(model, changed);

    assert!(
        said.contains("the answers: the picks aren't the model's, in session 0 after turn 0"),
        "{said}"
    );
}

#[test]
fn a_card_that_reads_an_altered_answer_otherwise_than_the_reference_says_fails() {
    let Some((model, mut changed)) = right_answers() else {
        return;
    };
    let altered = &mut changed.altered[0];
    altered.verdicts.iter_mut().for_each(|v| *v = None);

    let said = said_of_a_card(model, changed);

    assert!(said.contains("read again: "), "{said}");
    assert!(said.contains(" against [None"), "{said}");
}

#[test]
fn a_digest_of_sixty_five_hex_digits_is_refused() {
    let written = format!("\"{}0\"", "ab".repeat(32));

    let refused = serde_json::from_str::<Digest>(&written).unwrap_err();

    assert_eq!(refused.to_string(), "a digest is 64 hex digits");
}

#[test]
fn a_digest_with_a_letter_that_is_not_hex_is_refused() {
    let written = format!("\"{}zz\"", "ab".repeat(31));

    let refused = serde_json::from_str::<Digest>(&written).unwrap_err();

    assert_eq!(refused.to_string(), "a digest is 64 hex digits");
}
