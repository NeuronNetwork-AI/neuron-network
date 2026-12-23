use {
    neuron_sequencer::lane::{Answer, Conversation},
    solana_clock::Slot,
    solana_pubkey::Pubkey,
};

pub type RequestKey = (Pubkey, Slot);

#[derive(Debug, Clone)]
pub struct Request {
    pub conversation: Pubkey,
    pub state: Conversation,
}

impl Request {
    pub fn key(&self) -> RequestKey {
        (self.conversation, self.state.request_slot)
    }
}

pub fn request_of(answer: &Answer) -> RequestKey {
    (answer.conversation, answer.request_slot)
}
