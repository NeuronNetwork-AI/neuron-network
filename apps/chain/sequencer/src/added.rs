//! Models added to a running chain (docs/model-lane.md, "Adding a model").
//!
//! A chain with the model lane whose rules name an authority (`lane::Rules::authority`) can take
//! on models after genesis, without anything before them changing. It goes in two steps:
//!
//! 1. **Announce.** The authority signs a transaction that says which file is coming: its SHA-256,
//!    its length, what its words will cost and the slot it may go live from. The weights are not in
//!    the transaction. Whoever runs a node gets the file any way they like before that slot, and
//!    checks it against the hash.
//! 2. **The block that adds it.** From that slot on, the node that makes the blocks puts the model
//!    in one ([`crate::lane::LaneWork::added`]) once it holds the file itself. That block puts the
//!    weights in the chain's state as accounts, so its state root commits to all of them, and
//!    gives the model its terms on the lane. From the next block, conversations can be opened with
//!    it.
//!
//! The block only names the model. A node running it again needs the file, or the model's
//! [`Outline`], and one without either waits and gets it ([`crate::Rollup::holds_model`]) rather
//! than calling the block wrong. Preparing a
//! file ([`Prepared::from_blob`]: its hash, its layout, its accounts and their leaves in the state
//! root) is minutes of work for a big one, so it is done beforehand; adding it is then quick.
//!
//! # Accounts
//!
//! BYTE OFFSETS ARE AN INTERFACE: clients and the node read them directly.
//!
//! A model's **record**, at [`model_address`]`(sha256)` (seeds `["added", sha256]`), owned by the
//! lane program, `RECORD_LEN` bytes. Its address is the model's address: what a conversation names,
//! and what the model's terms (`lane::model_terms_address`) follow from.
//!
//! | offset | size | field |
//! |-------:|-----:|-------|
//! |      0 |    4 | magic `NLAM` |
//! |      4 |    4 | version (1) |
//! |      8 |    4 | status: 0 announced, 1 live |
//! |     12 |    4 | accounts holding its weights (0 until it is live) |
//! |     16 |   32 | the file's SHA-256 |
//! |     48 |    8 | the file's length |
//! |     56 |    8 | read price (lamports per token) |
//! |     64 |    8 | write price |
//! |     72 |    8 | the slot it may go live from |
//! |     80 |    8 | the slot it was announced in |
//! |     88 |    8 | the slot it went live in (0 until then) |
//! |     96 |   32 | zero |
//!
//! Its **weights**, at [`weights_address`]`(model, i)` (seeds `["weights", model, i u32 LE]`): the
//! file's bytes and nothing else, `WEIGHTS_ACCOUNT` of them in each account (the last holds the
//! rest). Their owner is the model's own address, which is no program, and a transaction that names
//! one as writable is refused, so nothing about them ever changes. Each holds a single lamport, as
//! a builtin's account does.
//!
//! Since they never change, a node keeps only each one's leaf in the state root ([`Outline`]) and
//! reads the bytes from the file when a transaction reads the account ([`WeightsSource`]). The
//! state root is the one it always was.

use {
    crate::{
        lane::{self, rd_u32, rd_u64, wr_u32, wr_u64, LaneError, ModelTerms, Rules, PROGRAM_ID},
        models::MAX_ACCOUNT,
        rollup::rent_exempt_minimum,
        state_root::account_hash_of,
    },
    neuron_llm_core::layout::{Config, Model, Rules as ModelRules},
    sha2::{Digest, Sha256},
    solana_account::{AccountSharedData, ReadableAccount, WritableAccount},
    solana_instruction_error::InstructionError,
    solana_program_runtime::invoke_context::InvokeContext,
    solana_pubkey::Pubkey,
    solana_sdk_ids::system_program,
    solana_svm_log_collector::ic_msg,
};

pub const ADDED_SEED: &[u8] = b"added";
pub const WEIGHTS_SEED: &[u8] = b"weights";
pub const RECORD_MAGIC: [u8; 4] = *b"NLAM";
const RECORD_VERSION: u32 = 1;
pub const RECORD_LEN: usize = 128;
/// The most of the file one account holds: Solana's largest account, so every client that reads
/// accounts can read them.
pub const WEIGHTS_ACCOUNT: usize = MAX_ACCOUNT;
/// The longest file that can be announced (64 GiB). Which files under it are models is up to the
/// engine's own limits (`Prepared::from_blob`), so a node's software can learn to hold bigger ones
/// without the chain's rules changing.
pub const MAX_MODEL_LEN: u64 = 64 << 30;

/// The address of the model whose file has this SHA-256.
pub fn model_address(sha256: &[u8; 32]) -> Pubkey {
    address_and_bump(sha256).0
}

fn address_and_bump(sha256: &[u8; 32]) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[ADDED_SEED, sha256], &PROGRAM_ID)
}

/// Where the `i`th account of an added model's weights is.
pub fn weights_address(model: &Pubkey, i: u32) -> Pubkey {
    Pubkey::find_program_address(
        &[WEIGHTS_SEED, model.as_ref(), &i.to_le_bytes()],
        &PROGRAM_ID,
    )
    .0
}

/// What the chain says about a model announced or added after genesis.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ModelRecord {
    /// Its weights are in the state and it answers; `false`: announced only.
    pub live: bool,
    pub weights_accounts: u32,
    pub sha256: [u8; 32],
    pub length: u64,
    pub read_price: u64,
    pub write_price: u64,
    pub from_slot: u64,
    pub announced_slot: u64,
    pub live_slot: u64,
}

impl ModelRecord {
    pub fn pack(&self) -> [u8; RECORD_LEN] {
        let mut d = [0u8; RECORD_LEN];
        d[0..4].copy_from_slice(&RECORD_MAGIC);
        wr_u32(&mut d, 4, RECORD_VERSION);
        wr_u32(&mut d, 8, self.live as u32);
        wr_u32(&mut d, 12, self.weights_accounts);
        d[16..48].copy_from_slice(&self.sha256);
        for (at, v) in [
            (48, self.length),
            (56, self.read_price),
            (64, self.write_price),
            (72, self.from_slot),
            (80, self.announced_slot),
            (88, self.live_slot),
        ] {
            wr_u64(&mut d, at, v);
        }
        d
    }

    pub fn unpack(d: &[u8]) -> Option<ModelRecord> {
        if d.len() != RECORD_LEN
            || d[0..4] != RECORD_MAGIC
            || rd_u32(d, 4) != RECORD_VERSION
            || rd_u32(d, 8) > 1
        {
            return None;
        }
        Some(ModelRecord {
            live: rd_u32(d, 8) == 1,
            weights_accounts: rd_u32(d, 12),
            sha256: d[16..48].try_into().unwrap(),
            length: rd_u64(d, 48),
            read_price: rd_u64(d, 56),
            write_price: rd_u64(d, 64),
            from_slot: rd_u64(d, 72),
            announced_slot: rd_u64(d, 80),
            live_slot: rd_u64(d, 88),
        })
    }

    /// The record in an account of the lane program's.
    pub fn of(account: &AccountSharedData) -> Option<ModelRecord> {
        (*account.owner() == PROGRAM_ID)
            .then(|| ModelRecord::unpack(account.data()))
            .flatten()
    }

    pub fn address(&self) -> Pubkey {
        model_address(&self.sha256)
    }
}

// ----- a model's file, ready to be added -----

/// What a model's file says of itself: what an announcement needs, and the shape the lane checks
/// words against.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Inspected {
    pub sha256: [u8; 32],
    pub length: u64,
    pub vocab: u32,
    pub bos: u32,
    /// The most tokens a conversation of it holds.
    pub context: u32,
}

pub fn inspect(blob: &[u8]) -> Result<Inspected, String> {
    inspect_hashed(blob, Sha256::digest(blob).into()).map(|(file, _)| file)
}

fn rules_it_needs(cfg: &Config) -> ModelRules {
    match cfg.validate_for(ModelRules::Chain) {
        Ok(()) => ModelRules::Chain,
        Err(_) => ModelRules::Bigger,
    }
}

pub fn needs_bigger_models(blob: &[u8]) -> bool {
    Model::parse_final_for(blob, ModelRules::Bigger)
        .is_ok_and(|m| rules_it_needs(&m.cfg) == ModelRules::Bigger)
}

fn inspect_hashed(blob: &[u8], sha256: [u8; 32]) -> Result<(Inspected, ModelRules), String> {
    let m = Model::parse_final_for(blob, ModelRules::Bigger)
        .map_err(|e| format!("not a model this neuron-node can run: {e:?}"))?;
    if m.total_len() != blob.len() || m.len() != blob.len() {
        return Err(format!(
            "the file is {} bytes, its layout says {}",
            blob.len(),
            m.len()
        ));
    }
    m.check_vocab(0, m.cfg.vocab + 1)
        .map_err(|e| format!("vocabulary: {e:?}"))?;
    let file = Inspected {
        sha256,
        length: blob.len() as u64,
        vocab: m.cfg.vocab as u32,
        bos: m.cfg.bos,
        context: m.cfg.seq_len as u32,
    };
    Ok((file, rules_it_needs(&m.cfg)))
}

/// How many accounts a file of `length` bytes takes.
pub fn weights_accounts(length: u64) -> u32 {
    length.div_ceil(WEIGHTS_ACCOUNT as u64) as u32
}

/// Where the `index`th account's bytes are in a file of `length` bytes: the offset and how many.
pub fn weights_range(length: u64, index: u32) -> (u64, usize) {
    let offset = index as u64 * WEIGHTS_ACCOUNT as u64;
    let len = length.saturating_sub(offset).min(WEIGHTS_ACCOUNT as u64);
    (offset, len as usize)
}

/// The leaf in the state root of the `index`th account of `model`'s weights, holding `bytes`.
pub fn weights_leaf(model: &Pubkey, index: u32, bytes: &[u8]) -> [u8; 32] {
    account_hash_of(&weights_address(model, index), 1, model, false, &[bytes])
}

/// The account a model's weights take at `index`, holding `bytes`.
pub fn weights_account(model: &Pubkey, bytes: &[u8]) -> AccountSharedData {
    let mut account = AccountSharedData::empty(1, model);
    account.set_data_from_slice(bytes);
    account
}

/// What the chain's state holds of a model besides its bytes: what its file says of itself, and
/// the leaf each account of its weights has in the state root. A node works the state root out
/// from this, without the file. It is 32 bytes for each 10 MiB of the file.
///
/// BYTE LAYOUT IS AN INTERFACE (`/sync/model/<address>/leaves`, and beside a model's file):
/// magic `NLMO`, version 1 (u32), sha256 (32), length (u64), vocab, bos, context and the number
/// of leaves (u32 each), then the leaves, little-endian throughout.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Outline {
    pub file: Inspected,
    pub leaves: Vec<[u8; 32]>,
}

const OUTLINE_MAGIC: [u8; 4] = *b"NLMO";
const OUTLINE_VERSION: u32 = 1;
const OUTLINE_HEADER: usize = 64;

impl Outline {
    pub fn to_bytes(&self) -> Vec<u8> {
        let mut b = Vec::with_capacity(OUTLINE_HEADER + 32 * self.leaves.len());
        b.extend_from_slice(&OUTLINE_MAGIC);
        b.extend_from_slice(&OUTLINE_VERSION.to_le_bytes());
        b.extend_from_slice(&self.file.sha256);
        b.extend_from_slice(&self.file.length.to_le_bytes());
        for v in [
            self.file.vocab,
            self.file.bos,
            self.file.context,
            self.leaves.len() as u32,
        ] {
            b.extend_from_slice(&v.to_le_bytes());
        }
        for leaf in &self.leaves {
            b.extend_from_slice(leaf);
        }
        b
    }

    /// An outline in its bytes, whose number of leaves fits its length. Whether the leaves are the
    /// file's is for the state root to say.
    pub fn from_bytes(b: &[u8]) -> Result<Outline, String> {
        if b.len() < OUTLINE_HEADER || b[0..4] != OUTLINE_MAGIC || rd_u32(b, 4) != OUTLINE_VERSION {
            return Err("not a model's outline".into());
        }
        let file = Inspected {
            sha256: b[8..40].try_into().unwrap(),
            length: rd_u64(b, 40),
            vocab: rd_u32(b, 48),
            bos: rd_u32(b, 52),
            context: rd_u32(b, 56),
        };
        let count = rd_u32(b, 60);
        if file.length == 0 || file.length > MAX_MODEL_LEN || count != weights_accounts(file.length)
        {
            return Err(format!(
                "an outline of {count} leaves for a file of {} bytes",
                file.length
            ));
        }
        if b.len() != OUTLINE_HEADER + 32 * count as usize {
            return Err(format!(
                "an outline of {} bytes, for {count} leaves",
                b.len()
            ));
        }
        let leaves = b[OUTLINE_HEADER..]
            .chunks(32)
            .map(|leaf| leaf.try_into().unwrap())
            .collect();
        Ok(Outline { file, leaves })
    }
}

pub struct Prepared {
    model: Pubkey,
    file: Inspected,
    needs: Option<ModelRules>,
    weights: Vec<(Pubkey, [u8; 32])>,
}

impl std::fmt::Debug for Prepared {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        write!(
            f,
            "Prepared({}, {} bytes in {} accounts)",
            self.model,
            self.file.length,
            self.weights.len()
        )
    }
}

impl Prepared {
    /// Checks `blob` ([`inspect`]), then hashes each account of it, on several threads.
    pub fn from_blob(blob: &[u8]) -> Result<Prepared, String> {
        let sha256: [u8; 32] = Sha256::digest(blob).into();
        Prepared::from_hashed_blob(blob, sha256)
    }

    pub fn from_hashed_blob(blob: &[u8], sha256: [u8; 32]) -> Result<Prepared, String> {
        let (file, needs) = inspect_hashed(blob, sha256)?;
        let model = model_address(&file.sha256);
        let chunks: Vec<(u32, &[u8])> = blob
            .chunks(WEIGHTS_ACCOUNT)
            .enumerate()
            .map(|(i, c)| (i as u32, c))
            .collect();
        let place = |&(i, bytes): &(u32, &[u8])| {
            (weights_address(&model, i), weights_leaf(&model, i, bytes))
        };
        let threads = std::thread::available_parallelism()
            .map_or(1, |n| n.get())
            .clamp(1, 8);
        let weights = std::thread::scope(|s| {
            let running: Vec<_> = chunks
                .chunks(chunks.len().div_ceil(threads))
                .map(|share| s.spawn(move || share.iter().map(place).collect::<Vec<_>>()))
                .collect();
            running
                .into_iter()
                .flat_map(|t| t.join().expect("hashing doesn't panic"))
                .collect()
        });
        Ok(Prepared {
            model,
            file,
            needs: Some(needs),
            weights,
        })
    }

    /// A model from its outline, for a node without its file. Nothing here shows that the leaves
    /// are the file's: the state root of the block that adds the model, or of the snapshot that
    /// holds it, does.
    pub fn from_outline(outline: &Outline) -> Prepared {
        let model = model_address(&outline.file.sha256);
        let weights = outline
            .leaves
            .iter()
            .enumerate()
            .map(|(i, leaf)| (weights_address(&model, i as u32), *leaf))
            .collect();
        Prepared {
            model,
            file: outline.file,
            needs: None,
            weights,
        }
    }

    pub fn outline(&self) -> Outline {
        Outline {
            file: self.file,
            leaves: self.weights.iter().map(|(_, leaf)| *leaf).collect(),
        }
    }

    pub fn model(&self) -> Pubkey {
        self.model
    }
    pub fn sha256(&self) -> [u8; 32] {
        self.file.sha256
    }
    /// What the file says of itself.
    pub fn file(&self) -> &Inspected {
        &self.file
    }
    /// The accounts its weights take.
    pub fn accounts(&self) -> usize {
        self.weights.len()
    }

    pub fn fits(&self, rules: ModelRules) -> bool {
        !matches!(
            (self.needs, rules),
            (Some(ModelRules::Bigger), ModelRules::Chain)
        )
    }

    pub(crate) fn into_weights(self) -> Vec<(Pubkey, [u8; 32])> {
        self.weights
    }
}

/// Where a node reads the bytes of the models added to its chain: their files, on its disk. The
/// chain's state holds each account's leaf, and the bytes only when a transaction reads them
/// (`Rollup::set_weights_source`).
pub trait WeightsSource: Send + Sync {
    /// `len` bytes of `model`'s file from `offset`. `Err`: why they can't be read here.
    fn read(&self, model: &Pubkey, offset: u64, len: usize) -> Result<Vec<u8>, String>;
}

pub(crate) fn apply(
    prepared: &Prepared,
    record: Option<AccountSharedData>,
    rules: &Rules,
    models: ModelRules,
    slot: u64,
) -> Result<(AccountSharedData, ModelTerms), String> {
    let mut account = record.ok_or("it isn't announced")?;
    let mut r = ModelRecord::of(&account).ok_or("its address holds no announcement")?;
    if r.live {
        return Err(format!("it is already live, since slot {}", r.live_slot));
    }
    if slot < r.from_slot {
        return Err(format!("it was announced for slot {}", r.from_slot));
    }
    let file = prepared.file;
    if (file.sha256, file.length) != (r.sha256, r.length) {
        return Err(format!(
            "the file is {} bytes, and {} were announced",
            file.length, r.length
        ));
    }
    if !prepared.fits(models) {
        return Err(format!(
            "its file needs the rules for bigger models, which this chain doesn't have at slot {slot}"
        ));
    }
    if file.context as u64 > rules.max_positions {
        return Err(format!(
            "its context of {} tokens is more than one block's answers may hold ({})",
            file.context, rules.max_positions
        ));
    }
    r.live = true;
    r.live_slot = slot;
    r.weights_accounts = prepared.weights.len() as u32;
    account.data_as_mut_slice().copy_from_slice(&r.pack());
    let terms = ModelTerms {
        model: prepared.model,
        read_price: r.read_price,
        write_price: r.write_price,
        vocab: file.vocab,
        bos: file.bos,
        context: file.context,
    };
    Ok((account, terms))
}

// ----- the lane program's instructions for it -----

/// What Announce says of the model.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Announcement {
    pub sha256: [u8; 32],
    pub length: u64,
    pub read_price: u64,
    pub write_price: u64,
    /// The first slot whose block may add it: after the slot the announcement lands in.
    pub from_slot: u64,
}

impl Announcement {
    pub const LEN: usize = 64;

    pub(crate) fn unpack(d: &[u8]) -> Announcement {
        Announcement {
            sha256: d[0..32].try_into().unwrap(),
            length: rd_u64(d, 32),
            read_price: rd_u64(d, 40),
            write_price: rd_u64(d, 48),
            from_slot: rd_u64(d, 56),
        }
    }

    pub(crate) fn pack(&self) -> Vec<u8> {
        let mut d = self.sha256.to_vec();
        for v in [
            self.length,
            self.read_price,
            self.write_price,
            self.from_slot,
        ] {
            d.extend_from_slice(&v.to_le_bytes());
        }
        d
    }
}

/// Instruction account `rules` is the lane's rules, and they have a place for an authority
/// (whether or not it has been given up).
pub(crate) fn can_add(ctx: &InvokeContext, rules: u16) -> bool {
    let Ok(ic) = ctx.transaction_context.get_current_instruction_context() else {
        return false;
    };
    let Ok(account) = ic.try_borrow_instruction_account(rules) else {
        return false;
    };
    *account.get_key() == lane::rules_address()
        && *account.get_owner() == PROGRAM_ID
        && account.get_data().len() == lane::RULES_LEN_AUTHORITY
}

/// The authority (instruction account `signer`), checked against the rules (account `rules`,
/// which `can_add` has looked at).
fn authority(ctx: &InvokeContext, signer: u16, rules: u16) -> Result<Pubkey, InstructionError> {
    let ic = ctx.transaction_context.get_current_instruction_context()?;
    let key = *ic.get_key_of_instruction_account(signer)?;
    let named = Rules::unpack(ic.try_borrow_instruction_account(rules)?.get_data())
        .and_then(|r| r.authority);
    match named {
        Some(a) if a == key && ic.is_instruction_account_signer(signer)? => Ok(key),
        Some(a) => {
            ic_msg!(
                ctx,
                "Model lane: only the lane's authority ({}) adds models, and it must sign",
                a
            );
            Err(LaneError::NotAuthority.into())
        }
        None => {
            ic_msg!(
                ctx,
                "Model lane: this lane's authority was given up: no models can be added"
            );
            Err(LaneError::NotAuthority.into())
        }
    }
}

/// Announce: accounts are the model's record (w), the authority (w, s), the rules, System program.
pub(crate) fn announce(ctx: &mut InvokeContext, a: Announcement) -> Result<(), InstructionError> {
    let (key, payer, lamports) = {
        let ic = ctx.transaction_context.get_current_instruction_context()?;
        ic.check_number_of_instruction_accounts(4)?;
        if *ic.get_key_of_instruction_account(3)? != system_program::id() {
            ic_msg!(ctx, "Model lane: account 3 must be the System program");
            return Err(LaneError::NotSystemProgram.into());
        }
        let payer = authority(ctx, 1, 2)?;
        let account = ic.try_borrow_instruction_account(0)?;
        let (address, _) = address_and_bump(&a.sha256);
        if *account.get_key() != address {
            ic_msg!(
                ctx,
                "Model lane: the model with that SHA-256 is at {}, not {}",
                address,
                account.get_key()
            );
            return Err(LaneError::WrongAddress.into());
        }
        if *account.get_owner() != system_program::id() || !account.get_data().is_empty() {
            ic_msg!(ctx, "Model lane: {} is already announced", address);
            return Err(LaneError::AlreadyAnnounced.into());
        }
        (address, payer, account.get_lamports())
    };
    let now = ctx.environment_config.sysvar_cache().get_clock()?.slot;
    if a.length == 0 || a.length > MAX_MODEL_LEN {
        ic_msg!(
            ctx,
            "Model lane: a file of {} bytes; 1 to {}",
            a.length,
            MAX_MODEL_LEN
        );
        return Err(LaneError::BadAnnouncement.into());
    }
    if a.from_slot <= now {
        ic_msg!(
            ctx,
            "Model lane: a model is announced for a later slot: {} isn't after {}",
            a.from_slot,
            now
        );
        return Err(LaneError::BadAnnouncement.into());
    }
    lane::transfer(
        ctx,
        &payer,
        &key,
        rent_exempt_minimum(RECORD_LEN).saturating_sub(lamports),
    )?;
    let bump = [address_and_bump(&a.sha256).1];
    let seeds: &[&[u8]] = &[ADDED_SEED, &a.sha256, &bump];
    ctx.native_invoke_signed(
        solana_system_interface::instruction::allocate(&key, RECORD_LEN as u64),
        &[seeds],
    )?;
    ctx.native_invoke_signed(
        solana_system_interface::instruction::assign(&key, &PROGRAM_ID),
        &[seeds],
    )?;
    let record = ModelRecord {
        live: false,
        weights_accounts: 0,
        sha256: a.sha256,
        length: a.length,
        read_price: a.read_price,
        write_price: a.write_price,
        from_slot: a.from_slot,
        announced_slot: now,
        live_slot: 0,
    };
    let ic = ctx.transaction_context.get_current_instruction_context()?;
    ic.try_borrow_instruction_account(0)?
        .get_data_mut()?
        .copy_from_slice(&record.pack());
    Ok(())
}

/// Retract: accounts are the model's record (w), the authority (w, s), the rules. Only before the
/// model is live; its lamports go to the authority.
pub(crate) fn retract(ctx: &mut InvokeContext) -> Result<(), InstructionError> {
    let ic = ctx.transaction_context.get_current_instruction_context()?;
    ic.check_number_of_instruction_accounts(3)?;
    authority(ctx, 1, 2)?;
    let lamports = {
        let account = ic.try_borrow_instruction_account(0)?;
        let record = (*account.get_owner() == PROGRAM_ID)
            .then(|| ModelRecord::unpack(account.get_data()))
            .flatten();
        match record {
            Some(r) if !r.live => account.get_lamports(),
            Some(r) => {
                ic_msg!(
                    ctx,
                    "Model lane: {} has been live since slot {}: a live model stays",
                    account.get_key(),
                    r.live_slot
                );
                return Err(LaneError::NotAnnounced.into());
            }
            None => {
                ic_msg!(
                    ctx,
                    "Model lane: {} isn't an announced model",
                    account.get_key()
                );
                return Err(LaneError::NotAnnounced.into());
            }
        }
    };
    ic.try_borrow_instruction_account(0)?.set_lamports(0)?;
    ic.try_borrow_instruction_account(1)?
        .checked_add_lamports(lamports)?;
    let mut account = ic.try_borrow_instruction_account(0)?;
    account.set_data_length(0)?;
    account.set_owner(system_program::id().as_ref())?;
    Ok(())
}

/// SetAuthority: accounts are the rules (w), the authority (s) and, unless it is given up for
/// good, the new authority (s), so that it can't be handed to a key nobody holds by a typo.
pub(crate) fn set_authority(
    ctx: &mut InvokeContext,
    hand_over: bool,
) -> Result<(), InstructionError> {
    let ic = ctx.transaction_context.get_current_instruction_context()?;
    ic.check_number_of_instruction_accounts(if hand_over { 3 } else { 2 })?;
    authority(ctx, 1, 0)?;
    let new = match hand_over {
        true if !ic.is_instruction_account_signer(2)? => {
            ic_msg!(ctx, "Model lane: the new authority must sign");
            return Err(InstructionError::MissingRequiredSignature);
        }
        true => ic.get_key_of_instruction_account(2)?.to_bytes(),
        false => [0; 32],
    };
    ic.try_borrow_instruction_account(0)?.get_data_mut()?
        [lane::RULES_AUTHORITY..lane::RULES_AUTHORITY + 32]
        .copy_from_slice(&new);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn layouts_and_addresses() {
        let r = ModelRecord {
            live: true,
            weights_accounts: 386,
            sha256: [7; 32],
            length: 4_040_000_000,
            read_price: 100,
            write_price: 1_000,
            from_slot: 50,
            announced_slot: 20,
            live_slot: 51,
        };
        let d = r.pack();
        assert_eq!(ModelRecord::unpack(&d), Some(r));
        assert_eq!(&d[0..4], b"NLAM");
        assert_eq!(
            (
                rd_u32(&d, 8),
                rd_u32(&d, 12),
                rd_u64(&d, 48),
                rd_u64(&d, 88)
            ),
            (1, 386, 4_040_000_000, 51)
        );
        assert_eq!(ModelRecord::unpack(&d[1..]), None);
        assert_eq!(r.address(), model_address(&[7; 32]));
        assert_ne!(
            weights_address(&r.address(), 0),
            weights_address(&r.address(), 1)
        );
        let a = Announcement {
            sha256: [3; 32],
            length: 9,
            read_price: 1,
            write_price: 2,
            from_slot: 3,
        };
        assert_eq!(a.pack().len(), Announcement::LEN);
        assert_eq!(Announcement::unpack(&a.pack()), a);
    }

    #[test]
    fn only_a_model_is_prepared() {
        assert!(Prepared::from_blob(b"not a model")
            .unwrap_err()
            .contains("not a model"));
    }
}
