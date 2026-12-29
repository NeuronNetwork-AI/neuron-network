use crate::{
    answer_stream::{Closing, Ending},
    as_base64,
    question::Question,
};
use hmac::{Hmac, KeyInit, Mac};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

type Digest32 = [u8; 32];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Written {
    question: Digest32,
    request: Digest32,
    answer: Digest32,
    model: Digest32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Statement {
    #[serde(with = "as_base64")]
    pub question: Digest32,
    #[serde(with = "as_base64")]
    pub answer: Digest32,
    #[serde(with = "as_base64")]
    pub rest: Digest32,
}

pub fn label_for(purpose: &str) -> Vec<u8> {
    format!("neuron-private-receipt-v1 {purpose}").into_bytes()
}

fn salted(salt: &Digest32, purpose: &str, parts: &[&[u8]]) -> Digest32 {
    let mut mac = Hmac::<Sha256>::new_from_slice(salt).expect("a key of any length will do");
    mac.update(&label_for(purpose));
    parts.iter().for_each(|part| mac.update(part));
    mac.finalize().into_bytes().into()
}

fn hashed(purpose: &str, parts: &[&[u8]]) -> Digest32 {
    let mut hash = Sha256::new();
    hash.update(label_for(purpose));
    parts.iter().for_each(|part| hash.update(part));
    hash.finalize().into()
}

fn ending_byte(ending: Ending) -> u8 {
    match ending {
        Ending::Stopped => 0,
        Ending::Finished => 1,
        Ending::Longest => 2,
    }
}

impl Written {
    pub fn of(question: &Question, sent: &[u8], words: &[u8], closing: &Closing) -> Written {
        let ending = [ending_byte(closing.ending)];
        let mut model = [0; 32];
        hex::decode_to_slice(&question.model, &mut model).expect("a question names its model");
        Written {
            question: salted(&question.salt, "question", &[sent]),
            request: salted(&question.salt, "request", &[&question.request_id]),
            answer: salted(&question.salt, "answer", &[&ending, &closing.work, words]),
            model,
        }
    }

    pub fn statement(&self, [first, second]: &[Digest32; 2], at: u64) -> Statement {
        let at = at.to_le_bytes();
        Statement {
            question: self.question,
            answer: self.answer,
            rest: hashed("rest", &[&self.request, &self.model, first, second, &at]),
        }
    }
}

impl Statement {
    pub fn leaf(&self) -> Digest32 {
        hashed("leaf", &[&self.question, &self.answer, &self.rest])
    }
}
