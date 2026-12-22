use {
    super::request::{request_of, RequestKey},
    neuron_sequencer::lane::{Answer, Expired},
    solana_clock::Slot,
    solana_pubkey::Pubkey,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LaneEvent {
    Token {
        conversation: Pubkey,
        request_slot: Slot,
        index: u32,
        token: u32,
    },
    Answered {
        conversation: Pubkey,
        request_slot: Slot,
        slot: Slot,
        tokens: Vec<u32>,
        ended: u8,
    },
    Expired {
        conversation: Pubkey,
        request_slot: Slot,
        slot: Slot,
    },
}

impl LaneEvent {
    pub fn answered(answer: &Answer, slot: Slot) -> LaneEvent {
        let (conversation, request_slot): RequestKey = request_of(answer);
        LaneEvent::Answered {
            conversation,
            request_slot,
            slot,
            tokens: answer.tokens.clone(),
            ended: answer.ended,
        }
    }

    pub fn expired(expired: &Expired, slot: Slot) -> LaneEvent {
        LaneEvent::Expired {
            conversation: expired.conversation,
            request_slot: expired.request_slot,
            slot,
        }
    }

    pub fn conversation(&self) -> &Pubkey {
        match self {
            LaneEvent::Token { conversation, .. }
            | LaneEvent::Answered { conversation, .. }
            | LaneEvent::Expired { conversation, .. } => conversation,
        }
    }
}
