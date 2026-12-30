use crate::{
    as_base64,
    crypt::{derive_key, open, Key},
    refusal::Refusal,
};
use hpke::{
    aead::AesGcm256, kdf::HkdfSha256, kem::XWing, Deserializable, Kem, OpModeR, Serializable,
};
use serde::Deserialize;
use sha2::{Digest, Sha256};

const SUITE: &str = "MLKEM768-X25519/HKDF-SHA256/AES-256-GCM";
const QUESTION_LABEL: &[u8] = b"neuron-private-question-v1";
const ANSWER_LABEL: &[u8] = b"neuron-private-answer-v1";
const QUESTION_SIZES: [usize; 4] = [16 << 10, 64 << 10, 256 << 10, 1 << 20];
const LENGTH_BYTES: usize = 4;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Opening {
    machine: String,
    #[serde(with = "as_base64")]
    exchange: Vec<u8>,
    #[serde(with = "as_base64")]
    wrapped_key: Vec<u8>,
}

#[derive(Deserialize)]
pub struct LockedQuestion {
    suite: String,
    openings: Vec<Opening>,
    #[serde(with = "as_base64")]
    fingerprint: Key,
    #[serde(with = "as_base64")]
    body: Vec<u8>,
}

pub struct Opened {
    pub sent: Vec<u8>,
    pub answer_key: Key,
    pub group: Vec<String>,
}

pub struct LockKeys {
    private: <XWing as Kem>::PrivateKey,
    public: <XWing as Kem>::PublicKey,
}

struct Unwrapped {
    question_key: Vec<u8>,
    answer_key: Key,
}

impl LockKeys {
    pub fn from_secret(secret: &Key) -> LockKeys {
        let private =
            <XWing as Kem>::PrivateKey::from_bytes(secret).expect("any 32 bytes are a key");
        let public = XWing::sk_to_pk(&private);
        LockKeys { private, public }
    }

    pub fn public_bytes(&self) -> Vec<u8> {
        self.public.to_bytes().to_vec()
    }

    fn unwrap(&self, opening: &Opening, fingerprint: &Key) -> Option<Unwrapped> {
        let exchange = <XWing as Kem>::EncappedKey::from_bytes(&opening.exchange).ok()?;
        let mut context = hpke::setup_receiver::<AesGcm256, HkdfSha256, XWing>(
            &OpModeR::Base,
            &self.private,
            &exchange,
            QUESTION_LABEL,
        )
        .ok()?;
        let question_key = context.open(&opening.wrapped_key, fingerprint).ok()?;
        let mut answer_key = [0; 32];
        context.export(ANSWER_LABEL, &mut answer_key).ok()?;
        Some(Unwrapped {
            question_key,
            answer_key,
        })
    }
}

fn unpad(padded: &[u8]) -> Option<&[u8]> {
    if !QUESTION_SIZES.contains(&padded.len()) {
        return None;
    }
    let (length, rest) = padded.split_first_chunk::<LENGTH_BYTES>()?;
    rest.get(..u32::from_be_bytes(*length) as usize)
}

fn open_body(question_key: &[u8], locked: &LockedQuestion) -> Option<Vec<u8>> {
    let body_hash = Sha256::digest(&locked.body);
    let fingerprint = derive_key(
        question_key,
        &body_hash,
        "neuron-private-question-v1 fingerprint",
    );
    if fingerprint != locked.fingerprint {
        return None;
    }
    let body_key = derive_key(question_key, &[], "neuron-private-question-v1 body");
    let padded = open(&body_key, 0, &locked.body)?;
    unpad(&padded).map(<[u8]>::to_vec)
}

pub fn open_question(
    locked: &LockedQuestion,
    machine: &str,
    keys: &LockKeys,
) -> Result<Opened, Refusal> {
    if locked.suite != SUITE {
        return Err(Refusal::UnknownLock);
    }
    let mut openings = locked.openings.iter();
    let opening = openings
        .find(|opening| opening.machine == machine)
        .ok_or(Refusal::NotForThisMachine)?;
    let unwrapped = keys
        .unwrap(opening, &locked.fingerprint)
        .ok_or(Refusal::Damaged)?;
    Ok(Opened {
        sent: open_body(&unwrapped.question_key, locked).ok_or(Refusal::Damaged)?,
        answer_key: unwrapped.answer_key,
        group: locked.openings.iter().map(|o| o.machine.clone()).collect(),
    })
}
