use {
    super::{
        answer::{claim_of, ending_is_known},
        request::Request,
    },
    neuron_llm_engine::Text,
    neuron_sequencer::lane::Answer,
    solana_pubkey::Pubkey,
    std::collections::BTreeMap,
};

#[cfg(test)]
mod tests;

pub const QUIET_SECONDS: i64 = 600;
pub const LONGEST_WAIT_SECONDS: i64 = 3_600;

#[derive(Debug, Clone)]
pub struct Held {
    pub request: Request,
    pub answer: Answer,
}

pub struct Run {
    pub text: Text,
    pub held: Vec<Held>,
}

struct Waiting {
    first: i64,
    last: i64,
    held: Vec<Held>,
}

#[derive(Default)]
pub struct Pending {
    by_conversation: BTreeMap<Pubkey, Waiting>,
}

impl Pending {
    pub fn add(&mut self, now: i64, held: Held) {
        let waiting = self
            .by_conversation
            .entry(held.request.conversation)
            .or_insert(Waiting {
                first: now,
                last: now,
                held: Vec::new(),
            });
        waiting.last = now;
        waiting.held.push(held);
    }

    pub fn len(&self) -> usize {
        self.by_conversation.values().map(|w| w.held.len()).sum()
    }

    pub fn held(&self) -> Vec<Held> {
        self.by_conversation
            .values()
            .flat_map(|w| w.held.iter().cloned())
            .collect()
    }

    pub fn conversations(&self) -> Vec<Pubkey> {
        self.by_conversation.keys().copied().collect()
    }

    pub fn take_due(&mut self, now: i64, closed: &dyn Fn(&Pubkey) -> bool) -> Vec<Held> {
        let due: Vec<Pubkey> = self
            .by_conversation
            .iter()
            .filter(|(key, w)| {
                closed(key)
                    || now - w.last >= QUIET_SECONDS
                    || now - w.first >= LONGEST_WAIT_SECONDS
            })
            .map(|(key, _)| *key)
            .collect();
        let taken = due
            .iter()
            .filter_map(|key| self.by_conversation.remove(key));
        taken.flat_map(|w| w.held).collect()
    }

    pub fn take_all(&mut self) -> Vec<Held> {
        std::mem::take(&mut self.by_conversation)
            .into_values()
            .flat_map(|w| w.held)
            .collect()
    }
}

pub fn runs(held: Vec<Held>) -> (Vec<Run>, Vec<Held>) {
    let mut runs: Vec<Vec<Held>> = Vec::new();
    let mut unreadable = Vec::new();
    for next in held {
        if !ending_is_known(&next.answer) {
            unreadable.push(next);
            continue;
        }
        match runs.last_mut().filter(|run| continues(run.last(), &next)) {
            Some(run) => run.push(next),
            None => runs.push(vec![next]),
        }
    }
    let runs = runs.into_iter().map(|held| Run {
        text: text_of(&held),
        held,
    });
    (runs.collect(), unreadable)
}

fn continues(before: Option<&Held>, next: &Held) -> bool {
    let Some(before) = before else { return false };
    let (a, b) = (&before.request.state, &next.request.state);
    let covered = a.tokens.len() + before.answer.tokens.len();
    before.request.conversation == next.request.conversation
        && (
            a.model,
            a.capacity,
            a.temp_q16,
            a.min_p_q16,
            a.repeat_q16,
            a.repeat_window,
        ) == (
            b.model,
            b.capacity,
            b.temp_q16,
            b.min_p_q16,
            b.repeat_q16,
            b.repeat_window,
        )
        && b.tokens.len() > covered
        && b.tokens[..a.tokens.len()] == a.tokens[..]
        && b.tokens[a.tokens.len()..covered] == before.answer.tokens[..]
}

fn text_of(held: &[Held]) -> Text {
    let last = held.last().expect("a pass has an answer");
    let question = &last.request.state;
    Text {
        tokens: [&question.tokens[..], &last.answer.tokens[..]].concat(),
        max_seq: question.capacity as usize,
        temp_q16: question.temp_q16,
        min_p_q16: question.min_p_q16,
        repeat_q16: question.repeat_q16,
        repeat_window: question.repeat_window as usize,
        claims: held
            .iter()
            .map(|h| claim_of(&h.request.state, &h.answer).expect("its ending is known"))
            .collect(),
    }
}
