use {
    serde::{Deserialize, Serialize},
    solana_clock::Slot,
    std::fmt,
};

const ROOT_HEX_DIGITS: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerNamed {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub index: Option<usize>,
    pub conversation: String,
    pub request_slot: Slot,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct WordsPart {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recorded: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ran: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "what", rename_all = "kebab-case")]
pub enum Told {
    Answer {
        #[serde(flatten)]
        answer: AnswerNamed,
        #[serde(flatten)]
        words: WordsPart,
    },
    NotAsked {
        #[serde(flatten)]
        answer: AnswerNamed,
    },
    NotAnAnswer {
        #[serde(flatten)]
        answer: AnswerNamed,
    },
    StateRoot {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        recorded: Option<String>,
        ran: String,
    },
    Checkpoint {
        recorded: String,
        ran: String,
    },
    Transaction {
        index: usize,
    },
    Blockhash,
    ParentBlockhash,
    Time,
    Work,
    Unreadable,
    Order,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Difference {
    pub told: Told,
    pub said: String,
}

impl Difference {
    pub fn new(told: Told, said: impl Into<String>) -> Difference {
        let said = said.into();
        Difference { told, said }
    }
}

impl fmt::Display for Difference {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.said)
    }
}

pub fn in_words(differences: &[Difference]) -> String {
    let said: Vec<&str> = differences.iter().map(|d| d.said.as_str()).collect();
    said.join("; ")
}

pub fn root_in(recorded: &str) -> Option<String> {
    let is_digit = |c: char| c.is_ascii_digit() || ('a'..='f').contains(&c);
    let is_root = recorded.len() == ROOT_HEX_DIGITS && recorded.chars().all(is_digit);
    is_root.then(|| recorded.to_string())
}

#[cfg(test)]
mod tests;
