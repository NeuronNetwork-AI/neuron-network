use crate::{
    answer_stream::{Closing, Ending},
    answering::Answering,
    as_base64,
    question::{read_question, Question},
    receipt::Written,
    refusal::Refusal,
    signer::{have_both_signed, SignRequest},
};
use serde::Deserialize;

const VERSION: u32 = 1;

#[derive(Deserialize)]
struct Receipt {
    machines: [String; 2],
    at: u64,
}

#[derive(Deserialize)]
struct Signature(#[serde(with = "as_base64")] [u8; 64]);

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum WrittenEnding {
    Stopped,
    Finished,
    Longest,
}

#[derive(Deserialize)]
struct Answer {
    #[serde(with = "as_base64")]
    words: Vec<u8>,
    ending: WrittenEnding,
    #[serde(with = "as_base64")]
    work: [u8; 32],
}

#[derive(Deserialize)]
struct File {
    version: u32,
    receipt: Receipt,
    signatures: [Signature; 2],
    #[serde(with = "as_base64")]
    sent: Vec<u8>,
    answer: Answer,
}

pub struct Shown {
    question: Question,
    sent: Vec<u8>,
    words: Vec<u8>,
    closing: Closing,
    request: SignRequest,
    signatures: [[u8; 64]; 2],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Check {
    Same,
    Different { words: Vec<u8> },
    NotSigned,
}

fn ending_in(written: WrittenEnding) -> Ending {
    match written {
        WrittenEnding::Stopped => Ending::Stopped,
        WrittenEnding::Finished => Ending::Finished,
        WrittenEnding::Longest => Ending::Longest,
    }
}

impl Shown {
    pub fn read(file: &[u8]) -> Result<Shown, Refusal> {
        let file: File = serde_json::from_slice(file)
            .ok()
            .filter(|file: &File| file.version == VERSION)
            .ok_or(Refusal::NotAShownAnswer)?;
        let question = read_question(&file.sent).map_err(|_| Refusal::NotAShownAnswer)?;
        Ok(Shown {
            question,
            sent: file.sent,
            words: file.answer.words,
            closing: Closing {
                ending: ending_in(file.answer.ending),
                work: file.answer.work,
            },
            request: SignRequest {
                machines: file.receipt.machines,
                at: file.receipt.at,
            },
            signatures: file.signatures.map(|Signature(bytes)| bytes),
        })
    }

    fn is_signed(&self) -> bool {
        let written = Written::of(&self.question, &self.sent, &self.words, &self.closing);
        have_both_signed(&written, &self.request, &self.signatures)
    }

    pub fn check(&self, answering: &Answering, model: &str) -> Result<Check, Refusal> {
        if !self.is_signed() {
            return Ok(Check::NotSigned);
        }
        if self.question.model != model {
            return Err(Refusal::AnotherModel);
        }
        if self.closing.ending == Ending::Stopped {
            return Err(Refusal::WasStopped);
        }
        let mut words = Vec::new();
        let closing = answering.answer(&self.question, |more| words.extend(more), || true)?;
        let is_same = words == self.words && closing == self.closing;
        Ok(if is_same {
            Check::Same
        } else {
            Check::Different { words }
        })
    }
}
