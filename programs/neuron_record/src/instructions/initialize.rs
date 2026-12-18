use anchor_lang::prelude::*;

use crate::{
    constants::RECORD_SEED,
    error::RecordError,
    events::RecordInitialized,
    program::NeuronRecord,
    state::{PageHeader, StoryRecord},
};

/// Only the program's upgrade authority may start a story's record. Without this, anyone
/// could call `initialize` for a story's number first and own the address its readers
/// are pointed at.
#[derive(Accounts)]
#[instruction(id: u64)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        init,
        payer = admin,
        space = 8 + StoryRecord::INIT_SPACE,
        seeds = [RECORD_SEED, id.to_le_bytes().as_ref()],
        bump
    )]
    pub record: Account<'info, StoryRecord>,

    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ RecordError::NotUpgradeAuthority)]
    pub program: Program<'info, NeuronRecord>,

    #[account(constraint = program_data.upgrade_authority_address == Some(admin.key()) @ RecordError::NotUpgradeAuthority)]
    pub program_data: Account<'info, ProgramData>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<Initialize>, id: u64, recorder: Pubkey) -> Result<()> {
    let record = &mut ctx.accounts.record;
    record.admin = ctx.accounts.admin.key();
    record.recorder = recorder;
    record.id = id;
    record.page_count = 0;
    record.next_entry = 0;
    record.record_head = [0; 32];
    record.head = [0; 32];
    record.text_bytes = 0;
    record.last_posted_at = 0;
    record.last = PageHeader::default();
    record.last_text_hash = [0; 32];
    record.open = false;
    record.page = PageHeader::default();
    record.written = 0;
    record.text_hash = [0; 32];
    record.bump = ctx.bumps.record;
    record.pending_admin = Pubkey::default();

    emit!(RecordInitialized {
        record: record.key(),
        id,
        admin: record.admin,
        recorder,
    });
    Ok(())
}
