use {
    super::{
        answer::{claim_of, ending_is_known},
        request::Request,
    },
    neuron_llm_engine::Text,
    neuron_sequencer::lane::Answer,
    solana_clock::Slot,
    solana_pubkey::Pubkey,
    std::collections::BTreeMap,
};

#[cfg(test)]
mod tests;

pub const QUIET_SECONDS: i64 = 600;
pub const LONGEST_WAIT_SECONDS: i64 = 3_600;
pub const MAX_HELD_BYTES: usize = 128 << 20;

#[derive(Debug, Clone)]
pub struct Held {
    pub slot: Slot,
    pub request: Request,
    pub answer: Answer,
}

pub struct Run {
    pub text: Text,
    pub held: Vec<Held>,
}

struct Stored {
    held: Held,
    shared: Option<(usize, usize)>,
}

struct Waiting {
    first: i64,
    last: i64,
    held: Vec<Stored>,
}

impl Stored {
    fn bytes(&self) -> usize {
        match self.shared {
            Some(_) => 0,
            None => (self.held.request.state.tokens.len() + self.held.answer.tokens.len()) * 4,
        }
    }
}

impl Waiting {
    fn bytes(&self) -> usize {
        self.held.iter().map(Stored::bytes).sum()
    }
}

fn restored(stored: Vec<Stored>) -> Vec<Held> {
    let mut out: Vec<Held> = Vec::with_capacity(stored.len());
    for mut one in stored.into_iter().rev() {
        if let (Some((question, answer)), Some(next)) = (one.shared, out.last()) {
            let words = &next.request.state.tokens;
            one.held.request.state.tokens = words[..question].to_vec();
            one.held.answer.tokens = words[question..question + answer].to_vec();
        }
        out.push(one.held);
    }
    out.reverse();
    out
}

pub struct Pending {
    by_conversation: BTreeMap<Pubkey, Waiting>,
    cap: usize,
}

impl Default for Pending {
    fn default() -> Pending {
        Pending::with_cap(MAX_HELD_BYTES)
    }
}

impl Pending {
    pub fn with_cap(cap: usize) -> Pending {
        Pending {
            by_conversation: BTreeMap::new(),
            cap,
        }
    }

    pub fn bytes(&self) -> usize {
        self.by_conversation.values().map(Waiting::bytes).sum()
    }

    pub fn add(&mut self, now: i64, held: Held) -> Vec<Held> {
        let waiting = self
            .by_conversation
            .entry(held.request.conversation)
            .or_insert(Waiting {
                first: now,
                last: now,
                held: Vec::new(),
            });
        waiting.last = now;
        if let Some(before) = waiting.held.last_mut() {
            if continues(Some(&before.held), &held) {
                let state = &mut before.held.request.state;
                let (question, answer) = (state.tokens.len(), before.held.answer.tokens.len());
                state.tokens = Vec::new();
                before.held.answer.tokens = Vec::new();
                before.shared = Some((question, answer));
            }
        }
        waiting.held.push(Stored { held, shared: None });
        let mut early = Vec::new();
        while self.bytes() > self.cap {
            let oldest = self
                .by_conversation
                .iter()
                .min_by_key(|(_, w)| w.first)
                .map(|(key, _)| *key);
            match oldest.and_then(|key| self.by_conversation.remove(&key)) {
                Some(waiting) => early.extend(restored(waiting.held)),
                None => break,
            }
        }
        early
    }

    pub fn len(&self) -> usize {
        self.by_conversation.values().map(|w| w.held.len()).sum()
    }

    pub fn held(&self) -> Vec<Held> {
        let all = self.by_conversation.values();
        all.flat_map(|w| restored(w.held.iter().map(Stored::copy).collect()))
            .collect()
    }

    pub fn conversations(&self) -> Vec<Pubkey> {
        self.by_conversation.keys().copied().collect()
    }

    pub fn take_due(
        &mut self,
        now: i64,
        closed: &dyn Fn(&Pubkey) -> bool,
        delay: &dyn Fn(&Pubkey) -> i64,
    ) -> Vec<Held> {
        let due: Vec<Pubkey> = self
            .by_conversation
            .iter()
            .filter(|(key, w)| {
                closed(key)
                    || now - w.last >= QUIET_SECONDS + delay(key)
                    || now - w.first >= LONGEST_WAIT_SECONDS
            })
            .map(|(key, _)| *key)
            .collect();
        let taken = due
            .iter()
            .filter_map(|key| self.by_conversation.remove(key));
        taken.flat_map(|w| restored(w.held)).collect()
    }

    pub fn take_all(&mut self) -> Vec<Held> {
        let all = std::mem::take(&mut self.by_conversation);
        all.into_values().flat_map(|w| restored(w.held)).collect()
    }
}

impl Stored {
    fn copy(&self) -> Stored {
        Stored {
            held: self.held.clone(),
            shared: self.shared,
        }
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
