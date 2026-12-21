use {
    super::lane::{Lane, State},
    crate::lane::{
        core::queue::{Call, Heard, Job, NotTaken, Sharing},
        ports::Operators,
    },
    log::warn,
    neuron_sequencer::lane::Answer,
    solana_pubkey::Pubkey,
    std::time::Instant,
    tokio::sync::futures::Notified,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Taken {
    Yes,
    NotYours,
    Wrong,
}

pub struct Caller<'l>(&'l Lane);

impl Drop for Caller<'_> {
    fn drop(&mut self) {
        self.0.state().callers -= 1;
    }
}

impl Lane {
    pub fn caller(&self) -> Caller<'_> {
        self.state().callers += 1;
        Caller(self)
    }

    pub fn asked(&self) -> Notified<'_> {
        self.asked.notified()
    }

    pub fn close(&self) {
        self.state().is_closed = true;
        self.asked.notify_waiters();
    }

    pub fn is_closed(&self) -> bool {
        self.state().is_closed
    }

    pub fn take_back(&self, key: &Pubkey) {
        self.state().queue.take_back(key);
        self.wake_all();
    }

    pub fn hand_out(&self, key: &Pubkey, call: &Call) -> Vec<Job> {
        let Some(operators) = self.operators.as_deref() else {
            return Vec::new();
        };
        let mut state = self.state();
        if state.is_closed || operators.is_out(key) {
            return Vec::new();
        }
        let now = Instant::now();
        self.reclaim(&mut state, now);
        let sharing = Sharing {
            now,
            callers: state.callers,
            follow: operators.follow(),
            pct: operators.share_pct(key),
            time_for: &|question| operators.time_for(question),
        };
        let out = state.queue.hand_out(key, call, &sharing);
        if out.gave_back {
            self.wake_all();
        }
        if out.gave_new {
            self.work.notify_all();
        }
        out.jobs
    }

    pub fn hear(&self, key: &Pubkey, heard: &Heard) -> bool {
        let mut state = self.state();
        let Some(told) = state.queue.hear(key, heard) else {
            return false;
        };
        self.publish(told);
        true
    }

    pub fn take_answer(&self, key: &Pubkey, answer: Answer) -> Taken {
        let Some(operators) = self.operators.as_deref() else {
            return Taken::NotYours;
        };
        let (conversation, request_slot) = (answer.conversation, answer.request_slot);
        let mut state = self.state();
        self.reclaim(&mut state, Instant::now());
        let State {
            queue,
            look,
            idle_cards,
            ..
        } = &mut *state;
        let taken = queue.take_answer_at_level(key, answer, &mut || look.picks(*idle_cards > 0));
        match taken {
            Ok(()) => {
                self.work.notify_one();
                Taken::Yes
            }
            Err(NotTaken::NotYours) => Taken::NotYours,
            Err(NotTaken::Wrong(why)) => {
                warn!(
                    "lane: operator {key} sent what can't be an answer to the {conversation} request at slot {request_slot}: {why}"
                );
                count_wrong(&mut state, operators, key);
                self.wake_all();
                Taken::Wrong
            }
        }
    }

    pub(super) fn reclaim(&self, state: &mut State, now: Instant) {
        let Some(operators) = &self.operators else {
            return;
        };
        let late = state.queue.reclaim(now);
        for late in &late {
            let (key, (conversation, request_slot)) = (late.key, late.request);
            warn!("lane: operator {key} is late with the {conversation} request at slot {request_slot}: it goes to another card");
            operators.count_late(&key);
        }
        if !late.is_empty() {
            state.has_unsaved_counts = true;
            self.wake_all();
        }
    }
}

pub(super) fn count_wrong(state: &mut State, operators: &dyn Operators, key: &Pubkey) {
    operators.count_wrong(key);
    state.has_unsaved_counts = true;
    if operators.is_out(key) {
        state.queue.take_back(key);
    }
}
