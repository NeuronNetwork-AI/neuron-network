use crate::crypt::{derive_key, seal, Key};
use std::collections::VecDeque;

const PIECE_BYTES: usize = 256;
const HEADER_BYTES: usize = 2;
const WORDS_PER_PIECE: usize = PIECE_BYTES - HEADER_BYTES;
const ANSWER_LENGTHS: [u64; 4] = [40, 160, 640, LONGEST];
const LONGEST: u64 = 2560;
const WORDS_KIND: u8 = 0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ending {
    Stopped,
    Finished,
    Longest,
}

impl Ending {
    fn piece_kind(self) -> u8 {
        match self {
            Ending::Stopped => 1,
            Ending::Finished => 2,
            Ending::Longest => 3,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Closing {
    pub ending: Ending,
    pub work: [u8; 32],
}

pub struct AnswerStream {
    key: Key,
    waiting: VecDeque<u8>,
    closing: Option<Closing>,
    sent: u64,
    length: Option<u64>,
}

fn laid_out(kind: u8, content: &[u8]) -> [u8; PIECE_BYTES] {
    let mut piece = [0; PIECE_BYTES];
    piece[0] = kind;
    piece[1] = content.len() as u8;
    piece[HEADER_BYTES..HEADER_BYTES + content.len()].copy_from_slice(content);
    piece
}

fn stream_length_for(pieces: u64) -> u64 {
    let fits = ANSWER_LENGTHS.into_iter().find(|&length| pieces <= length);
    fits.unwrap_or_else(|| pieces.div_ceil(LONGEST) * LONGEST)
}

impl AnswerStream {
    pub fn new(answer_key: &Key, nonce: &[u8; 32]) -> AnswerStream {
        AnswerStream {
            key: derive_key(answer_key, nonce, "neuron-private-answer-v1 stream"),
            waiting: VecDeque::new(),
            closing: None,
            sent: 0,
            length: None,
        }
    }

    pub fn write(&mut self, words: &[u8]) {
        self.waiting.extend(words);
    }

    pub fn finish(&mut self, closing: Closing) {
        self.closing = Some(closing);
    }

    fn next_piece(&mut self) -> [u8; PIECE_BYTES] {
        let ends_here = self.waiting.is_empty() && self.length.is_none();
        if let Some(closing) = self.closing.filter(|_| ends_here) {
            self.length = Some(stream_length_for(self.sent + 1));
            return laid_out(closing.ending.piece_kind(), &closing.work);
        }
        let count = self.waiting.len().min(WORDS_PER_PIECE);
        let words: Vec<u8> = self.waiting.drain(..count).collect();
        laid_out(WORDS_KIND, &words)
    }
}

impl Iterator for AnswerStream {
    type Item = Vec<u8>;

    fn next(&mut self) -> Option<Vec<u8>> {
        if self.length == Some(self.sent) {
            return None;
        }
        let count = self.sent;
        let piece = self.next_piece();
        self.sent += 1;
        Some(seal(&self.key, count, &piece))
    }
}
