use crate::{
    receipt::Written,
    refusal::Refusal,
    signer::{SignRequest, Signed, Signer},
};
use std::collections::VecDeque;

const MOST_KEPT: usize = 256;

pub struct Finished {
    pub question: String,
    pub written: Written,
    pub group: Vec<String>,
}

#[derive(Default)]
pub struct Unsigned {
    kept: VecDeque<Finished>,
}

impl Unsigned {
    pub fn keep(&mut self, finished: Finished) {
        if self.kept.len() == MOST_KEPT {
            self.kept.pop_front();
        }
        self.kept.push_back(finished);
    }

    fn find(&self, question: &str) -> Option<&Finished> {
        self.kept
            .iter()
            .rev()
            .find(|finished| finished.question == question)
    }

    pub fn sign(
        &self,
        signer: &Signer,
        question: &str,
        request: &SignRequest,
        now: u64,
    ) -> Result<Signed, Refusal> {
        let finished = self.find(question).ok_or(Refusal::NothingToSign)?;
        signer.sign(&finished.written, &finished.group, request, now)
    }
}
