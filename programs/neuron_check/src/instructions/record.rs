//! A wallet's record, for the judge.
//!
//! The wallet starts one. Changing which answers the judge gives, or stopping it, is for the
//! rules' authority, never inside a checked transaction.

use anchor_lang::prelude::*;

use crate::{
    constants::{RECORD_SEED, RULES_SEED},
    error::CheckError,
    events::RecordChanged,
    judge::{FEWER_ASKS, STRICT},
    state::{WalletRecord, WalletRules},
};

#[derive(Accounts)]
pub struct InitRecord<'info> {
    pub wallet: Signer<'info>,

    /// Pays the record's rent (the wallet itself, or anyone for it).
    #[account(mut)]
    pub payer: Signer<'info>,

    #[account(
        seeds = [RULES_SEED, wallet.key().as_ref()],
        bump = rules.bump,
        has_one = wallet,
        constraint = !rules.open @ CheckError::RulesLocked
    )]
    pub rules: Account<'info, WalletRules>,

    #[account(
        init,
        payer = payer,
        space = 8 + WalletRecord::INIT_SPACE,
        seeds = [RECORD_SEED, wallet.key().as_ref()],
        bump
    )]
    pub record: Account<'info, WalletRecord>,

    pub system_program: Program<'info, System>,
}

pub fn init_handler(ctx: Context<InitRecord>, mode: u8) -> Result<()> {
    require!(
        mode == STRICT || mode == FEWER_ASKS,
        CheckError::InvalidMode
    );
    let record = &mut ctx.accounts.record;
    record.wallet = ctx.accounts.wallet.key();
    record.mode = mode;
    record.bump = ctx.bumps.record;
    emit!(RecordChanged {
        wallet: record.wallet,
        mode
    });
    Ok(())
}

#[derive(Accounts)]
pub struct ChangeRecord<'info> {
    pub authority: Signer<'info>,

    #[account(
        has_one = authority,
        constraint = !rules.open @ CheckError::RulesLocked
    )]
    pub rules: Account<'info, WalletRules>,

    #[account(
        mut,
        seeds = [RECORD_SEED, rules.wallet.as_ref()],
        bump = record.bump
    )]
    pub record: Account<'info, WalletRecord>,
}

pub fn set_mode_handler(ctx: Context<ChangeRecord>, mode: u8) -> Result<()> {
    require!(
        mode == STRICT || mode == FEWER_ASKS,
        CheckError::InvalidMode
    );
    let record = &mut ctx.accounts.record;
    record.mode = mode;
    emit!(RecordChanged {
        wallet: record.wallet,
        mode
    });
    Ok(())
}

#[derive(Accounts)]
pub struct CloseRecord<'info> {
    pub authority: Signer<'info>,

    #[account(
        has_one = authority,
        constraint = !rules.open @ CheckError::RulesLocked
    )]
    pub rules: Account<'info, WalletRules>,

    #[account(
        mut,
        seeds = [RECORD_SEED, rules.wallet.as_ref()],
        bump = record.bump,
        close = recipient
    )]
    pub record: Account<'info, WalletRecord>,

    /// CHECK: receives the record's rent.
    #[account(mut)]
    pub recipient: UncheckedAccount<'info>,
}

pub fn close_handler(_ctx: Context<CloseRecord>) -> Result<()> {
    Ok(())
}
