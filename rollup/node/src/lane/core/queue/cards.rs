use {
    super::{place, share, Queue, Verdict, MAX_BATCH},
    crate::lane::core::request::{Request, RequestKey},
    neuron_sequencer::lane::Answer,
    solana_pubkey::Pubkey,
    std::time::Instant,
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

    pub fn take_batch(&mut self, idle_cards: usize) -> Vec<Request> {
        let most = share(self.queued(), idle_cards);
        let waiting = self.waiting.iter_mut();
        let batch = waiting.filter_map(|(&(_, conversation), entry)| {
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

    pub fn next_deadline(&self) -> Option<Instant> {
        let out = self.waiting.values().filter_map(|entry| entry.deadline());
        out.map(|(_, until)| until).min()
    }

    pub fn finish_writing(&mut self, request: RequestKey, answer: Option<Answer>) -> bool {
        let entry = self.waiting.get_mut(&place(request));
        entry.is_some_and(|entry| entry.finish_writing(answer))
    }

    pub fn finish_reading(&mut self, request: RequestKey, verdict: Verdict) -> bool {
        let entry = self.waiting.get_mut(&place(request));
        entry.is_some_and(|entry| entry.finish_reading(verdict))
    }
}
