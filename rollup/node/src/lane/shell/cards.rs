use {
    super::{
        lane::{Lane, State},
        operators::count_wrong,
    },
    crate::lane::core::{
        answer::Reading,
        error::RunError,
        level::effective_level,
        queue::{Look, SentAnswer, Unchecked, Verdict, Wrote},
        request::{Request, RequestKey},
        second_look::can_check,
    },
    log::{info, warn},
    neuron_sequencer::lane::Answer,
    std::{
        sync::{Arc, MutexGuard, PoisonError},
        thread::{self, JoinHandle},
        time::{Duration, Instant},
    },
};

enum Work {
    Write(Vec<Request>),
    Read(Vec<SentAnswer>),
    Check(Vec<Unchecked>),
}

struct Working(Arc<Lane>);

impl Drop for Working {
    fn drop(&mut self) {
        self.0.state().working -= 1;
        self.0.ended.notify_all();
    }
}

impl Lane {
    pub fn spawn(self: &Arc<Self>) -> Vec<JoinHandle<()>> {
        if self.runner.copies() < 2 {
            info!(
                "lane: this node has one card, so an answer it writes has no second card to be read on. A level 1 answer waits up to {:?} for another operator's machine to read it again, then is read again on this one card",
                self.runner.check_wait()
            );
        }
        let cards = 0..self.runner.copies();
        let threads = cards.map(|card| {
            self.state().working += 1;
            let working = Working(self.clone());
            thread::Builder::new()
                .name(format!("lane-{card}"))
                .spawn(move || working.0.work_until_stopped())
                .expect("spawn a lane thread")
        });
        threads.collect()
    }

    pub fn stop_within(&self, limit: Duration) {
        self.stop();
        let working = |state: &mut State| state.working > 0;
        let waited = self.ended.wait_timeout_while(self.state(), limit, working);
        let working = waited.unwrap_or_else(PoisonError::into_inner).0.working;
        if working > 0 {
            warn!("lane: {working} threads still run {limit:?} after the stop, so what they do isn't waited for");
        }
    }

    fn work_until_stopped(&self) {
        while let Some(work) = self.next_work() {
            match work {
                Work::Write(batch) => self.write(batch),
                Work::Read(sent) => self.read(sent),
                Work::Check(unchecked) => self.check(unchecked),
            }
        }
        self.save_standing();
    }

    fn save_standing(&self) {
        if let Some(operators) = &self.operators {
            operators.save();
        }
    }

    fn follow(&self) -> Duration {
        let operators = self.operators.as_ref();
        operators.map_or(Duration::ZERO, |operators| operators.follow())
    }

    fn writes_here(&self) -> bool {
        let operators = self.operators.as_ref();
        operators.is_none_or(|operators| operators.writes_here())
    }

    fn next_work(&self) -> Option<Work> {
        let mut state = self.state();
        let mut is_saved = false;
        while !state.is_stopped {
            self.reclaim(&mut state, Instant::now());
            if let Some(work) = self.pick_work(&mut state) {
                return Some(work);
            }
            if is_saved && !state.has_unsaved_counts {
                state = self.wait_for_work(state);
                is_saved = false;
            } else {
                state.has_unsaved_counts = false;
                drop(state);
                self.save_standing();
                state = self.state();
                is_saved = true;
            }
        }
        None
    }

    fn pick_work(&self, state: &mut State) -> Option<Work> {
        let sent = state.queue.take_sent();
        if !sent.is_empty() {
            return Some(Work::Read(sent));
        }
        let unchecked = state.queue.take_unchecked();
        if !unchecked.is_empty() {
            return Some(Work::Check(unchecked));
        }
        if !self.writes_here() {
            return None;
        }
        let batch = state
            .queue
            .take_batch(state.idle_cards + 1, Instant::now(), self.follow());
        if state.queue.queued() > 0 {
            self.work.notify_one();
        }
        (!batch.is_empty()).then_some(Work::Write(batch))
    }

    fn wait_for_work<'l>(&self, mut state: MutexGuard<'l, State>) -> MutexGuard<'l, State> {
        let idle = usize::from(self.writes_here());
        state.idle_cards += idle;
        let mut state = match state.queue.next_deadline(Instant::now()) {
            Some(deadline) => {
                let left = deadline.saturating_duration_since(Instant::now());
                let woken = self.work.wait_timeout(state, left);
                woken.unwrap_or_else(PoisonError::into_inner).0
            }
            None => {
                let woken = self.work.wait(state);
                woken.unwrap_or_else(PoisonError::into_inner)
            }
        };
        state.idle_cards -= idle;
        state
    }

    fn write(&self, batch: Vec<Request>) {
        let started = Instant::now();
        let mut written = vec![0u32; batch.len()];
        let results = self.runner.run_batch(&batch, |i, token| {
            let mut state = self.state();
            self.publish(state.queue.tell(batch[i].key(), written[i], token));
            written[i] += 1;
        });
        info!(
            "lane: {} requests, {} tokens written in {:.1?}",
            batch.len(),
            written.iter().sum::<u32>(),
            started.elapsed()
        );
        let levels_from = self.levels_from();
        let has_checker = self
            .operators
            .as_deref()
            .is_some_and(|operators| operators.has_checker(None));
        let offer_until = Instant::now() + self.runner.check_wait();
        let mut state = self.state();
        let mut to_check = false;
        for (request, result) in batch.iter().zip(results) {
            let key = request.key();
            let level = effective_level(&request.state, levels_from);
            match result {
                Ok(written) => {
                    let finished = match written.card {
                        Some(card)
                            if level == Some(1)
                                && !self.runner.is_taken_out(card)
                                && (has_checker || self.runner.copies() < 2) =>
                        {
                            let on = (card, request.state.clone(), offer_until);
                            state.queue.finish_writing_offered(key, written.answer, on)
                        }
                        Some(card)
                            if can_check(self.runner.copies(), self.runner.is_taken_out(card)) =>
                        {
                            let is_idle = state.idle_cards > 0;
                            let out = self.runner.is_taken_out(card);
                            let check = state.look.picks_for(level, is_idle, out);
                            to_check |= check;
                            let state_before = request.state.clone();
                            let wrote = Wrote {
                                card,
                                state: state_before,
                                check,
                            };
                            state.queue.finish_writing_on(key, written.answer, wrote)
                        }
                        _ => state.queue.finish_writing(key, Some(written.answer)),
                    };
                    if finished {
                        state.traces.keep(key, written.trace);
                    }
                }
                Err(e) => {
                    if state.queue.finish_writing(key, None) {
                        warn!(
                            "lane: can't run the {} request at slot {}: {e}",
                            key.0, key.1
                        );
                    }
                }
            }
        }
        if to_check {
            self.work.notify_one();
        }
    }

    fn check(&self, unchecked: Vec<Unchecked>) {
        let started = Instant::now();
        let card = unchecked[0].card;
        let pairs: Vec<(&Request, &Answer)> =
            unchecked.iter().map(|u| (&u.request, &u.answer)).collect();
        let readings = self.runner.read_avoiding(Some(card), &pairs);
        info!(
            "lane: {} answers written on card {card} read again on another card in {:.1?}",
            unchecked.len(),
            started.elapsed()
        );
        let mut state = self.state();
        state.checks.by_node += unchecked.len() as u64;
        for (unchecked, reading) in unchecked.into_iter().zip(readings) {
            self.settle_look(&mut state, unchecked, reading);
        }
    }

    fn settle_look(
        &self,
        state: &mut State,
        unchecked: Unchecked,
        reading: Result<Reading, RunError>,
    ) {
        let request: RequestKey = unchecked.request.key();
        let (conversation, request_slot) = request;
        match reading {
            Ok(Reading { differs: None, .. }) => {
                state.look.read(1);
                state
                    .queue
                    .finish_checking(request, Look::Right(unchecked.answer));
            }
            Ok(Reading {
                differs: Some(how), ..
            }) => {
                state.look.read(1);
                state.look.wrong_card(unchecked.card);
                let why = format!("it wrote a wrong answer to the {conversation} request at slot {request_slot}: {how}");
                if self.runner.take_out(unchecked.card, &why) {
                    let again = state.queue.check_again(unchecked.card);
                    warn!(
                        "lane: card {} is taken out of use, and {again} of its finished answers are read again before they are used: {why}",
                        unchecked.card
                    );
                    if self.runner.copies() < 2 {
                        warn!("lane: one card is left, so the answers it writes are no longer read again on a second card");
                    }
                }
                state
                    .queue
                    .finish_checking(request, Look::Wrong(unchecked.request.state));
                self.wake_all();
            }
            Err(e) => {
                warn!("lane: can't read the answer to the {conversation} request at slot {request_slot} on another card, so it is used as it is: {e}");
                state
                    .queue
                    .finish_checking(request, Look::Skipped(unchecked.answer));
            }
        }
    }

    fn read(&self, sent: Vec<SentAnswer>) {
        let started = Instant::now();
        let pairs: Vec<(&Request, &Answer)> =
            sent.iter().map(|s| (&s.request, &s.answer)).collect();
        let readings = self.runner.read_again(&pairs);
        info!(
            "lane: {} answers from operators' machines read again in {:.1?}",
            sent.len(),
            started.elapsed()
        );
        let mut state = self.state();
        state.checks.by_node += sent.len() as u64;
        for (sent, reading) in sent.into_iter().zip(readings) {
            self.settle(&mut state, sent, reading);
        }
        drop(state);
        self.save_standing();
    }

    fn settle(&self, state: &mut State, sent: SentAnswer, reading: Result<Reading, RunError>) {
        let request: RequestKey = sent.request.key();
        let (conversation, request_slot) = request;
        let operators = self.operators.as_deref();
        let operators = operators.expect("answers come only to a node that takes them");
        match reading {
            Ok(Reading {
                differs: None,
                trace,
            }) => {
                operators.count_right(&sent.key);
                state.has_unsaved_counts = true;
                let right = Verdict::Right(sent.answer);
                if state.queue.finish_reading(request, right) {
                    state.traces.keep(request, trace);
                }
            }
            Ok(Reading {
                differs: Some(how), ..
            }) => {
                warn!(
                    "lane: operator {} sent a wrong answer to the {conversation} request at slot {request_slot}: {how}",
                    sent.key
                );
                count_wrong(state, operators, &sent.key);
                let wrong = Verdict::Wrong {
                    key: sent.key,
                    state: sent.request.state,
                };
                state.queue.finish_reading(request, wrong);
                self.wake_all();
            }
            Err(e) => {
                warn!("lane: can't read the answer to the {conversation} request at slot {request_slot} again: {e}");
                state.queue.finish_reading(request, Verdict::Unreadable);
            }
        }
    }
}
