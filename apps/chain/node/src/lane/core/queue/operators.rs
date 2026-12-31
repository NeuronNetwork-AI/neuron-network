use {
    super::{share, turn, CheckJob, Checked, Lapsed, Next, Queue, Turn, Writer, MAX_HELD},
    crate::lane::core::{
        answer::{misshapen, room},
        error::Misshapen,
        event::LaneEvent,
        request::{request_of, RequestKey},
    },
    neuron_sequencer::lane::{Answer, Conversation},
    solana_clock::Slot,
    solana_pubkey::Pubkey,
    std::time::{Duration, Instant},
};

#[derive(Debug, Clone)]
pub struct Job {
    pub conversation: Pubkey,
    pub state: Conversation,
    pub within: Duration,
}

#[derive(Clone, Copy)]
pub struct Call<'c> {
    pub models: &'c [Pubkey],
    pub room: usize,
    pub holding: Option<&'c [RequestKey]>,
}

#[derive(Clone, Copy)]
pub struct Heard<'w> {
    pub request: RequestKey,
    pub from: u32,
    pub tokens: &'w [u32],
}

pub struct Sharing<'t> {
    pub now: Instant,
    pub callers: usize,
    pub follow: Duration,
    pub pct: u64,
    pub time_for: &'t dyn Fn(&Conversation) -> Duration,
    pub keeps: &'t dyn Fn(&Conversation) -> bool,
}

pub struct Check {
    pub conversation: Pubkey,
    pub request_slot: Slot,
    pub job: CheckJob,
}

#[derive(Default)]
pub struct HandedOut {
    pub jobs: Vec<Job>,
    pub gave_back: bool,
    pub gave_new: bool,
}

#[derive(Default)]
struct Held {
    count: usize,
    lost: Vec<Job>,
    gave_back: bool,
}

pub struct Reader<'a> {
    pub key: &'a Pubkey,
    pub shares_owner: &'a dyn Fn(&Pubkey) -> bool,
    pub leaves_to_another: &'a dyn Fn(&Pubkey, &Pubkey) -> bool,
    pub last_call: Duration,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Late {
    pub key: Pubkey,
    pub request: RequestKey,
}

#[derive(Debug, PartialEq, Eq)]
pub enum NotTaken {
    NotYours,
    Wrong(Misshapen),
}

impl Queue {
    pub fn reclaim(&mut self, now: Instant) -> Vec<Late> {
        let mut late = Vec::new();
        for (&(request_slot, conversation), entry) in self.waiting.iter_mut() {
            let overdue = entry.deadline().filter(|(_, until)| *until <= now);
            if let Some((key, _)) = overdue {
                entry.take_from(key);
                late.push(Late {
                    key,
                    request: (conversation, request_slot),
                });
            }
        }
        late
    }

    pub fn take_back(&mut self, key: &Pubkey) {
        self.writers.forget(key);
        for entry in self.waiting.values_mut() {
            if entry.held_by(key).is_some() {
                entry.take_from(*key);
            }
            entry.recall_check(key);
        }
    }

    pub fn hand_checks(
        &mut self,
        reader: &Reader,
        room: usize,
        now: Instant,
        within: &dyn Fn(&Conversation) -> Duration,
    ) -> Vec<Check> {
        let waiting = self.waiting.iter_mut();
        let checks = waiting.filter_map(|(&(request_slot, conversation), entry)| {
            if !entry.offered_to(reader, now) {
                return None;
            }
            let state = entry.offered_state()?;
            let job = entry.lend(*reader.key, now, within(&state))?;
            Some(Check {
                conversation,
                request_slot,
                job,
            })
        });
        checks.take(room).collect()
    }

    pub fn take_check(
        &mut self,
        key: &Pubkey,
        request: RequestKey,
        is_right: bool,
    ) -> Option<Checked> {
        let entry = self.waiting.get_mut(&turn(request))?;
        entry.checked(key, is_right)
    }

    pub fn lapse_checks(&mut self, now: Instant) -> Vec<(RequestKey, Lapsed)> {
        let waiting = self.waiting.iter_mut();
        let lapsed = waiting.filter_map(|(&(request_slot, conversation), entry)| {
            let lapsed = entry.lapse(now)?;
            Some(((conversation, request_slot), lapsed))
        });
        lapsed.collect()
    }

    pub fn hand_out(&mut self, key: &Pubkey, call: &Call, sharing: &Sharing) -> HandedOut {
        self.writers.called(key, call.models);
        let held = self.sort_held(key, call, sharing.now);
        let open = self.open_to(key, call, sharing);
        let most = (share(open.len(), sharing.callers) as u64 * sharing.pct).div_ceil(100) as usize;
        let most = most
            .min(call.room - held.lost.len())
            .min(MAX_HELD.saturating_sub(held.count));
        let mut jobs = held.lost;
        for &turn in open.iter().take(most) {
            let (_, conversation) = turn;
            let entry = self
                .waiting
                .get_mut(&turn)
                .expect("an open turn is waiting");
            let state = entry.queued().expect("an open request is queued").clone();
            let within = (sharing.time_for)(&state);
            entry.give_to(*key, sharing.now, sharing.now + within);
            jobs.push(Job {
                conversation,
                state,
                within,
            });
        }
        HandedOut {
            jobs,
            gave_back: held.gave_back,
            gave_new: most > 0,
        }
    }

    fn open_to(&mut self, key: &Pubkey, call: &Call, sharing: &Sharing) -> Vec<Turn> {
        let who = Writer::Operator(*key);
        let waiting = self.waiting.iter_mut();
        let open = waiting.filter(|(_, entry)| {
            let kept = entry.queued().is_some_and(sharing.keeps);
            !kept && entry.is_open_to(key, call.models)
        });
        let open = open.filter_map(|(&turn, entry)| {
            let (_, conversation) = turn;
            let held = self
                .writers
                .holds_off(&conversation, &entry.conversation_model()?, who);
            (!held || !entry.is_held(sharing.now, sharing.follow)).then_some(turn)
        });
        open.collect()
    }

    fn sort_held(&mut self, key: &Pubkey, call: &Call, now: Instant) -> Held {
        let mut held = Held::default();
        for (&(request_slot, conversation), entry) in self.waiting.iter_mut() {
            let Some((state, until)) = entry.held_by(key) else {
                continue;
            };
            let request = (conversation, request_slot);
            let is_lost = call.holding.is_some_and(|said| !said.contains(&request));
            if !is_lost {
                held.count += 1;
            } else if held.lost.len() < call.room {
                held.count += 1;
                held.lost.push(Job {
                    conversation,
                    state: state.clone(),
                    within: until.saturating_duration_since(now),
                });
            } else {
                entry.give_back();
                held.gave_back = true;
            }
        }
        held
    }

    pub fn hear(&mut self, key: &Pubkey, heard: &Heard) -> Option<Vec<LaneEvent>> {
        let entry = self.waiting.get(&turn(heard.request))?;
        let (state, _) = entry.held_by(key)?;
        let places = heard.from..room(state) as u32;
        let vocab = state.vocab;
        let known = heard.tokens.iter().take_while(|&&token| token < vocab);
        let words = places.zip(known);
        let told = words.filter_map(|(index, &token)| self.tell(heard.request, index, token));
        Some(told.collect())
    }

    #[cfg(test)]
    pub fn take_answer(&mut self, key: &Pubkey, answer: Answer) -> Result<(), NotTaken> {
        self.take_answer_at_level(key, answer, &mut || true)
    }

    #[cfg(test)]
    pub fn take_answer_at_level(
        &mut self,
        key: &Pubkey,
        answer: Answer,
        picked_at_level_0: &mut dyn FnMut() -> bool,
    ) -> Result<(), NotTaken> {
        self.take_answer_by(key, answer, &mut |state| match state.level() >= 1
            || picked_at_level_0()
        {
            true => Next::Read,
            false => Next::Ready,
        })
    }

    pub fn take_answer_by(
        &mut self,
        key: &Pubkey,
        answer: Answer,
        next: &mut dyn FnMut(&Conversation) -> Next,
    ) -> Result<(), NotTaken> {
        let entry = self.waiting.get_mut(&turn(request_of(&answer)));
        let entry = entry.ok_or(NotTaken::NotYours)?;
        let (state, _) = entry.held_by(key).ok_or(NotTaken::NotYours)?;
        if let Some(why) = misshapen(state, &answer) {
            entry.take_from(*key);
            return Err(NotTaken::Wrong(why));
        }
        let next = next(state);
        let conversation = answer.conversation;
        entry.accept(answer, next);
        self.writers.record(conversation, Writer::Operator(*key));
        Ok(())
    }
}
