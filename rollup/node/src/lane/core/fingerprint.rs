use {
    super::request::RequestKey,
    neuron_llm_engine::Pick,
    sha2::{Digest, Sha256},
    solana_clock::Slot,
    solana_pubkey::Pubkey,
};

#[cfg(test)]
mod tests;

const DOMAIN: &[u8] = b"neuron-lane-work-v1";

pub fn fingerprint_start(conversation: &Pubkey, request_slot: Slot) -> [u8; 32] {
    let mut hash = Sha256::new();
    hash.update(DOMAIN);
    hash.update(conversation.as_ref());
    hash.update(request_slot.to_le_bytes());
    hash.finalize().into()
}

pub fn fingerprint_step(before: &[u8; 32], pick: &Pick) -> [u8; 32] {
    let residual: Vec<u8> = pick.residual.iter().flat_map(|v| v.to_le_bytes()).collect();
    let mut hash = Sha256::new();
    hash.update(before);
    hash.update((pick.pos as u32).to_le_bytes());
    hash.update(pick.token.to_le_bytes());
    hash.update(&residual);
    hash.finalize().into()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TraceStep {
    pub pos: u32,
    pub token: u32,
    pub written: bool,
    pub fingerprint: [u8; 32],
}

pub struct WorkTrace {
    pub fingerprint: [u8; 32],
    pub steps: Vec<TraceStep>,
}

impl WorkTrace {
    pub fn start((conversation, request_slot): RequestKey) -> WorkTrace {
        WorkTrace {
            fingerprint: fingerprint_start(&conversation, request_slot),
            steps: Vec::new(),
        }
    }

    pub fn add(&mut self, pick: &Pick) {
        self.fingerprint = fingerprint_step(&self.fingerprint, pick);
        self.steps.push(TraceStep {
            pos: pick.pos as u32,
            token: pick.token,
            written: pick.written,
            fingerprint: self.fingerprint,
        });
    }

    pub fn words(&self) -> Vec<u32> {
        let written = self.steps.iter().filter(|step| step.written);
        written.map(|step| step.token).collect()
    }
}
