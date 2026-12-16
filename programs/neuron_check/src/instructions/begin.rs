//! The check's first step: note what the wallet holds before anything else runs.
//!
//! `begin` reads the transaction it is in and refuses unless the check is a frame around
//! everything else: nothing before it but settings that move no money, this wallet's `end`
//! as the last instruction, and every account the instructions in between can change shown
//! to it. Then it writes down the wallet's SOL and each of the wallet's token accounts among
//! those accounts. `end` compares.
//!
//! The wallet's SOL here is what the wallet holds plus what sits in those token accounts:
//! the deposit each one keeps, and for wrapped SOL the balance itself. Closing an account
//! sends all of that wherever the closer says, so only accounts that nobody but the wallet
//! can close count. SOL moved into one that someone else can close has left.
//!
//! For a wallet with a record (the judge), `begin` also writes down the SOL and tokens of every
//! account it was shown, so `end` can tell who gained, and refuses a transaction signed ahead
//! of time. `begin_confirmed` is the same step for a transaction the owner confirmed after the
//! judge asked; the rules' authority signs it too, if that is another key.

use anchor_lang::{prelude::*, solana_program::system_program, Discriminator};

use crate::{
    constants::{
        COMPUTE_BUDGET_PROGRAM, INSTRUCTIONS_SYSVAR, MAX_SHOWN, MAX_WATCHED, RECORD_SEED,
        RULES_SEED,
    },
    error::CheckError,
    state::{Before, WalletRecord, WalletRules, Watched},
    token,
    txn::{Ix, Txn},
};

#[derive(Accounts)]
pub struct Begin<'info> {
    /// The wallet the transaction spends from.
    pub wallet: Signer<'info>,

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

    /// Where the wallet's record is, whether or not it keeps one, so a transaction can't
    /// leave the judge out. If the wallet keeps a record, the judge reads the transaction.
    /// CHECK: the address is fixed, and it is read as a record only if this program owns it.
    #[account(mut, seeds = [RECORD_SEED, wallet.key().as_ref()], bump)]
    pub record: UncheckedAccount<'info>,
    // Then every account the rest of the transaction can change.
}

/// The System program's AdvanceNonceAccount, which a transaction signed ahead of time has to
/// start with. It moves no money.
const ADVANCE_NONCE: [u8; 4] = [4, 0, 0, 0];

fn is_nonce(ix: &Ix) -> bool {
    ix.calls(&system_program::ID) && ix.data == &ADVANCE_NONCE[..]
}

/// Whether `ix` may come before `begin`.
fn moves_nothing(ix: &Ix) -> bool {
    ix.calls(&COMPUTE_BUDGET_PROGRAM) || is_nonce(ix)
}

/// The shown accounts' keys, hashed, so `end` can tell it was shown the same ones in order.
pub fn shown_hash(shown: &[AccountInfo]) -> [u8; 32] {
    let keys: Vec<&[u8]> = shown.iter().map(|a| a.key.as_ref()).collect();
    solana_sha256_hasher::hashv(&keys).to_bytes()
}

pub fn handler(ctx: Context<Begin>, confirmed: bool) -> Result<()> {
    let wallet = ctx.accounts.wallet.key();
    let rules_key = ctx.accounts.rules.key();
    require!(!ctx.accounts.rules.open, CheckError::AlreadyBegun);
    let shown = ctx.remaining_accounts;
    let record_key = ctx.accounts.record.key();
    let mut record = WalletRecord::load(&ctx.accounts.record)?;
    let has_record = record.is_some();
    require!(!confirmed || has_record, CheckError::NoRecord);

    {
        let data = ctx.accounts.instructions.try_borrow_data()?;
        let txn = Txn::new(&data).ok_or(ProgramError::InvalidAccountData)?;
        let me = txn.current();
        let here = txn
            .instruction(me)
            .ok_or(ProgramError::InvalidAccountData)?;
        // Named by the transaction itself. Called by another program, the instruction that
        // is running would be that program's.
        let mine = if confirmed {
            crate::instruction::BeginConfirmed::DISCRIMINATOR
        } else {
            crate::instruction::Begin::DISCRIMINATOR
        };
        require!(
            here.calls(&crate::ID) && here.data.starts_with(mine),
            CheckError::NotTopLevel
        );
        for i in 0..me {
            let ix = txn.instruction(i).ok_or(ProgramError::InvalidAccountData)?;
            require!(moves_nothing(&ix), CheckError::NotFirst);
            // Signed ahead of time, a drainer could send its transactions hours apart, past
            // the ten minutes the judge adds up and the ten an address takes to be known.
            require!(!(has_record && is_nonce(&ix)), CheckError::NonceWithRecord);
        }

        let last = txn.count() - 1;
        require!(last > me, CheckError::NoEnd);
        let end = txn
            .instruction(last)
            .ok_or(ProgramError::InvalidAccountData)?;
        require!(
            end.calls(&crate::ID)
                && end.data.starts_with(crate::instruction::End::DISCRIMINATOR)
                && end.account(0) == Some(wallet.as_ref())
                && end.account(1) == Some(rules_key.as_ref())
                && end.account(3) == Some(record_key.as_ref()),
            CheckError::NoEnd
        );

        for i in me + 1..last {
            let ix = txn.instruction(i).ok_or(ProgramError::InvalidAccountData)?;
            require!(!ix.calls(&crate::ID), CheckError::RulesLocked);
            for key in ix.writable() {
                if key == wallet.as_ref() || key == rules_key.as_ref() {
                    continue;
                }
                require!(
                    shown.iter().any(|a| a.key.as_ref() == key),
                    CheckError::AccountNotListed
                );
            }
        }
    }

    let mut watched: Vec<Watched> = Vec::new();
    let mut lamports = ctx.accounts.wallet.lamports();
    for account in shown.iter() {
        let data = account.try_borrow_data()?;
        let Some(token) = token::read(account.owner, &data) else {
            continue;
        };
        if token.owner != wallet || watched.iter().any(|w| w.account == *account.key) {
            continue;
        }
        require!(
            watched.len() < MAX_WATCHED as usize,
            CheckError::TooManyAccounts
        );
        if token.closer() == wallet {
            lamports = lamports
                .checked_add(account.lamports())
                .ok_or(CheckError::Overflow)?;
        }
        watched.push(Watched {
            account: *account.key,
            mint: token.mint,
            // For wrapped SOL too, though its SOL is counted by the account's lamports: `end`
            // needs it for what a delegate could take.
            amount: token.balance(account.lamports()),
            delegate: token.delegate.unwrap_or_default(),
            delegated: if token.delegate.is_some() {
                token.delegated_amount
            } else {
                0
            },
            close_authority: token.close_authority.unwrap_or_default(),
        });
    }

    let authority = ctx.accounts.rules.authority;
    let rules = &mut ctx.accounts.rules;
    rules.open = true;
    rules.lamports_before = lamports;
    rules.watched = watched;

    if let Some(record) = record.as_mut() {
        require!(
            shown.len() <= MAX_SHOWN as usize,
            CheckError::TooManyAccounts
        );
        if confirmed {
            require!(
                authority == wallet || shown.iter().any(|a| *a.key == authority && a.is_signer),
                CheckError::NotAuthority
            );
        }
        let mut before = Vec::with_capacity(shown.len());
        for account in shown.iter() {
            let data = account.try_borrow_data()?;
            before.push(Before {
                lamports: account.lamports(),
                amount: token::read(account.owner, &data).map_or(Before::NOT_TOKENS, |t| t.amount),
            });
        }
        record.before = before;
        record.shown = shown_hash(shown);
        record.open = true;
        record.confirmed = confirmed;
        record.save(&ctx.accounts.record)?;
    }
    Ok(())
}
