use {
    super::{share, turn, Queue, Verdict, Writer, MAX_BATCH},
    crate::lane::core::request::{Request, RequestKey},
    neuron_sequencer::lane::Answer,
    solana_pubkey::Pubkey,
    std::time::{Duration, Instant},
};

pub struct SentAnswer {
    pub request: Request,
    pub answer: Answer,
    pub key: Pubkey,
}

impl Queue {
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
    ) -> Vec<Request> {
        let most = share(self.queued(), idle_cards);
        let waiting = self.waiting.iter_mut();
        let batch = waiting.filter_map(|(&(_, conversation), entry)| {
            let model = entry.conversation_model()?;
            let held = self.writers.holds_off(&conversation, &model, Writer::Cards);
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
