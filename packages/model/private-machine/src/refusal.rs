use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    UnknownLock,
    NotForThisMachine,
    Damaged,
    AnotherModel,
    NotAConversation,
    TooLong,
    NothingToSign,
    OutsideThePair,
    OutsideTheGroup,
    WrongTime,
    NotAShownAnswer,
    WasStopped,
}

impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str(match self {
            Refusal::UnknownLock => "This question is locked in a way this version doesn't know.",
            Refusal::NotForThisMachine => "This question isn't locked for this machine.",
            Refusal::Damaged => "These locked bytes were changed, cut short or put out of order.",
            Refusal::AnotherModel => "This machine doesn't hold the model the question is for.",
            Refusal::NotAConversation => "The conversation can't be read by this model.",
            Refusal::TooLong => "The conversation is too long for this model.",
            Refusal::NothingToSign => "This machine has no finished answer to that question.",
            Refusal::OutsideThePair => {
                "This machine isn't one of the two that answer this question."
            }
            Refusal::OutsideTheGroup => "The other machine isn't one the question was locked for.",
            Refusal::NotAShownAnswer => {
                "This file doesn't hold a private answer with its receipt, or it was damaged."
            }
            Refusal::WasStopped => "This answer was stopped early, and can't be run again.",
            Refusal::WrongTime => "The time to sign is too far from this machine's own clock.",
        })
    }
}

impl std::error::Error for Refusal {}
