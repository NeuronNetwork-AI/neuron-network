mod cards;
mod entry;
mod numbers;
mod operators;
#[cfg(test)]
mod tests;
mod writers;

pub use {
    cards::{SentAnswer, Unchecked},
    entry::{By, CheckJob, Checked, Lapsed, Look, Next, QueueEntry, Verdict, Wrote},
    numbers::are_numbers_due,
    operators::{Call, Check, Heard, Job, NotTaken, Reader, Sharing},
};

use {
    super::{event::LaneEvent, request::RequestKey},
    entry::Entry,
    neuron_sequencer::lane::{Conversation, Expired, LaneWork, Rules},
    solana_clock::Slot,
    solana_pubkey::Pubkey,
    std::collections::{BTreeMap, HashMap},
    writers::{Writer, Writers},
};

pub const MAX_BATCH: usize = 16;
pub const MAX_HELD: usize = 4 * MAX_BATCH;

type Turn = (Slot, Pubkey);

fn turn((conversation, request_slot): RequestKey) -> Turn {
    (request_slot, conversation)
}

fn share(queued: usize, takers: usize) -> usize {
    queued.div_ceil(takers.max(1)).min(MAX_BATCH)
}

#[derive(Default)]
pub struct Queue {
    waiting: BTreeMap<Turn, Entry>,
    slot_of: HashMap<Pubkey, Slot>,
    writers: Writers,
}

impl Queue {
    pub fn update(&mut self, conversation: Pubkey, now: Option<Conversation>) -> bool {
        let now = now.filter(|state| state.waiting);
        let asked_at = now.as_ref().map(|state| state.request_slot);
        let known = self.slot_of.get(&conversation).copied();
        if known.is_some() && known == asked_at {
            return false;
        }
        if let Some(slot) = known {
            self.remove((conversation, slot));
        }
        let Some(state) = now else {
            return false;
        };
        self.slot_of.insert(conversation, state.request_slot);
        let turn = turn((conversation, state.request_slot));
        self.waiting.insert(turn, Entry::new(state));
        true
    }

    pub fn remove(&mut self, request: RequestKey) {
        if self.waiting.remove(&turn(request)).is_some() {
            self.slot_of.remove(&request.0);
        }
    }

    pub fn has_ready(&self) -> bool {
        self.waiting.values().any(|entry| entry.ready().is_some())
    }

    pub fn work_for(&self, slot: Slot, rules: &Rules) -> LaneWork {
        let mut work = LaneWork::default();
        let mut positions = 0;
        for (&(request_slot, conversation), entry) in &self.waiting {
            let ready = entry.ready().filter(|_| request_slot < slot);
            if let Some(answer) = ready {
                if positions + answer.positions() <= rules.max_positions {
                    positions += answer.positions();
                    work.answers.push(answer.clone());
                }
            } else if slot >= request_slot.saturating_add(rules.expiry_slots) {
                work.expired.push(Expired {
                    conversation,
                    request_slot,
                });
            }
        }
        work
    }

    pub fn entries(&self) -> Vec<QueueEntry> {
        let waiting = self.waiting.iter();
        waiting
            .map(|(&(request_slot, conversation), entry)| {
                entry.describe((conversation, request_slot))
            })
            .collect()
    }

    pub fn tell(&mut self, request: RequestKey, index: u32, token: u32) -> Option<LaneEvent> {
        let entry = self.waiting.get_mut(&turn(request))?;
        let (conversation, request_slot) = request;
        entry
            .tell(index as usize, token)
            .then_some(LaneEvent::Token {
                conversation,
                request_slot,
                index,
                token,
            })
    }
}
