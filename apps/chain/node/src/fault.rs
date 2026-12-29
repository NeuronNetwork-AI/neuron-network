use {
    crate::lane::{FaultKind, RunError},
    serde::{Deserialize, Serialize},
    solana_clock::Slot,
    solana_pubkey::Pubkey,
    thiserror::Error,
};

#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[error("this machine can't check slot {slot}: {why}. That says nothing about the block")]
pub struct Fault {
    pub slot: Slot,
    pub model: Pubkey,
    pub kind: FaultKind,
    pub why: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ToldFault {
    pub reason: FaultKind,
    pub model: String,
    pub slot: Slot,
}

impl Fault {
    pub fn of(slot: Slot, model: Pubkey, error: &RunError) -> Option<Fault> {
        let why = error.to_string();
        error.fault().map(|kind| Fault {
            slot,
            model,
            kind,
            why,
        })
    }

    pub fn told(&self) -> ToldFault {
        ToldFault {
            reason: self.kind,
            model: self.model.to_string(),
            slot: self.slot,
        }
    }
}

#[cfg(test)]
mod tests;
