//! The model lane (docs/model-lane.md): an agent asks a model with one transaction, the node's
//! engine writes the whole reply away from the block loop, and a later block records it.
//!
//! Three parts, and they must stay in step:
//!
//! * **The lane program** ([`Entrypoint`]), built into the node at [`PROGRAM_ID`] as the System
//!   program is. It keeps conversations: it checks requests and holds fees, and nothing else.
//!   Solana programs reach it by CPI.
//! * **Answers in blocks** ([`apply_expired`], [`apply_answer`], called by `Rollup` after a block's
//!   transactions). A block lists the requests it expires and the answers it records; each must
//!   apply, or the block is invalid. Answers aren't transactions: they have no signer, and what
//!   makes one right is that running the model again gives the same reply (the node's job).
//! * **The lane root** ([`lane_root`]), which the block hash commits to (`neuron-block-v3`).
//!
//! # Accounts
//!
//! BYTE OFFSETS ARE AN INTERFACE: clients and the node read them directly.
//!
//! A **conversation**, at [`conversation_address`]`(owner, id)` (seeds `["conversation", owner,
//! id LE]`), owned by this program, `CONVERSATION_HEADER` bytes then `capacity` tokens:
//!
//! | offset | size | field |
//! |-------:|-----:|-------|
//! |      0 |    4 | magic `NLC1` |
//! |      4 |    1 | version (1) |
//! |      5 |    1 | status: 0 idle, 1 waiting |
//! |      6 |    1 | how the last answer ended: 0 none yet, 1 end of turn, 2 full, 3 its limit |
//! |      7 |    1 | the address's bump |
//! |      8 |   32 | owner: who may add words, ask, rewind, withdraw and close |
//! |     40 |   32 | model: a model placed at genesis, or added since (`crate::added`) |
//! |     72 |    8 | id |
//! |     80 |    4 | capacity: the most tokens it holds, at most the model's context |
//! |     84 |    4 | tokens held |
//! |     88 |    4 | answered: the tokens held after the last answer (fees count the ones after) |
//! |     92 |    4 | the model's vocabulary size |
//! |     96 |    4 | the model's BOS token: the first token of every conversation |
//! |    100 |    4 | `temp_q16` |
//! |    104 |    4 | `min_p_q16` |
//! |    108 |    4 | `repeat_q16` |
//! |    112 |    4 | `repeat_window` |
//! |    116 |    1 | level: 0 none stored (it reads as level 1), 1 level 0, 2 level 1 |
//! |    117 |    3 | zero |
//! |    120 |    8 | rng: the xorshift64* state, as in a session (`neuron_llm_core::layout::Session`) |
//! |    128 |    8 | request slot: the slot of the Ask it waits on |
//! |    136 |    4 | `max_new` of that Ask |
//! |    140 |    4 | read: the tokens that Ask pays to read (held minus answered) |
//! |    144 |    8 | held: lamports held for that Ask |
//! |    152 |    8 | the slot of the last answer |
//! |    160 |   32 | the last answer's work fingerprint |
//! |    192 |  4·n | tokens, u32 LE |
//!
//! Its lamports are the rent for its size, the fee held for a waiting Ask, and a balance: what
//! an answer didn't use, which the next Ask spends first, and Withdraw or Close return.
//!
//! A **model's terms**, at [`model_terms_address`]`(model)` (seeds `["model", model]`), made when the
//! lane starts for each model placed at genesis, and by the block that adds a model after that
//! (`MODEL_TERMS_LEN` bytes): magic `NLMD`, version (u32), the model, read price and write price
//! (lamports per token, u64 each), the model's vocabulary size, BOS token and context (u32 each),
//! zero (u32). No instruction writes one.
//!
//! The **rules**, at [`rules_address`] (seeds `["rules"]`), also from the lane's start: magic
//! `NLRU`, version (u32), expiry slots and the most positions a block's answers may hold (u64
//! each), zero (u64). Version 1 ends there (`RULES_LEN` bytes). Version 2 (`RULES_LEN_AUTHORITY`
//! bytes) goes on with the authority (32 bytes at `RULES_AUTHORITY`): the key that adds models to
//! the chain, or zeros once that has been given up. A version 1 lane has none and never will.
//!
//! The **levels** account, at [`levels_address`] (seeds `["levels"]`), owned by this program,
//! `LEVELS_LEN` bytes: magic `NLLV`, version (u32), the slot it starts at (u64). No instruction
//! writes it. A chain that has the lane gets it at a set slot (`Rollup::schedule_answer_levels`),
//! or at genesis, and until it exists nothing about the lane changes.
//!
//! The lane starts at genesis, or at a later slot of a chain that has been running without it
//! (`Rollup::schedule_model_lane`): these accounts are then part of that slot's block.
//!
//! # Instructions
//!
//! A tag byte, then fixed fields, little endian.
//!
//! | tag | instruction | data after the tag | accounts |
//! |----:|-------------|--------------------|----------|
//! |   0 | Open | id u64, capacity u32, temp_q16, min_p_q16, repeat_q16, repeat_window (u32 each), seed u64, then optionally a level u8 (0 or 1) | conversation (w), owner (w, s), the model's terms, System program, and with a level the levels account |
//! |   1 | Add | tokens, u32 each (at least one) | conversation (w), owner (s) |
//! |   2 | Ask | max_new u32, max_fee u64 | conversation (w), owner (w, s), the model's terms, System program |
//! |   3 | Cancel | | conversation (w), owner (s) |
//! |   4 | Rewind | tokens to keep, u32 | conversation (w), owner (s) |
//! |   5 | Withdraw | lamports u64 | conversation (w), owner (w, s) |
//! |   6 | Close | | conversation (w), owner (w, s) |
//! |   7 | Announce | sha256 (32), length, read price, write price, from slot (u64 each) | the model's record (w), authority (w, s), the rules, System program |
//! |   8 | Retract | | the model's record (w), authority (w, s), the rules |
//! |   9 | SetAuthority | u8: 1 hand it over, 0 give it up for good | the rules (w), authority (s), the new authority (s) when handed over |
//!
//! * **Open** creates the conversation (the owner pays its rent, and lamports already at the
//!   address count towards it) and seeds its rng as a session does (`seed` 0 becomes
//!   `0x9E37_79B9_7F4A_7C15`).
//! * A level says how many times the answers of a conversation are checked before a block
//!   records them (docs/checking-answers.md): 0 is a secret share of them, 1 is every one, on a
//!   card other than the one that wrote it. It is part of the conversation, and a conversation
//!   with none stored reads as level 1. An Open that names a level is accepted only from the slot
//!   the chain's **levels** account exists (see below); before it, such an Open is refused as
//!   malformed (`Malformed`, as any Open of a length the lane doesn't know always was, with the
//!   same compute units), and every Open is what it was.
//! * **Add**, while idle: the first token of a conversation is the model's BOS.
//! * **Ask**, while idle, with at least one token and room for `max_new`: holds read price × the
//!   tokens added since the last answer plus write price × `max_new`, refused above `max_fee`.
//!   The balance pays first; the owner pays the rest.
//! * **Cancel**, while waiting: the fee held goes back to the balance.
//! * **Rewind**, while idle: keeps the first n tokens (0 to all of them).
//! * **Withdraw**: lamports from the balance (never the rent or a fee held) to the owner.
//! * **Close**: every lamport to the owner, waiting or not. A request it was waiting on is
//!   dropped: no answer can apply to a conversation that's gone.
//! * **Announce**, **Retract** and **SetAuthority** are the authority's: `crate::added`.
//!
//! # Answers
//!
//! An answer applies only if its conversation is waiting on its `request_slot`, from an earlier
//! slot, and it agrees with that request: the tokens read are the request's, it writes at most
//! `max_new` tokens that fit and are in the vocabulary, and how it ended agrees with its length.
//! Applying it appends its tokens, sets the rng, charges read price × read plus write price ×
//! written (burned, as transaction fees are), returns the rest of the fee held to the balance
//! and sets the conversation idle. An expiry applies only to a request that has waited at least
//! the rules' expiry slots; it charges nothing.
//!
//! A request is known by `(conversation, request_slot)`, and what it asks can't change while it
//! waits: words can only be added while idle, and an Ask after a Cancel or a Close is in a later
//! slot than any block a node has read the request from.

use {
    crate::{
        added::{self, Announcement},
        rollup::rent_exempt_minimum,
    },
    sha2::{Digest, Sha256},
    solana_account::{AccountSharedData, ReadableAccount, WritableAccount},
    solana_instruction::{AccountMeta, Instruction},
    solana_instruction_error::InstructionError,
    solana_program_runtime::{declare_process_instruction, invoke_context::InvokeContext},
    solana_pubkey::Pubkey,
    solana_sdk_ids::system_program,
    solana_svm_log_collector::ic_msg,
};

/// The lane program's address.
pub const PROGRAM_ID: Pubkey =
    Pubkey::from_str_const("NeuronLane111111111111111111111111111111111");
pub const PROGRAM_NAME: &str = "neuron_lane_program";

pub const CONVERSATION_SEED: &[u8] = b"conversation";
pub const MODEL_SEED: &[u8] = b"model";
pub const RULES_SEED: &[u8] = b"rules";

pub const CONVERSATION_MAGIC: [u8; 4] = *b"NLC1";
pub const MODEL_TERMS_MAGIC: [u8; 4] = *b"NLMD";
pub const RULES_MAGIC: [u8; 4] = *b"NLRU";
pub const VERSION: u8 = 1;
pub const CONVERSATION_HEADER: usize = 192;
pub const MODEL_TERMS_LEN: usize = 72;
pub const RULES_LEN: usize = 32;
pub const LEVELS_SEED: &[u8] = b"levels";
pub const LEVELS_MAGIC: [u8; 4] = *b"NLLV";
pub const LEVELS_LEN: usize = 16;
pub const LEVEL_OFFSET: usize = 116;
pub const MAX_LEVEL: u8 = 1;
pub const DEFAULT_LEVEL: u8 = 1;
/// The rules of a lane with an authority (version 2).
pub const RULES_LEN_AUTHORITY: usize = 64;
/// Where version 2 of the rules keeps the authority.
pub const RULES_AUTHORITY: usize = 32;
const RULES_VERSION_AUTHORITY: u32 = 2;

/// How the last answer ended (the session's `DONE_*` codes).
pub const ENDED_NONE: u8 = 0;
pub const ENDED_TURN: u8 = 1;
pub const ENDED_FULL: u8 = 2;
pub const ENDED_LIMIT: u8 = 3;

/// The repetition penalty looks at most this many recent tokens (`neuron_llm_core::forward`).
pub const MAX_REPEAT_WINDOW: u32 = neuron_llm_core::forward::MAX_REPEAT_WINDOW as u32;

/// Compute units every instruction costs, before the System program's own when it calls it.
pub const COMPUTE_UNITS: u64 = 2_000;
/// Add also pays one compute unit for every this-many tokens.
pub const TOKENS_PER_COMPUTE_UNIT: u64 = 4;

/// Errors of the lane program (`InstructionError::Custom`).
#[repr(u32)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LaneError {
    /// The instruction data isn't one of the instructions, or a length is wrong.
    Malformed = 0,
    /// The conversation isn't at its owner's address for its id.
    WrongAddress = 1,
    /// The account isn't a conversation of this program.
    NotAConversation = 2,
    /// The signer isn't the conversation's owner.
    NotOwner = 3,
    /// The conversation is waiting on an answer: Cancel first.
    Waiting = 4,
    /// The conversation isn't waiting on an answer.
    NotWaiting = 5,
    /// The account isn't the terms of a model on the lane, or not of this conversation's model.
    NoModel = 6,
    /// A capacity of 0, or over the model's context.
    BadCapacity = 7,
    /// `min_p_q16` over 1.0, or a repetition window over `MAX_REPEAT_WINDOW`.
    BadSampling = 8,
    /// More tokens than the conversation holds.
    TooManyTokens = 9,
    /// A token outside the vocabulary, or a first token that isn't BOS.
    BadToken = 10,
    /// Ask on an empty conversation, with `max_new` 0, or with no room for `max_new` more.
    BadAsk = 11,
    /// The fee to hold is more than `max_fee`.
    FeeTooHigh = 12,
    /// Withdraw of more than the balance.
    NotEnoughBalance = 13,
    /// Open at an address that already holds an account.
    AlreadyOpen = 14,
    /// Rewind past the tokens held.
    BadRewind = 15,
    /// The System program isn't the account the instruction names for it.
    NotSystemProgram = 16,
    /// The signer isn't the lane's authority, or the lane has none.
    NotAuthority = 17,
    /// Announce of an impossible length, or for a slot that isn't after this one.
    BadAnnouncement = 18,
    /// Announce of a model already announced or live.
    AlreadyAnnounced = 19,
    /// Retract of something that isn't an announced model, or of one that is live.
    NotAnnounced = 20,
}

impl From<LaneError> for InstructionError {
    fn from(e: LaneError) -> Self {
        InstructionError::Custom(e as u32)
    }
}

fn sha256(parts: &[&[u8]]) -> [u8; 32] {
    let mut h = Sha256::new();
    for p in parts {
        h.update(p);
    }
    h.finalize().into()
}

pub(crate) fn rd_u32(b: &[u8], o: usize) -> u32 {
    u32::from_le_bytes(b[o..o + 4].try_into().unwrap())
}
pub(crate) fn rd_u64(b: &[u8], o: usize) -> u64 {
    u64::from_le_bytes(b[o..o + 8].try_into().unwrap())
}
pub(crate) fn wr_u32(b: &mut [u8], o: usize, v: u32) {
    b[o..o + 4].copy_from_slice(&v.to_le_bytes());
}
pub(crate) fn wr_u64(b: &mut [u8], o: usize, v: u64) {
    b[o..o + 8].copy_from_slice(&v.to_le_bytes());
}

// ----- addresses -----

/// A conversation's address and bump.
pub fn conversation_address(owner: &Pubkey, id: u64) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[CONVERSATION_SEED, owner.as_ref(), &id.to_le_bytes()],
        &PROGRAM_ID,
    )
}

/// Where a model's terms are.
pub fn model_terms_address(model: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[MODEL_SEED, model.as_ref()], &PROGRAM_ID).0
}

/// Where the rules are.
pub fn rules_address() -> Pubkey {
    Pubkey::find_program_address(&[RULES_SEED], &PROGRAM_ID).0
}

/// Where the levels account is.
pub fn levels_address() -> Pubkey {
    Pubkey::find_program_address(&[LEVELS_SEED], &PROGRAM_ID).0
}

/// The levels account of a chain whose Open takes a level from slot `from`.
pub fn levels_account(from: u64) -> (Pubkey, AccountSharedData) {
    let mut d = vec![0u8; LEVELS_LEN];
    d[0..4].copy_from_slice(&LEVELS_MAGIC);
    wr_u32(&mut d, 4, VERSION as u32);
    wr_u64(&mut d, 8, from);
    (levels_address(), program_account(&d))
}

/// An account that is only lamports: owned by the System program, with no data.
pub fn is_plain_system_account(account: &AccountSharedData) -> bool {
    *account.owner() == system_program::id() && account.data().is_empty()
}

fn has_levels(ctx: &InvokeContext) -> Result<bool, InstructionError> {
    let ic = ctx.transaction_context.get_current_instruction_context()?;
    if ic.check_number_of_instruction_accounts(5).is_err() {
        return Ok(false);
    }
    let account = ic.try_borrow_instruction_account(4)?;
    Ok(is_levels(
        account.get_key(),
        account.get_owner(),
        account.get_data(),
    ))
}

fn is_levels(key: &Pubkey, owner: &Pubkey, data: &[u8]) -> bool {
    *key == levels_address()
        && *owner == PROGRAM_ID
        && data.len() == LEVELS_LEN
        && data[0..4] == LEVELS_MAGIC
}

/// A conversation's size for `capacity` tokens.
pub fn conversation_len(capacity: u32) -> usize {
    CONVERSATION_HEADER + 4 * capacity as usize
}

// ----- accounts -----

/// The lane's rules, from its start.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rules {
    /// A request still waiting after this many slots may be expired, and refunded in full.
    pub expiry_slots: u64,
    /// The most positions (tokens read plus written) one block's answers may hold.
    pub max_positions: u64,
    /// The key that adds models to the chain (`crate::added`). `None`: none can be added.
    pub authority: Option<Pubkey>,
}

impl Rules {
    pub fn pack(&self) -> Vec<u8> {
        let mut d = vec![
            0u8;
            if self.authority.is_some() {
                RULES_LEN_AUTHORITY
            } else {
                RULES_LEN
            }
        ];
        d[0..4].copy_from_slice(&RULES_MAGIC);
        wr_u32(
            &mut d,
            4,
            if self.authority.is_some() {
                RULES_VERSION_AUTHORITY
            } else {
                VERSION as u32
            },
        );
        wr_u64(&mut d, 8, self.expiry_slots);
        wr_u64(&mut d, 16, self.max_positions);
        if let Some(a) = &self.authority {
            d[RULES_AUTHORITY..RULES_AUTHORITY + 32].copy_from_slice(a.as_ref());
        }
        d
    }

    pub fn unpack(d: &[u8]) -> Option<Rules> {
        if d.len() < RULES_LEN || d[0..4] != RULES_MAGIC {
            return None;
        }
        let authority = match (rd_u32(d, 4), d.len()) {
            (v, RULES_LEN) if v == VERSION as u32 => None,
            (RULES_VERSION_AUTHORITY, RULES_LEN_AUTHORITY) => {
                let key: [u8; 32] = d[RULES_AUTHORITY..RULES_AUTHORITY + 32].try_into().unwrap();
                (key != [0; 32]).then(|| Pubkey::new_from_array(key))
            }
            _ => return None,
        };
        Some(Rules {
            expiry_slots: rd_u64(d, 8),
            max_positions: rd_u64(d, 16),
            authority,
        })
    }

    /// The rules, as an account of the lane program's.
    pub fn of(account: &AccountSharedData) -> Option<Rules> {
        (*account.owner() == PROGRAM_ID)
            .then(|| Rules::unpack(account.data()))
            .flatten()
    }
}

/// What a model on the lane costs, and what the program checks tokens against.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ModelTerms {
    pub model: Pubkey,
    /// Lamports per token read and per token written.
    pub read_price: u64,
    pub write_price: u64,
    pub vocab: u32,
    pub bos: u32,
    /// The model's context: the most tokens a conversation of it can hold.
    pub context: u32,
}

impl ModelTerms {
    pub fn pack(&self) -> Vec<u8> {
        let mut d = vec![0u8; MODEL_TERMS_LEN];
        d[0..4].copy_from_slice(&MODEL_TERMS_MAGIC);
        wr_u32(&mut d, 4, VERSION as u32);
        d[8..40].copy_from_slice(self.model.as_ref());
        wr_u64(&mut d, 40, self.read_price);
        wr_u64(&mut d, 48, self.write_price);
        wr_u32(&mut d, 56, self.vocab);
        wr_u32(&mut d, 60, self.bos);
        wr_u32(&mut d, 64, self.context);
        d
    }

    pub fn unpack(d: &[u8]) -> Option<ModelTerms> {
        if d.len() != MODEL_TERMS_LEN
            || d[0..4] != MODEL_TERMS_MAGIC
            || rd_u32(d, 4) != VERSION as u32
        {
            return None;
        }
        Some(ModelTerms {
            model: Pubkey::new_from_array(d[8..40].try_into().unwrap()),
            read_price: rd_u64(d, 40),
            write_price: rd_u64(d, 48),
            vocab: rd_u32(d, 56),
            bos: rd_u32(d, 60),
            context: rd_u32(d, 64),
        })
    }

    /// The terms at `key`, if that is where the terms of the model they name belong.
    pub fn at(key: &Pubkey, owner: &Pubkey, data: &[u8]) -> Option<ModelTerms> {
        let terms = (*owner == PROGRAM_ID)
            .then(|| ModelTerms::unpack(data))
            .flatten()?;
        (model_terms_address(&terms.model) == *key).then_some(terms)
    }
}

/// The accounts a chain with the lane starts it with: the rules, and each model's terms.
pub fn accounts(rules: &Rules, models: &[ModelTerms]) -> Vec<(Pubkey, AccountSharedData)> {
    let mut out = vec![(rules_address(), program_account(&rules.pack()))];
    out.extend(models.iter().map(terms_account));
    out
}

/// Where a model's terms are, and the account.
pub(crate) fn terms_account(terms: &ModelTerms) -> (Pubkey, AccountSharedData) {
    (
        model_terms_address(&terms.model),
        program_account(&terms.pack()),
    )
}

fn program_account(data: &[u8]) -> AccountSharedData {
    let mut a = AccountSharedData::new_with_data(
        rent_exempt_minimum(data.len()),
        vec![0; data.len()],
        &PROGRAM_ID,
    );
    a.data_as_mut_slice().copy_from_slice(data);
    a
}

/// A conversation, decoded.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Conversation {
    pub waiting: bool,
    pub last_ended: u8,
    pub bump: u8,
    pub owner: Pubkey,
    pub model: Pubkey,
    pub id: u64,
    pub capacity: u32,
    pub answered: u32,
    pub vocab: u32,
    pub bos: u32,
    pub temp_q16: u32,
    pub min_p_q16: u32,
    pub repeat_q16: u32,
    pub repeat_window: u32,
    pub rng: u64,
    pub request_slot: u64,
    pub max_new: u32,
    pub read: u32,
    pub held: u64,
    pub last_answer_slot: u64,
    pub last_fingerprint: [u8; 32],
    pub level: Option<u8>,
    pub tokens: Vec<u32>,
}

impl Conversation {
    /// How many times its answers are checked: 0 or 1, and 1 when none was stored.
    pub fn level(&self) -> u8 {
        self.level.unwrap_or(DEFAULT_LEVEL)
    }

    /// The conversation in `data`, if it is one.
    pub fn unpack(d: &[u8]) -> Option<Conversation> {
        if d.len() < CONVERSATION_HEADER || d[0..4] != CONVERSATION_MAGIC || d[4] != VERSION {
            return None;
        }
        let capacity = rd_u32(d, 80);
        let n = rd_u32(d, 84);
        if d.len() != conversation_len(capacity) || n > capacity || d[LEVEL_OFFSET] > MAX_LEVEL + 1
        {
            return None;
        }
        Some(Conversation {
            waiting: d[5] == 1,
            last_ended: d[6],
            bump: d[7],
            owner: Pubkey::new_from_array(d[8..40].try_into().unwrap()),
            model: Pubkey::new_from_array(d[40..72].try_into().unwrap()),
            id: rd_u64(d, 72),
            capacity,
            answered: rd_u32(d, 88),
            vocab: rd_u32(d, 92),
            bos: rd_u32(d, 96),
            temp_q16: rd_u32(d, 100),
            min_p_q16: rd_u32(d, 104),
            repeat_q16: rd_u32(d, 108),
            repeat_window: rd_u32(d, 112),
            rng: rd_u64(d, 120),
            request_slot: rd_u64(d, 128),
            max_new: rd_u32(d, 136),
            read: rd_u32(d, 140),
            held: rd_u64(d, 144),
            last_answer_slot: rd_u64(d, 152),
            last_fingerprint: d[160..192].try_into().unwrap(),
            level: d[LEVEL_OFFSET].checked_sub(1),
            tokens: (0..n as usize)
                .map(|i| rd_u32(d, CONVERSATION_HEADER + 4 * i))
                .collect(),
        })
    }

    /// The conversation in an account of the lane program's.
    pub fn of(account: &AccountSharedData) -> Option<Conversation> {
        (*account.owner() == PROGRAM_ID)
            .then(|| Conversation::unpack(account.data()))
            .flatten()
    }

    /// Writes it over `d`, a conversation's bytes of the same capacity: every header field, the
    /// tokens held, and zeros after them.
    pub fn pack_into(&self, d: &mut [u8]) {
        debug_assert_eq!(d.len(), conversation_len(self.capacity));
        d[..CONVERSATION_HEADER].fill(0);
        d[0..4].copy_from_slice(&CONVERSATION_MAGIC);
        d[4] = VERSION;
        d[5] = self.waiting as u8;
        d[6] = self.last_ended;
        d[7] = self.bump;
        d[8..40].copy_from_slice(self.owner.as_ref());
        d[40..72].copy_from_slice(self.model.as_ref());
        wr_u64(d, 72, self.id);
        wr_u32(d, 80, self.capacity);
        wr_u32(d, 84, self.tokens.len() as u32);
        wr_u32(d, 88, self.answered);
        wr_u32(d, 92, self.vocab);
        wr_u32(d, 96, self.bos);
        wr_u32(d, 100, self.temp_q16);
        wr_u32(d, 104, self.min_p_q16);
        wr_u32(d, 108, self.repeat_q16);
        wr_u32(d, 112, self.repeat_window);
        d[LEVEL_OFFSET] = self.level.map_or(0, |level| level + 1);
        wr_u64(d, 120, self.rng);
        wr_u64(d, 128, self.request_slot);
        wr_u32(d, 136, self.max_new);
        wr_u32(d, 140, self.read);
        wr_u64(d, 144, self.held);
        wr_u64(d, 152, self.last_answer_slot);
        d[160..192].copy_from_slice(&self.last_fingerprint);
        for (i, t) in self.tokens.iter().enumerate() {
            wr_u32(d, CONVERSATION_HEADER + 4 * i, *t);
        }
        d[CONVERSATION_HEADER + 4 * self.tokens.len()..].fill(0);
    }

    /// Lamports beyond the rent for `data_len` bytes and the fee held.
    pub fn balance(&self, lamports: u64, data_len: usize) -> u64 {
        lamports
            .saturating_sub(rent_exempt_minimum(data_len))
            .saturating_sub(self.held)
    }
}

// ----- instructions -----

/// How a conversation's tokens are drawn (as a session's: `neuron_llm_core::layout::Sampling`
/// and the repetition penalty of `SessionShape`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Sampling {
    pub temp_q16: u32,
    pub min_p_q16: u32,
    pub repeat_q16: u32,
    pub repeat_window: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Parsed {
    Open {
        id: u64,
        capacity: u32,
        sampling: Sampling,
        seed: u64,
        level: Option<u8>,
    },
    Add {
        tokens: Vec<u32>,
    },
    Ask {
        max_new: u32,
        max_fee: u64,
    },
    Cancel,
    Rewind {
        keep: u32,
    },
    Withdraw {
        lamports: u64,
    },
    Close,
    Announce(Announcement),
    Retract,
    SetAuthority {
        hand_over: bool,
    },
}

fn parse(d: &[u8]) -> Result<Parsed, &'static str> {
    let (&tag, rest) = d.split_first().ok_or("no instruction tag")?;
    let fixed = |len: usize| {
        if rest.len() == len {
            Ok(())
        } else {
            Err("wrong length for this instruction")
        }
    };
    Ok(match tag {
        0 => {
            let level = match rest.len() {
                36 => None,
                37 if rest[36] <= MAX_LEVEL => Some(rest[36]),
                37 => return Err("a level is 0 or 1"),
                _ => return Err("wrong length for this instruction"),
            };
            Parsed::Open {
                level,
                id: rd_u64(rest, 0),
                capacity: rd_u32(rest, 8),
                sampling: Sampling {
                    temp_q16: rd_u32(rest, 12),
                    min_p_q16: rd_u32(rest, 16),
                    repeat_q16: rd_u32(rest, 20),
                    repeat_window: rd_u32(rest, 24),
                },
                seed: rd_u64(rest, 28),
            }
        }
        1 => {
            if rest.is_empty() || rest.len() % 4 != 0 {
                return Err("Add takes one or more tokens of 4 bytes each");
            }
            Parsed::Add {
                tokens: rest
                    .chunks(4)
                    .map(|c| u32::from_le_bytes(c.try_into().unwrap()))
                    .collect(),
            }
        }
        2 => {
            fixed(12)?;
            Parsed::Ask {
                max_new: rd_u32(rest, 0),
                max_fee: rd_u64(rest, 4),
            }
        }
        3 => {
            fixed(0)?;
            Parsed::Cancel
        }
        4 => {
            fixed(4)?;
            Parsed::Rewind {
                keep: rd_u32(rest, 0),
            }
        }
        5 => {
            fixed(8)?;
            Parsed::Withdraw {
                lamports: rd_u64(rest, 0),
            }
        }
        6 => {
            fixed(0)?;
            Parsed::Close
        }
        7 => {
            fixed(Announcement::LEN)?;
            Parsed::Announce(Announcement::unpack(rest))
        }
        8 => {
            fixed(0)?;
            Parsed::Retract
        }
        9 => {
            fixed(1)?;
            match rest[0] {
                0 | 1 => Parsed::SetAuthority {
                    hand_over: rest[0] == 1,
                },
                _ => return Err("SetAuthority takes 1 (hand it over) or 0 (give it up)"),
            }
        }
        _ => return Err("unknown instruction tag"),
    })
}

/// Builders for clients.
pub mod instruction {
    use super::*;

    fn with(owner_writable: bool, owner: &Pubkey, conversation: &Pubkey) -> Vec<AccountMeta> {
        let owner = if owner_writable {
            AccountMeta::new(*owner, true)
        } else {
            AccountMeta::new_readonly(*owner, true)
        };
        vec![AccountMeta::new(*conversation, false), owner]
    }

    pub fn open(
        owner: &Pubkey,
        model: &Pubkey,
        id: u64,
        capacity: u32,
        sampling: Sampling,
        seed: u64,
    ) -> Instruction {
        open_with(owner, model, id, capacity, sampling, seed, None)
    }

    /// An Open that names a level (0 or 1). A chain takes it only from the slot its levels
    /// account exists.
    pub fn open_at_level(
        owner: &Pubkey,
        model: &Pubkey,
        id: u64,
        capacity: u32,
        sampling: Sampling,
        seed: u64,
        level: u8,
    ) -> Instruction {
        open_with(owner, model, id, capacity, sampling, seed, Some(level))
    }

    fn open_with(
        owner: &Pubkey,
        model: &Pubkey,
        id: u64,
        capacity: u32,
        sampling: Sampling,
        seed: u64,
        level: Option<u8>,
    ) -> Instruction {
        let mut data = vec![0u8];
        data.extend_from_slice(&id.to_le_bytes());
        for v in [
            capacity,
            sampling.temp_q16,
            sampling.min_p_q16,
            sampling.repeat_q16,
            sampling.repeat_window,
        ] {
            data.extend_from_slice(&v.to_le_bytes());
        }
        data.extend_from_slice(&seed.to_le_bytes());
        data.extend(level);
        let mut accounts = with(true, owner, &conversation_address(owner, id).0);
        accounts.push(AccountMeta::new_readonly(model_terms_address(model), false));
        accounts.push(AccountMeta::new_readonly(system_program::id(), false));
        if level.is_some() {
            accounts.push(AccountMeta::new_readonly(levels_address(), false));
        }
        Instruction {
            program_id: PROGRAM_ID,
            accounts,
            data,
        }
    }

    pub fn add(owner: &Pubkey, conversation: &Pubkey, tokens: &[u32]) -> Instruction {
        let mut data = vec![1u8];
        for t in tokens {
            data.extend_from_slice(&t.to_le_bytes());
        }
        Instruction {
            program_id: PROGRAM_ID,
            accounts: with(false, owner, conversation),
            data,
        }
    }

    pub fn ask(
        owner: &Pubkey,
        conversation: &Pubkey,
        model: &Pubkey,
        max_new: u32,
        max_fee: u64,
    ) -> Instruction {
        let mut data = vec![2u8];
        data.extend_from_slice(&max_new.to_le_bytes());
        data.extend_from_slice(&max_fee.to_le_bytes());
        let mut accounts = with(true, owner, conversation);
        accounts.push(AccountMeta::new_readonly(model_terms_address(model), false));
        accounts.push(AccountMeta::new_readonly(system_program::id(), false));
        Instruction {
            program_id: PROGRAM_ID,
            accounts,
            data,
        }
    }

    pub fn cancel(owner: &Pubkey, conversation: &Pubkey) -> Instruction {
        Instruction {
            program_id: PROGRAM_ID,
            accounts: with(false, owner, conversation),
            data: vec![3],
        }
    }

    pub fn rewind(owner: &Pubkey, conversation: &Pubkey, keep: u32) -> Instruction {
        let mut data = vec![4u8];
        data.extend_from_slice(&keep.to_le_bytes());
        Instruction {
            program_id: PROGRAM_ID,
            accounts: with(false, owner, conversation),
            data,
        }
    }

    pub fn withdraw(owner: &Pubkey, conversation: &Pubkey, lamports: u64) -> Instruction {
        let mut data = vec![5u8];
        data.extend_from_slice(&lamports.to_le_bytes());
        Instruction {
            program_id: PROGRAM_ID,
            accounts: with(true, owner, conversation),
            data,
        }
    }

    pub fn close(owner: &Pubkey, conversation: &Pubkey) -> Instruction {
        Instruction {
            program_id: PROGRAM_ID,
            accounts: with(true, owner, conversation),
            data: vec![6],
        }
    }

    /// Say which model is coming: signed by the lane's authority, which pays for its record.
    pub fn announce(authority: &Pubkey, model: &Announcement) -> Instruction {
        let mut data = vec![7u8];
        data.extend_from_slice(&model.pack());
        let mut accounts = with(true, authority, &added::model_address(&model.sha256));
        accounts.push(AccountMeta::new_readonly(rules_address(), false));
        accounts.push(AccountMeta::new_readonly(system_program::id(), false));
        Instruction {
            program_id: PROGRAM_ID,
            accounts,
            data,
        }
    }

    /// Take an announcement back, before the model is live.
    pub fn retract(authority: &Pubkey, model: &Pubkey) -> Instruction {
        let mut accounts = with(true, authority, model);
        accounts.push(AccountMeta::new_readonly(rules_address(), false));
        Instruction {
            program_id: PROGRAM_ID,
            accounts,
            data: vec![8],
        }
    }

    /// Hand the authority to `new`, which signs too, or (`None`) give it up for good: no model
    /// can be added after that.
    pub fn set_authority(authority: &Pubkey, new: Option<&Pubkey>) -> Instruction {
        let mut accounts = vec![
            AccountMeta::new(rules_address(), false),
            AccountMeta::new_readonly(*authority, true),
        ];
        accounts.extend(new.map(|n| AccountMeta::new_readonly(*n, true)));
        Instruction {
            program_id: PROGRAM_ID,
            accounts,
            data: vec![9, new.is_some() as u8],
        }
    }
}

// ----- the builtin program -----

declare_process_instruction!(Entrypoint, COMPUTE_UNITS, |invoke_context| {
    process(invoke_context)
});

fn process(ctx: &mut InvokeContext) -> Result<(), InstructionError> {
    let parsed = {
        let ic = ctx.transaction_context.get_current_instruction_context()?;
        match parse(ic.get_instruction_data()) {
            Ok(p) => p,
            Err(e) => {
                ic_msg!(ctx, "Model lane: {}", e);
                return Err(LaneError::Malformed.into());
            }
        }
    };
    // Before the levels account exists an Open that names a level is what it always was, an
    // instruction of the wrong length: refused as malformed, so a block from before the levels
    // slot replays to the same outcome (and the same transactions root) as it did.
    if let Parsed::Open { level: Some(_), .. } = parsed {
        if !has_levels(ctx)? {
            ic_msg!(
                ctx,
                "Model lane: wrong length for this instruction (this chain doesn't take a level in Open yet)"
            );
            return Err(LaneError::Malformed.into());
        }
    }
    // A lane made before models could be added has rules without a place for an authority, and
    // there these are still what they were: not instructions at all.
    let rules = match parsed {
        Parsed::Announce(_) | Parsed::Retract => Some(2),
        Parsed::SetAuthority { .. } => Some(0),
        _ => None,
    };
    if let Some(i) = rules.filter(|&i| !added::can_add(ctx, i)) {
        ic_msg!(
            ctx,
            "Model lane: account {} isn't the rules of a lane that models can be added to",
            i
        );
        return Err(LaneError::Malformed.into());
    }
    match parsed {
        Parsed::Open {
            id,
            capacity,
            sampling,
            seed,
            level,
        } => open(ctx, id, capacity, sampling, seed, level),
        Parsed::Add { tokens } => {
            ctx.consume_checked((tokens.len() as u64).div_ceil(TOKENS_PER_COMPUTE_UNIT))
                .map_err(|_| InstructionError::ComputationalBudgetExceeded)?;
            change(ctx, |ctx, c, _| {
                idle(ctx, c)?;
                if c.tokens.len() + tokens.len() > c.capacity as usize {
                    ic_msg!(
                        ctx,
                        "Model lane: {} more tokens don't fit ({} of {} held)",
                        tokens.len(),
                        c.tokens.len(),
                        c.capacity
                    );
                    return Err(LaneError::TooManyTokens.into());
                }
                if tokens.iter().any(|&t| t >= c.vocab) {
                    ic_msg!(
                        ctx,
                        "Model lane: a token outside the model's vocabulary of {}",
                        c.vocab
                    );
                    return Err(LaneError::BadToken.into());
                }
                if c.tokens.is_empty() && tokens[0] != c.bos {
                    ic_msg!(
                        ctx,
                        "Model lane: a conversation starts with the model's BOS token, {}",
                        c.bos
                    );
                    return Err(LaneError::BadToken.into());
                }
                c.tokens.extend_from_slice(&tokens);
                Ok(())
            })
        }
        Parsed::Ask { max_new, max_fee } => ask(ctx, max_new, max_fee),
        Parsed::Cancel => change(ctx, |ctx, c, _| {
            if !c.waiting {
                ic_msg!(
                    ctx,
                    "Model lane: the conversation isn't waiting on an answer"
                );
                return Err(LaneError::NotWaiting.into());
            }
            clear_request(c);
            Ok(())
        }),
        Parsed::Rewind { keep } => change(ctx, |ctx, c, _| {
            idle(ctx, c)?;
            if keep as usize > c.tokens.len() {
                ic_msg!(
                    ctx,
                    "Model lane: can't keep {keep} tokens of {}",
                    c.tokens.len()
                );
                return Err(LaneError::BadRewind.into());
            }
            c.tokens.truncate(keep as usize);
            c.answered = c.answered.min(keep);
            Ok(())
        }),
        Parsed::Withdraw { lamports } => withdraw(ctx, lamports),
        Parsed::Close => close(ctx),
        Parsed::Announce(a) => added::announce(ctx, a),
        Parsed::Retract => added::retract(ctx),
        Parsed::SetAuthority { hand_over } => added::set_authority(ctx, hand_over),
    }
}

fn idle(ctx: &InvokeContext, c: &Conversation) -> Result<(), InstructionError> {
    if c.waiting {
        ic_msg!(
            ctx,
            "Model lane: the conversation is waiting on an answer (Cancel first)"
        );
        return Err(LaneError::Waiting.into());
    }
    Ok(())
}

fn clear_request(c: &mut Conversation) {
    c.waiting = false;
    c.request_slot = 0;
    c.max_new = 0;
    c.read = 0;
    c.held = 0;
}

/// The conversation (account 0) and its owner (account 1, a signer), checked.
fn load(ctx: &InvokeContext) -> Result<(Conversation, Pubkey, u64, usize), InstructionError> {
    let ic = ctx.transaction_context.get_current_instruction_context()?;
    ic.check_number_of_instruction_accounts(2)?;
    if !ic.is_instruction_account_signer(1)? {
        ic_msg!(ctx, "Model lane: the owner must sign");
        return Err(InstructionError::MissingRequiredSignature);
    }
    let signer = *ic.get_key_of_instruction_account(1)?;
    let account = ic.try_borrow_instruction_account(0)?;
    let parsed = (*account.get_owner() == PROGRAM_ID)
        .then(|| Conversation::unpack(account.get_data()))
        .flatten();
    let Some(c) = parsed else {
        ic_msg!(
            ctx,
            "Model lane: {} isn't a conversation",
            account.get_key()
        );
        return Err(LaneError::NotAConversation.into());
    };
    if c.owner != signer {
        ic_msg!(ctx, "Model lane: {} doesn't own the conversation", signer);
        return Err(LaneError::NotOwner.into());
    }
    Ok((c, signer, account.get_lamports(), account.get_data().len()))
}

/// Writes the conversation back over account 0.
fn store(ctx: &InvokeContext, c: &Conversation) -> Result<(), InstructionError> {
    let ic = ctx.transaction_context.get_current_instruction_context()?;
    let mut account = ic.try_borrow_instruction_account(0)?;
    c.pack_into(account.get_data_mut()?);
    Ok(())
}

/// Load, change, store: for the instructions that touch only the conversation.
fn change(
    ctx: &mut InvokeContext,
    f: impl FnOnce(&InvokeContext, &mut Conversation, u64) -> Result<(), InstructionError>,
) -> Result<(), InstructionError> {
    let (mut c, _, lamports, _) = load(ctx)?;
    f(ctx, &mut c, lamports)?;
    store(ctx, &c)
}

/// The model's terms (account 2), which must be those of `model` when given.
fn terms(ctx: &InvokeContext, model: Option<&Pubkey>) -> Result<ModelTerms, InstructionError> {
    let ic = ctx.transaction_context.get_current_instruction_context()?;
    ic.check_number_of_instruction_accounts(4)?;
    if *ic.get_key_of_instruction_account(3)? != system_program::id() {
        ic_msg!(ctx, "Model lane: account 3 must be the System program");
        return Err(LaneError::NotSystemProgram.into());
    }
    let account = ic.try_borrow_instruction_account(2)?;
    match ModelTerms::at(account.get_key(), account.get_owner(), account.get_data()) {
        Some(t) if model.is_none_or(|m| *m == t.model) => Ok(t),
        _ => {
            ic_msg!(
                ctx,
                "Model lane: {} isn't the terms of {}",
                account.get_key(),
                model.map_or("a model on the lane".into(), |m| m.to_string())
            );
            Err(LaneError::NoModel.into())
        }
    }
}

pub(crate) fn transfer(
    ctx: &mut InvokeContext,
    from: &Pubkey,
    to: &Pubkey,
    lamports: u64,
) -> Result<(), InstructionError> {
    if lamports == 0 {
        return Ok(());
    }
    ctx.native_invoke_signed(
        solana_system_interface::instruction::transfer(from, to, lamports),
        &[],
    )
}

fn open(
    ctx: &mut InvokeContext,
    id: u64,
    capacity: u32,
    sampling: Sampling,
    seed: u64,
    level: Option<u8>,
) -> Result<(), InstructionError> {
    let terms = terms(ctx, None)?;
    let (key, owner, lamports) = {
        let ic = ctx.transaction_context.get_current_instruction_context()?;
        if !ic.is_instruction_account_signer(1)? {
            ic_msg!(ctx, "Model lane: the owner must sign");
            return Err(InstructionError::MissingRequiredSignature);
        }
        let owner = *ic.get_key_of_instruction_account(1)?;
        let account = ic.try_borrow_instruction_account(0)?;
        if *account.get_owner() != system_program::id() || !account.get_data().is_empty() {
            ic_msg!(
                ctx,
                "Model lane: {} already holds an account",
                account.get_key()
            );
            return Err(LaneError::AlreadyOpen.into());
        }
        (*account.get_key(), owner, account.get_lamports())
    };
    let (address, bump) = conversation_address(&owner, id);
    if key != address {
        ic_msg!(
            ctx,
            "Model lane: conversation {} of {} is at {}, not {}",
            id,
            owner,
            address,
            key
        );
        return Err(LaneError::WrongAddress.into());
    }
    if capacity == 0 || capacity > terms.context {
        ic_msg!(
            ctx,
            "Model lane: a capacity of {capacity}; the model holds 1 to {}",
            terms.context
        );
        return Err(LaneError::BadCapacity.into());
    }
    if sampling.min_p_q16 > 1 << 16 || sampling.repeat_window > MAX_REPEAT_WINDOW {
        ic_msg!(
            ctx,
            "Model lane: min_p is at most 1.0 (65536) and the repetition window at most {}",
            MAX_REPEAT_WINDOW
        );
        return Err(LaneError::BadSampling.into());
    }
    let len = conversation_len(capacity);
    transfer(
        ctx,
        &owner,
        &key,
        rent_exempt_minimum(len).saturating_sub(lamports),
    )?;
    let seeds: &[&[u8]] = &[
        CONVERSATION_SEED,
        owner.as_ref(),
        &id.to_le_bytes(),
        &[bump],
    ];
    ctx.native_invoke_signed(
        solana_system_interface::instruction::allocate(&key, len as u64),
        &[seeds],
    )?;
    ctx.native_invoke_signed(
        solana_system_interface::instruction::assign(&key, &PROGRAM_ID),
        &[seeds],
    )?;
    let c = Conversation {
        waiting: false,
        last_ended: ENDED_NONE,
        bump,
        owner,
        model: terms.model,
        id,
        capacity,
        answered: 0,
        vocab: terms.vocab,
        bos: terms.bos,
        temp_q16: sampling.temp_q16,
        min_p_q16: sampling.min_p_q16,
        repeat_q16: sampling.repeat_q16,
        repeat_window: sampling.repeat_window,
        // xorshift needs a non-zero state, as in a session.
        rng: if seed == 0 {
            0x9E37_79B9_7F4A_7C15
        } else {
            seed
        },
        request_slot: 0,
        max_new: 0,
        read: 0,
        held: 0,
        last_answer_slot: 0,
        last_fingerprint: [0; 32],
        level,
        tokens: Vec::new(),
    };
    store(ctx, &c)
}

fn ask(ctx: &mut InvokeContext, max_new: u32, max_fee: u64) -> Result<(), InstructionError> {
    let (mut c, owner, lamports, len) = load(ctx)?;
    let terms = terms(ctx, Some(&c.model))?;
    idle(ctx, &c)?;
    let n = c.tokens.len() as u32;
    if n == 0 || max_new == 0 || max_new > c.capacity - n {
        ic_msg!(
            ctx,
            "Model lane: an Ask needs tokens and room for max_new ({max_new}): {n} of {} held",
            c.capacity
        );
        return Err(LaneError::BadAsk.into());
    }
    let read = n - c.answered;
    let hold = (read as u64)
        .checked_mul(terms.read_price)
        .and_then(|r| {
            (max_new as u64)
                .checked_mul(terms.write_price)
                .and_then(|w| r.checked_add(w))
        })
        .ok_or(LaneError::FeeTooHigh)?;
    if hold > max_fee {
        ic_msg!(
            ctx,
            "Model lane: the fee to hold is {} lamports, over max_fee {}",
            hold,
            max_fee
        );
        return Err(LaneError::FeeTooHigh.into());
    }
    let key = *ctx
        .transaction_context
        .get_current_instruction_context()?
        .get_key_of_instruction_account(0)?;
    transfer(
        ctx,
        &owner,
        &key,
        hold.saturating_sub(c.balance(lamports, len)),
    )?;
    c.waiting = true;
    c.request_slot = ctx.environment_config.sysvar_cache().get_clock()?.slot;
    c.max_new = max_new;
    c.read = read;
    c.held = hold;
    store(ctx, &c)
}

fn withdraw(ctx: &mut InvokeContext, lamports: u64) -> Result<(), InstructionError> {
    let (c, _, held, len) = load(ctx)?;
    let balance = c.balance(held, len);
    if lamports > balance {
        ic_msg!(
            ctx,
            "Model lane: a balance of {} lamports, not {}",
            balance,
            lamports
        );
        return Err(LaneError::NotEnoughBalance.into());
    }
    let ic = ctx.transaction_context.get_current_instruction_context()?;
    ic.try_borrow_instruction_account(0)?
        .checked_sub_lamports(lamports)?;
    ic.try_borrow_instruction_account(1)?
        .checked_add_lamports(lamports)?;
    Ok(())
}

fn close(ctx: &mut InvokeContext) -> Result<(), InstructionError> {
    let (_, _, lamports, _) = load(ctx)?;
    let ic = ctx.transaction_context.get_current_instruction_context()?;
    // The lamports leave while the program still owns the account; then it is emptied and
    // handed back to the System program (an account with no lamports is gone after the
    // transaction).
    ic.try_borrow_instruction_account(0)?.set_lamports(0)?;
    ic.try_borrow_instruction_account(1)?
        .checked_add_lamports(lamports)?;
    let mut account = ic.try_borrow_instruction_account(0)?;
    account.set_data_length(0)?;
    account.set_owner(system_program::id().as_ref())?;
    Ok(())
}

// ----- answers in blocks -----

/// A request the block refunds in full: it waited at least the rules' expiry slots.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Expired {
    pub conversation: Pubkey,
    pub request_slot: u64,
}

/// A reply the node's engine wrote, as a block records it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Answer {
    pub conversation: Pubkey,
    pub request_slot: u64,
    /// The tokens written, in order.
    pub tokens: Vec<u32>,
    /// `ENDED_TURN`, `ENDED_FULL` or `ENDED_LIMIT`.
    pub ended: u8,
    /// The rng after the last token drawn.
    pub rng: u64,
    /// The work fingerprint: see the node's engine (`neuron_node::lane`).
    pub fingerprint: [u8; 32],
    /// Positions the request paid to read, and tokens written.
    pub positions_read: u32,
    pub positions_written: u32,
}

impl Answer {
    /// Positions it counts against the block's `Rules::max_positions`.
    pub fn positions(&self) -> u64 {
        self.positions_read as u64 + self.positions_written as u64
    }

    /// What it charges at these terms.
    pub fn charge(&self, terms: &ModelTerms) -> u64 {
        (self.positions_read as u64)
            .saturating_mul(terms.read_price)
            .saturating_add((self.positions_written as u64).saturating_mul(terms.write_price))
    }
}

/// What a block does besides its transactions: the models it adds, expiries, then answers, in
/// this order.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LaneWork {
    /// Announced models that go live in this block (`crate::added`), by address.
    pub added: Vec<Pubkey>,
    pub expired: Vec<Expired>,
    pub answers: Vec<Answer>,
}

impl LaneWork {
    pub fn is_empty(&self) -> bool {
        self.added.is_empty() && self.expired.is_empty() && self.answers.is_empty()
    }
}

fn added_leaf(model: &Pubkey) -> [u8; 32] {
    sha256(&[b"neuron-lane-added-v1", model.as_ref()])
}

fn expired_leaf(e: &Expired) -> [u8; 32] {
    sha256(&[
        b"neuron-lane-expired-v1",
        e.conversation.as_ref(),
        &e.request_slot.to_le_bytes(),
    ])
}

/// An answer's leaf in its block's lane root.
pub fn answer_leaf(a: &Answer) -> [u8; 32] {
    let tokens: Vec<u8> = a.tokens.iter().flat_map(|t| t.to_le_bytes()).collect();
    sha256(&[
        b"neuron-lane-answer-v1",
        a.conversation.as_ref(),
        &a.request_slot.to_le_bytes(),
        &[a.ended],
        &a.rng.to_le_bytes(),
        &a.fingerprint,
        &a.positions_read.to_le_bytes(),
        &a.positions_written.to_le_bytes(),
        &(a.tokens.len() as u32).to_le_bytes(),
        &tokens,
    ])
}

fn lane_leaves(work: &LaneWork) -> Vec<[u8; 32]> {
    work.added
        .iter()
        .map(added_leaf)
        .chain(work.expired.iter().map(expired_leaf))
        .chain(work.answers.iter().map(answer_leaf))
        .collect()
}

/// Merkle root over a block's added models, expiries and answers, in the order they apply (all
/// zeros for none).
pub fn lane_root(work: &LaneWork) -> [u8; 32] {
    crate::state_root::merkle_root(lane_leaves(work))
}

/// Where the `i`th answer of `work` sits in its lane root: its leaf's index, the number of leaves
/// and the path (`state_root::verify_proof`).
pub fn answer_proof(work: &LaneWork, i: usize) -> (u32, u32, Vec<[u8; 32]>) {
    let leaves = lane_leaves(work);
    let index = work.added.len() + work.expired.len() + i;
    (
        index as u32,
        leaves.len() as u32,
        crate::state_root::merkle_proof(&leaves, index),
    )
}

/// A piece of a block's lane work.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Named {
    /// An expiry or an answer: the request it is for.
    Request {
        conversation: Pubkey,
        request_slot: u64,
    },
    /// An added model.
    Model(Pubkey),
}

impl std::fmt::Display for Named {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        match self {
            Named::Request {
                conversation,
                request_slot,
            } => write!(f, "the {conversation} request at slot {request_slot}"),
            Named::Model(model) => write!(f, "the model {model}"),
        }
    }
}

/// A piece of lane work that doesn't apply, and why.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Refused {
    pub what: Named,
    pub reason: String,
}

fn refused(conversation: &Pubkey, request_slot: u64, reason: impl Into<String>) -> Refused {
    Refused {
        what: Named::Request {
            conversation: *conversation,
            request_slot,
        },
        reason: reason.into(),
    }
}

/// The conversation an expiry or an answer names, if it waits on that request.
fn waiting_on(
    account: Option<AccountSharedData>,
    conversation: &Pubkey,
    request_slot: u64,
) -> Result<(AccountSharedData, Conversation), Refused> {
    let account =
        account.ok_or_else(|| refused(conversation, request_slot, "no such conversation"))?;
    let c = Conversation::of(&account)
        .ok_or_else(|| refused(conversation, request_slot, "not a conversation"))?;
    if !c.waiting || c.request_slot != request_slot {
        return Err(refused(
            conversation,
            request_slot,
            "the conversation isn't waiting on this request",
        ));
    }
    Ok((account, c))
}

/// Expire `e` in the block at `slot`: the conversation after it, to store.
pub fn apply_expired(
    e: &Expired,
    account: Option<AccountSharedData>,
    rules: &Rules,
    slot: u64,
) -> Result<AccountSharedData, Refused> {
    let (mut account, mut c) = waiting_on(account, &e.conversation, e.request_slot)?;
    if slot < e.request_slot.saturating_add(rules.expiry_slots) {
        return Err(refused(
            &e.conversation,
            e.request_slot,
            format!(
                "it has waited {} slots of the {} before it expires",
                slot - e.request_slot,
                rules.expiry_slots
            ),
        ));
    }
    clear_request(&mut c);
    c.pack_into(account.data_as_mut_slice());
    Ok(account)
}

/// Apply `a` in the block at `slot`: the conversation after it, to store. Its lamports lose
/// the charge.
pub fn apply_answer(
    a: &Answer,
    account: Option<AccountSharedData>,
    terms: Option<&ModelTerms>,
    slot: u64,
) -> Result<AccountSharedData, Refused> {
    let no = |reason: String| refused(&a.conversation, a.request_slot, reason);
    let (mut account, mut c) = waiting_on(account, &a.conversation, a.request_slot)?;
    let terms = terms
        .filter(|t| t.model == c.model)
        .ok_or_else(|| no("no terms for the conversation's model".into()))?;
    let n = c.tokens.len() as u64;
    let written = a.tokens.len() as u64;
    if a.request_slot >= slot {
        return Err(no(format!(
            "a request from slot {} can't be answered in slot {slot}",
            a.request_slot
        )));
    }
    if a.positions_read != c.read || a.positions_written as u64 != written {
        return Err(no(format!(
            "it counts {} read and {} written; the request reads {} and the answer holds {written}",
            a.positions_read, a.positions_written, c.read
        )));
    }
    if written > c.max_new as u64 || n + written > c.capacity as u64 {
        return Err(no(format!(
            "{written} tokens, for at most {} that fit",
            (c.max_new as u64).min(c.capacity as u64 - n)
        )));
    }
    if a.tokens.iter().any(|&t| t >= c.vocab) {
        return Err(no("a token outside the vocabulary".into()));
    }
    let agrees = match a.ended {
        ENDED_TURN => written < c.max_new as u64,
        ENDED_LIMIT => written == c.max_new as u64,
        ENDED_FULL => n + written == c.capacity as u64,
        _ => false,
    };
    if !agrees {
        return Err(no(format!(
            "ended {} doesn't agree with {written} tokens written of {} asked",
            a.ended, c.max_new
        )));
    }
    let charge = a.charge(terms);
    if charge > c.held {
        return Err(no(format!(
            "it charges {charge} lamports, more than the {} held",
            c.held
        )));
    }
    c.tokens.extend_from_slice(&a.tokens);
    c.answered = c.tokens.len() as u32;
    c.rng = a.rng;
    c.last_ended = a.ended;
    c.last_answer_slot = slot;
    c.last_fingerprint = a.fingerprint;
    clear_request(&mut c);
    c.pack_into(account.data_as_mut_slice());
    account.set_lamports(account.lamports() - charge);
    Ok(account)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn program_id_and_layouts() {
        assert_eq!(
            PROGRAM_ID.to_string(),
            "NeuronLane111111111111111111111111111111111"
        );
        assert!(!PROGRAM_ID.is_on_curve());
        let rules = Rules {
            expiry_slots: 3_000,
            max_positions: 16_384,
            authority: None,
        };
        assert_eq!(
            rules.pack().len(),
            RULES_LEN,
            "a lane without an authority keeps the layout it always had"
        );
        assert_eq!(Rules::unpack(&rules.pack()), Some(rules));
        let ruled = Rules {
            authority: Some(Pubkey::new_unique()),
            ..rules
        };
        assert_eq!(Rules::unpack(&ruled.pack()), Some(ruled));
        let mut given_up = ruled.pack();
        given_up[RULES_AUTHORITY..].fill(0);
        assert_eq!(
            Rules::unpack(&given_up),
            Some(rules),
            "zeros are no authority"
        );
        assert_eq!(Rules::unpack(&ruled.pack()[..RULES_LEN]), None);
        let terms = ModelTerms {
            model: Pubkey::new_unique(),
            read_price: 100,
            write_price: 1_000,
            vocab: 512,
            bos: 1,
            context: 256,
        };
        assert_eq!(ModelTerms::unpack(&terms.pack()), Some(terms));
        assert_eq!(
            ModelTerms::at(
                &model_terms_address(&terms.model),
                &PROGRAM_ID,
                &terms.pack()
            ),
            Some(terms)
        );
        assert_eq!(
            ModelTerms::at(&Pubkey::new_unique(), &PROGRAM_ID, &terms.pack()),
            None,
            "only at its own address"
        );
        assert_eq!(
            ModelTerms::at(
                &model_terms_address(&terms.model),
                &system_program::id(),
                &terms.pack()
            ),
            None
        );

        let c = Conversation {
            waiting: true,
            last_ended: ENDED_LIMIT,
            bump: 254,
            owner: Pubkey::new_unique(),
            model: terms.model,
            id: 7,
            capacity: 8,
            answered: 2,
            vocab: 512,
            bos: 1,
            temp_q16: 1 << 16,
            min_p_q16: 3_000,
            repeat_q16: 70_000,
            repeat_window: 64,
            rng: 0x1234_5678_9abc_def0,
            request_slot: 41,
            max_new: 5,
            read: 1,
            held: 5_100,
            last_answer_slot: 30,
            last_fingerprint: [9; 32],
            level: Some(0),
            tokens: vec![1, 20, 30],
        };
        let mut d = vec![0xffu8; conversation_len(8)];
        c.pack_into(&mut d);
        assert_eq!(Conversation::unpack(&d), Some(c.clone()));
        assert!(
            d[CONVERSATION_HEADER + 12..].iter().all(|&b| b == 0),
            "zeros after the tokens held"
        );
        assert_eq!(&d[0..4], b"NLC1");
        assert_eq!(rd_u32(&d, 84), 3);
        assert_eq!(
            Conversation::unpack(&d[..d.len() - 4]),
            None,
            "the size follows the capacity"
        );
    }

    #[test]
    fn instructions_parse_back() {
        let owner = Pubkey::new_unique();
        let model = Pubkey::new_unique();
        let (conv, _) = conversation_address(&owner, 3);
        let s = Sampling {
            temp_q16: 1,
            min_p_q16: 2,
            repeat_q16: 3,
            repeat_window: 4,
        };
        assert_eq!(
            parse(&instruction::open(&owner, &model, 3, 64, s, 99).data),
            Ok(Parsed::Open {
                id: 3,
                capacity: 64,
                sampling: s,
                seed: 99,
                level: None
            })
        );
        assert_eq!(
            parse(&instruction::open_at_level(&owner, &model, 3, 64, s, 99, 0).data),
            Ok(Parsed::Open {
                id: 3,
                capacity: 64,
                sampling: s,
                seed: 99,
                level: Some(0)
            })
        );
        let mut too_high = instruction::open_at_level(&owner, &model, 3, 64, s, 99, 1).data;
        *too_high.last_mut().unwrap() = 2;
        assert!(parse(&too_high).is_err());
        assert_eq!(
            parse(&instruction::add(&owner, &conv, &[1, 2, 70_000]).data),
            Ok(Parsed::Add {
                tokens: vec![1, 2, 70_000]
            })
        );
        assert_eq!(
            parse(&instruction::ask(&owner, &conv, &model, 12, 5_000).data),
            Ok(Parsed::Ask {
                max_new: 12,
                max_fee: 5_000
            })
        );
        assert_eq!(
            parse(&instruction::cancel(&owner, &conv).data),
            Ok(Parsed::Cancel)
        );
        assert_eq!(
            parse(&instruction::rewind(&owner, &conv, 5).data),
            Ok(Parsed::Rewind { keep: 5 })
        );
        assert_eq!(
            parse(&instruction::withdraw(&owner, &conv, 8).data),
            Ok(Parsed::Withdraw { lamports: 8 })
        );
        assert_eq!(
            parse(&instruction::close(&owner, &conv).data),
            Ok(Parsed::Close)
        );
        assert!(parse(&[1]).is_err(), "Add needs a token");
        assert!(parse(&[1, 0, 0]).is_err(), "tokens are 4 bytes");
        assert!(parse(&[3, 0]).is_err());
        let a = Announcement {
            sha256: [5; 32],
            length: 77,
            read_price: 1,
            write_price: 2,
            from_slot: 90,
        };
        assert_eq!(
            parse(&instruction::announce(&owner, &a).data),
            Ok(Parsed::Announce(a))
        );
        assert_eq!(
            parse(&instruction::retract(&owner, &model).data),
            Ok(Parsed::Retract)
        );
        assert_eq!(
            parse(&instruction::set_authority(&owner, Some(&model)).data),
            Ok(Parsed::SetAuthority { hand_over: true })
        );
        assert_eq!(
            parse(&instruction::set_authority(&owner, None).data),
            Ok(Parsed::SetAuthority { hand_over: false })
        );
        assert!(parse(&[9, 2]).is_err());
        assert!(parse(&[7]).is_err());
        assert!(parse(&[10]).is_err());
        assert!(parse(&[]).is_err());
    }

    // A builtin that forwards its instruction to the lane program by CPI, signing for its own
    // address `["owner"]`: what an on-chain program that owns conversations does.
    declare_process_instruction!(Proxy, 1, |invoke_context| {
        let me = *invoke_context
            .transaction_context
            .get_current_instruction_context()?
            .get_program_key()?;
        let (owner, bump) = Pubkey::find_program_address(&[b"owner"], &me);
        let (data, accounts) = {
            let ic = invoke_context
                .transaction_context
                .get_current_instruction_context()?;
            let mut accounts = Vec::new();
            for i in 0..ic.get_number_of_instruction_accounts() {
                let pubkey = *ic.get_key_of_instruction_account(i)?;
                if pubkey != PROGRAM_ID {
                    let is_signer = ic.is_instruction_account_signer(i)? || pubkey == owner;
                    accounts.push(AccountMeta {
                        pubkey,
                        is_signer,
                        is_writable: ic.is_instruction_account_writable(i)?,
                    });
                }
            }
            (ic.get_instruction_data().to_vec(), accounts)
        };
        invoke_context.native_invoke_signed(
            Instruction {
                program_id: PROGRAM_ID,
                accounts,
                data,
            },
            &[&[b"owner", &[bump]]],
        )
    });

    #[test]
    fn a_program_owns_and_asks_by_cpi() {
        use {
            crate::rollup::{Rollup, RollupConfig},
            solana_keypair::Keypair,
            solana_sbpf::program::BuiltinFunctionDefinition,
            solana_signer::Signer,
            solana_transaction::Transaction,
        };
        let mut r = Rollup::with_config(
            1_790_000_000,
            RollupConfig {
                model_lane_activation_slot: Some(0),
                ..RollupConfig::default()
            },
        );
        let model = Pubkey::new_unique();
        let rules = Rules {
            expiry_slots: 100,
            max_positions: 1_000,
            authority: None,
        };
        for (key, account) in accounts(
            &rules,
            &[ModelTerms {
                model,
                read_price: 1,
                write_price: 2,
                vocab: 100,
                bos: 1,
                context: 16,
            }],
        ) {
            r.set_account(key, account);
        }
        let proxy = Pubkey::new_from_array([0xC2; 32]);
        r.add_builtin_for_tests(proxy, "proxy", Proxy::register);
        let owner = Pubkey::find_program_address(&[b"owner"], &proxy).0;
        let payer = Keypair::new_from_array([1; 32]);
        r.airdrop(&payer.pubkey(), 1_000_000_000);
        r.airdrop(&owner, 1_000_000_000);
        let (conv, _) = conversation_address(&owner, 9);
        // Each lane instruction, with the owner not signing the transaction: the proxy signs for it.
        let forward = |ix: Instruction| {
            let mut accounts: Vec<AccountMeta> = ix
                .accounts
                .iter()
                .map(|m| AccountMeta {
                    is_signer: false,
                    ..m.clone()
                })
                .collect();
            accounts.push(AccountMeta::new_readonly(PROGRAM_ID, false));
            Instruction {
                program_id: proxy,
                accounts,
                data: ix.data,
            }
        };
        let ixs = [
            forward(instruction::open(
                &owner,
                &model,
                9,
                8,
                Sampling::default(),
                0,
            )),
            forward(instruction::add(&owner, &conv, &[1, 2, 3])),
            forward(instruction::ask(&owner, &conv, &model, 2, 1_000)),
        ];
        let tx = Transaction::new_signed_with_payer(
            &ixs,
            Some(&payer.pubkey()),
            &[&payer],
            r.latest_blockhash(),
        );
        let block = r.produce_block(vec![tx]);
        assert_eq!(
            block.transactions[0].status,
            Ok(()),
            "{:?}",
            block.transactions[0].logs
        );
        let c = Conversation::of(&r.get_account(&conv).unwrap()).unwrap();
        assert_eq!(
            (c.owner, c.waiting, c.tokens.clone(), c.held),
            (owner, true, vec![1, 2, 3], 3 + 2 * 2)
        );

        // Without the program's signature the owner's instructions are refused.
        let ix = instruction::cancel(&owner, &conv);
        let unsigned = Instruction {
            accounts: ix
                .accounts
                .iter()
                .map(|m| AccountMeta {
                    is_signer: false,
                    ..m.clone()
                })
                .collect(),
            ..ix
        };
        let tx = Transaction::new_signed_with_payer(
            &[unsigned],
            Some(&payer.pubkey()),
            &[&payer],
            r.latest_blockhash(),
        );
        let block = r.produce_block(vec![tx]);
        assert_eq!(
            block.transactions[0].status,
            Err(
                solana_transaction_error::TransactionError::InstructionError(
                    0,
                    InstructionError::MissingRequiredSignature
                )
            )
        );
    }

    #[test]
    fn lane_root_commits_to_every_field() {
        assert_eq!(lane_root(&LaneWork::default()), [0; 32]);
        let a = Answer {
            conversation: Pubkey::new_unique(),
            request_slot: 5,
            tokens: vec![3, 4],
            ended: ENDED_TURN,
            rng: 7,
            fingerprint: [1; 32],
            positions_read: 9,
            positions_written: 2,
        };
        let e = Expired {
            conversation: Pubkey::new_unique(),
            request_slot: 2,
        };
        let work = LaneWork {
            added: vec![],
            expired: vec![e.clone()],
            answers: vec![a.clone()],
        };
        let root = lane_root(&work);
        let changed: Vec<LaneWork> = vec![
            LaneWork {
                added: vec![],
                expired: vec![],
                answers: vec![a.clone()],
            },
            LaneWork {
                added: vec![Pubkey::new_unique()],
                expired: vec![e.clone()],
                answers: vec![a.clone()],
            },
            LaneWork {
                added: vec![],
                expired: vec![Expired {
                    request_slot: 3,
                    ..e.clone()
                }],
                answers: vec![a.clone()],
            },
            LaneWork {
                added: vec![],
                expired: vec![e.clone()],
                answers: vec![Answer {
                    tokens: vec![3, 5],
                    ..a.clone()
                }],
            },
            LaneWork {
                added: vec![],
                expired: vec![e.clone()],
                answers: vec![Answer {
                    ended: ENDED_LIMIT,
                    ..a.clone()
                }],
            },
            LaneWork {
                added: vec![],
                expired: vec![e.clone()],
                answers: vec![Answer {
                    rng: 8,
                    ..a.clone()
                }],
            },
            LaneWork {
                added: vec![],
                expired: vec![e.clone()],
                answers: vec![Answer {
                    fingerprint: [2; 32],
                    ..a.clone()
                }],
            },
            LaneWork {
                added: vec![],
                expired: vec![e.clone()],
                answers: vec![Answer {
                    positions_read: 8,
                    ..a.clone()
                }],
            },
            LaneWork {
                added: vec![],
                expired: vec![e.clone()],
                answers: vec![Answer {
                    request_slot: 6,
                    ..a.clone()
                }],
            },
        ];
        for w in changed {
            assert_ne!(lane_root(&w), root, "{w:?}");
        }

        // Each answer has a path to it, whatever else the block holds.
        let other = Answer {
            request_slot: 6,
            ..a.clone()
        };
        let full = LaneWork {
            added: vec![Pubkey::new_unique()],
            expired: vec![e.clone(), e],
            answers: vec![a.clone(), other.clone()],
        };
        for (work, i, a) in [(&work, 0, &a), (&full, 0, &a), (&full, 1, &other)] {
            let (index, count, path) = answer_proof(work, i);
            assert!(
                crate::state_root::verify_proof(
                    &answer_leaf(a),
                    index,
                    count,
                    &path,
                    &lane_root(work)
                ),
                "{work:?}"
            );
        }
        let (index, count, path) = answer_proof(&full, 0);
        assert!(!crate::state_root::verify_proof(
            &answer_leaf(&other),
            index,
            count,
            &path,
            &lane_root(&full)
        ));
    }
}
