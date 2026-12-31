use crate::{
    answer_stream::Closing,
    crypt::random_bytes,
    events::Job,
    machine::Machine,
    messages::{Order, Tell},
    outbox::Outbox,
    refusal::Refusal,
    signer::SignRequest,
    unsigned::Unsigned,
    writing::{Pace, Writing},
};
use std::{
    io::{self, Write},
    sync::mpsc::Sender,
    time::{Instant, SystemTime, UNIX_EPOCH},
};

pub struct Desk<'a, W> {
    machine: &'a Machine,
    pace: Pace,
    outbox: Outbox<W>,
    jobs: Sender<Job>,
    started: u64,
    writing: Option<Writing>,
    unsigned: Unsigned,
}

fn seconds_now() -> u64 {
    let since_1970 = SystemTime::now().duration_since(UNIX_EPOCH);
    since_1970.map_or(0, |time| time.as_secs())
}

impl<'a, W: Write> Desk<'a, W> {
    pub fn new(machine: &'a Machine, pace: Pace, output: W, jobs: Sender<Job>) -> Desk<'a, W> {
        Desk {
            machine,
            pace,
            outbox: Outbox(output),
            jobs,
            started: 0,
            writing: None,
            unsigned: Unsigned::default(),
        }
    }

    pub fn next_piece_at(&self) -> Option<Instant> {
        self.writing.as_ref().map(|writing| writing.next_piece_at)
    }

    pub fn say_ready(&mut self) -> io::Result<()> {
        self.outbox.tell(&Tell::Ready {
            machine: &self.machine.signer.machine(),
            lock_key: &self.machine.lock_keys.public_bytes(),
            models: [&self.machine.model],
        })
    }

    pub fn follow(&mut self, order: Order) -> io::Result<()> {
        match order {
            Order::Answer { question, locked } => self.start(question, locked),
            Order::Sign {
                question,
                attempt,
                machines,
                at,
            } => {
                let request = SignRequest { machines, at };
                let signer = &self.machine.signer;
                let signed = self
                    .unsigned
                    .sign(signer, &question, &request, seconds_now());
                self.outbox
                    .tell(&Tell::signing(&question, attempt, &signed))
            }
            Order::Join { site, at } => {
                let signature = &self.machine.signer.join(&site, at);
                self.outbox.tell(&Tell::Joined { at, signature })
            }
            Order::Stop { question } => {
                self.writing = self.writing.take().filter(|writing| writing.id != question);
                Ok(())
            }
        }
    }

    fn start(&mut self, id: String, locked: String) -> io::Result<()> {
        let is_free = self.writing.is_none();
        let Some((question, opened)) = self.machine.open(&locked).ok().filter(|_| is_free) else {
            return self.outbox.tell(&Tell::Refused { question: &id });
        };
        let nonce = random_bytes();
        self.outbox.tell(&Tell::Started {
            question: &id,
            nonce: &nonce,
        })?;
        self.started += 1;
        let writing = Writing::new(id, self.started, (question.clone(), opened), &nonce);
        let goes_on = writing.goes_on.clone();
        self.writing = Some(writing);
        let job = Job {
            number: self.started,
            question,
            goes_on,
        };
        self.jobs.send(job).map_err(io::Error::other)
    }

    fn writing_of(&mut self, number: u64) -> Option<&mut Writing> {
        self.writing
            .as_mut()
            .filter(|writing| writing.number == number)
    }

    pub fn add_words(&mut self, number: u64, words: &[u8]) {
        if let Some(writing) = self.writing_of(number) {
            writing.add(words);
        }
    }

    pub fn end(&mut self, number: u64, result: Result<Closing, Refusal>) -> io::Result<()> {
        match (self.writing_of(number), result) {
            (Some(writing), Ok(closing)) => writing.finish(closing),
            (Some(writing), Err(_)) => {
                let id = std::mem::take(&mut writing.id);
                self.writing = None;
                self.outbox.tell(&Tell::Refused { question: &id })?;
            }
            (None, _) => {}
        }
        Ok(())
    }

    pub fn send_piece(&mut self) -> io::Result<()> {
        let is_heard = |writing: &Writing| !writing.is_silent(&self.pace);
        let Some(mut writing) = self.writing.take().filter(is_heard) else {
            return Ok(());
        };
        if let Some(piece) = writing.next_piece(&self.pace) {
            self.outbox.tell(&Tell::Piece {
                question: &writing.id,
                piece: &piece,
            })?;
            self.writing = Some(writing);
            return Ok(());
        }
        self.outbox.tell(&Tell::Written {
            question: &writing.id,
        })?;
        if let Some(finished) = writing.into_finished() {
            self.unsigned.keep(finished);
        }
        Ok(())
    }
}
