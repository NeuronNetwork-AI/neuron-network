use {
    super::{
        copies::Copies,
        loaded::{Loaded, Spread},
        lock::lock,
    },
    crate::{
        config::LaneConfig,
        genesis::Genesis,
        lane::core::{
            answer::{answer_text, ended_by, Differs, Reading, Written},
            error::RunError,
            fingerprint::WorkTrace,
            request::{request_of, Request},
            session::{self, SessionCache},
        },
    },
    anyhow::Result,
    neuron_llm_core::{
        host::decode,
        layout::{Config, Session},
    },
    neuron_llm_engine::{EngineError, Text, Wrong},
    neuron_sequencer::lane::Answer,
    solana_pubkey::Pubkey,
    std::{
        collections::BTreeMap,
        path::Path,
        sync::{
            atomic::{AtomicU64, Ordering::Relaxed},
            Mutex,
        },
    },
};

const BYTES_PER_MB: usize = 1 << 20;

pub struct Runner {
    copies: Copies,
    cache: Mutex<SessionCache>,
    carried_on: AtomicU64,
    started_new: AtomicU64,
}

struct Run<'r> {
    index: usize,
    request: &'r Request,
    session: Vec<u8>,
    work: WorkTrace,
}

struct Claimed<'s> {
    index: usize,
    answer: &'s Answer,
    text: Text,
}

type Results<T> = BTreeMap<usize, Result<T, RunError>>;

impl Runner {
    pub fn new(genesis: &Genesis, data_dir: &Path, config: LaneConfig) -> Result<Runner> {
        let cache = SessionCache::new(config.cache_mb.saturating_mul(BYTES_PER_MB));
        Ok(Runner {
            copies: Copies::open(genesis, data_dir, &config)?,
            cache: Mutex::new(cache),
            carried_on: AtomicU64::default(),
            started_new: AtomicU64::default(),
        })
    }

    pub fn copies(&self) -> usize {
        self.copies.count()
    }

    pub fn ran(&self, model: &Pubkey) -> Option<Vec<u64>> {
        Some(self.copies.started(model)?.ran())
    }

    pub fn sessions(&self) -> (u64, u64) {
        (
            self.carried_on.load(Relaxed),
            self.started_new.load(Relaxed),
        )
    }

    pub fn warm(&self, model: &Pubkey) -> Result<(), RunError> {
        self.copies.of(model).map(|_| ())
    }

    pub fn decode(&self, model: &Pubkey, tokens: &[u32]) -> Option<String> {
        let model = self.copies.read(model)?;
        let is_known = |&token: &u32| (token as usize) < model.cfg.vocab;
        let text = tokens
            .iter()
            .all(is_known)
            .then(|| decode(model, 0, tokens))?;
        Some(String::from_utf8_lossy(&text).into_owned())
    }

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
                    refuse(&mut results, indices, &e);
                    continue;
                }
            };
            let config = loaded.model.cfg;
            let mut runs = Vec::new();
            for index in indices {
                match self.session(config, &requests[index]) {
                    Ok(session) => runs.push(Run::new(index, &requests[index], session)),
                    Err(e) => drop(results.insert(index, Err(e))),
                }
            }
            match write_together(&loaded, &mut runs, spread, &mut on_token) {
                Ok(()) => results.extend(runs.into_iter().map(|run| self.finish(config, run))),
                Err(e) => refuse(&mut results, runs.iter().map(|run| run.index), &e),
            }
        }
        in_order(results, requests.len())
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

    fn finish(&self, config: Config, mut run: Run) -> (usize, Result<Written, RunError>) {
        let session = Session::open(config, &mut run.session).expect("the engine ran it");
        let (done, rng) = (session.done(), session.rng());
        let Some(ended) = ended_by(done) else {
            return (run.index, Err(RunError::Stopped(done)));
        };
        let request = run.request;
        lock(&self.cache).put(request, run.session);
        let tokens = run.work.words();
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
        (run.index, Ok(Written { answer, trace }))
    }

    pub fn read_again(&self, sent: &[(&Request, &Answer)]) -> Vec<Result<Reading, RunError>> {
        let mut results = Results::new();
        let (matching, others): (Vec<_>, Vec<_>) = sent
            .iter()
            .enumerate()
            .partition(|(_, (request, answer))| request_of(answer) == request.key());
        refuse(
            &mut results,
            others.into_iter().map(|(index, _)| index),
            &RunError::OtherRequest,
        );
        let models = matching
            .iter()
            .map(|(i, (request, _))| (*i, request.state.model));
        for (model, indices) in by_model(models) {
            let loaded = match self.copies.of(&model) {
                Ok(loaded) => loaded,
                Err(e) => {
                    refuse(&mut results, indices, &e);
                    continue;
                }
            };
            let mut claimed = Vec::new();
            for index in indices {
                let (request, answer) = sent[index];
                match answer_text(&request.state, answer) {
                    Some(text) => claimed.push(Claimed {
                        index,
                        answer,
                        text,
                    }),
                    None => drop(results.insert(index, Err(RunError::Ending(answer.ended)))),
                }
            }
            read_together(&loaded, claimed, &mut results);
        }
        in_order(results, sent.len())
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

fn in_order<T>(mut results: Results<T>, count: usize) -> Vec<Result<T, RunError>> {
    let each = (0..count).map(|index| results.remove(&index));
    each.map(|result| result.expect("every request has a result"))
        .collect()
}

fn by_model(models: impl Iterator<Item = (usize, Pubkey)>) -> BTreeMap<Pubkey, Vec<usize>> {
    let mut groups: BTreeMap<Pubkey, Vec<usize>> = BTreeMap::new();
    for (index, model) in models {
        groups.entry(model).or_default().push(index);
    }
    groups
}

fn refuse<T>(results: &mut Results<T>, indices: impl IntoIterator<Item = usize>, why: &RunError) {
    let refused = indices.into_iter().map(|index| (index, Err(why.clone())));
    results.extend(refused);
}

fn engine_error(e: EngineError) -> RunError {
    RunError::Engine(format!("{e:?}"))
}

fn write_together(
    loaded: &Loaded,
    runs: &mut [Run],
    spread: Spread,
    on_token: &mut (impl FnMut(usize, u32) + Send),
) -> Result<(), RunError> {
    if runs.is_empty() {
        return Ok(());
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

fn read_together(loaded: &Loaded, claimed: Vec<Claimed>, results: &mut Results<Reading>) {
    let split = claimed.into_iter().map(|c| ((c.index, c.answer), c.text));
    let (mut answers, mut texts): (Vec<(usize, &Answer)>, Vec<Text>) = split.unzip();
    while !texts.is_empty() {
        let starts = answers.iter().map(|(_, a)| WorkTrace::start(request_of(a)));
        let mut works: Vec<WorkTrace> = starts.collect();
        match loaded.read(&texts, &mut works) {
            Ok(wrongs) => {
                let read = answers.iter().zip(wrongs).zip(works);
                results.extend(read.map(|((&(index, answer), wrong), work)| {
                    (index, Ok(reading(answer, wrong, work)))
                }));
                return;
            }
            Err(EngineError::BadSession(unreadable)) => {
                let (index, _) = answers.remove(unreadable);
                texts.remove(unreadable);
                results.insert(index, Err(RunError::NotThisModels));
            }
            Err(e) => {
                let unread = answers.iter().map(|&(index, _)| index);
                return refuse(results, unread, &engine_error(e));
            }
        }
    }
}

fn reading(answer: &Answer, wrong: Option<Wrong>, work: WorkTrace) -> Reading {
    let is_same_work = work.fingerprint == answer.fingerprint;
    let other_work = (!is_same_work).then_some(Differs::Fingerprint);
    Reading {
        differs: wrong.map(Differs::Text).or(other_work),
        trace: work.steps,
    }
}
