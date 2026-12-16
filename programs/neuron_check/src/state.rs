use anchor_lang::prelude::*;

use crate::{
    constants::{
        MAX_CONTACTS, MAX_SHOWN, MAX_TOKENS, MAX_WATCHED, RECORD_ADDRESSES, WINDOW_TOKENS,
    },
    marks::MARK_LEN,
};

/// How much of one token may leave the wallet in a period.
#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, Debug, PartialEq, Eq)]
pub struct TokenLimit {
    pub mint: Pubkey,
    /// In the token's smallest unit.
    pub limit: u64,
    pub spent: u64,
}

/// One of the wallet's token accounts as it was when the check began.
#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Watched {
    pub account: Pubkey,
    pub mint: Pubkey,
    /// Its tokens. For wrapped SOL, the lamports past its rent reserve.
    pub amount: u64,
    /// Who else could move tokens out (the default key: nobody), and how many.
    pub delegate: Pubkey,
    pub delegated: u64,
    /// Who else could close the account (the default key: nobody).
    pub close_authority: Pubkey,
}

/// A wallet's rules, and what one transaction looked like when its check began.
#[account]
#[derive(InitSpace)]
pub struct WalletRules {
    pub wallet: Pubkey,
    /// Who may change the rules: the wallet itself, or a second key kept apart from it.
    pub authority: Pubkey,
    pub period_seconds: i64,
    pub period_start: i64,
    /// Lamports that may leave the wallet in a period, and how many have.
    pub sol_limit: u64,
    pub sol_spent: u64,
    /// A token with no limit here can't leave the wallet in a checked transaction.
    #[max_len(MAX_TOKENS)]
    pub tokens: Vec<TokenLimit>,
    /// The marks of the wallet's saved contacts (see `marks`).
    #[max_len(MAX_CONTACTS)]
    pub contacts: Vec<[u8; MARK_LEN]>,
    /// True from `begin` to `end`, which are always in one transaction.
    pub open: bool,
    /// The SOL the wallet and its watched token accounts held when the check began.
    pub lamports_before: u64,
    #[max_len(MAX_WATCHED)]
    pub watched: Vec<Watched>,
    /// Transactions that have passed the check.
    pub passed: u64,
    pub bump: u8,
}

/// An address that gained something in one of the wallet's transactions.
#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Seen {
    pub address: Pubkey,
    /// When it first gained, counting from its first time back in the last 50 transactions.
    pub first: i64,
    /// The number of the last recorded transaction it gained in.
    pub last: u64,
}

/// One account the transaction showed the check, as it was when the check began.
#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Before {
    pub lamports: u64,
    /// Its tokens, or `NOT_TOKENS` if it wasn't a token account.
    pub amount: u64,
}

impl Before {
    pub const NOT_TOKENS: u64 = u64::MAX;
}

/// One token that left the wallet in the last ten minutes.
#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, Debug, PartialEq, Eq)]
pub struct WindowToken {
    pub mint: Pubkey,
    /// What the wallet held of it before the first transaction it left in.
    pub base: u64,
    pub out: u64,
}

/// What the check remembers of a wallet's own transactions, for the judge (see `judge`):
/// who gained in them, how much each moved, and what left in the last ten minutes. Only
/// transactions that passed the check are recorded.
#[account]
#[derive(InitSpace)]
pub struct WalletRecord {
    pub wallet: Pubkey,
    /// Which answers apply: `judge::STRICT` or `judge::FEWER_ASKS`.
    pub mode: u8,
    /// True from `begin` to `end`.
    pub open: bool,
    /// The owner confirmed this transaction (`begin_confirmed`).
    pub confirmed: bool,
    /// The accounts shown to `begin`, hashed, so `end` reads the same ones.
    pub shown: [u8; 32],
    #[max_len(MAX_SHOWN)]
    pub before: Vec<Before>,
    /// Transactions recorded.
    pub count: u64,
    /// For each of the last 50: the SOL share's band (bits 0-2), the largest token share's
    /// band (bits 3-5), a token emptied (bit 6), and bit 7 set once used.
    pub moved: [u8; 50],
    #[max_len(RECORD_ADDRESSES)]
    pub seen: Vec<Seen>,
    /// The last ten minutes: when they began, when something last left, the SOL then, what
    /// has left since.
    pub window_start: i64,
    pub window_last: i64,
    pub window_sol_base: u64,
    pub window_sol_out: u64,
    #[max_len(WINDOW_TOKENS)]
    pub window_tokens: Vec<WindowToken>,
    /// Transactions the owner confirmed after the judge asked.
    pub confirmations: u64,
    pub bump: u8,
}

impl WalletRecord {
    /// The wallet's record, if it keeps one: the account at the record's address, read only
    /// if this program owns it (only `init_record` makes one there).
    pub fn load(info: &AccountInfo) -> Result<Option<WalletRecord>> {
        if info.owner != &crate::ID {
            return Ok(None);
        }
        let data = info.try_borrow_data()?;
        Ok(Some(WalletRecord::try_deserialize(&mut &data[..])?))
    }

    pub fn save(&self, info: &AccountInfo) -> Result<()> {
        let mut data = info.try_borrow_mut_data()?;
        self.try_serialize(&mut &mut data[..])
    }
}

impl WalletRules {
    /// Starts a new period if the current one is over. A new period starts with nothing spent.
    pub fn roll_period(&mut self, now: i64) {
        if self.period_seconds <= 0 {
            return;
        }
        let elapsed = now.saturating_sub(self.period_start);
        if elapsed >= self.period_seconds {
            self.period_start = self.period_start.saturating_add(
                (elapsed / self.period_seconds).saturating_mul(self.period_seconds),
            );
            self.sol_spent = 0;
            for t in self.tokens.iter_mut() {
                t.spent = 0;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rules() -> WalletRules {
        WalletRules {
            wallet: Pubkey::default(),
            authority: Pubkey::default(),
            period_seconds: 100,
            period_start: 1_000,
            sol_limit: 10,
            sol_spent: 7,
            tokens: vec![TokenLimit {
                mint: Pubkey::default(),
                limit: 50,
                spent: 20,
            }],
            contacts: vec![],
            open: false,
            lamports_before: 0,
            watched: vec![],
            passed: 0,
            bump: 0,
        }
    }

    #[test]
    fn a_period_keeps_what_was_spent_until_it_ends() {
        let mut r = rules();
        r.roll_period(1_099);
        assert_eq!(
            (r.period_start, r.sol_spent, r.tokens[0].spent),
            (1_000, 7, 20)
        );
        r.roll_period(1_100);
        assert_eq!(
            (r.period_start, r.sol_spent, r.tokens[0].spent),
            (1_100, 0, 0)
        );
    }

    #[test]
    fn a_long_gap_lands_on_the_period_now_is_in() {
        let mut r = rules();
        r.roll_period(1_350);
        assert_eq!(r.period_start, 1_300);
        // A clock that reads earlier than the start changes nothing.
        r.sol_spent = 3;
        r.roll_period(900);
        assert_eq!((r.period_start, r.sol_spent), (1_300, 3));
    }
}
