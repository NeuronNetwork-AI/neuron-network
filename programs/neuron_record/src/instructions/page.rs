//! A page, from open to closed. The recorder opens it with what it covers, sends its text
//! in order, and closes it. Nothing about a page counts until it is closed.

use anchor_lang::prelude::*;

use crate::{
    constants::{CHUNK, MAX_TEXT_LEN},
    error::RecordError,
    events::{PageAbandoned, PagePosted},
    state::{next_head, next_text_hash, PageHeader, StoryRecord},
};

#[derive(Accounts)]
pub struct RecorderOnly<'info> {
    pub recorder: Signer<'info>,

    #[account(mut, has_one = recorder)]
    pub record: Account<'info, StoryRecord>,
}

/// The next page must carry on exactly where the last one stopped: the next number, the
/// next entry, and the file hash the last page ended on.
pub fn open_handler(ctx: Context<RecorderOnly>, header: PageHeader) -> Result<()> {
    let record = &mut ctx.accounts.record;
    require!(!record.open, RecordError::PageOpen);
    require!(header.index == record.page_count, RecordError::WrongPage);
    require!(
        header.first_entry == record.next_entry,
        RecordError::WrongEntry
    );
    require!(
        header.last_entry >= header.first_entry,
        RecordError::EmptyPage
    );
    require!(
        header.prev_record_head == record.record_head,
        RecordError::WrongRecordHead
    );
    require!(
        header.text_len > 0 && header.text_len <= MAX_TEXT_LEN,
        RecordError::BadTextLength
    );
    // The next page starts at `last_entry + 1`.
    require!(header.last_entry < u64::MAX, RecordError::Overflow);

    record.open = true;
    record.page = header;
    record.written = 0;
    record.text_hash = [0; 32];
    Ok(())
}

/// `offset` is where this piece starts, so a piece that lands twice is refused the second
/// time. Every piece but the last is exactly `CHUNK` bytes: the text hash then depends on
/// the text alone.
pub fn write_handler(
    ctx: Context<RecorderOnly>,
    index: u64,
    offset: u32,
    bytes: Vec<u8>,
) -> Result<()> {
    let record = &mut ctx.accounts.record;
    require!(record.open, RecordError::NoOpenPage);
    require!(index == record.page.index, RecordError::WrongPage);
    require!(offset == record.written, RecordError::WrongOffset);
    let left = record.page.text_len - record.written;
    require!(
        left > 0 && bytes.len() as u64 == u64::from(left.min(CHUNK)),
        RecordError::WrongChunk
    );

    record.text_hash = next_text_hash(&record.text_hash, &bytes);
    record.written += bytes.len() as u32;
    Ok(())
}

pub fn close_handler(ctx: Context<RecorderOnly>, index: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let record_key = ctx.accounts.record.key();
    let record = &mut ctx.accounts.record;
    require!(record.open, RecordError::NoOpenPage);
    require!(index == record.page.index, RecordError::WrongPage);
    require!(
        record.written == record.page.text_len,
        RecordError::TextIncomplete
    );

    let header = record.page;
    let text_hash = record.text_hash;
    let head = next_head(&record.head, &header, &text_hash);
    record.head = head;
    record.page_count = record
        .page_count
        .checked_add(1)
        .ok_or(RecordError::Overflow)?;
    record.next_entry = header
        .last_entry
        .checked_add(1)
        .ok_or(RecordError::Overflow)?;
    record.record_head = header.record_head;
    record.text_bytes = record
        .text_bytes
        .checked_add(u64::from(header.text_len))
        .ok_or(RecordError::Overflow)?;
    record.last_posted_at = now;
    record.last = header;
    record.last_text_hash = text_hash;
    record.open = false;
    record.page = PageHeader::default();
    record.written = 0;
    record.text_hash = [0; 32];

    emit!(PagePosted {
        record: record_key,
        header,
        text_hash,
        head,
        posted_at: now,
    });
    Ok(())
}

/// Lets the recorder start a page again (it was opened with the wrong header, or the
/// file it was cut from has to be read again). The record stays where the last closed
/// page left it.
pub fn abandon_handler(ctx: Context<RecorderOnly>, index: u64) -> Result<()> {
    let record_key = ctx.accounts.record.key();
    let record = &mut ctx.accounts.record;
    require!(record.open, RecordError::NoOpenPage);
    require!(index == record.page.index, RecordError::WrongPage);

    let written = record.written;
    record.open = false;
    record.page = PageHeader::default();
    record.written = 0;
    record.text_hash = [0; 32];

    emit!(PageAbandoned {
        record: record_key,
        index,
        written,
    });
    Ok(())
}
