use crate::{
    answering::Answering,
    desk::Desk,
    events::{answer_jobs, read_orders, Event},
    machine::Machine,
    writing::Pace,
};
use std::{
    io::{self, BufRead, Write},
    sync::mpsc::{channel, Receiver, RecvTimeoutError},
    thread,
    time::Instant,
};

fn next_event(events: &Receiver<Event>, until: Option<Instant>) -> Result<Event, RecvTimeoutError> {
    match until {
        None => events.recv().map_err(|_| RecvTimeoutError::Disconnected),
        Some(at) => events.recv_timeout(at.saturating_duration_since(Instant::now())),
    }
}

fn work<W: Write>(desk: &mut Desk<W>, events: &Receiver<Event>) -> io::Result<()> {
    desk.say_ready()?;
    loop {
        match next_event(events, desk.next_piece_at()) {
            Ok(Event::Order(order)) => desk.follow(order)?,
            Ok(Event::Words { number, words }) => desk.add_words(number, &words),
            Ok(Event::Ended { number, result }) => desk.end(number, result)?,
            Ok(Event::HostLeft(left)) => return left,
            Err(RecvTimeoutError::Timeout) => desk.send_piece()?,
            Err(RecvTimeoutError::Disconnected) => return Ok(()),
        }
    }
}

pub fn serve(
    machine: &Machine,
    answering: &Answering,
    pace: Pace,
    (input, output): (impl BufRead + Send, impl Write),
) -> io::Result<()> {
    let (events_in, events) = channel();
    let (jobs_in, jobs) = channel();
    thread::scope(|threads| {
        let from_engine = events_in.clone();
        threads.spawn(move || answer_jobs(answering, jobs, &from_engine));
        threads.spawn(move || read_orders(input, &events_in));
        work(&mut Desk::new(machine, pace, output, jobs_in), &events)
    })
}
