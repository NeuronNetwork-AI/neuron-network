use crate::{
    answer_stream::Closing, answering::Answering, messages::Order, question::Question,
    refusal::Refusal, writing::GoesOn,
};
use std::{
    io::{self, BufRead, Read},
    sync::mpsc::{Receiver, Sender},
};

const LONGEST_ORDER: u64 = 2 << 20;

pub enum Event {
    Order(Order),
    HostLeft(io::Result<()>),
    Words {
        number: u64,
        words: Vec<u8>,
    },
    Ended {
        number: u64,
        result: Result<Closing, Refusal>,
    },
}

pub struct Job {
    pub number: u64,
    pub question: Question,
    pub goes_on: GoesOn,
}

fn next_order(input: &mut impl BufRead) -> io::Result<Option<Order>> {
    let mut line = vec![];
    input.take(LONGEST_ORDER).read_until(b'\n', &mut line)?;
    if line.is_empty() {
        return Ok(None);
    }
    Ok(Some(serde_json::from_slice(&line)?))
}

pub fn read_orders(mut input: impl BufRead, events: &Sender<Event>) {
    let left = loop {
        match next_order(&mut input) {
            Ok(Some(order)) => {
                if events.send(Event::Order(order)).is_err() {
                    break Ok(());
                }
            }
            Ok(None) => break Ok(()),
            Err(error) => break Err(error),
        }
    };
    let _ = events.send(Event::HostLeft(left));
}

pub fn answer_jobs(answering: &Answering, jobs: Receiver<Job>, events: &Sender<Event>) {
    for Job {
        number,
        question,
        goes_on,
    } in jobs
    {
        let on_words = |words| {
            let _ = events.send(Event::Words { number, words });
        };
        let result = answering.answer(&question, on_words, || goes_on.into_next_pass());
        let _ = events.send(Event::Ended { number, result });
    }
}
