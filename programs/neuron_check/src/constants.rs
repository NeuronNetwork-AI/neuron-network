use anchor_lang::prelude::*;

pub const RULES_SEED: &[u8] = b"rules";

/// Tokens a wallet can set a limit for.
pub const MAX_TOKENS: u32 = 8;
/// Contacts a wallet can save.
pub const MAX_CONTACTS: u32 = 32;
/// Token accounts of the wallet that one transaction can change.
pub const MAX_WATCHED: u32 = 12;

pub const TOKEN_PROGRAM: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const TOKEN_2022_PROGRAM: Pubkey = pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
pub const COMPUTE_BUDGET_PROGRAM: Pubkey = pubkey!("ComputeBudget111111111111111111111111111111");
/// Wrapped SOL, in the Token program and in Token-2022.
pub const NATIVE_MINT: Pubkey = pubkey!("So11111111111111111111111111111111111111112");
pub const NATIVE_MINT_2022: Pubkey = pubkey!("9pan9bMn5HatX4EJdBwg9VgCa7Uz5HL8N1m5D3NdXejP");
pub const INSTRUCTIONS_SYSVAR: Pubkey = pubkey!("Sysvar1nstructions1111111111111111111111111");

pub const RECORD_SEED: &[u8] = b"record";
/// Addresses a wallet's record keeps (the least recently seen goes first when it is full).
pub const RECORD_ADDRESSES: u32 = 64;
/// The wallet's own transactions the record looks back over.
pub const RECORD_TRANSACTIONS: u64 = 50;
/// An address counts as known only this long after it first gained in one of the wallet's
/// transactions, so payments sent just before a drain, in the same batch, don't make the
/// drainer known.
pub const KNOWN_AFTER_SECONDS: i64 = 600;
/// What left the wallet within this long is added up, so a drain split into smaller
/// transactions counts as one.
pub const WINDOW_SECONDS: i64 = 600;
/// Longer than a signed transaction stays valid (150 blocks after its blockhash, about a
/// minute). The ten minutes go on while outflows come closer together than this, so
/// transactions signed together can't land on both sides of a new ten minutes.
pub const SIGNED_LIFE_SECONDS: i64 = 150;
/// Accounts a checked transaction with a record can show.
pub const MAX_SHOWN: u32 = 64;
/// Tokens the ten-minute total keeps.
pub const WINDOW_TOKENS: u32 = 16;
