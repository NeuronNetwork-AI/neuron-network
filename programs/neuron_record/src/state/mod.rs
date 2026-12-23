use anchor_lang::prelude::*;
use solana_sha256_hasher::hashv;

use crate::constants::{PAGE_DOMAIN, TEXT_DOMAIN};

/// What a page covers. Every field comes from the story's file, so anyone holding a copy
/// of the file can work out the same header.
///
/// FIELD ORDER IS AN INTERFACE: the page hash is taken over these fields as they are
/// serialized (little-endian, in this order, no padding: 136 bytes), and the story's
/// driver builds the same bytes.
#[derive(
    AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, Debug, InitSpace, PartialEq, Eq,
)]
pub struct PageHeader {
    /// The page's number, from 0.
    pub index: u64,
    /// The entries of the file this page holds, counted from 0, both included.
    pub first_entry: u64,
    pub last_entry: u64,
    /// The file hash just before the page's first entry (what that entry names as the
    /// one before it), all zeros for the file's first entry.
    pub prev_record_head: [u8; 32],
    /// The file hash at the page's last entry: the sha256 of that entry.
    pub record_head: [u8; 32],
    /// The first and last turn in the page (0 and 0 if it holds no turn).
    pub first_turn: u64,
    pub last_turn: u64,
    /// How many of its entries are lines of the story.
    pub lines: u32,
    /// The last block of Neuron Network that wrote any of it (0 if none).
    pub chain_slot: u64,
    /// When the driver wrote the first and the last entry (Unix seconds).
    pub from_ts: i64,
    pub to_ts: i64,
    /// The length of the page's text in bytes.
    pub text_len: u32,
}

/// One per story. FIELD ORDER IS AN INTERFACE: the story's driver reads raw byte offsets
/// (admin 8..40, recorder 40..72, id 72..80, page_count 80..88, next_entry 88..96,
/// record_head 96..128, head 128..160, text_bytes 160..168, last_posted_at 168..176,
/// last 176..312, last_text_hash 312..344, open 344, page 345..481, written 481..485,
/// text_hash 485..517, bump 517, pending_admin 518..550).
/// Only ever append new fields after `pending_admin`.
#[account]
#[derive(InitSpace)]
pub struct StoryRecord {
    pub admin: Pubkey,
    /// The only key allowed to post pages.
    pub recorder: Pubkey,
    pub id: u64,
    /// Closed pages so far: the next page's number.
    pub page_count: u64,
    /// The entry the next page starts at.
    pub next_entry: u64,
    /// The file hash the last closed page ended on (zeros before the first).
    pub record_head: [u8; 32],
    /// Hash chain over every closed page.
    pub head: [u8; 32],
    /// Bytes of text in all closed pages.
    pub text_bytes: u64,
    pub last_posted_at: i64,
    /// The last closed page and its text hash.
    pub last: PageHeader,
    pub last_text_hash: [u8; 32],
    /// A page is being written: `page` is its header, `written` how much of its text has
    /// arrived and `text_hash` the hash over that much.
    pub open: bool,
    pub page: PageHeader,
    pub written: u32,
    pub text_hash: [u8; 32],
    pub bump: u8,
    /// Proposed new admin (two-step handover); default = none.
    pub pending_admin: Pubkey,
}

/// Fold one piece of a page's text into its hash. A page's text hash starts as 32 zero
/// bytes and takes each `CHUNK`-sized piece in order (the last one is what is left).
pub fn next_text_hash(prev: &[u8; 32], piece: &[u8]) -> [u8; 32] {
    hashv(&[TEXT_DOMAIN, prev, piece]).to_bytes()
}

/// A page header as it is hashed: its fields little-endian, in order.
pub fn header_bytes(h: &PageHeader) -> [u8; PageHeader::INIT_SPACE] {
    let mut out = [0u8; PageHeader::INIT_SPACE];
    let mut at = 0;
    let mut put = |bytes: &[u8]| {
        out[at..at + bytes.len()].copy_from_slice(bytes);
        at += bytes.len();
    };
    put(&h.index.to_le_bytes());
    put(&h.first_entry.to_le_bytes());
    put(&h.last_entry.to_le_bytes());
    put(&h.prev_record_head);
    put(&h.record_head);
    put(&h.first_turn.to_le_bytes());
    put(&h.last_turn.to_le_bytes());
    put(&h.lines.to_le_bytes());
    put(&h.chain_slot.to_le_bytes());
    put(&h.from_ts.to_le_bytes());
    put(&h.to_ts.to_le_bytes());
    put(&h.text_len.to_le_bytes());
    out
}

/// Fold one closed page into the chain.
pub fn next_head(prev: &[u8; 32], header: &PageHeader, text_hash: &[u8; 32]) -> [u8; 32] {
    hashv(&[PAGE_DOMAIN, prev, &header_bytes(header), text_hash]).to_bytes()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::constants::CHUNK;

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    fn sample() -> PageHeader {
        PageHeader {
            index: 3,
            first_entry: 100,
            last_entry: 389,
            prev_record_head: [1; 32],
            record_head: [2; 32],
            first_turn: 97_931,
            last_turn: 98_200,
            lines: 270,
            chain_slot: 2_107_912,
            from_ts: 1_796_000_000,
            to_ts: 1_796_003_599,
            text_len: 22_307,
        }
    }

    /// The text hash of `text`, cut the way `write_text` requires.
    fn text_hash(text: &[u8]) -> [u8; 32] {
        text.chunks(CHUNK as usize)
            .fold([0; 32], |h, piece| next_text_hash(&h, piece))
    }

    #[test]
    fn header_bytes_are_the_serialized_header() {
        let h = sample();
        let mut serialized = Vec::new();
        h.serialize(&mut serialized).unwrap();
        assert_eq!(serialized.len(), 136);
        assert_eq!(PageHeader::INIT_SPACE, 136);
        assert_eq!(&header_bytes(&h)[..], &serialized[..]);
    }

    #[test]
    fn head_depends_on_every_field() {
        let base = next_head(&[0; 32], &sample(), &[7; 32]);
        assert_ne!(base, next_head(&[9; 32], &sample(), &[7; 32]));
        assert_ne!(base, next_head(&[0; 32], &sample(), &[8; 32]));
        let changed: [fn(&mut PageHeader); 12] = [
            |h| h.index += 1,
            |h| h.first_entry += 1,
            |h| h.last_entry += 1,
            |h| h.prev_record_head[31] ^= 1,
            |h| h.record_head[0] ^= 1,
            |h| h.first_turn += 1,
            |h| h.last_turn += 1,
            |h| h.lines += 1,
            |h| h.chain_slot += 1,
            |h| h.from_ts += 1,
            |h| h.to_ts += 1,
            |h| h.text_len += 1,
        ];
        for change in changed {
            let mut h = sample();
            change(&mut h);
            assert_ne!(base, next_head(&[0; 32], &h, &[7; 32]));
        }
    }

    #[test]
    fn text_hash_depends_on_the_text_and_its_order() {
        let text: Vec<u8> = (0..2_000u32).map(|i| (i % 251) as u8).collect();
        let base = text_hash(&text);
        let mut other = text.clone();
        other[1_999] ^= 1;
        assert_ne!(base, text_hash(&other));
        let mut swapped = text.clone();
        swapped.swap(0, 900);
        assert_ne!(base, text_hash(&swapped));
        assert_ne!(base, text_hash(&text[..1_999]));
        // One piece is not the same as the bare sha256 of the text.
        assert_ne!(text_hash(b"abc"), hashv(&[b"abc"]).to_bytes());
    }

    /// The same vectors are in apps/api/story/pages/tests/pages.test.cjs: the driver and the program must agree.
    #[test]
    fn hashes_match_the_drivers() {
        let text: Vec<u8> = (0..2_000u32).map(|i| (i % 251) as u8).collect();
        let th = text_hash(&text);
        assert_eq!(
            hex(&th),
            "72be2ea4e6ab1b622b6faad9149aa547cbce61733a3a0a4739b1fc4112e44b99"
        );
        assert_eq!(
            hex(&next_head(&[0; 32], &sample(), &th)),
            "1ec0be70d5bb318a1859535140381e16148fe22b8c165148ba5f7a1f041cd08d"
        );
    }

    #[test]
    fn layout_offsets_match_the_documented_interface() {
        // Anchor serializes fields in declaration order with no padding.
        let mut page = sample();
        page.index = 12;
        let s = StoryRecord {
            admin: Pubkey::new_from_array([1; 32]),
            recorder: Pubkey::new_from_array([2; 32]),
            id: 3,
            page_count: 4,
            next_entry: 5,
            record_head: [6; 32],
            head: [7; 32],
            text_bytes: 8,
            last_posted_at: 9,
            last: sample(),
            last_text_hash: [10; 32],
            open: true,
            page,
            written: 11,
            text_hash: [13; 32],
            bump: 255,
            pending_admin: Pubkey::new_from_array([14; 32]),
        };
        let mut bytes = vec![0u8; 8];
        s.serialize(&mut bytes).unwrap();
        assert_eq!(&bytes[8..40], &[1; 32]);
        assert_eq!(&bytes[40..72], &[2; 32]);
        assert_eq!(&bytes[72..80], &3u64.to_le_bytes());
        assert_eq!(&bytes[80..88], &4u64.to_le_bytes());
        assert_eq!(&bytes[88..96], &5u64.to_le_bytes());
        assert_eq!(&bytes[96..128], &[6; 32]);
        assert_eq!(&bytes[128..160], &[7; 32]);
        assert_eq!(&bytes[160..168], &8u64.to_le_bytes());
        assert_eq!(&bytes[168..176], &9i64.to_le_bytes());
        assert_eq!(&bytes[176..312], &header_bytes(&sample())[..]);
        assert_eq!(&bytes[312..344], &[10; 32]);
        assert_eq!(bytes[344], 1);
        assert_eq!(&bytes[345..353], &12u64.to_le_bytes());
        assert_eq!(&bytes[481..485], &11u32.to_le_bytes());
        assert_eq!(&bytes[485..517], &[13; 32]);
        assert_eq!(bytes[517], 255);
        assert_eq!(&bytes[518..550], &[14; 32]);
        assert_eq!(bytes.len(), 550);
        assert_eq!(bytes.len(), 8 + StoryRecord::INIT_SPACE);
    }
}
