use {
    super::{
        loaded::Loaded,
        results::{by_model, engine_error, Results},
        runner::Runner,
    },
    crate::lane::core::{
        answer::{answer_text, Reading},
        error::RunError,
        fingerprint::WorkTrace,
        request::{request_of, Request},
    },
    neuron_llm_engine::{EngineError, Text},
    neuron_sequencer::lane::Answer,
};

struct Claimed<'s> {
    index: usize,
    answer: &'s Answer,
    text: Text,
}

impl Runner {
    pub fn read_again(&self, sent: &[(&Request, &Answer)]) -> Vec<Result<Reading, RunError>> {
        let mut results = Results::new();
        let mut models = Vec::new();
        for (index, (request, answer)) in sent.iter().enumerate() {
            if request_of(answer) == request.key() {
                models.push((index, request.state.model));
            } else {
                results.put(index, Err(RunError::OtherRequest));
            }
        }
        for (model, indices) in by_model(models) {
            let loaded = match self.copies.of(&model) {
                Ok(loaded) => loaded,
                Err(e) => {
                    results.refuse(indices, &e);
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
                    None => results.put(index, Err(RunError::Ending(answer.ended))),
                }
            }
            read_together(&loaded, claimed, &mut results);
        }
        results.in_order(sent.len())
    }
}

fn read_together(loaded: &Loaded, claimed: Vec<Claimed>, results: &mut Results<Reading>) {
    let split = claimed.into_iter().map(|c| ((c.index, c.answer), c.text));
    let (mut answers, mut texts): (Vec<(usize, &Answer)>, Vec<Text>) = split.unzip();
    while !texts.is_empty() {
        let starts = answers.iter().map(|(_, a)| WorkTrace::start(request_of(a)));
        let mut works: Vec<WorkTrace> = starts.collect();
        match loaded.read(&texts, &mut works) {
            Ok(wrongs) => {
                for ((&(index, answer), wrong), work) in answers.iter().zip(wrongs).zip(works) {
                    results.put(index, Ok(Reading::of(answer, wrong, work)));
                }
                return;
            }
            Err(EngineError::BadSession(unreadable)) => {
                let (index, _) = answers.remove(unreadable);
                texts.remove(unreadable);
                results.put(index, Err(RunError::NotThisModels));
            }
            Err(e) => {
                let unread = answers.iter().map(|&(index, _)| index);
                return results.refuse(unread, &engine_error(e));
            }
        }
    }
}
