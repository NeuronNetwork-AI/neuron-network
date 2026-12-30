use crate::{
    answer_stream::{Closing, Ending},
    prompt::{prompt_for, Chat},
    question::Question,
    refusal::Refusal,
};
use neuron_llm_core::{
    host::decode,
    layout::{Session, SessionLayout, SessionShape, DONE_EOS, DONE_NO},
};
use neuron_llm_engine::{fingerprint_step, Engine, Pick};
use sha2::{Digest, Sha256};

const WORK_LABEL: &[u8] = b"neuron-private-work-v1";
const NO_TAG: [u8; 32] = [0; 32];

pub struct Answering<'m> {
    engine: Engine<'m>,
    chat: Option<Chat>,
}

fn work_before(question: &Question) -> [u8; 32] {
    let mut hash = Sha256::new();
    hash.update(WORK_LABEL);
    hash.update(question.request_id);
    hash.finalize().into()
}

fn longest_prompt(question: &Question, holds: usize) -> usize {
    holds - (question.longest_answer as usize).min(holds / 2)
}

fn ending_of(done: u32) -> Ending {
    match done {
        DONE_NO => Ending::Stopped,
        DONE_EOS => Ending::Finished,
        _ => Ending::Longest,
    }
}

impl<'m> Answering<'m> {
    pub fn new(engine: Engine<'m>, chat: Option<Chat>) -> Answering<'m> {
        Answering { engine, chat }
    }

    fn session_for(&self, question: &Question, prompt: &[u32]) -> Option<Vec<u8>> {
        let config = self.engine.model().cfg;
        let longest =
            (question.longest_answer as usize).min(config.seq_len.saturating_sub(prompt.len()));
        let shape = SessionShape {
            max_seq: (prompt.len() + longest + 1).min(config.seq_len),
            part_layers: 0,
            max_new: longest,
            repeat_q16: question.repeat.strength_q16,
            repeat_window: question.repeat.window,
        };
        let mut bytes = vec![0; SessionLayout::new(&config, shape.max_seq).ok()?.len];
        Session::init_with(
            config,
            &mut bytes,
            shape,
            prompt,
            question.sampling,
            &NO_TAG,
        )
        .ok()?;
        Some(bytes)
    }

    pub fn answer(
        &self,
        question: &Question,
        mut on_words: impl FnMut(Vec<u8>) + Send,
        goes_on: impl Fn() -> bool + Sync,
    ) -> Result<Closing, Refusal> {
        let model = self.engine.model();
        let longest_prompt = longest_prompt(question, model.cfg.seq_len);
        let prompt = prompt_for(&question.conversation, self.chat.as_ref(), longest_prompt)
            .ok_or(Refusal::NotAConversation)?;
        let mut session = self
            .session_for(question, &prompt)
            .ok_or(Refusal::TooLong)?;
        let mut before = prompt[prompt.len() - 1];
        let mut work = work_before(question);
        let on_pick = |pick: Pick| {
            work = fingerprint_step(&work, &pick);
            if pick.written {
                on_words(decode(model, before, &[pick.token]));
                before = pick.token;
            }
        };
        self.engine
            .run_while(&mut [&mut session], on_pick, goes_on)
            .map_err(|_| Refusal::TooLong)?;
        let ended = Session::open(model.cfg, &mut session).map_err(|_| Refusal::TooLong)?;
        Ok(Closing {
            ending: ending_of(ended.done()),
            work,
        })
    }
}
