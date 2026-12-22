//! Neuron record: the live story, kept on Solana a page at a time.
//!
//! The story's driver keeps every line the cast writes in one file that only grows, each
//! entry naming the hash of the one before (apps/terminal/record/transcript.cjs). About once an hour it posts
//! the next run of entries here as a page: which entries, the turns they hold, the hash of
//! the file up to there, and the lines themselves, sent as transaction data in pieces and
//! hashed as they arrive.
//!
//! One account per story holds where the record stands. A page must be the next one, start
//! at the entry after the last page's, and name the file hash the last page ended on, so the
//! pages are one unbroken line. Every closed page is folded into a hash that stays in the
//! account, so the pages can't be reordered or swapped later without it showing.
//!
//! What this proves: the text was on Solana by the time of the page's transactions and
//! hasn't changed since. It is the recorder's account of the story. It doesn't show that
//! the model wrote those words: re-running the chain's blocks does that.

pub mod constants;
pub mod error;
pub mod events;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("B2WcmVkrmwAQA48zydgkhTutSW9z422FZ4Ny45PE1u9T");

#[program]
pub mod neuron_record {
    use super::*;

    /// Start a story's record. Only the program's upgrade authority may, so nobody else
    /// can take a story's address first.
    pub fn initialize(ctx: Context<Initialize>, id: u64, recorder: Pubkey) -> Result<()> {
        initialize::handler(ctx, id, recorder)
    }

    /// Begin the next page: what it covers and how long its text is.
    pub fn open_page(ctx: Context<RecorderOnly>, header: PageHeader) -> Result<()> {
        page::open_handler(ctx, header)
    }

    /// The open page's next piece of text. Every piece but the last is `CHUNK` bytes.
    pub fn write_text(
        ctx: Context<RecorderOnly>,
        index: u64,
        offset: u32,
        bytes: Vec<u8>,
    ) -> Result<()> {
        page::write_handler(ctx, index, offset, bytes)
    }

    /// Finish the open page once all of its text has arrived.
    pub fn close_page(ctx: Context<RecorderOnly>, index: u64) -> Result<()> {
        page::close_handler(ctx, index)
    }

    /// Drop the open page without recording it, to start it again.
    pub fn abandon_page(ctx: Context<RecorderOnly>, index: u64) -> Result<()> {
        page::abandon_handler(ctx, index)
    }

    pub fn set_recorder(ctx: Context<AdminOnly>, recorder: Pubkey) -> Result<()> {
        admin::set_recorder_handler(ctx, recorder)
    }

    pub fn propose_admin(ctx: Context<AdminOnly>, new_admin: Pubkey) -> Result<()> {
        admin::propose_admin_handler(ctx, new_admin)
    }

    pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
        admin::accept_admin_handler(ctx)
    }
}
