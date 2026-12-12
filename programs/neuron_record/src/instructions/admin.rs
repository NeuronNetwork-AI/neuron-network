use anchor_lang::prelude::*;

use crate::{
    error::RecordError,
    events::{AdminChanged, AdminProposed, RecorderChanged},
    state::StoryRecord,
};

#[derive(Accounts)]
pub struct AdminOnly<'info> {
    pub admin: Signer<'info>,

    #[account(mut, has_one = admin)]
    pub record: Account<'info, StoryRecord>,
}

/// Changing the recorder takes the old key's right to post away at once. A page it left
/// open stays open: the new recorder finishes it or abandons it.
pub fn set_recorder_handler(ctx: Context<AdminOnly>, recorder: Pubkey) -> Result<()> {
    let record = &mut ctx.accounts.record;
    let old_recorder = record.recorder;
    record.recorder = recorder;
    emit!(RecorderChanged {
        record: record.key(),
        old_recorder,
        new_recorder: recorder,
    });
    Ok(())
}

/// Step 1 of a two-step admin handover.
pub fn propose_admin_handler(ctx: Context<AdminOnly>, new_admin: Pubkey) -> Result<()> {
    let record = &mut ctx.accounts.record;
    record.pending_admin = new_admin;
    emit!(AdminProposed {
        record: record.key(),
        proposed_admin: new_admin,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    pub new_admin: Signer<'info>,

    #[account(
        mut,
        constraint = record.pending_admin == new_admin.key() @ RecordError::NotPendingAdmin
    )]
    pub record: Account<'info, StoryRecord>,
}

/// Step 2: the proposed admin accepts (proving the key is real and held).
pub fn accept_admin_handler(ctx: Context<AcceptAdmin>) -> Result<()> {
    let record = &mut ctx.accounts.record;
    let old_admin = record.admin;
    record.admin = ctx.accounts.new_admin.key();
    record.pending_admin = Pubkey::default();
    emit!(AdminChanged {
        record: record.key(),
        old_admin,
        new_admin: record.admin,
    });
    Ok(())
}
