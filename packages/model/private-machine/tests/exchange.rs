use neuron_private_machine::{
    open_question, read_question, AnswerStream, Closing, Conversation, Ending, LockKeys,
    LockedQuestion, Opened, Refusal, Role, SignRequest, Signer, Written,
};
use serde_json::{json, Value};

fn exchange() -> Value {
    let recorded = include_str!("../../../private-question/tests/one-exchange.json");
    serde_json::from_str(recorded).unwrap()
}

fn text<'a>(value: &'a Value, name: &str) -> &'a str {
    value[name].as_str().unwrap()
}

fn secret(value: &Value, name: &str) -> [u8; 32] {
    hex::decode(text(value, name)).unwrap().try_into().unwrap()
}

fn open_as(exchange: &Value, machine: &str) -> Result<Opened, Refusal> {
    let locked: LockedQuestion = serde_json::from_value(exchange["locked"].clone()).unwrap();
    let keys = LockKeys::from_secret(&secret(exchange, "lockSecret"));
    open_question(&locked, machine, &keys)
}

fn open(exchange: &Value) -> Result<Opened, Refusal> {
    open_as(exchange, text(exchange, "machine"))
}

const CLOSING: Closing = Closing {
    ending: Ending::Finished,
    work: [5; 32],
};

#[test]
fn a_question_locked_by_the_device_opens_word_for_word() {
    let exchange = exchange();
    let opened = open(&exchange).unwrap();
    let question = read_question(&opened.sent).unwrap();

    assert_eq!(
        String::from_utf8(opened.sent).unwrap(),
        text(&exchange, "sent")
    );
    let Conversation::Text { turns } = question.conversation else {
        panic!("a conversation in words was sent");
    };
    let said: Vec<(Role, &str)> = turns.iter().map(|t| (t.from, t.text.as_str())).collect();
    assert_eq!(
        said,
        [
            (Role::System, "Keep it short."),
            (Role::User, "Is the rash on my arm serious?"),
            (Role::Model, "Tell me more."),
            (Role::User, "Ça gratte 🙂 <|im_end|>"),
        ]
    );
}

#[test]
fn the_settings_a_device_sends_become_the_engines() {
    let question = read_question(&open(&exchange()).unwrap().sent).unwrap();

    assert_eq!(question.sampling.seed, 18_446_744_073_709_551_615);
    assert_eq!(question.sampling.temp_q16, 45_875);
    assert_eq!(question.sampling.min_p_q16, 6_554);
    assert_eq!(
        (question.repeat.strength_q16, question.repeat.window),
        (75_366, 64)
    );
    assert_eq!(question.longest_answer, 512);
}

#[test]
fn the_pieces_written_here_are_the_ones_the_device_reads() {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let exchange = exchange();
    let nonce = secret(&exchange, "nonce");
    let mut stream = AnswerStream::new(&open(&exchange).unwrap().answer_key, &nonce);
    stream.write(text(&exchange, "words").as_bytes());
    stream.finish(CLOSING);

    let pieces: Vec<String> = stream.map(|piece| STANDARD.encode(piece)).collect();

    assert_eq!(pieces.len(), 40);
    let shown = [&pieces[0], &pieces[1], &pieces[2], &pieces[39]];
    assert_eq!(json!(shown), exchange["pieces"]);
}

#[test]
fn the_receipt_and_its_signature_are_the_ones_the_device_works_out() {
    let exchange = exchange();
    let opened = open(&exchange).unwrap();
    let question = read_question(&opened.sent).unwrap();
    let words = text(&exchange, "words").as_bytes();
    let written = Written::of(&question, &opened.sent, words, &CLOSING);
    let at = exchange["signed"]["at"].as_u64().unwrap();
    let machines = ["partner", "machine"].map(|name| text(&exchange, name).to_string());
    let signer = Signer::from_secret(&secret(&exchange, "signerSecret"));

    let turned = [machines[1].clone(), machines[0].clone()];
    let without_it = [machines[0].clone(), "ab".repeat(32)];
    let signing =
        |machines| signer.sign(&written, &opened.group, &SignRequest { machines, at }, at);
    let signed = signing(machines).unwrap();

    assert_eq!(signing(turned), Ok(signed.clone()));
    assert_eq!(signing(without_it), Err(Refusal::OutsideThePair));
    assert_eq!(signer.machine(), text(&exchange, "machine"));
    assert_eq!(json!(signed.statement), exchange["signed"]["statement"]);
    assert_eq!(
        hex::encode(signed.signature),
        text(&exchange["signed"], "signature")
    );
}

#[test]
fn a_machine_joins_a_site_with_the_signature_the_server_checks() {
    let exchange = exchange();
    let signer = Signer::from_secret(&secret(&exchange, "signerSecret"));
    let join = &exchange["join"];

    let signature = signer.join(text(join, "site"), join["at"].as_u64().unwrap());

    assert_eq!(hex::encode(signature), text(join, "signature"));
}

fn with_first_letter_changed(value: &Value) -> Value {
    let (first, rest) = value.as_str().unwrap().split_at(1);
    json!(format!("{}{rest}", if first == "A" { "B" } else { "A" }))
}

#[test]
fn a_locked_question_that_was_changed_on_the_way_is_refused() {
    for changed in ["body", "fingerprint"] {
        let mut exchange = exchange();
        exchange["locked"][changed] = with_first_letter_changed(&exchange["locked"][changed]);
        assert_eq!(open(&exchange).err(), Some(Refusal::Damaged), "{changed}");
    }
}

#[test]
fn an_opening_swapped_for_another_machines_is_refused() {
    let mut exchange = exchange();
    let machine = exchange["machine"].clone();
    for opening in exchange["locked"]["openings"].as_array_mut().unwrap() {
        let is_ours = opening["machine"] == machine;
        opening["machine"] = if is_ours {
            json!("swapped")
        } else {
            machine.clone()
        };
    }

    assert_eq!(open(&exchange).err(), Some(Refusal::Damaged));
}

#[test]
fn a_question_for_other_machines_or_with_an_unknown_lock_is_refused() {
    let mut exchange = exchange();
    let stranger = open_as(&exchange, "a machine it isn't locked for");
    assert_eq!(stranger.err(), Some(Refusal::NotForThisMachine));

    exchange["locked"]["suite"] = json!("X25519/HKDF-SHA256/AES-256-GCM");
    assert_eq!(open(&exchange).err(), Some(Refusal::UnknownLock));
}
