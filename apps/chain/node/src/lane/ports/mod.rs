use {
    super::core::request::RequestKey,
    neuron_sequencer::lane::Conversation,
    serde::{Deserialize, Serialize},
    solana_pubkey::Pubkey,
    std::time::Duration,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Fate {
    Taken,
    Wrong,
}

pub trait Operators: Send + Sync {
    fn writes_here(&self) -> bool;
    fn is_out(&self, key: &Pubkey) -> bool;
    fn follow(&self) -> Duration;
    fn share_pct(&self, key: &Pubkey) -> u64;
    fn time_for(&self, question: &Conversation) -> Duration;
    fn count_right(&self, key: &Pubkey);
    fn count_late(&self, key: &Pubkey);
    fn count_wrong(&self, key: &Pubkey);
    fn save(&self);
    fn note_answer(&self, _key: &Pubkey, _request: &RequestKey, _answer: Fate) {}
    fn have_one_owner(&self, one: &Pubkey, other: &Pubkey) -> bool {
        one == other
    }
    fn leaves_to_another(&self, _reader: &Pubkey, _writer: &Pubkey, _model: &Pubkey) -> bool {
        false
    }
    fn has_checker(&self, _besides: Option<&Pubkey>) -> bool {
        false
    }
    fn keeps(&self, _question: &Conversation) -> bool {
        false
    }
    fn lends_first(&self, _question: &Conversation) -> bool {
        false
    }
}
