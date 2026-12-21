use {
    super::picking::{Fraction, Share},
    sha2::{Digest, Sha256},
};

#[cfg(test)]
mod tests;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LookNumbers {
    pub read: u64,
    pub wrong: u64,
    pub out: Vec<usize>,
}

pub fn can_check(working: usize, writer_out: bool) -> bool {
    working >= if writer_out { 1 } else { 2 }
}

pub fn note(has_second_card: bool, numbers: &LookNumbers) -> Option<&'static str> {
    match (has_second_card, numbers.out.is_empty()) {
        (true, _) => None,
        (false, true) => Some("one card works, so the answers it writes are not read again"),
        (false, false) => Some(
            "cards were taken out and one works, so the answers it writes are no longer read again",
        ),
    }
}

pub fn note_level_one(has_second_card: bool, wait: std::time::Duration) -> Option<String> {
    (!has_second_card).then(|| {
        format!(
            "one card works, so a level 1 answer can't get a second card of this node: it waits up to {:.1?} for another operator's machine to read it again, then is read again on this one card as a last resort, which is not a second check",
            wait
        )
    })
}

pub struct SecondLook {
    secret: [u8; 32],
    drawn: u64,
    idle: Fraction,
    busy: Fraction,
    numbers: LookNumbers,
}

impl SecondLook {
    pub fn new(secret: [u8; 32], idle: Share, busy: Share) -> SecondLook {
        SecondLook {
            secret,
            drawn: 0,
            idle: idle.fraction(0),
            busy: busy.fraction(0),
            numbers: LookNumbers {
                read: 0,
                wrong: 0,
                out: Vec::new(),
            },
        }
    }

    pub fn picks(&mut self, is_idle: bool) -> bool {
        let share = if is_idle { self.idle } else { self.busy };
        let mut hasher = Sha256::new();
        hasher.update(self.secret);
        hasher.update(self.drawn.to_be_bytes());
        self.drawn += 1;
        let hash = hasher.finalize();
        let value = u64::from_be_bytes(hash[..8].try_into().expect("eight bytes"));
        u128::from(value) * u128::from(share.d) < u128::from(share.n) << 64
    }

    pub fn picks_for(&mut self, level: Option<u8>, is_idle: bool, writer_out: bool) -> bool {
        level == Some(1) || self.picks_after(is_idle, writer_out)
    }

    pub fn picks_after(&mut self, is_idle: bool, writer_out: bool) -> bool {
        let picked = self.picks(is_idle);
        writer_out || picked
    }

    pub fn read(&mut self, count: u64) {
        self.numbers.read += count;
    }

    pub fn wrong_card(&mut self, card: usize) {
        self.numbers.wrong += 1;
        if let Err(at) = self.numbers.out.binary_search(&card) {
            self.numbers.out.insert(at, card);
        }
    }

    pub fn is_out(&self, card: usize) -> bool {
        self.numbers.out.binary_search(&card).is_ok()
    }

    pub fn numbers(&self) -> LookNumbers {
        self.numbers.clone()
    }
}
