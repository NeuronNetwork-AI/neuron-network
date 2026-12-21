use {
    super::{
        loaded::{Loaded, Spread},
        results::{by_model, engine_error, Results},
        runner::Runner,
    },
    crate::lane::{
        core::{
            answer::{ended_by, Written},
            error::RunError,
            fingerprint::WorkTrace,
            request::Request,
            session,
        },
        lock::lock,
    },
    neuron_llm_core::layout::{Config, Session},
    neuron_sequencer::lane::Answer,
    std::sync::atomic::Ordering::Relaxed,
};

struct Run<'r> {
    index: usize,
    request: &'r Request,
    session: Vec<u8>,
    work: WorkTrace,
}

impl Runner {
    pub fn run(
        &self,
        requests: &[Request],
        on_token: impl FnMut(usize, u32) + Send,
    ) -> Vec<Result<Written, RunError>> {
        self.write(requests, Spread::EveryCopy, on_token)
    }

    pub fn run_batch(
        &self,
        requests: &[Request],
        on_token: impl FnMut(usize, u32) + Send,
    ) -> Vec<Result<Written, RunError>> {
        self.write(requests, Spread::OneCopy, on_token)
    }

    fn write(
        &self,
        requests: &[Request],
        spread: Spread,
        mut on_token: impl FnMut(usize, u32) + Send,
    ) -> Vec<Result<Written, RunError>> {
        let models = requests.iter().map(|request| request.state.model);
        let mut results = Results::new();
        for (model, indices) in by_model(models.enumerate()) {
            let loaded = match self.copies.of(&model) {
                Ok(loaded) => loaded,
                Err(e) => {
                    results.refuse(indices, &e);
                    continue;
                }
            };
            let config = loaded.model.cfg;
            let mut runs = Vec::new();
            for index in indices {
                match self.session(config, &requests[index]) {
                    Ok(session) => runs.push(Run::new(index, &requests[index], session)),
                    Err(e) => results.put(index, Err(e)),
                }
            }
            match write_together((&loaded, spread), &mut runs, &mut on_token) {
                Ok(card) => {
                    for run in runs {
                        results.put(run.index, self.finish(config, run, card));
                    }
                }
                Err(e) => results.refuse(runs.iter().map(|run| run.index), &e),
            }
        }
        results.in_order(requests.len())
    }

    fn session(&self, config: Config, request: &Request) -> Result<Vec<u8>, RunError> {
        let kept = lock(&self.cache).take(request);
        let carried_on = kept.and_then(|mut session| {
            session::carry_on(config, request, &mut session).map(|()| session)
        });
        let (count, session) = match carried_on {
            Some(session) => (&self.carried_on, session),
            None => (&self.started_new, session::start(config, request)?),
        };
        count.fetch_add(1, Relaxed);
        Ok(session)
    }

    fn finish(
        &self,
        config: Config,
        mut run: Run,
        card: Option<usize>,
    ) -> Result<Written, RunError> {
        let session = Session::open(config, &mut run.session).expect("the engine ran it");
        let (done, rng) = (session.done(), session.rng());
        let ended = ended_by(done).ok_or(RunError::Stopped(done))?;
        let request = run.request;
        self.keep(request, run.session, card);
        let tokens = run.work.words();
        #[cfg(feature = "test-hooks")]
        let tokens = self.corrupted(tokens, card, config.vocab as u32);
        let answer = Answer {
            conversation: request.conversation,
            request_slot: request.state.request_slot,
            positions_read: request.state.read,
            positions_written: tokens.len() as u32,
            tokens,
            ended,
            rng,
            fingerprint: run.work.fingerprint,
        };
        let trace = run.work.steps;
        Ok(Written {
            card,
            answer,
            trace,
        })
    }

    fn keep(&self, request: &Request, session: Vec<u8>, card: Option<usize>) {
        let mut cache = lock(&self.cache);
        if card.is_none_or(|card| !self.is_taken_out(card)) {
            cache.put(request, session, card);
        }
    }
}

impl<'r> Run<'r> {
    fn new(index: usize, request: &'r Request, session: Vec<u8>) -> Run<'r> {
        Run {
            index,
            request,
            session,
            work: WorkTrace::start(request.key()),
        }
    }
}

fn write_together(
    (loaded, spread): (&Loaded, Spread),
    runs: &mut [Run],
    on_token: &mut (impl FnMut(usize, u32) + Send),
) -> Result<Option<usize>, RunError> {
    if runs.is_empty() {
        return Ok(None);
    }
    let split = runs.iter_mut().map(|run| {
        let work = (run.index, &mut run.work);
        (run.session.as_mut_slice(), work)
    });
    let (mut sessions, mut works): (Vec<_>, Vec<_>) = split.unzip();
    let written = loaded.write(&mut sessions, spread, |pick| {
        let (index, work) = &mut works[pick.session];
        work.add(&pick);
        if pick.written {
            on_token(*index, pick.token);
        }
    });
    written.map_err(engine_error)
}
