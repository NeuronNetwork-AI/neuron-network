use anchor_lang::prelude::*;

/// PDA seed for a story's record: [RECORD_SEED, id (u64 LE)].
#[constant]
pub const RECORD_SEED: &[u8] = b"record";

/// Bytes of text in every `write_text` but a page's last, which carries what is left.
/// Fixed, so a page's text hash depends on the text alone and not on how it was sent.
/// 900 leaves room in a 1,232-byte transaction for a priority fee.
#[constant]
pub const CHUNK: u32 = 900;

/// The longest text one page may hold (1 MiB, about 1,165 transactions).
#[constant]
pub const MAX_TEXT_LEN: u32 = 1 << 20;

/// Domain for the hash over a page's text, folded in piece by piece.
pub const TEXT_DOMAIN: &[u8] = b"neuron-record-text-v1";

/// Domain for the hash chain over every closed page.
pub const PAGE_DOMAIN: &[u8] = b"neuron-record-page-v1";
