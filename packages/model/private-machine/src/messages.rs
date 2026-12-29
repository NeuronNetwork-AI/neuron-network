use crate::{as_base64, receipt::Statement, refusal::Refusal, signer::Signed};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(tag = "do", rename_all = "kebab-case")]
pub enum Order {
    Answer {
        question: String,
        locked: String,
    },
    Sign {
        question: String,
        attempt: u32,
        machines: [String; 2],
        at: u64,
    },
    Stop {
        question: String,
    },
    Join {
        site: String,
        at: u64,
    },
}

#[derive(Serialize)]
#[serde(
    tag = "tell",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum Tell<'a> {
    Ready {
        machine: &'a str,
        #[serde(with = "as_base64")]
        lock_key: &'a [u8],
        models: [&'a str; 1],
    },
    Started {
        question: &'a str,
        #[serde(with = "as_base64")]
        nonce: &'a [u8],
    },
    Piece {
        question: &'a str,
        #[serde(with = "as_base64")]
        piece: &'a [u8],
    },
    Written {
        question: &'a str,
    },
    Refused {
        question: &'a str,
    },
    Signed {
        question: &'a str,
        attempt: u32,
        statement: &'a Statement,
        #[serde(with = "as_base64")]
        signature: &'a [u8],
    },
    Joined {
        at: u64,
        #[serde(with = "as_base64")]
        signature: &'a [u8],
    },
    NotSigned {
        question: &'a str,
        attempt: u32,
        why: String,
    },
}

impl<'a> Tell<'a> {
    pub fn signing(question: &'a str, attempt: u32, signed: &'a Result<Signed, Refusal>) -> Self {
        match signed {
            Ok(Signed {
                statement,
                signature,
            }) => Tell::Signed {
                question,
                attempt,
                statement,
                signature,
            },
            Err(why) => Tell::NotSigned {
                question,
                attempt,
                why: why.to_string(),
            },
        }
    }
}
