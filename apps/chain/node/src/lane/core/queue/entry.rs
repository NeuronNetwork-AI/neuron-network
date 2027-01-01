use {
    super::operators::Reader,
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum By {
    Machine(Pubkey),
    Card(usize),
}

pub enum Next {
    Read,
    Ready,
    Offer(Instant),
    /// Offered to other machines only, until the time, and offered again for as long each time
    /// none reads it: for a model this node doesn't run, whose answers no card of its own reads.
    OfferToOthers(Instant, Duration),
}

pub struct CheckJob {
    pub state: Conversation,
    pub answer: Answer,
    pub within: Duration,
}

pub enum Checked {
    Right(By),
    Doubted,
    /// Doubted, for a model this node doesn't run: the request is written again by another
    /// machine, and neither the writer nor the doubter is counted wrong.
    WrittenAgain,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Lapsed {
    pub checker: Option<Pubkey>,
    /// It is offered to other machines again (`Next::OfferToOthers`).
    pub again: bool,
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
    Offered {
        state: Conversation,
        answer: Answer,
        by: By,
        until: Instant,
    },
    Lent {
        state: Conversation,
        answer: Answer,
        by: By,
        checker: Pubkey,
        until: Instant,
    },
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
    skipped: Vec<Pubkey>,
    held_until: Option<Instant>,
    /// Its answer is read by other machines only, offered for this long each time.
    others_only: Option<Duration>,
}

impl Entry {
    pub fn new(state: Conversation) -> Entry {
        Entry {
            status: Status::Queued(state),
            local: None,
            told: Vec::new(),
            spent: Vec::new(),
            skipped: Vec::new(),
            held_until: None,
            others_only: None,
        }
    }

    pub fn offered_to(&self, reader: &Reader, now: Instant) -> bool {
        let Status::Offered {
            by, until, state, ..
        } = &self.status
        else {
            return false;
        };
        if self.skipped.contains(reader.key) {
            return false;
        }
        let By::Machine(writer) = by else {
            return true;
        };
        let has_time_for_another = until.saturating_duration_since(now) > reader.last_call;
        let is_left = has_time_for_another && (reader.leaves_to_another)(writer, &state.model);
        !(reader.shares_owner)(writer) && !is_left
    }

    pub fn offered_state(&self) -> Option<Conversation> {
        match &self.status {
            Status::Offered { state, .. } => Some(state.clone()),
            _ => None,
        }
    }

    pub fn check_deadline(&self) -> Option<Instant> {
        match &self.status {
            Status::Offered { until, .. } | Status::Lent { until, .. } => Some(*until),
            _ => None,
        }
    }

    pub fn lend(&mut self, checker: Pubkey, now: Instant, within: Duration) -> Option<CheckJob> {
        self.change(|status| match status {
            Status::Offered {
                state, answer, by, ..
            } => {
                let job = CheckJob {
                    state: state.clone(),
                    answer: answer.clone(),
                    within,
                };
                let until = now + within;
                let lent = Status::Lent {
                    state,
                    answer,
                    by,
                    checker,
                    until,
                };
                (lent, Some(job))
            }
            other => (other, None),
        })
    }

    pub fn is_lent_to(&self, key: &Pubkey) -> bool {
        matches!(&self.status, Status::Lent { checker, .. } if checker == key)
    }

    pub fn checked(&mut self, key: &Pubkey, is_right: bool) -> Option<Checked> {
        if !self.is_lent_to(key) {
            return None;
        }
        if !is_right && self.others_only.take().is_some() {
            if let Status::Lent { by, checker, .. } = &self.status {
                self.spent.extend(match by {
                    By::Machine(writer) => Some(*writer),
                    By::Card(_) => None,
                });
                self.skipped.push(*checker);
            }
            return self.change(|status| match status {
                Status::Lent { state, .. } => (Status::Queued(state), Some(Checked::WrittenAgain)),
                other => (other, None),
            });
        }
        self.change(|status| match status {
            Status::Lent {
                state, answer, by, ..
            } if is_right => {
                let _ = state;
                (Status::Ready(answer), Some(Checked::Right(by)))
            }
            Status::Lent {
                state, answer, by, ..
            } => (fall_back(state, answer, by), Some(Checked::Doubted)),
            other => (other, None),
        })
    }

    pub fn lapse(&mut self, now: Instant) -> Option<Lapsed> {
        if self.check_deadline().is_none_or(|until| until > now) {
            return None;
        }
        self.lapse_now(now)
    }

    fn lapse_now(&mut self, now: Instant) -> Option<Lapsed> {
        let checker = match &self.status {
            Status::Lent { checker, .. } => Some(*checker),
            _ => None,
        };
        self.skipped.extend(checker);
        if let Some(wait) = self.others_only {
            self.change(|status| match status {
                Status::Offered {
                    state, answer, by, ..
                }
                | Status::Lent {
                    state, answer, by, ..
                } => {
                    let until = now + wait;
                    let offered = Status::Offered {
                        state,
                        answer,
                        by,
                        until,
                    };
                    (offered, ())
                }
                other => (other, ()),
            });
            return Some(Lapsed {
                checker,
                again: true,
            });
        }
        self.change(|status| match status {
            Status::Offered {
                state, answer, by, ..
            }
            | Status::Lent {
                state, answer, by, ..
            } => (fall_back(state, answer, by), ()),
            other => (other, ()),
        });
        Some(Lapsed {
            checker,
            again: false,
        })
    }

    pub fn recall_check(&mut self, key: &Pubkey) -> bool {
        if !self.is_lent_to(key) {
            return false;
        }
        self.lapse_now(Instant::now()).is_some()
    }

    pub fn finish_writing_offered(
        &mut self,
        answer: Answer,
        card: usize,
        state: Conversation,
        until: Instant,
    ) -> bool {
        let was_running = matches!(self.status, Status::Running);
        if was_running {
            self.status = Status::Offered {
                state,
                answer,
                by: By::Card(card),
                until,
            };
        }
        was_running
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

    pub fn give_to(&mut self, key: Pubkey, now: Instant, until: Instant) {
        self.held_until = Some(now);
        self.change(|status| match status {
            Status::Queued(state) => (Status::Out { state, key, until }, ()),
            _ => unreachable!("only a queued request is given out"),
        });
    }

    pub fn accept(&mut self, answer: Answer, next: Next) {
        if let Next::OfferToOthers(_, wait) = next {
            self.others_only = Some(wait);
        }
        self.change(|status| match status {
            Status::Out { state, key, .. } => match next {
                Next::Read => (Status::Sent { state, answer, key }, ()),
                Next::Ready => (Status::Ready(answer), ()),
                Next::Offer(until) => {
                    let by = By::Machine(key);
                    (
                        Status::Offered {
                            state,
                            answer,
                            by,
                            until,
                        },
                        (),
                    )
                }
                Next::OfferToOthers(until, _) => {
                    let by = By::Machine(key);
                    (
                        Status::Offered {
                            state,
                            answer,
                            by,
                            until,
                        },
                        (),
                    )
                }
            },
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
            Status::Offered { answer, .. } | Status::Lent { answer, .. } => {
                ("checking", answer.positions())
            }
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

fn fall_back(state: Conversation, answer: Answer, by: By) -> Status {
    match by {
        By::Machine(key) => Status::Sent { state, answer, key },
        By::Card(card) => Status::Written {
            state,
            answer,
            card,
        },
    }
}
