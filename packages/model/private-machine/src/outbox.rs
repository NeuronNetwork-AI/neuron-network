use crate::messages::Tell;
use std::io::{self, Write};

pub struct Outbox<W>(pub W);

impl<W: Write> Outbox<W> {
    pub fn tell(&mut self, news: &Tell) -> io::Result<()> {
        serde_json::to_writer(&mut self.0, news)?;
        self.0.write_all(b"\n")?;
        self.0.flush()
    }
}
