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
        Arc, Mutex, PoisonError,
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

struct Progress {
    is_wanted: AtomicBool,
    last_pass: Mutex<Instant>,
}

#[derive(Clone)]
pub struct GoesOn(Arc<Progress>);

impl GoesOn {
    fn new(now: Instant) -> GoesOn {
        GoesOn(Arc::new(Progress {
            is_wanted: AtomicBool::new(true),
            last_pass: Mutex::new(now),
        }))
    }

    pub fn into_next_pass(&self) -> bool {
        let last_pass = &self.0.last_pass;
        *last_pass.lock().unwrap_or_else(PoisonError::into_inner) = Instant::now();
        self.0.is_wanted.load(Ordering::Relaxed)
    }

    fn since_last_pass(&self) -> Duration {
        let last_pass = &self.0.last_pass;
        last_pass
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .elapsed()
    }

    fn stop(&self) {
        self.0.is_wanted.store(false, Ordering::Relaxed);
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
            goes_on: GoesOn::new(now),
            stream: AnswerStream::new(&opened.answer_key, nonce),
            asked,
            opened,
            words: vec![],
            written: None,
        }
    }

    pub fn add(&mut self, words: &[u8]) {
        self.stream.write(words);
        self.words.extend_from_slice(words);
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
        self.written.is_none() && self.goes_on.since_last_pass() > pace.longest_silence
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
        self.goes_on.stop();
    }
}
