use anchor_lang::prelude::*;

use crate::state::PageHeader;

#[event]
pub struct RecordInitialized {
    pub record: Pubkey,
    pub id: u64,
    pub admin: Pubkey,
    pub recorder: Pubkey,
}

/// One per closed page. Replaying these from the first must reproduce `StoryRecord::head`.
#[event]
pub struct PagePosted {
    pub record: Pubkey,
    pub header: PageHeader,
    pub text_hash: [u8; 32],
    pub head: [u8; 32],
    pub posted_at: i64,
}

/// The open page was dropped. Its text pieces stay in the ledger and count for nothing.
#[event]
pub struct PageAbandoned {
    pub record: Pubkey,
    pub index: u64,
    pub written: u32,
}

#[event]
pub struct RecorderChanged {
    pub record: Pubkey,
    pub old_recorder: Pubkey,
    pub new_recorder: Pubkey,
}

#[event]
pub struct AdminProposed {
    pub record: Pubkey,
    pub proposed_admin: Pubkey,
}

#[event]
pub struct AdminChanged {
    pub record: Pubkey,
    pub old_admin: Pubkey,
    pub new_admin: Pubkey,
}
