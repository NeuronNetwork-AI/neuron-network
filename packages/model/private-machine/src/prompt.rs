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

fn is_a_conversation(turns: &[Turn]) -> bool {
    let has_system = turns.first().is_some_and(|turn| turn.from == Role::System);
    let spoken = &turns[usize::from(has_system)..];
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

    fn prompt(&self, turns: &[Turn]) -> Vec<u32> {
        let mut tokens = self.first.clone();
        tokens.extend(turns.iter().flat_map(|turn| self.turn(turn)));
        tokens.push(self.starts);
        tokens.extend(self.reply_starts());
        self.tokenizer.forget();
        tokens
    }
}

pub fn prompt_for(conversation: &Conversation, chat: Option<&Chat>) -> Option<Vec<u32>> {
    match (conversation, chat) {
        (Conversation::Tokens { tokens }, _) => Some(tokens.clone()),
        (Conversation::Text { turns }, Some(chat)) if is_a_conversation(turns) => {
            Some(chat.prompt(turns))
        }
        (Conversation::Text { .. }, _) => None,
    }
}
