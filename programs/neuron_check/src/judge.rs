//! The judge: seven facts about a transaction that a drainer can't change, and whether the
//! owner should be asked before it goes through.
//!
//! What the wallet loses (its SOL, the tokens of which some left, the largest share of one, the
//! tokens emptied), counted over the last ten minutes; whether it loses more than in any of its
//! last 50 transactions; how many transactions the record holds; and whether an address new to
//! the wallet gains anything. A drainer can choose everything else about a transaction, so the
//! judge reads only these (packages/model/judge/transfers/README.md has the evidence).
//!
//! Two sets of answers:
//!
//! - `STRICT`: ask when half or more of the SOL or of a token leaves and an address new to the
//!   wallet gains. A drainer who knows it can't get half of anything past it in one go.
//! - `FEWER_ASKS`: the transfer judge's answers for all 13,824 inputs, computed on the integer
//!   path the chain runs (packages/model/judge/transfers/table.py writes `judge_table.bin`). It asks about
//!   fewer ordinary transactions and lets more drains through to a drainer who studies it.

use anchor_lang::prelude::*;

use crate::{
    constants::{KNOWN_AFTER_SECONDS, RECORD_ADDRESSES, RECORD_TRANSACTIONS},
    state::{Seen, WalletRecord},
};

pub const STRICT: u8 = 0;
pub const FEWER_ASKS: u8 = 1;

/// Bit i set: the judge asks about input i (see `Facts::index`).
pub const ANSWERS: &[u8; 1728] = include_bytes!("judge_table.bin");

/// The band of `part` as a share of `whole`: 0 none, 1 under 1%, 2 1-10%, 3 10-50%, 4 50-90%,
/// 5 90% or more. The same steps as the training data's (facts.cjs `share`).
pub fn share(part: u128, whole: u128) -> u8 {
    if whole == 0 || part == 0 {
        0
    } else if part * 100 >= whole * 90 {
        5
    } else if part * 2 >= whole {
        4
    } else if part * 10 >= whole {
        3
    } else if part * 100 >= whole {
        2
    } else {
        1
    }
}

/// `part` in thousandths of `whole`, rounded down (all of it when `whole` is 0).
pub fn per_mille(part: u64, whole: u64) -> u64 {
    if whole == 0 {
        if part > 0 {
            1000
        } else {
            0
        }
    } else {
        ((part as u128 * 1000) / whole as u128).min(u64::MAX as u128) as u64
    }
}

/// How many transactions the record holds, as the judge reads it: 0, 1-4, 5-19, 20 or more.
pub fn history_band(transactions: u64) -> u8 {
    match transactions.min(RECORD_TRANSACTIONS) {
        0 => 0,
        1..=4 => 1,
        5..=19 => 2,
        _ => 3,
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, AnchorSerialize, AnchorDeserialize)]
pub struct Facts {
    /// `share` of the SOL that left.
    pub sol: u8,
    /// Tokens of which some left: 0, 1, 2, 3 or more.
    pub tokens: u8,
    /// `share` of the token of which the most left.
    pub token_max: u8,
    /// Tokens emptied: 0, 1, 2 or more.
    pub emptied: u8,
    /// More than in any recorded transaction: 0 no, 1 SOL, 2 a token, 3 both.
    pub more: u8,
    /// `history_band` of the record.
    pub history: u8,
    /// 1 if an address new to the wallet gains anything.
    pub new: u8,
}

impl Facts {
    /// The input's number in `ANSWERS`, in the order table.py writes it.
    pub fn index(&self) -> usize {
        ((((((self.sol as usize * 4 + self.tokens as usize) * 6 + self.token_max as usize) * 3
            + self.emptied as usize)
            * 4
            + self.more as usize)
            * 4
            + self.history as usize)
            * 2)
            + self.new as usize
    }

    pub fn asks(&self, mode: u8) -> bool {
        if mode == FEWER_ASKS {
            let i = self.index();
            ANSWERS[i / 8] >> (i % 8) & 1 == 1
        } else {
            self.new == 1 && (self.sol >= 4 || self.token_max >= 4)
        }
    }
}

/// One recorded transaction's shares, packed into a byte of `WalletRecord::moved`.
pub fn pack_moved(sol: u8, token_max: u8, emptied: bool) -> u8 {
    0x80 | (sol & 7) | (token_max & 7) << 3 | (emptied as u8) << 6
}

/// The most the wallet moved in its recorded transactions: SOL band, token band, a token emptied.
pub fn most_moved(record: &WalletRecord) -> (u8, u8, bool) {
    let mut out = (0, 0, false);
    for &m in record.moved.iter().filter(|m| **m & 0x80 != 0) {
        out.0 = out.0.max(m & 7);
        out.1 = out.1.max(m >> 3 & 7);
        out.2 |= m & 0x40 != 0;
    }
    out
}

/// Whether `address` is known to the wallet: it gained in one of the last 50 recorded
/// transactions, and first did at least ten minutes before `now`.
pub fn known(record: &WalletRecord, address: &Pubkey, now: i64) -> bool {
    record.seen.iter().any(|s| {
        s.address == *address
            && s.last + RECORD_TRANSACTIONS >= record.count
            && s.first <= now - KNOWN_AFTER_SECONDS
    })
}

/// Adds the addresses that gained in the transaction being recorded (number `record.count`).
pub fn remember(record: &mut WalletRecord, gainers: &[Pubkey], now: i64) {
    let n = record.count;
    let recent = |s: &Seen| s.last + RECORD_TRANSACTIONS >= n;
    for address in gainers {
        if let Some(s) = record.seen.iter_mut().find(|s| s.address == *address) {
            // Back after more than 50 transactions: it counts from now again.
            if !recent(s) {
                s.first = now;
            }
            s.last = n;
            continue;
        }
        let entry = Seen {
            address: *address,
            first: now,
            last: n,
        };
        if record.seen.len() < RECORD_ADDRESSES as usize {
            record.seen.push(entry);
        } else {
            // The least recently seen makes room.
            let at = (0..record.seen.len())
                .min_by_key(|i| record.seen[*i].last)
                .unwrap_or(0);
            record.seen[at] = entry;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record() -> WalletRecord {
        WalletRecord {
            wallet: Pubkey::default(),
            mode: STRICT,
            open: false,
            confirmed: false,
            shown: [0; 32],
            before: vec![],
            count: 0,
            moved: [0; 50],
            seen: vec![],
            window_start: 0,
            window_last: 0,
            window_sol_base: 0,
            window_sol_out: 0,
            window_tokens: vec![],
            confirmations: 0,
            bump: 0,
        }
    }

    fn k(n: u8) -> Pubkey {
        Pubkey::new_from_array([n; 32])
    }

    #[test]
    fn shares_band_as_the_training_data_does() {
        // facts.cjs: none, <1, 1-10, 10-50, 50-90, 90+.
        assert_eq!(share(0, 100), 0);
        assert_eq!(share(5, 0), 0);
        assert_eq!(share(9, 1000), 1);
        assert_eq!(share(10, 1000), 2);
        assert_eq!(share(99, 1000), 2);
        assert_eq!(share(100, 1000), 3);
        assert_eq!(share(499, 1000), 3);
        assert_eq!(share(500, 1000), 4);
        assert_eq!(share(899, 1000), 4);
        assert_eq!(share(900, 1000), 5);
        assert_eq!(share(5000, 1000), 5);
        // A token's share goes through thousandths first, as in collect.cjs partsOf.
        assert_eq!(share(per_mille(1, 3000) as u128, 1000), 0);
        assert_eq!(share(per_mille(2999, 3000) as u128, 1000), 5);
        assert_eq!(per_mille(7, 0), 1000);
        assert_eq!(
            (
                history_band(0),
                history_band(4),
                history_band(5),
                history_band(19),
                history_band(20),
                history_band(500)
            ),
            (0, 1, 2, 2, 3, 3)
        );
    }

    #[test]
    fn the_index_is_the_order_table_py_writes() {
        let f = |sol, tokens, token_max, emptied, more, history, new| Facts {
            sol,
            tokens,
            token_max,
            emptied,
            more,
            history,
            new,
        };
        assert_eq!(f(0, 0, 0, 0, 0, 0, 0).index(), 0);
        assert_eq!(f(0, 0, 0, 0, 0, 0, 1).index(), 1);
        assert_eq!(f(0, 0, 0, 0, 0, 1, 0).index(), 2);
        assert_eq!(f(0, 0, 0, 0, 1, 0, 0).index(), 8);
        assert_eq!(f(0, 0, 0, 1, 0, 0, 0).index(), 32);
        assert_eq!(f(0, 0, 1, 0, 0, 0, 0).index(), 96);
        assert_eq!(f(0, 1, 0, 0, 0, 0, 0).index(), 576);
        assert_eq!(f(1, 0, 0, 0, 0, 0, 0).index(), 2304);
        assert_eq!(f(5, 3, 5, 2, 3, 3, 1).index(), 13823);
    }

    #[test]
    fn strict_asks_when_half_of_something_goes_somewhere_new() {
        let f = |sol, token_max, new| Facts {
            sol,
            tokens: (token_max > 0) as u8,
            token_max,
            emptied: 0,
            more: 0,
            history: 3,
            new,
        };
        assert!(f(4, 0, 1).asks(STRICT));
        assert!(f(5, 0, 1).asks(STRICT));
        assert!(f(0, 4, 1).asks(STRICT));
        assert!(!f(3, 3, 1).asks(STRICT));
        assert!(!f(5, 5, 0).asks(STRICT));
    }

    #[test]
    fn the_judges_answers_are_the_table_table_py_wrote() {
        // 5,056 of 13,824 inputs ask (table.py printed it with the table's hash).
        let asks: u32 = ANSWERS.iter().map(|b| b.count_ones()).sum();
        assert_eq!(asks, 5056);
        // Cells looked up when the table was made.
        let f = |sol, tokens, token_max, emptied, more, history, new| Facts {
            sol,
            tokens,
            token_max,
            emptied,
            more,
            history,
            new,
        };
        assert!(f(5, 0, 0, 0, 1, 1, 1).asks(FEWER_ASKS)); // 90%+ of the SOL somewhere new
        assert!(!f(5, 0, 0, 0, 1, 1, 0).asks(FEWER_ASKS)); // the same to a known address
        assert!(!f(1, 0, 0, 0, 0, 1, 1).asks(FEWER_ASKS)); // a little SOL somewhere new
    }

    #[test]
    fn an_address_is_known_ten_minutes_after_it_first_gains() {
        let mut r = record();
        remember(&mut r, &[k(1)], 1_000);
        r.count = 1;
        assert!(!known(&r, &k(1), 1_000 + KNOWN_AFTER_SECONDS - 1));
        assert!(known(&r, &k(1), 1_000 + KNOWN_AFTER_SECONDS));
        assert!(!known(&r, &k(2), 1_000_000));
        // Seen again later: still known from the first time.
        remember(&mut r, &[k(1)], 5_000);
        r.count = 2;
        assert!(known(&r, &k(1), 5_000));
    }

    #[test]
    fn an_address_not_seen_in_50_transactions_starts_again() {
        let mut r = record();
        // Recorded as transaction 0: in the last 50 until 50 more are recorded.
        remember(&mut r, &[k(1)], 1_000);
        r.count = 50;
        assert!(known(&r, &k(1), 100_000));
        r.count = 51;
        assert!(!known(&r, &k(1), 100_000));
        remember(&mut r, &[k(1)], 100_000);
        r.count = 52;
        assert!(!known(&r, &k(1), 100_000 + KNOWN_AFTER_SECONDS - 1));
        assert!(known(&r, &k(1), 100_000 + KNOWN_AFTER_SECONDS));
    }

    #[test]
    fn a_full_record_drops_the_least_recently_seen() {
        let mut r = record();
        for i in 0..RECORD_ADDRESSES as u64 {
            remember(&mut r, &[Pubkey::new_from_array([(i + 1) as u8; 32])], 0);
            r.count += 1;
        }
        // The first one seen again: now the second is the least recent.
        remember(&mut r, &[k(1)], 0);
        r.count += 1;
        remember(&mut r, &[k(200)], 0);
        r.count += 1;
        assert_eq!(r.seen.len(), RECORD_ADDRESSES as usize);
        assert!(r.seen.iter().any(|s| s.address == k(1)));
        assert!(!r.seen.iter().any(|s| s.address == k(2)));
        assert!(r.seen.iter().any(|s| s.address == k(200)));
    }

    #[test]
    fn most_moved_reads_every_recorded_transaction() {
        let mut r = record();
        assert_eq!(most_moved(&r), (0, 0, false));
        r.moved[3] = pack_moved(2, 5, false);
        r.moved[40] = pack_moved(4, 1, true);
        assert_eq!(most_moved(&r), (4, 5, true));
    }
}
