use anchor_lang::prelude::*;

// Order matters: the story's driver matches on these codes (6000, 6001, ...).
// Append new errors at the end.
#[error_code]
pub enum RecordError {
    #[msg("Only the program's upgrade authority can start a record")]
    NotUpgradeAuthority,
    #[msg("A page is already open: finish it or abandon it first")]
    PageOpen,
    #[msg("No page is open")]
    NoOpenPage,
    #[msg("That is not the page the record is at")]
    WrongPage,
    #[msg("A page starts at the entry after the last page's last entry")]
    WrongEntry,
    #[msg("A page's last entry can't come before its first")]
    EmptyPage,
    #[msg("A page starts from the file hash the last page ended on")]
    WrongRecordHead,
    #[msg("A page's text is at least one byte and at most MAX_TEXT_LEN")]
    BadTextLength,
    #[msg("That piece doesn't start where the text so far ends")]
    WrongOffset,
    #[msg("Every piece but the last is CHUNK bytes, and the last is what is left")]
    WrongChunk,
    #[msg("The page's text hasn't all arrived")]
    TextIncomplete,
    #[msg("Signer is not the proposed admin")]
    NotPendingAdmin,
    #[msg("The record has reached its last entry number")]
    Overflow,
}
