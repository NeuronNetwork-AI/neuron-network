use {
    super::Queue,
    solana_clock::Slot,
    std::{
        fmt,
        time::{Duration, Instant},
    },
};

const BETWEEN_NUMBERS: Duration = Duration::from_secs(60);

pub fn are_numbers_due(last: Option<Instant>, now: Instant) -> bool {
    last.is_none_or(|last| now.duration_since(last) >= BETWEEN_NUMBERS)
}

#[derive(Debug, PartialEq, Eq)]
pub struct Numbers {
    pub length: usize,
    pub longest_wait_slots: u64,
    pub failed: usize,
}

impl Queue {
    pub fn numbers(&self, slot: Slot) -> Option<Numbers> {
        let (&(oldest, _), _) = self.waiting.first_key_value()?;
        Some(Numbers {
            length: self.waiting.len(),
            longest_wait_slots: slot.saturating_sub(oldest),
            failed: self.waiting.values().filter(|e| e.has_failed()).count(),
        })
    }
}

impl fmt::Display for Numbers {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{} requests in the queue, the oldest for {} slots, {} failed",
            self.length, self.longest_wait_slots, self.failed
        )
    }
}
