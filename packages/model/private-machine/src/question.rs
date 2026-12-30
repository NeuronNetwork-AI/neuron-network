use crate::{as_base64, refusal::Refusal};
use neuron_llm_core::{forward::MAX_REPEAT_WINDOW, layout::Sampling};
use serde::Deserialize;

const ONE_Q16: f64 = 65_536.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    System,
    User,
    Model,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Turn {
    pub from: Role,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Conversation {
    Text { turns: Vec<Turn> },
    Tokens { tokens: Vec<u32> },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Repeat {
    pub strength_q16: u32,
    pub window: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Question {
    pub model: String,
    pub conversation: Conversation,
    pub sampling: Sampling,
    pub repeat: Repeat,
    pub longest_answer: u32,
    pub salt: [u8; 32],
    pub request_id: [u8; 32],
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WrittenSampling {
    temp: f64,
    min_p: f64,
    repeat: f64,
    repeat_window: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WrittenQuestion {
    model: String,
    conversation: Conversation,
    seed: String,
    sampling: WrittenSampling,
    longest_answer: u32,
    #[serde(with = "as_base64")]
    salt: [u8; 32],
    #[serde(with = "as_base64")]
    request_id: [u8; 32],
}

fn is_a_fingerprint(text: &str) -> bool {
    let is_lower_hex = |c: u8| matches!(c, b'0'..=b'9' | b'a'..=b'f');
    text.len() == 64 && text.bytes().all(is_lower_hex)
}

fn read_seed(text: &str) -> Option<u64> {
    let has_only_digits = text.bytes().all(|c| c.is_ascii_digit());
    text.parse()
        .ok()
        .filter(|_| has_only_digits && text.len() <= 20)
}

fn as_q16(value: f64) -> Option<u32> {
    let scaled = (value * ONE_Q16).round();
    (0.0..=f64::from(u32::MAX))
        .contains(&scaled)
        .then_some(scaled as u32)
}

fn read_sampling(written: &WrittenSampling, seed: u64) -> Option<(Sampling, Repeat)> {
    let sampling = Sampling {
        temp_q16: as_q16(written.temp)?,
        min_p_q16: as_q16(written.min_p).filter(|_| written.min_p <= 1.0)?,
        seed,
    };
    let repeat = Repeat {
        strength_q16: as_q16(written.repeat).filter(|_| written.repeat > 0.0)?,
        window: Some(written.repeat_window).filter(|&window| window <= MAX_REPEAT_WINDOW)?,
    };
    Some((sampling, repeat))
}

fn read(sent: &[u8]) -> Option<Question> {
    let written: WrittenQuestion = serde_json::from_slice(sent).ok()?;
    let (sampling, repeat) = read_sampling(&written.sampling, read_seed(&written.seed)?)?;
    let names_a_model = is_a_fingerprint(&written.model);
    (names_a_model && written.longest_answer > 0).then_some(Question {
        model: written.model,
        conversation: written.conversation,
        sampling,
        repeat,
        longest_answer: written.longest_answer,
        salt: written.salt,
        request_id: written.request_id,
    })
}

pub fn read_question(sent: &[u8]) -> Result<Question, Refusal> {
    read(sent).ok_or(Refusal::Damaged)
}
