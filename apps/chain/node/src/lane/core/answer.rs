use {
    super::{
        error::Misshapen,
        fingerprint::{TraceStep, WorkTrace},
    },
    crate::difference::WordsPart,
    neuron_llm_core::layout::{DONE_EOS, DONE_FULL, DONE_LIMIT},
    neuron_llm_engine::{Claim, Next, Text, Wrong},
    neuron_sequencer::lane::{Answer, Conversation, ENDED_FULL, ENDED_LIMIT, ENDED_TURN},
    std::fmt,
};

#[cfg(test)]
mod tests;

struct Ending {
    recorded: u8,
    engine: u32,
    name: &'static str,
}

const ENDINGS: [Ending; 3] = [
    Ending {
        recorded: ENDED_TURN,
        engine: DONE_EOS,
        name: "turn",
    },
    Ending {
        recorded: ENDED_FULL,
        engine: DONE_FULL,
        name: "full",
    },
    Ending {
        recorded: ENDED_LIMIT,
        engine: DONE_LIMIT,
        name: "limit",
    },
];

pub fn ended_name(ended: u8) -> Option<&'static str> {
    Some(ending(ended)?.name)
}

pub fn ended_named(name: &str) -> Option<u8> {
    let ending = ENDINGS.iter().find(|ending| ending.name == name)?;
    Some(ending.recorded)
}

pub fn ended_by(engine: u32) -> Option<u8> {
    let ending = ENDINGS.iter().find(|ending| ending.engine == engine)?;
    Some(ending.recorded)
}

fn ending(recorded: u8) -> Option<&'static Ending> {
    ENDINGS.iter().find(|ending| ending.recorded == recorded)
}

#[derive(Debug, Clone)]
pub struct Written {
    pub card: Option<usize>,
    pub answer: Answer,
    pub trace: Vec<TraceStep>,
}

#[derive(Debug, Clone)]
pub struct Reading {
    pub differs: Option<Differs>,
    pub trace: Vec<TraceStep>,
}

impl Reading {
    pub fn of(answer: &Answer, wrong: Option<Wrong>, work: WorkTrace) -> Reading {
        let is_same_work = work.fingerprint == answer.fingerprint;
        let other_work = (!is_same_work).then_some(Differs::Fingerprint);
        Reading {
            differs: wrong.map(Differs::Text).or(other_work),
            trace: work.steps,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Differs {
    Text(Wrong),
    Fingerprint,
}

impl Differs {
    pub fn words_part(&self) -> WordsPart {
        match self {
            Differs::Text(Wrong::At {
                word,
                claimed,
                model,
            }) => WordsPart {
                at: Some(*word),
                recorded: token_of(claimed),
                ran: token_of(model),
            },
            Differs::Text(Wrong::Rng { .. }) | Differs::Fingerprint => WordsPart::default(),
        }
    }
}

fn token_of(next: &Next) -> Option<u32> {
    match next {
        Next::Word(token) => Some(*token),
        Next::End(_) => None,
    }
}

impl fmt::Display for Differs {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Differs::Text(Wrong::At {
                word,
                claimed,
                model,
            }) => write!(
                f,
                "word {} is {}, and the model writes {}",
                word + 1,
                describe(claimed),
                describe(model)
            ),
            Differs::Text(Wrong::Rng { .. }) => {
                f.write_str("the words are the model's, and the sampling state after them isn't")
            }
            Differs::Fingerprint => {
                f.write_str("the words are the model's, and the work's fingerprint isn't")
            }
        }
    }
}

fn describe(next: &Next) -> String {
    match next {
        Next::Word(token) => format!("token {token}"),
        Next::End(_) => "the end".to_string(),
    }
}

pub fn ending_is_known(answer: &Answer) -> bool {
    ending(answer.ended).is_some()
}

pub fn claim_of(question: &Conversation, answer: &Answer) -> Option<Claim> {
    let ended = ending(answer.ended)?.engine;
    Some(Claim {
        from: question.tokens.len(),
        len: answer.tokens.len(),
        max_new: question.max_new as usize,
        ended,
        rng: question.rng,
        rng_after: answer.rng,
    })
}

pub fn answer_text(question: &Conversation, answer: &Answer) -> Option<Text> {
    let claim = claim_of(question, answer)?;
    Some(Text {
        tokens: [&question.tokens[..], &answer.tokens[..]].concat(),
        max_seq: question.capacity as usize,
        temp_q16: question.temp_q16,
        min_p_q16: question.min_p_q16,
        repeat_q16: question.repeat_q16,
        repeat_window: question.repeat_window as usize,
        claims: vec![claim],
    })
}

pub fn room(question: &Conversation) -> usize {
    (question.capacity as usize).saturating_sub(question.tokens.len())
}

pub fn misshapen(question: &Conversation, answer: &Answer) -> Option<Misshapen> {
    let words = answer.tokens.len();
    let has_limit = question.max_new != 0;
    let counted = (answer.positions_read, answer.positions_written as usize);
    if ending(answer.ended).is_none() {
        Some(Misshapen::Ending)
    } else if words > room(question) {
        Some(Misshapen::OverCapacity)
    } else if has_limit && words > question.max_new as usize {
        Some(Misshapen::OverAsked)
    } else if answer.tokens.iter().any(|&t| t >= question.vocab) {
        Some(Misshapen::UnknownWord)
    } else if counted != (question.read, words) {
        Some(Misshapen::Positions)
    } else {
        None
    }
}
