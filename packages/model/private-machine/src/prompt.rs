use crate::question::{Conversation, Role, Turn};
use neuron_llm_core::host::{bpe::Bpe, chat::reply_opening, tokenizer::TextTokenizer};

#[cfg(test)]
mod tests;

const TURN_STARTS: &str = "<|im_start|>";
const TURN_ENDS: &str = "<|im_end|>";

pub struct Chat {
    tokenizer: Bpe,
    first: Vec<u32>,
    starts: u32,
    ends: u32,
    reply_opening: Vec<u32>,
}

fn mark(tokenizer: &Bpe, text: &str) -> Result<u32, String> {
    match tokenizer.encode(text, false)[..] {
        [token] => Ok(token),
        _ => Err(format!("this model's tokenizer has no {text}")),
    }
}

fn starts_with_system(turns: &[Turn]) -> bool {
    turns.first().is_some_and(|turn| turn.from == Role::System)
}

fn is_a_conversation(turns: &[Turn]) -> bool {
    let spoken = &turns[usize::from(starts_with_system(turns))..];
    let expected = [Role::User, Role::Model].into_iter().cycle();
    let takes_turns = spoken
        .iter()
        .zip(expected)
        .all(|(turn, role)| turn.from == role);
    takes_turns && spoken.last().is_some_and(|turn| turn.from == Role::User)
}

impl Chat {
    pub fn read(tokenizer: &[u8], settings: &str, bos: u32) -> Result<Chat, String> {
        let tokenizer = Bpe::parse(tokenizer, bos)?;
        let (starts, ends) = (mark(&tokenizer, TURN_STARTS)?, mark(&tokenizer, TURN_ENDS)?);
        let reply_opening = tokenizer.encode(reply_opening(settings), false);
        let first = if bos == starts { vec![] } else { vec![bos] };
        Ok(Chat {
            tokenizer,
            first,
            starts,
            ends,
            reply_opening,
        })
    }

    fn turn(&self, turn: &Turn) -> Vec<u32> {
        let plain = |text: &str| self.tokenizer.encode_plain(text);
        let words = match turn.from {
            Role::System => plain(&format!("system\n{}", turn.text)),
            Role::User => plain(&format!("user\n{}", turn.text)),
            Role::Model => [self.reply_starts(), plain(&turn.text)].concat(),
        };
        [vec![self.starts], words, vec![self.ends], plain("\n")].concat()
    }

    fn reply_starts(&self) -> Vec<u32> {
        [
            self.tokenizer.encode_plain("assistant\n"),
            self.reply_opening.clone(),
        ]
        .concat()
    }

    fn prompt(&self, turns: &[Turn], most: usize) -> Vec<u32> {
        let (system, spoken) = turns.split_at(usize::from(starts_with_system(turns)));
        let written = |turns: &[Turn]| turns.iter().map(|turn| self.turn(turn)).collect::<Vec<_>>();
        let before = [self.first.clone(), written(system).concat()].concat();
        let after = [vec![self.starts], self.reply_starts()].concat();
        let spoken = written(spoken);
        let kept = latest_that_fit(&spoken, most.saturating_sub(before.len() + after.len()));
        self.tokenizer.forget();
        [before, kept.concat(), after].concat()
    }
}

fn latest_that_fit(spoken: &[Vec<u32>], most: usize) -> &[Vec<u32>] {
    let mut length: usize = spoken.iter().map(Vec::len).sum();
    let mut kept = spoken;
    while let ([question, answer, later @ ..], true) = (kept, length > most) {
        length -= question.len() + answer.len();
        kept = later;
    }
    kept
}

pub fn prompt_for(
    conversation: &Conversation,
    chat: Option<&Chat>,
    most: usize,
) -> Option<Vec<u32>> {
    match (conversation, chat) {
        (Conversation::Tokens { tokens }, _) => Some(tokens.clone()),
        (Conversation::Text { turns }, Some(chat)) if is_a_conversation(turns) => {
            Some(chat.prompt(turns, most))
        }
        (Conversation::Text { .. }, _) => None,
    }
}
