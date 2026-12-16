//! The check's last step: compare what the wallet holds now with what `begin` wrote down,
//! and refuse the whole transaction if a rule is broken.
//!
//! - The wallet is still an ordinary wallet, and each of its token accounts is still its
//!   own, with nobody new allowed to spend from it or close it.
//! - No address the transaction could pay looks like a saved contact without being one.
//! - What left stays inside this period's limits: SOL against the SOL limit, each token
//!   against its own. A token with no limit can't leave at all. SOL means the wallet's own
//!   and what its token accounts hold (their deposits, and wrapped SOL), counting only the
//!   accounts that nobody but the wallet could close, when the check began and now.
//! - Tokens or wrapped SOL moved into one of the wallet's accounts that a delegate could
//!   take from count as leaving too, up to what the delegate may take.
//!
//! An error here undoes every instruction before it, so nothing leaves.
//!
//! For a wallet with a record, the judge then reads the transaction (`judge`): what left over
//! the last ten minutes, whether that is more than the wallet has moved before, how much the
//! record holds, and whether an address new to the wallet gains. If the judge asks and the
//! owner hasn't confirmed (`begin_confirmed`), the transaction is refused. A transaction that
//! passes is added to the record.

use anchor_lang::{prelude::*, solana_program::system_program, Discriminator};

use crate::{
    constants::{
        INSTRUCTIONS_SYSVAR, NATIVE_MINT, NATIVE_MINT_2022, RECORD_TRANSACTIONS, RULES_SEED,
        SIGNED_LIFE_SECONDS, WINDOW_SECONDS, WINDOW_TOKENS,
    },
    error::CheckError,
    events::{Checked, Judged},
    instructions::begin::shown_hash,
    judge::{history_band, known, most_moved, pack_moved, per_mille, remember, share, Facts},
    marks::{compare, Likeness, Mark},
    state::{Before, WalletRecord, WalletRules, WindowToken},
    token,
    txn::Txn,
};

#[derive(Accounts)]
pub struct End<'info> {
    /// The wallet being checked. It signed `begin`.
    /// CHECK: `rules` names it.
    pub wallet: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [RULES_SEED, wallet.key().as_ref()],
        bump = rules.bump,
        has_one = wallet
    )]
    pub rules: Account<'info, WalletRules>,

    /// The transaction's own instructions.
    /// CHECK: the address is fixed.
    #[account(address = INSTRUCTIONS_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,

    /// Where the wallet's record is, as `begin` was given it.
    /// CHECK: `begin` worked out the address and made sure this step names the same account
    /// (its own seeds check, done once). It is read as a record only if this program owns it.
    #[account(mut)]
    pub record: UncheckedAccount<'info>,
    // Then the same accounts `begin` was shown.
}

/// The judge's part of `end`. `tokens`: each token of which some left in this transaction,
/// with how much and what the wallet held of it before.
#[allow(clippy::too_many_arguments)]
fn judge<'info>(
    record: &mut WalletRecord,
    contacts: &[Mark],
    wallet: Pubkey,
    shown: &[AccountInfo<'info>],
    now: i64,
    lamports_before: u64,
    sol_out: u64,
    tokens: &[(Pubkey, u64, u64)],
) -> Result<()> {
    require!(record.open, CheckError::NotBegun);
    require!(
        record.before.len() == shown.len() && record.shown == shown_hash(shown),
        CheckError::ShownChanged
    );

    // Who gained: an account holding more SOL or more tokens than when the check began,
    // counted as the wallet behind it if it is a token account. The wallet itself doesn't count.
    let mut gainers: Vec<Pubkey> = Vec::new();
    for (account, before) in shown.iter().zip(record.before.iter()) {
        let data = account.try_borrow_data()?;
        let now_tokens = token::read(account.owner, &data);
        let more_sol = account.lamports() > before.lamports;
        let more_tokens = match now_tokens {
            Some(t) if before.amount == Before::NOT_TOKENS => t.amount > 0,
            Some(t) => t.amount > before.amount,
            None => false,
        };
        if !(more_sol || more_tokens) {
            continue;
        }
        let who = now_tokens.map_or(*account.key, |t| t.owner);
        if who != wallet && !gainers.contains(&who) {
            gainers.push(who);
        }
    }
    // A saved contact is known: the rules' authority chose it.
    let new_gainers = gainers
        .iter()
        .filter(|g| !known(record, g, now) && compare(contacts, g) != Likeness::Contact)
        .count();

    // What left in the last ten minutes, this transaction included. They go on while
    // outflows come closer together than a signed transaction stays valid.
    if record.window_start == 0
        || (now.saturating_sub(record.window_start) >= WINDOW_SECONDS
            && now.saturating_sub(record.window_last) >= SIGNED_LIFE_SECONDS)
    {
        record.window_start = now;
        record.window_sol_base = lamports_before;
        record.window_sol_out = 0;
        record.window_tokens.clear();
    }
    if sol_out > 0 || !tokens.is_empty() {
        record.window_last = now;
    }
    record.window_sol_out = record.window_sol_out.saturating_add(sol_out);
    // A token past what the ten minutes keep counts for this transaction alone.
    let mut alone: Vec<(u64, u64)> = Vec::new();
    for (mint, out, held) in tokens {
        if let Some(w) = record.window_tokens.iter_mut().find(|w| w.mint == *mint) {
            w.out = w.out.saturating_add(*out);
        } else if record.window_tokens.len() < WINDOW_TOKENS as usize {
            record.window_tokens.push(WindowToken {
                mint: *mint,
                base: *held,
                out: *out,
            });
        } else {
            alone.push((*out, *held));
        }
    }
    let shares: Vec<(u64, u64)> = record
        .window_tokens
        .iter()
        .filter(|w| w.out > 0)
        .map(|w| (w.out, w.base))
        .chain(alone)
        .collect();
    let max_pm = shares
        .iter()
        .map(|(o, b)| per_mille(*o, *b))
        .max()
        .unwrap_or(0);
    let emptied = shares.iter().filter(|(o, b)| o >= b).count();
    let sol = share(
        record.window_sol_out as u128,
        record.window_sol_base as u128,
    );
    let token_max = share(max_pm as u128, 1000);
    let (past_sol, past_token, emptied_before) = most_moved(record);
    let facts = Facts {
        sol,
        tokens: shares.len().min(3) as u8,
        token_max,
        emptied: emptied.min(2) as u8,
        more: (sol > past_sol) as u8
            + 2 * (token_max > past_token || (emptied > 0 && !emptied_before)) as u8,
        history: history_band(record.count),
        new: (new_gainers > 0) as u8,
    };
    let asks = facts.asks(record.mode);
    // Before a refusal too: a wallet app trying the transaction out reads why in the logs.
    emit!(Judged {
        wallet,
        facts: [
            facts.sol,
            facts.tokens,
            facts.token_max,
            facts.emptied,
            facts.more,
            facts.history,
            facts.new
        ],
        mode: record.mode,
        asks,
        confirmed: record.confirmed,
        gainers: gainers.len().min(255) as u8,
        new_gainers: new_gainers.min(255) as u8,
    });
    require!(!asks || record.confirmed, CheckError::JudgeAsks);
    // The owner saw and approved what has left so far, so the ten minutes start again after it.
    if record.confirmed {
        record.window_start = now;
        record.window_last = now;
        record.window_sol_base = lamports_before.saturating_sub(sol_out);
        record.window_sol_out = 0;
        record.window_tokens.clear();
    }

    // Recorded: what this transaction moved on its own, and who gained.
    let alone_sol = share(sol_out as u128, lamports_before as u128);
    let alone_pm = tokens
        .iter()
        .map(|(_, o, h)| per_mille(*o, *h))
        .max()
        .unwrap_or(0);
    let alone_emptied = tokens.iter().any(|(_, o, h)| o >= h);
    let slot = (record.count % RECORD_TRANSACTIONS) as usize;
    record.moved[slot] = pack_moved(alone_sol, share(alone_pm as u128, 1000), alone_emptied);
    remember(record, &gainers, now);
    record.count += 1;
    record.confirmations += record.confirmed as u64;
    record.open = false;
    record.confirmed = false;
    record.before.clear();
    Ok(())
}

pub fn handler(ctx: Context<End>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let wallet = ctx.accounts.wallet.key();
    let rules_key = ctx.accounts.rules.key();
    require!(ctx.accounts.rules.open, CheckError::NotBegun);
    let shown = ctx.remaining_accounts;

    // Handing the wallet to a program, or giving it data, takes its SOL out of the owner's reach.
    require!(
        ctx.accounts.wallet.owner == &system_program::ID && ctx.accounts.wallet.data_is_empty(),
        CheckError::ControlHandedOver
    );

    {
        let data = ctx.accounts.instructions.try_borrow_data()?;
        let txn = Txn::new(&data).ok_or(ProgramError::InvalidAccountData)?;
        let me = txn.current();
        let here = txn
            .instruction(me)
            .ok_or(ProgramError::InvalidAccountData)?;
        require!(
            here.calls(&crate::ID)
                && here
                    .data
                    .starts_with(crate::instruction::End::DISCRIMINATOR),
            CheckError::NotTopLevel
        );
        require!(me + 1 == txn.count(), CheckError::NotLast);

        // `begin` made sure nothing of this program sits between it and here.
        let begin = (0..me)
            .find(|i| txn.instruction(*i).is_some_and(|ix| ix.calls(&crate::ID)))
            .ok_or(CheckError::NotBegun)?;

        let contacts = &ctx.accounts.rules.contacts;
        let mut seen = vec![false; shown.len()];
        for i in begin + 1..me {
            let ix = txn.instruction(i).ok_or(ProgramError::InvalidAccountData)?;
            for key in ix.writable() {
                if key == wallet.as_ref() || key == rules_key.as_ref() {
                    continue;
                }
                let at = shown
                    .iter()
                    .position(|a| a.key.as_ref() == key)
                    .ok_or(CheckError::AccountNotListed)?;
                if seen[at] {
                    continue;
                }
                seen[at] = true;
                if contacts.is_empty() {
                    continue;
                }
                // An address that can be paid: the account itself, or the wallet behind a
                // token account.
                let account = &shown[at];
                require!(
                    compare(contacts, account.key) != Likeness::Lookalike,
                    CheckError::LookalikeContact
                );
                let data = account.try_borrow_data()?;
                if let Some(token) = token::read(account.owner, &data) {
                    require!(
                        token.owner == wallet
                            || compare(contacts, &token.owner) != Likeness::Lookalike,
                        CheckError::LookalikeContact
                    );
                }
            }
        }
    }

    // What left each of the wallet's token accounts, added up by token, and the SOL the
    // wallet and those accounts still hold.
    let mut left: Vec<(Pubkey, i128)> = Vec::new();
    // What the wallet held of each token when the check began, for the judge.
    let mut held: Vec<(Pubkey, u64)> = Vec::new();
    let mut lamports = ctx.accounts.wallet.lamports();
    // Wrapped SOL moved within a delegate's reach.
    let mut sol_reached = 0u64;
    for before in ctx.accounts.rules.watched.iter() {
        let account = shown
            .iter()
            .find(|a| *a.key == before.account)
            .ok_or(CheckError::AccountNotListed)?;
        let wrapped = before.mint == NATIVE_MINT || before.mint == NATIVE_MINT_2022;
        // What a delegate other than the wallet could take from the account when the check
        // began. It can only shrink (`DelegateAdded`), so any growth comes from more tokens
        // put in the account, which a delegate could then take with no signature from the
        // wallet: that growth counts as leaving.
        let reach_before = if before.delegate == wallet {
            0
        } else {
            before.amount.min(before.delegated)
        };
        let data = account.try_borrow_data()?;
        let (after, reach_after) = match token::read(account.owner, &data) {
            Some(token) if token.mint == before.mint => {
                require!(token.owner == wallet, CheckError::ControlHandedOver);
                if let Some(delegate) = token.delegate {
                    require!(
                        delegate == before.delegate && token.delegated_amount <= before.delegated,
                        CheckError::DelegateAdded
                    );
                }
                if let Some(closer) = token.close_authority {
                    require!(
                        closer == before.close_authority,
                        CheckError::ControlHandedOver
                    );
                }
                // Counted only if the wallet alone could close it at `begin` too, so SOL
                // can't count as the wallet's on one side and not the other.
                let closer_before = if before.close_authority == Pubkey::default() {
                    wallet
                } else {
                    before.close_authority
                };
                let counted = closer_before == wallet && token.closer() == wallet;
                if counted {
                    lamports = lamports
                        .checked_add(account.lamports())
                        .ok_or(CheckError::Overflow)?;
                }
                let balance = token.balance(account.lamports());
                let reach = match token.delegate {
                    Some(delegate) if delegate != wallet => balance.min(token.delegated_amount),
                    _ => 0,
                };
                // Wrapped SOL in an account whose SOL isn't counted has left already.
                if wrapped && counted {
                    sol_reached = sol_reached
                        .checked_add(reach.saturating_sub(reach_before))
                        .ok_or(CheckError::Overflow)?;
                }
                (balance, reach)
            }
            // Closed, or made into something else: what it held is gone, its SOL too unless
            // that went back to the wallet.
            _ => (0, 0),
        };
        // Wrapped SOL is counted as SOL, above.
        if wrapped {
            continue;
        }
        match held.iter_mut().find(|(mint, _)| *mint == before.mint) {
            Some(entry) => entry.1 = entry.1.saturating_add(before.amount),
            None => held.push((before.mint, before.amount)),
        }
        let change = before.amount as i128 - after as i128
            + reach_after.saturating_sub(reach_before) as i128;
        match left.iter_mut().find(|(mint, _)| *mint == before.mint) {
            Some(entry) => entry.1 += change,
            None => left.push((before.mint, change)),
        }
    }

    let rules = &mut ctx.accounts.rules;
    rules.roll_period(now);

    let sol_out = rules
        .lamports_before
        .saturating_sub(lamports)
        .checked_add(sol_reached)
        .ok_or(CheckError::Overflow)?;
    let sol_spent = rules
        .sol_spent
        .checked_add(sol_out)
        .ok_or(CheckError::Overflow)?;
    require!(sol_spent <= rules.sol_limit, CheckError::OverLimit);
    rules.sol_spent = sol_spent;

    let mut tokens_out = 0u8;
    let mut judged: Vec<(Pubkey, u64, u64)> = Vec::new();
    for (mint, change) in left {
        if change <= 0 {
            continue;
        }
        let amount = u64::try_from(change).map_err(|_| CheckError::Overflow)?;
        let had = held.iter().find(|(m, _)| *m == mint).map_or(0, |(_, h)| *h);
        judged.push((mint, amount, had));
        let token = rules
            .tokens
            .iter_mut()
            .find(|t| t.mint == mint)
            .ok_or(CheckError::NoLimitForToken)?;
        let spent = token
            .spent
            .checked_add(amount)
            .ok_or(CheckError::Overflow)?;
        require!(spent <= token.limit, CheckError::OverLimit);
        token.spent = spent;
        tokens_out += 1;
    }

    let lamports_before = rules.lamports_before;
    let watched = rules.watched.len() as u8;
    rules.open = false;
    rules.watched.clear();
    rules.passed = rules.passed.saturating_add(1);

    if let Some(mut record) = WalletRecord::load(&ctx.accounts.record)? {
        judge(
            &mut record,
            &rules.contacts,
            wallet,
            shown,
            now,
            lamports_before,
            sol_out,
            &judged,
        )?;
        record.save(&ctx.accounts.record)?;
    }

    emit!(Checked {
        wallet,
        sol_out,
        sol_spent,
        watched,
        tokens_out,
    });
    Ok(())
}
