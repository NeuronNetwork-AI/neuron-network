use crate::{
    answer_stream::{AnswerStream, Closing},
    lock::Opened,
    question::Question,
    receipt::Written,
    unsigned::Finished,
};
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};

#[cfg(test)]
mod tests;

#[derive(Clone, Copy)]
pub struct Pace {
    pub piece_every: Duration,
    pub longest_silence: Duration,
}

#[derive(Clone)]
pub struct GoesOn(Arc<AtomicBool>);

impl GoesOn {
    pub fn is_wanted(&self) -> bool {
        self.0.load(Ordering::Relaxed)
    }
}

pub struct Writing {
    pub id: String,
    pub number: u64,
    pub next_piece_at: Instant,
    pub goes_on: GoesOn,
    asked: Question,
    opened: Opened,
    stream: AnswerStream,
    words: Vec<u8>,
    written: Option<Written>,
    heard_at: Instant,
}

impl Writing {
    pub fn new(
        id: String,
        number: u64,
        (asked, opened): (Question, Opened),
        nonce: &[u8; 32],
    ) -> Writing {
        let now = Instant::now();
        Writing {
            id,
            number,
            next_piece_at: now,
            goes_on: GoesOn(Arc::new(AtomicBool::new(true))),
            stream: AnswerStream::new(&opened.answer_key, nonce),
            asked,
            opened,
            words: vec![],
            written: None,
            heard_at: now,
        }
    }

    pub fn add(&mut self, words: &[u8]) {
        self.stream.write(words);
        self.words.extend_from_slice(words);
        self.heard_at = Instant::now();
    }

    pub fn finish(&mut self, closing: Closing) {
        self.stream.finish(closing);
        self.written = Some(Written::of(
            &self.asked,
            &self.opened.sent,
            &self.words,
            &closing,
        ));
    }

    pub fn is_silent(&self, pace: &Pace) -> bool {
        self.written.is_none() && self.heard_at.elapsed() > pace.longest_silence
    }

    pub fn next_piece(&mut self, pace: &Pace) -> Option<Vec<u8>> {
        self.next_piece_at = Instant::now().max(self.next_piece_at + pace.piece_every);
        self.stream.next()
    }

    pub fn into_finished(mut self) -> Option<Finished> {
        let written = self.written.take()?;
        let group = std::mem::take(&mut self.opened.group);
        Some(Finished {
            question: std::mem::take(&mut self.id),
            written,
            group,
        })
    }
}

impl Drop for Writing {
    fn drop(&mut self) {
        self.goes_on.0.store(false, Ordering::Relaxed);
    }
}
