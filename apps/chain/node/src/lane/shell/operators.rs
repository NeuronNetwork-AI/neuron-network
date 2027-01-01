use {
    super::lane::{Lane, State},
    crate::lane::{
        core::{
            level::effective_level,
            queue::{By, Call, Check, Checked, Heard, Job, Next, NotTaken, Reader, Sharing},
            request::RequestKey,
        },
        ports::{Fate, Operators},
    },
    log::{info, warn},
    neuron_sequencer::lane::{Answer, Conversation},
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
            keeps: &|question| self.runner.runs(&question.model) && operators.keeps(question),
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
        let levels_from = self.levels_from();
        let now = Instant::now();
        let wait = self.runner.check_wait();
        let offer = now + wait;
        let has_checker = operators.has_checker(Some(key));
        let runner = self.runner.clone();
        let mut offered = false;
        let State {
            queue,
            look,
            idle_cards,
            ..
        } = &mut *state;
        let taken = queue.take_answer_by(key, answer, &mut |question| {
            let level = effective_level(question, levels_from);
            // No card of this node's reads the answers of a model it doesn't run: another
            // machine does, however long that takes, and a level 0 answer is used as it came.
            if !runner.runs(&question.model) {
                return match level {
                    Some(0) => Next::Ready,
                    _ => {
                        offered = true;
                        Next::OfferToOthers(offer, wait)
                    }
                };
            }
            match level {
                Some(1) if has_checker => {
                    offered = true;
                    Next::Offer(offer)
                }
                Some(0) if !look.picks(*idle_cards > 0) => Next::Ready,
                _ => Next::Read,
            }
        });
        match taken {
            Ok(()) => {
                operators.note_answer(key, &(conversation, request_slot), Fate::Taken);
                state.has_unsaved_counts = true;
                self.work.notify_one();
                if offered {
                    self.asked.notify_waiters();
                }
                Taken::Yes
            }
            Err(NotTaken::NotYours) => Taken::NotYours,
            Err(NotTaken::Wrong(why)) => {
                warn!(
                    "lane: operator {key} sent what can't be an answer to the {conversation} request at slot {request_slot}: {why}"
                );
                count_wrong(&mut state, operators, key, &(conversation, request_slot));
                self.wake_all();
                Taken::Wrong
            }
        }
    }

    pub fn hand_checks(&self, key: &Pubkey, room: usize) -> Vec<Check> {
        let Some(operators) = self.operators.as_deref() else {
            return Vec::new();
        };
        let mut state = self.state();
        if state.is_closed || operators.is_out(key) {
            return Vec::new();
        }
        let now = Instant::now();
        self.reclaim(&mut state, now);
        let within = |question: &Conversation| operators.time_for(question);
        let reader = Reader {
            key,
            shares_owner: &|writer| operators.have_one_owner(key, writer),
            leaves_to_another: &|writer, model| operators.leaves_to_another(key, writer, model),
            last_call: self.runner.check_wait() / 2,
        };
        state.queue.hand_checks(&reader, room, now, &within)
    }

    pub fn take_checks(&self, key: &Pubkey, said: &[(RequestKey, bool)]) -> Vec<&'static str> {
        let mut state = self.state();
        let mut answers = Vec::new();
        for &(request, is_right) in said {
            let (conversation, request_slot) = request;
            let verdict = state.queue.take_check(key, request, is_right);
            answers.push(match verdict {
                None => "not yours",
                Some(Checked::Right(by)) => {
                    state.checks.by_machines += 1;
                    if let (By::Machine(writer), Some(operators)) = (by, self.operators.as_deref())
                    {
                        operators.count_right(&writer);
                        state.has_unsaved_counts = true;
                    }
                    "taken"
                }
                Some(Checked::Doubted) => {
                    warn!(
                        "lane: operator {key} says the answer to the {conversation} request at slot {request_slot} isn't the model's: one of this node's own cards reads it again before it counts against anyone"
                    );
                    self.wake_all();
                    "taken"
                }
                Some(Checked::WrittenAgain) => {
                    warn!(
                        "lane: operator {key} says the answer to the {conversation} request at slot {request_slot} isn't the model's, which this node doesn't run: another machine writes it again, and neither is counted wrong"
                    );
                    self.wake_all();
                    "taken"
                }
            });
        }
        answers
    }

    pub(super) fn reclaim(&self, state: &mut State, now: Instant) {
        let lapsed = state.queue.lapse_checks(now);
        for (request, lapsed) in &lapsed {
            state.checks.lapsed += 1;
            match lapsed.checker {
                Some(key) if lapsed.again => warn!(
                    "lane: operator {key} didn't read the answer to the {} request at slot {} again in time: it is offered to another machine, as this node doesn't run its model",
                    request.0, request.1
                ),
                None if lapsed.again => {}
                Some(key) => warn!(
                    "lane: operator {key} didn't read the answer to the {} request at slot {} again in time: this node's own card does",
                    request.0, request.1
                ),
                None => info!(
                    "lane: no machine read the level 1 answer to the {} request at slot {} again in time: this node's own card does",
                    request.0, request.1
                ),
            }
        }
        if !lapsed.is_empty() {
            self.wake_all();
        }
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

pub(super) fn count_wrong(
    state: &mut State,
    operators: &dyn Operators,
    key: &Pubkey,
    request: &RequestKey,
) {
    operators.note_answer(key, request, Fate::Wrong);
    operators.count_wrong(key);
    state.has_unsaved_counts = true;
    if operators.is_out(key) {
        state.queue.take_back(key);
    }
}
