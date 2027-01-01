use {
    super::{
        entry::{Look, Wrote},
        share, turn, Queue, Verdict, Writer, MAX_BATCH,
    },
    crate::lane::core::request::{Request, RequestKey},
    neuron_sequencer::lane::{Answer, Conversation},
    solana_pubkey::Pubkey,
    std::time::{Duration, Instant},
};

pub struct SentAnswer {
    pub request: Request,
    pub answer: Answer,
    pub key: Pubkey,
}

pub struct Unchecked {
    pub request: Request,
    pub answer: Answer,
    pub card: usize,
}

impl Queue {
    pub fn finish_writing_on(&mut self, request: RequestKey, answer: Answer, on: Wrote) -> bool {
        let entry = self.waiting.get_mut(&turn(request));
        let finished = entry.is_some_and(|entry| entry.finish_writing_on(answer, on));
        if finished {
            self.writers.record(request.0, Writer::Cards);
        }
        finished
    }

    pub fn finish_writing_offered(
        &mut self,
        request: RequestKey,
        answer: Answer,
        on: (usize, Conversation, Instant),
    ) -> bool {
        let entry = self.waiting.get_mut(&turn(request));
        let (card, state, until) = on;
        let finished =
            entry.is_some_and(|entry| entry.finish_writing_offered(answer, card, state, until));
        if finished {
            self.writers.record(request.0, Writer::Cards);
        }
        finished
    }

    pub fn take_unchecked(&mut self) -> Vec<Unchecked> {
        let first = self.waiting.values().find_map(|entry| entry.written_card());
        let Some(card) = first else {
            return Vec::new();
        };
        let waiting = self.waiting.iter_mut();
        let unchecked = waiting.filter_map(|(&(_, conversation), entry)| {
            (entry.written_card() == Some(card)).then_some(())?;
            let (state, answer, card) = entry.start_checking()?;
            let request = Request {
                conversation,
                state,
            };
            Some(Unchecked {
                request,
                answer,
                card,
            })
        });
        unchecked.take(MAX_BATCH).collect()
    }

    pub fn finish_checking(&mut self, request: RequestKey, look: Look) -> bool {
        let entry = self.waiting.get_mut(&turn(request));
        entry.is_some_and(|entry| entry.finish_checking(look))
    }

    pub fn check_again(&mut self, card: usize) -> usize {
        let waiting = self.waiting.values_mut();
        waiting
            .filter_map(|entry| entry.check_again(card).then_some(()))
            .count()
    }

    pub fn take_sent(&mut self) -> Vec<SentAnswer> {
        let waiting = self.waiting.iter_mut();
        let sent = waiting.filter_map(|(&(_, conversation), entry)| {
            let (state, answer, key) = entry.start_reading()?;
            let request = Request {
                conversation,
                state,
            };
            Some(SentAnswer {
                request,
                answer,
                key,
            })
        });
        sent.take(MAX_BATCH).collect()
    }

    pub fn take_batch(
        &mut self,
        idle_cards: usize,
        now: Instant,
        follow: Duration,
        lends: &dyn Fn(&Conversation) -> bool,
        runs: &dyn Fn(&Pubkey) -> bool,
    ) -> Vec<Request> {
        let most = share(self.queued(), idle_cards);
        let waiting = self.waiting.iter_mut();
        let batch = waiting.filter_map(|(&(_, conversation), entry)| {
            let state = entry.queued().filter(|state| runs(&state.model))?;
            let held = lends(state)
                || self
                    .writers
                    .holds_off(&conversation, &state.model, Writer::Cards);
            if held && entry.is_held(now, follow) {
                return None;
            }
            let state = entry.start_writing()?;
            Some(Request {
                conversation,
                state,
            })
        });
        batch.take(most).collect()
    }

    pub fn queued(&self) -> usize {
        let waiting = self.waiting.values();
        waiting.filter(|entry| entry.queued().is_some()).count()
    }

    pub fn next_deadline(&self, now: Instant) -> Option<Instant> {
        let waiting = self.waiting.values();
        let deadlines = waiting.flat_map(|entry| {
            let out = entry.deadline().map(|(_, until)| until);
            out.into_iter()
                .chain(entry.held_until().filter(|&until| until > now))
                .chain(entry.check_deadline())
        });
        deadlines.min()
    }

    pub fn finish_writing(&mut self, request: RequestKey, answer: Option<Answer>) -> bool {
        let entry = self.waiting.get_mut(&turn(request));
        let is_answered = answer.is_some();
        let finished = entry.is_some_and(|entry| entry.finish_writing(answer));
        if finished && is_answered {
            self.writers.record(request.0, Writer::Cards);
        }
        finished
    }

    pub fn finish_reading(&mut self, request: RequestKey, verdict: Verdict) -> bool {
        let entry = self.waiting.get_mut(&turn(request));
        entry.is_some_and(|entry| entry.finish_reading(verdict))
    }
}
