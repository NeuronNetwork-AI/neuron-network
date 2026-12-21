use {
    crate::lane::core::request::RequestKey,
    neuron_sequencer::lane::{Answer, Conversation},
    solana_clock::Slot,
    solana_pubkey::Pubkey,
    std::{
        mem,
        time::{Duration, Instant},
    },
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueueEntry {
    pub conversation: Pubkey,
    pub request_slot: Slot,
    pub status: &'static str,
    pub positions: u64,
}

enum Status {
    Queued(Conversation),
    Running,
    Out {
        state: Conversation,
        key: Pubkey,
        until: Instant,
    },
    Sent {
        state: Conversation,
        answer: Answer,
        key: Pubkey,
    },
    Reading,
    Written {
        state: Conversation,
        answer: Answer,
        card: usize,
    },
    Checking,
    Ready(Answer),
    Failed,
}

pub struct Wrote {
    pub card: usize,
    pub state: Conversation,
    pub check: bool,
}

pub enum Look {
    Right(Answer),
    Wrong(Conversation),
    Skipped(Answer),
}

pub enum Verdict {
    Right(Answer),
    Wrong { key: Pubkey, state: Conversation },
    Unreadable,
}

pub struct Entry {
    status: Status,
    local: Option<(usize, Conversation)>,
    told: Vec<u32>,
    spent: Vec<Pubkey>,
    held_until: Option<Instant>,
}

impl Entry {
    pub fn new(state: Conversation) -> Entry {
        Entry {
            status: Status::Queued(state),
            local: None,
            told: Vec::new(),
            spent: Vec::new(),
            held_until: None,
        }
    }

    pub fn queued(&self) -> Option<&Conversation> {
        match &self.status {
            Status::Queued(state) => Some(state),
            _ => None,
        }
    }

    pub fn ready(&self) -> Option<&Answer> {
        match &self.status {
            Status::Ready(answer) => Some(answer),
            _ => None,
        }
    }

    pub fn has_failed(&self) -> bool {
        matches!(self.status, Status::Failed)
    }

    pub fn deadline(&self) -> Option<(Pubkey, Instant)> {
        match &self.status {
            Status::Out { key, until, .. } => Some((*key, *until)),
            _ => None,
        }
    }

    pub fn held_by(&self, key: &Pubkey) -> Option<(&Conversation, Instant)> {
        match &self.status {
            Status::Out {
                state,
                key: holder,
                until,
            } if holder == key => Some((state, *until)),
            _ => None,
        }
    }

    pub fn is_open_to(&self, key: &Pubkey, models: &[Pubkey]) -> bool {
        let wanted = self.queued().filter(|state| models.contains(&state.model));
        wanted.is_some() && !self.spent.contains(key)
    }

    pub fn is_held(&mut self, now: Instant, follow: Duration) -> bool {
        let until = *self.held_until.get_or_insert(now + follow);
        now < until
    }

    pub fn held_until(&self) -> Option<Instant> {
        self.held_until.filter(|_| self.queued().is_some())
    }

    pub fn conversation_model(&self) -> Option<Pubkey> {
        self.queued().map(|state| state.model)
    }

    pub fn start_writing(&mut self) -> Option<Conversation> {
        self.change(|status| match status {
            Status::Queued(state) => (Status::Running, Some(state)),
            other => (other, None),
        })
    }

    pub fn finish_writing(&mut self, answer: Option<Answer>) -> bool {
        let was_running = matches!(self.status, Status::Running);
        if was_running {
            self.status = answer.map_or(Status::Failed, Status::Ready);
        }
        was_running
    }

    pub fn finish_writing_on(&mut self, answer: Answer, on: Wrote) -> bool {
        let was_running = matches!(self.status, Status::Running);
        if was_running {
            let Wrote { card, state, check } = on;
            self.status = match check {
                true => Status::Written {
                    state,
                    answer,
                    card,
                },
                false => {
                    self.local = Some((card, state));
                    Status::Ready(answer)
                }
            };
        }
        was_running
    }

    pub fn start_checking(&mut self) -> Option<(Conversation, Answer, usize)> {
        self.change(|status| match status {
            Status::Written {
                state,
                answer,
                card,
            } => (Status::Checking, Some((state, answer, card))),
            other => (other, None),
        })
    }

    pub fn written_card(&self) -> Option<usize> {
        match &self.status {
            Status::Written { card, .. } => Some(*card),
            _ => None,
        }
    }

    pub fn finish_checking(&mut self, look: Look) -> bool {
        let was_checking = matches!(self.status, Status::Checking);
        if was_checking {
            self.status = match look {
                Look::Right(answer) => {
                    self.local = None;
                    Status::Ready(answer)
                }
                Look::Wrong(state) => {
                    self.local = None;
                    Status::Queued(state)
                }
                Look::Skipped(answer) => Status::Ready(answer),
            };
        }
        was_checking
    }

    pub fn check_again(&mut self, card: usize) -> bool {
        let state = match &self.local {
            Some((on, state)) if *on == card && matches!(self.status, Status::Ready(_)) => {
                state.clone()
            }
            _ => return false,
        };
        self.change(|status| match status {
            Status::Ready(answer) => (
                Status::Written {
                    state,
                    answer,
                    card,
                },
                (),
            ),
            _ => unreachable!("checked to be ready"),
        });
        true
    }

    pub fn start_reading(&mut self) -> Option<(Conversation, Answer, Pubkey)> {
        self.change(|status| match status {
            Status::Sent { state, answer, key } => (Status::Reading, Some((state, answer, key))),
            other => (other, None),
        })
    }

    pub fn finish_reading(&mut self, verdict: Verdict) -> bool {
        let was_reading = matches!(self.status, Status::Reading);
        if was_reading {
            self.status = match verdict {
                Verdict::Right(answer) => Status::Ready(answer),
                Verdict::Wrong { key, state } => {
                    self.spent.push(key);
                    Status::Queued(state)
                }
                Verdict::Unreadable => Status::Failed,
            };
        }
        was_reading
    }

    pub fn give_to(&mut self, key: Pubkey, until: Instant) {
        self.change(|status| match status {
            Status::Queued(state) => (Status::Out { state, key, until }, ()),
            _ => unreachable!("only a queued request is given out"),
        });
    }

    pub fn accept(&mut self, answer: Answer, read: bool) {
        self.change(|status| match status {
            Status::Out { state, key, .. } if read => (Status::Sent { state, answer, key }, ()),
            Status::Out { .. } => (Status::Ready(answer), ()),
            _ => unreachable!("an answer is taken only from the key that holds its request"),
        });
    }

    pub fn give_back(&mut self) {
        self.change(|status| match status {
            Status::Out { state, .. } => (Status::Queued(state), ()),
            _ => unreachable!("only a request that is out comes back"),
        });
    }

    fn change<T>(&mut self, next: impl FnOnce(Status) -> (Status, T)) -> T {
        let (status, out) = next(mem::replace(&mut self.status, Status::Failed));
        self.status = status;
        out
    }

    pub fn take_from(&mut self, key: Pubkey) {
        self.spent.push(key);
        self.give_back();
    }

    pub fn tell(&mut self, at: usize, token: u32) -> bool {
        let is_known = self.told.get(at) == Some(&token);
        let leaves_a_gap = at > self.told.len();
        if is_known || leaves_a_gap {
            return false;
        }
        self.told.truncate(at);
        self.told.push(token);
        true
    }

    pub fn describe(&self, (conversation, request_slot): RequestKey) -> QueueEntry {
        let asked = |state: &Conversation| state.read as u64 + state.max_new as u64;
        let (status, positions) = match &self.status {
            Status::Queued(state) => ("queued", asked(state)),
            Status::Running => ("running", 0),
            Status::Out { state, .. } => ("out", asked(state)),
            Status::Sent { answer, .. } => ("reading", answer.positions()),
            Status::Reading => ("reading", 0),
            Status::Written { answer, .. } => ("checking", answer.positions()),
            Status::Checking => ("checking", 0),
            Status::Ready(answer) => ("ready", answer.positions()),
            Status::Failed => ("failed", 0),
        };
        QueueEntry {
            conversation,
            request_slot,
            status,
            positions,
        }
    }
}
