use {
    super::pending::QUIET_SECONDS,
    sha2::{Digest, Sha256},
    solana_pubkey::Pubkey,
    std::str::FromStr,
};

#[cfg(test)]
mod tests;

pub const KEEPING_UP_SLOTS: u64 = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(try_from = "String")]
pub enum Share {
    Auto,
    All,
    Of(u32, u32),
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fraction {
    pub n: u32,
    pub d: u32,
}

impl FromStr for Share {
    type Err = String;

    fn from_str(text: &str) -> Result<Share, String> {
        match text {
            "auto" => return Ok(Share::Auto),
            "all" => return Ok(Share::All),
            "none" => return Ok(Share::None),
            _ => {}
        }
        let wrong = || format!("{text:?} is not auto, all, none or a share such as 1/20");
        let (n, d) = text.split_once('/').ok_or_else(wrong)?;
        let number = |s: &str| {
            s.chars()
                .all(|c| c.is_ascii_digit())
                .then(|| s.parse::<u32>().ok())
                .flatten()
        };
        match (number(n), number(d)) {
            (Some(n), Some(d)) if n >= 1 && n <= d => Ok(Share::Of(n, d)),
            _ => Err(wrong()),
        }
    }
}

impl TryFrom<String> for Share {
    type Error = String;

    fn try_from(text: String) -> Result<Share, String> {
        text.parse()
    }
}

impl Share {
    pub fn fraction(&self, lag: u64) -> Fraction {
        match *self {
            Share::All => Fraction { n: 1, d: 1 },
            Share::None => Fraction { n: 0, d: 1 },
            Share::Of(n, d) => Fraction { n, d },
            Share::Auto if lag <= KEEPING_UP_SLOTS => Fraction { n: 1, d: 1 },
            Share::Auto => Fraction {
                n: KEEPING_UP_SLOTS as u32,
                d: u32::try_from(lag).unwrap_or(u32::MAX),
            },
        }
    }
}

#[derive(Clone)]
pub struct Picker {
    secret: [u8; 32],
}

impl Picker {
    pub fn new(secret: [u8; 32]) -> Picker {
        Picker { secret }
    }

    pub fn delay(&self, conversation: &Pubkey) -> i64 {
        let mut hasher = Sha256::new();
        hasher.update(self.secret);
        hasher.update(b"delay");
        hasher.update(conversation.as_ref());
        let hash = hasher.finalize();
        let value = u64::from_be_bytes(hash[..8].try_into().expect("eight bytes"));
        (value % QUIET_SECONDS as u64) as i64
    }

    pub fn picks(&self, conversation: &Pubkey, share: Fraction) -> bool {
        let mut hasher = Sha256::new();
        hasher.update(self.secret);
        hasher.update(conversation.as_ref());
        let hash = hasher.finalize();
        let value = u64::from_be_bytes(hash[..8].try_into().expect("eight bytes"));
        u128::from(value) * u128::from(share.d) < u128::from(share.n) << 64
    }
}

fn reported_step(seen: u64) -> u64 {
    (seen / 20).max(10)
}

pub fn coarse_run(seen: u64, run: u64) -> u64 {
    let step = reported_step(seen);
    run / step * step
}

pub fn conversation_credit(seen: u64) -> u64 {
    reported_step(seen) / 10
}
