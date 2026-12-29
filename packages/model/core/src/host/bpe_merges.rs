use std::{
    cmp::Reverse,
    collections::{BinaryHeap, HashMap},
    vec::Vec,
};

#[cfg(test)]
mod tests;

#[derive(Clone, Copy)]
pub struct Merge {
    pub rank: usize,
    pub made: u32,
}

#[derive(Default)]
pub struct Merges(pub HashMap<(u32, u32), Merge>);

#[derive(PartialEq, Eq, PartialOrd, Ord)]
struct Candidate {
    rank: usize,
    at: usize,
    pair: (u32, u32),
    made: u32,
}

struct Word {
    tokens: Vec<Option<u32>>,
    before: Vec<usize>,
    after: Vec<usize>,
}

impl Word {
    fn new(tokens: &[u32]) -> Word {
        Word {
            tokens: tokens.iter().copied().map(Some).collect(),
            before: (0..tokens.len()).map(|at| at.wrapping_sub(1)).collect(),
            after: (1..=tokens.len()).collect(),
        }
    }

    fn token(&self, at: usize) -> Option<u32> {
        self.tokens.get(at).copied().flatten()
    }

    fn pair_at(&self, at: usize) -> Option<(u32, u32)> {
        Some((self.token(at)?, self.token(*self.after.get(at)?)?))
    }

    fn join(&mut self, at: usize, made: u32) {
        let joined = self.after[at];
        let next = self.after[joined];
        self.tokens[at] = Some(made);
        self.tokens[joined] = None;
        self.after[at] = next;
        if let Some(before) = self.before.get_mut(next) {
            *before = at;
        }
    }
}

impl Merges {
    fn candidate(&self, word: &Word, at: usize) -> Option<Reverse<Candidate>> {
        let pair = word.pair_at(at)?;
        let &Merge { rank, made } = self.0.get(&pair)?;
        Some(Reverse(Candidate {
            rank,
            at,
            pair,
            made,
        }))
    }

    pub fn apply(&self, tokens: &[u32]) -> Vec<u32> {
        let mut word = Word::new(tokens);
        let every_place = 0..tokens.len();
        let mut waiting: BinaryHeap<_> = every_place
            .filter_map(|at| self.candidate(&word, at))
            .collect();
        while let Some(Reverse(Candidate { at, pair, made, .. })) = waiting.pop() {
            if word.pair_at(at) != Some(pair) {
                continue;
            }
            word.join(at, made);
            waiting.extend(self.candidate(&word, word.before[at]));
            waiting.extend(self.candidate(&word, at));
        }
        word.tokens.into_iter().flatten().collect()
    }
}
