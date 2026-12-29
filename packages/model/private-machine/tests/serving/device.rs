use aes_gcm::{aead::Aead, Aes256Gcm, KeyInit};
use base64::{engine::general_purpose::STANDARD, Engine};
use hkdf::Hkdf;
use hpke::{
    aead::AesGcm256, kdf::HkdfSha256, kem::XWing, Deserializable, Kem, OpModeS, Serializable,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

const QUESTION_KEY: [u8; 32] = [3; 32];

pub struct Locked {
    pub question: Value,
    pub answer_key: [u8; 32],
}

fn derived(secret: &[u8], salt: &[u8], purpose: &str) -> [u8; 32] {
    let mut key = [0; 32];
    let extracted = Hkdf::<Sha256>::new(Some(salt), secret);
    extracted.expand(purpose.as_bytes(), &mut key).unwrap();
    key
}

fn sealed_body(padded: &[u8]) -> Vec<u8> {
    let body_key = derived(&QUESTION_KEY, &[], "neuron-private-question-v1 body");
    let cipher = Aes256Gcm::new(&body_key.into());
    cipher.encrypt(&[0; 12].into(), padded).unwrap()
}

pub fn with_other_words(mut question: Value, sent: &str) -> Value {
    question["body"] = json!(STANDARD.encode(sealed_body(&padded(sent, 16 << 10))));
    question
}

fn padded(sent: &str, size: usize) -> Vec<u8> {
    let mut padded = (sent.len() as u32).to_be_bytes().to_vec();
    padded.extend(sent.as_bytes());
    padded.resize(size, 0);
    padded
}

pub fn lock(sent: &str, machine: &str, lock_key: &str) -> Locked {
    lock_padded(&padded(sent, 16 << 10), machine, lock_key)
}

pub fn lock_in_an_odd_size(sent: &str, machine: &str, lock_key: &str) -> Locked {
    lock_padded(&padded(sent, 20_000), machine, lock_key)
}

fn lock_padded(padded: &[u8], machine: &str, lock_key: &str) -> Locked {
    let body = sealed_body(padded);
    let salt = Sha256::digest(&body);
    let fingerprint = derived(
        &QUESTION_KEY,
        &salt,
        "neuron-private-question-v1 fingerprint",
    );
    let key = STANDARD.decode(lock_key).unwrap();
    let key = <XWing as Kem>::PublicKey::from_bytes(&key).unwrap();
    let label = b"neuron-private-question-v1";
    let (exchange, mut context) =
        hpke::setup_sender::<AesGcm256, HkdfSha256, XWing>(&OpModeS::Base, &key, label).unwrap();
    let wrapped = context.seal(&QUESTION_KEY, &fingerprint).unwrap();
    let mut answer_key = [0; 32];
    let export = b"neuron-private-answer-v1";
    context.export(export, &mut answer_key).unwrap();
    let opening = json!({
        "machine": machine,
        "exchange": STANDARD.encode(exchange.to_bytes()),
        "wrappedKey": STANDARD.encode(wrapped),
    });
    let partner = json!({ "machine": crate::PARTNER, "exchange": "", "wrappedKey": "" });
    let question = json!({
        "suite": "MLKEM768-X25519/HKDF-SHA256/AES-256-GCM",
        "openings": [partner, opening],
        "fingerprint": STANDARD.encode(fingerprint),
        "body": STANDARD.encode(body),
    });
    Locked {
        question,
        answer_key,
    }
}

pub struct Answer {
    pub words: Vec<u8>,
    pub ending: u8,
    pub work: Vec<u8>,
    pub pieces: usize,
}

pub fn read(answer_key: &[u8; 32], nonce: &str, pieces: &[String]) -> Answer {
    let nonce = STANDARD.decode(nonce).unwrap();
    let key = derived(answer_key, &nonce, "neuron-private-answer-v1 stream");
    let cipher = Aes256Gcm::new(&key.into());
    let mut answer = Answer {
        words: vec![],
        ending: 0,
        work: vec![],
        pieces: pieces.len(),
    };
    for (count, piece) in pieces.iter().enumerate() {
        let mut nonce = [0; 12];
        nonce[4..].copy_from_slice(&(count as u64).to_be_bytes());
        let sealed = STANDARD.decode(piece).unwrap();
        let piece = cipher.decrypt(&nonce.into(), &sealed[..]).unwrap();
        match piece[0] {
            0 => answer.words.extend(&piece[2..2 + piece[1] as usize]),
            ending => {
                answer.ending = ending;
                answer.work = piece[2..34].to_vec();
            }
        }
    }
    answer
}
