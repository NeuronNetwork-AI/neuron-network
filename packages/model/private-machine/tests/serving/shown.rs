use crate::host::{a_question, now, story_model, MODEL};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use neuron_llm_core::layout::Model;
use neuron_llm_engine::{Engine, Options};
use neuron_private_machine::{
    read_question, Answering, Check, Closing, Ending, Refusal, Shown, SignRequest, Signer, Written,
};
use serde_json::{json, Value};

struct Answered {
    sent: String,
    words: Vec<u8>,
    closing: Closing,
}

fn with_model(test: impl FnOnce(&Answering)) {
    let Some(blob) = story_model() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let engine = Engine::new(&model, Options::default()).unwrap();
    test(&Answering::new(engine, None));
}

fn answered(answering: &Answering, changes: Value) -> Answered {
    let sent = a_question(changes);
    let mut words = vec![];
    let question = read_question(sent.as_bytes()).unwrap();
    let closing = answering
        .answer(&question, |more| words.extend(more), || true)
        .unwrap();
    Answered {
        sent,
        words,
        closing,
    }
}

fn file(answered: &Answered, ending: &str) -> Value {
    let Answered {
        sent,
        words,
        closing,
    } = answered;
    let signers = [[1; 32], [2; 32]].map(|secret| Signer::from_secret(&secret));
    let mut machines = [signers[0].machine(), signers[1].machine()];
    machines.sort();
    let at = now();
    let question = read_question(sent.as_bytes()).unwrap();
    let written = Written::of(&question, sent.as_bytes(), words, closing);
    let signature_of = |machine: &String| {
        let signer = signers.iter().find(|s| s.machine() == *machine).unwrap();
        let request = SignRequest {
            machines: machines.clone(),
            at,
        };
        let signed = signer.sign(&written, &machines, &request, at).unwrap();
        STANDARD.encode(signed.signature)
    };
    json!({
        "version": 1,
        "receipt": { "machines": machines, "at": at },
        "signatures": [signature_of(&machines[0]), signature_of(&machines[1])],
        "sent": STANDARD.encode(sent),
        "answer": { "words": STANDARD.encode(words), "ending": ending, "work": STANDARD.encode(closing.work) },
    })
}

fn check(answering: &Answering, file: &Value) -> Result<Check, Refusal> {
    Shown::read(file.to_string().as_bytes())?.check(answering, MODEL)
}

#[test]
fn an_answer_the_model_gives_again_is_the_same() {
    with_model(|answering| {
        let written = answered(answering, json!({}));

        assert_eq!(
            check(answering, &file(&written, "longest")),
            Ok(Check::Same)
        );
    });
}

#[test]
fn an_answer_both_machines_signed_and_the_model_does_not_give_is_different() {
    with_model(|answering| {
        let mut written = answered(answering, json!({}));
        let right = written.words.clone();
        written.words = b"No.".to_vec();
        let other_words = check(answering, &file(&written, "longest"));
        let mut worked = answered(answering, json!({}));
        worked.closing.work = [9; 32];
        let other_work = check(answering, &file(&worked, "longest"));

        let different = Ok(Check::Different { words: right });
        assert_eq!(other_words, different);
        assert_eq!(other_work, different);
    });
}

#[test]
fn a_file_changed_after_it_was_signed_is_not_signed() {
    with_model(|answering| {
        let good = file(&answered(answering, json!({})), "longest");
        let other_seed = STANDARD.encode(a_question(json!({ "seed": "8" })));
        let changes = [
            ("/sent", json!(other_seed)),
            ("/answer/words", json!("Tm8u")),
            ("/answer/ending", json!("finished")),
            ("/receipt/at", json!(1)),
            ("/receipt/machines/0", json!("ab".repeat(32))),
            (
                "/receipt/machines/0",
                good["receipt"]["machines"][1].clone(),
            ),
            ("/signatures/0", good["signatures"][1].clone()),
        ];

        for (at, value) in changes {
            let mut changed = good.clone();
            *changed.pointer_mut(at).unwrap() = value;
            assert_eq!(check(answering, &changed), Ok(Check::NotSigned), "{at}");
        }
    });
}

#[test]
fn what_cannot_be_run_again_is_refused_with_the_reason() {
    with_model(|answering| {
        let good = answered(answering, json!({}));
        let elsewhere = answered(answering, json!({ "model": "cd".repeat(32) }));
        let mut stopped = answered(answering, json!({}));
        stopped.closing.ending = Ending::Stopped;
        let mut later = file(&good, "longest");
        later["version"] = json!(2);

        assert_eq!(
            check(answering, &file(&elsewhere, "longest")),
            Err(Refusal::AnotherModel)
        );
        assert_eq!(
            check(answering, &file(&stopped, "stopped")),
            Err(Refusal::WasStopped)
        );
        assert_eq!(check(answering, &later), Err(Refusal::NotAShownAnswer));
        assert_eq!(check(answering, &json!({})), Err(Refusal::NotAShownAnswer));
    });
}
