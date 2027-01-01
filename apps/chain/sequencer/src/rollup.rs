//! Block production for a single-sequencer SVM rollup.
//!
//! The SVM executes transactions; this module does what a Solana Bank does around
//! it: the admission checks (shape and size limits, sanitization, account locks,
//! signatures, recent-blockhash and duplicate checks, compute-budget parsing),
//! committing results (failed transactions roll back to "fee only"), keeping the
//! program cache in step with program accounts, the per-block clock, and a state
//! root plus chained blockhash per block.

use {
    crate::{
        added::{self, Inspected, Outline, Prepared, WeightsSource},
        bank::{AccountStore, AccountsDb, LinearForkGraph, OverlayAccounts},
        infer, lane, pq, state_root,
    },
    agave_feature_set::FeatureSet,
    agave_reserved_account_keys::ReservedAccountKeys,
    neuron_llm_core::layout::Rules as ModelRules,
    sha2::{Digest, Sha256},
    solana_account::{AccountSharedData, ReadableAccount, WritableAccount},
    solana_clock::{Clock, Epoch, Slot, UnixTimestamp},
    solana_compute_budget::compute_budget_limits::ComputeBudgetLimits,
    solana_compute_budget_instruction::instructions_processor::process_compute_budget_instructions,
    solana_epoch_schedule::EpochSchedule,
    solana_fee_structure::FeeDetails,
    solana_hash::Hash,
    solana_loader_v3_interface::{get_program_data_address, state::UpgradeableLoaderState},
    solana_message::{inner_instruction::InnerInstructionsList, Message},
    solana_program_runtime::{
        invoke_context::BuiltinFunctionRegisterer,
        loaded_programs::{ProgramRuntimeEnvironment, ProgramRuntimeEnvironments},
        program_cache_entry::ProgramCacheEntry,
    },
    solana_pubkey::Pubkey,
    solana_rent::Rent,
    solana_sbpf::program::BuiltinFunctionDefinition,
    solana_sdk_ids::{
        bpf_loader, bpf_loader_deprecated, bpf_loader_upgradeable, compute_budget, system_program,
        sysvar,
    },
    solana_signature::Signature,
    solana_svm::{
        account_loader::{CheckedTransactionDetails, TransactionCheckResult},
        transaction_processing_result::ProcessedTransaction,
        transaction_processor::{
            ExecutionRecordingConfig, TransactionBatchProcessor, TransactionProcessingConfig,
            TransactionProcessingEnvironment,
        },
    },
    solana_svm_feature_set::SVMFeatureSet,
    solana_svm_transaction::svm_message::{SVMMessage, SVMStaticMessage},
    solana_sysvar_id::SysvarId,
    solana_transaction::{sanitized::SanitizedTransaction, Transaction},
    solana_transaction_error::TransactionError,
    std::{
        collections::{BTreeMap, HashMap, HashSet, VecDeque},
        fmt,
        num::NonZeroU32,
        sync::{Arc, LazyLock, RwLock},
        time::{Duration, Instant},
    },
};

pub const LAMPORTS_PER_SIGNATURE: u64 = 5_000;
/// Transactions must reference one of the last this-many blockhashes (as on Solana).
pub const MAX_RECENT_BLOCKHASHES: usize = 150;
/// Rollup transactions may be larger than Solana's 1,232-byte packets.
pub const MAX_TRANSACTION_SIZE: usize = 64 * 1024;
/// Static account keys per transaction: what fits in a 1,232-byte Solana packet
/// (1232 / 32). Agave's compute-budget parser sizes its tables for this and panics
/// on a larger program id index, and CPI resolves account indices as u8, so a
/// longer key list is refused instead of executed.
pub const MAX_ACCOUNT_KEYS: usize = 38;
/// Account locks per transaction (Agave's default limit).
pub const MAX_TX_ACCOUNT_LOCKS: usize = 64;
/// A block holds transactions requesting at most this many compute units in total
/// (each transaction counts its requested limit, not what it ends up using).
pub const MAX_BLOCK_COMPUTE_UNITS: u64 = 48_000_000;
/// Nominal block time used for the clock when no timestamp is supplied.
pub const SLOT_MS: i64 = 400;
/// On a chain with room for big models (`RollupConfig::big_models`), the most compute units
/// a transaction may ask for (Solana's limit, and this chain's without big models, is
/// 1.4M): the classifier of a model of a billion parameters or more is one unit of work
/// that needs more.
pub const BIG_MODELS_MAX_COMPUTE_UNITS: u32 = 3_000_000;
/// On a chain with room for big models, the most account data a transaction may load
/// (Solana's limit, and this chain's without big models, is 64 MiB): a layer of such a model
/// alone is about that.
pub const BIG_MODELS_MAX_LOADED_ACCOUNTS_BYTES: u32 = 256 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReturnData {
    pub program_id: Pubkey,
    pub data: Vec<u8>,
}

#[derive(Debug, Clone)]
pub struct TxOutcome {
    pub signature: Signature,
    pub status: Result<(), TransactionError>,
    pub logs: Vec<String>,
    pub compute_units: u64,
    pub fee: u64,
    /// The transaction landed: it executed, or failed and paid its fee. False means it
    /// was rejected before execution (bad signature, stale blockhash, duplicate, fee
    /// payer can't pay, a rollup limit) and changed nothing.
    pub processed: bool,
    /// Lamports of each of the message's account keys (in key order) before and after
    /// this transaction, including the effect of earlier transactions in the block.
    pub pre_balances: Vec<u64>,
    pub post_balances: Vec<u64>,
    pub return_data: Option<ReturnData>,
    /// Instructions invoked by CPI, one list per top-level instruction (empty when
    /// the transaction didn't execute). Indices refer to the message's account keys.
    pub inner_instructions: InnerInstructionsList,
}

/// Result of executing a transaction against a copy of the state.
#[derive(Debug, Clone)]
pub struct Simulation {
    pub outcome: TxOutcome,
    /// Each of the message's account keys after the transaction (`None`: doesn't exist).
    pub post_accounts: Vec<(Pubkey, Option<AccountSharedData>)>,
}

#[derive(Debug, Clone)]
pub struct Block {
    pub slot: Slot,
    pub unix_timestamp: UnixTimestamp,
    pub parent_blockhash: Hash,
    pub blockhash: Hash,
    /// Merkle root over every account after this block.
    pub state_root: [u8; 32],
    /// Merkle root over the transactions that landed (signature and outcome).
    pub transactions_root: [u8; 32],
    pub transactions: Vec<TxOutcome>,
    /// On a chain with the model lane: the models this block added, the requests it expired and
    /// the answers it recorded, applied after its transactions in this order (`lane`).
    pub lane: lane::LaneWork,
    /// Merkle root over `lane` (all zeros when it is empty, and on a chain without the lane).
    pub lane_root: [u8; 32],
}

/// A transaction refused before execution: it changes nothing and pays no fee.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rejection {
    pub error: TransactionError,
    /// What the error alone doesn't say (the rollup's own limits), for RPC errors and logs.
    pub detail: Option<String>,
}

impl Rejection {
    fn with(error: TransactionError, detail: impl Into<String>) -> Self {
        Rejection {
            error,
            detail: Some(detail.into()),
        }
    }
}

impl From<TransactionError> for Rejection {
    fn from(error: TransactionError) -> Self {
        Rejection {
            error,
            detail: None,
        }
    }
}

impl fmt::Display for Rejection {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match &self.detail {
            Some(detail) => write!(f, "{}: {detail}", self.error),
            None => write!(f, "{}", self.error),
        }
    }
}

/// What the admission checks learned about a transaction.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CheckedTransaction {
    pub signature: Signature,
    /// Compute units it requests: what it counts against a block's budget.
    pub compute_unit_limit: u64,
    pub fee: u64,
}

/// A transaction that passed the stateless checks, with its parsed compute budget.
struct Sanitized {
    tx: SanitizedTransaction,
    limits: ComputeBudgetLimits,
    /// Post-quantum attestations it carries (zero while post-quantum keys are off): each
    /// pays the per-signature fee.
    attestations: u64,
    /// What it is remembered by besides its first signature (`pq::seen_marker`), when it
    /// carries attestations.
    seen_marker: Option<Signature>,
}

impl Sanitized {
    fn checked(&self) -> CheckedTransaction {
        CheckedTransaction {
            signature: *self.tx.signature(),
            compute_unit_limit: self.limits.compute_unit_limit as u64,
            fee: fee_details(
                &self.tx,
                self.limits.get_prioritization_fee(),
                self.attestations,
            )
            .total_fee(),
        }
    }
}

/// The runtime features every block runs with (see `features`): those of Agave 3.0.13, which
/// the chain ran on before 4.4.
static FEATURE_SET: LazyLock<FeatureSet> = LazyLock::new(crate::features::chain_feature_set);

/// The rent the chain has used since genesis: Agave 3.x's defaults, 3,480 lamports per byte
/// year and rent-exempt at two years (so 6,960 lamports per byte, with 128 bytes of overhead
/// per account), 50% burned. The 4.x SDK's default gives the same minimum balances, but its
/// Rent sysvar bytes differ (6,960 per byte at a threshold of 1.0), which would change the
/// genesis state; the chain keeps these.
#[allow(deprecated)]
pub fn chain_rent() -> Rent {
    Rent {
        lamports_per_byte: 3_480,
        exemption_threshold: 2.0f64.to_le_bytes(),
        burn_percent: 50,
    }
}

/// `chain_rent().minimum_balance(len)`, also for an account over 10 MiB (a big model's unit,
/// placed at genesis), for which `Rent::minimum_balance` panics since solana-rent 4.5. It is
/// the number 3.x's rent gave for every size: 2 × (128 + len) × 3,480.
pub fn rent_exempt_minimum(len: usize) -> u64 {
    chain_rent().minimum_balance_unchecked(len)
}

static RESERVED_ACCOUNT_KEYS: LazyLock<HashSet<Pubkey>> = LazyLock::new(|| {
    let mut keys = ReservedAccountKeys::default();
    keys.update_active_set(&FEATURE_SET);
    keys.active
});

/// The reserved set with the builtins a chain's rules add: the post-quantum keys program once
/// those are active, and the lane program on a chain with the model lane.
static RESERVED_ACCOUNT_KEYS_WITH: LazyLock<[HashSet<Pubkey>; 4]> = LazyLock::new(|| {
    std::array::from_fn(|i| {
        let mut keys = RESERVED_ACCOUNT_KEYS.clone();
        if i & 1 != 0 {
            keys.insert(pq::PROGRAM_ID);
        }
        if i & 2 != 0 {
            keys.insert(lane::PROGRAM_ID);
        }
        keys
    })
});

fn reserved_keys(post_quantum: bool, lane: bool) -> &'static HashSet<Pubkey> {
    &RESERVED_ACCOUNT_KEYS_WITH[post_quantum as usize | (lane as usize) << 1]
}

/// What a rollup is configured with besides its genesis time. Part of the chain's rules:
/// every node that produces or replays its blocks needs the same values.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct RollupConfig {
    /// The slot from which post-quantum keys exist (`pq`): the block at this slot is the
    /// first that has the program's account and applies its admission rules. `Some(0)`:
    /// from genesis (the program's account is part of the genesis state). `None`: never,
    /// and the chain is exactly what it was before post-quantum keys existed.
    pub post_quantum_activation_slot: Option<Slot>,
    /// Room for big models, from genesis: a model placed at genesis may keep a unit that's
    /// too big for a 10 MiB account in an account of its own (`models::MAX_BIG_MODEL_ACCOUNT`),
    /// which the layer syscall reads in place (`infer::LAYER_WEIGHTS_BY_ACCOUNT`); a
    /// transaction may ask for `BIG_MODELS_MAX_COMPUTE_UNITS` and load
    /// `BIG_MODELS_MAX_LOADED_ACCOUNTS_BYTES`; and the classifier may be as big as a layer.
    /// `false`: the chain is exactly what it was before this existed.
    pub big_models: bool,
    /// Room for wide models as well (Qwen3's shape), from genesis, on a chain with big models
    /// only: the layer syscall runs layers whose heads aren't the model's width divided by its
    /// heads, that normalize each head's query and key, or that use another norm epsilon
    /// (`infer::LAYER_WIDE`), and `sol_infer_logits_i8` runs a classifier too big for one
    /// transaction a piece at a time. `false`: the chain is exactly what it was before this
    /// existed.
    pub wide_models: bool,
    /// The slot from which the chain has the model lane (`lane`): the lane program is a builtin,
    /// a block records the answers the node's engine wrote and the requests it expired after its
    /// transactions, and its hash commits to them (`neuron-block-v3`). `Some(0)`: from genesis,
    /// where the lane's rules and each model's terms are genesis accounts (`lane::accounts`). A
    /// later slot comes from `Rollup::schedule_model_lane`, which also takes those accounts: the
    /// block at that slot is the first with them, and every block before it is what it was.
    /// `None`: never, and the chain is exactly what it was before this existed.
    pub model_lane_activation_slot: Option<Slot>,
}

/// Accounts transactions may not write-lock (sysvars, builtins, ...): Agave's active
/// reserved set, demoted to read-only in every message, as on Solana.
pub fn reserved_account_keys() -> &'static HashSet<Pubkey> {
    &RESERVED_ACCOUNT_KEYS
}

/// The checks that need nothing but the transaction: size, signature count, account
/// key and lock limits (no duplicates), sanitization, no loader-v3 instructions and a
/// valid compute budget. Cheap and bounded, so run them before verifying signatures.
///
/// The fee it reports doesn't count post-quantum attestations, which depend on whether they
/// are active for the next block: `Rollup::check_transaction` and `Rollup::fee_for_message` do.
pub fn sanitize_transaction(tx: &Transaction) -> Result<CheckedTransaction, Rejection> {
    sanitize(tx.clone(), reserved_keys(false, false), false).map(|s| s.checked())
}

/// Which signatures admission verifies.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Verify {
    /// None: a simulation that asked to skip them.
    Nothing,
    /// Ed25519, then every post-quantum attestation: what a block does.
    Everything,
    /// The post-quantum attestations only. The caller has verified Ed25519.
    PostQuantumOnly,
}

impl Verify {
    fn all_or_nothing(verify_signatures: bool) -> Self {
        match verify_signatures {
            true => Verify::Everything,
            false => Verify::Nothing,
        }
    }
}

/// Verify every Ed25519 signature. Call after `sanitize_transaction`, which bounds the work.
pub fn verify_signatures(tx: &Transaction) -> Result<(), Rejection> {
    tx.verify().map_err(Rejection::from)
}

/// What a compute-budget instruction of `tx` asks for, as written: the u32 after
/// `discriminator` (2: compute units, 4: account data to load). Solana's parser, which has
/// already accepted the instructions, caps both at Solana's limits.
fn compute_budget_request(tx: &SanitizedTransaction, discriminator: u8) -> Option<u32> {
    SVMStaticMessage::program_instructions_iter(tx)
        .filter(|(id, _)| compute_budget::check_id(id))
        .find_map(|(_, ix)| match ix.data {
            [d, a, b, c, e] if *d == discriminator => Some(u32::from_le_bytes([*a, *b, *c, *e])),
            _ => None,
        })
}

fn sanitize(
    tx: Transaction,
    reserved: &HashSet<Pubkey>,
    big_models: bool,
) -> Result<Sanitized, Rejection> {
    use TransactionError::*;
    let size = bincode::serialized_size(&tx).map_err(|_| SanitizeFailure)? as usize;
    if size > MAX_TRANSACTION_SIZE {
        return Err(Rejection::with(
            SanitizeFailure,
            format!("transaction is {size} bytes, the limit is {MAX_TRANSACTION_SIZE}"),
        ));
    }
    let keys = tx.message.account_keys.len();
    if keys > MAX_ACCOUNT_KEYS {
        return Err(Rejection::with(
            TooManyAccountLocks,
            format!("{keys} account keys, the limit is {MAX_ACCOUNT_KEYS}"),
        ));
    }
    let required = tx.message.header.num_required_signatures as usize;
    if tx.signatures.len() != required {
        return Err(Rejection::with(
            SanitizeFailure,
            format!(
                "{} signatures for {required} required signers",
                tx.signatures.len()
            ),
        ));
    }
    let tx = SanitizedTransaction::try_from_legacy_transaction(tx, reserved)?;
    SanitizedTransaction::validate_account_locks(tx.message(), MAX_TX_ACCOUNT_LOCKS)?;
    if let Some(i) = SVMStaticMessage::program_instructions_iter(&tx)
        .position(|(id, _)| bpf_loader_upgradeable::check_id(id))
    {
        return Err(Rejection::with(
            InvalidProgramForExecution,
            format!("instruction {i} calls the upgradeable loader; deploys, upgrades and other loader-v3 instructions are disabled on the Neuron rollup (programs are deployed at genesis)"),
        ));
    }
    let mut limits = process_compute_budget_instructions(
        SVMStaticMessage::program_instructions_iter(&tx),
        &FEATURE_SET,
    )?;
    if big_models {
        // A transaction that asks for more than Solana's limits gets it, up to this chain's.
        // One that doesn't say how much it loads may load as much as the chain allows, as on
        // Solana.
        if let Some(units) = compute_budget_request(&tx, 2) {
            limits.compute_unit_limit = units.min(BIG_MODELS_MAX_COMPUTE_UNITS);
        }
        let loads = compute_budget_request(&tx, 4)
            .unwrap_or(BIG_MODELS_MAX_LOADED_ACCOUNTS_BYTES)
            .min(BIG_MODELS_MAX_LOADED_ACCOUNTS_BYTES);
        limits.loaded_accounts_bytes =
            NonZeroU32::new(loads).unwrap_or(limits.loaded_accounts_bytes);
    }
    Ok(Sanitized {
        tx,
        limits,
        attestations: 0,
        seen_marker: None,
    })
}

/// The legacy message a sanitized transaction was built from.
fn legacy_message(tx: &SanitizedTransaction) -> &Message {
    tx.message()
        .legacy_message()
        .expect("the rollup only builds sanitized transactions from legacy ones")
}

fn fee_details(
    tx: &SanitizedTransaction,
    prioritization_fee: u64,
    attestations: u64,
) -> FeeDetails {
    let signatures = tx
        .num_transaction_signatures()
        .saturating_add(tx.num_ed25519_signatures())
        .saturating_add(tx.num_secp256k1_signatures())
        .saturating_add(tx.num_secp256r1_signatures())
        .saturating_add(attestations);
    FeeDetails::new(
        signatures.saturating_mul(LAMPORTS_PER_SIGNATURE),
        prioritization_fee,
    )
}

pub struct Rollup {
    accounts: AccountsDb,
    // The processor holds a Weak reference; keep the graph alive.
    _fork_graph: Arc<RwLock<LinearForkGraph>>,
    processor: TransactionBatchProcessor<LinearForkGraph>,
    /// The features every block runs with (`features::chain_feature_set`), before any
    /// slot-activated one.
    feature_set: SVMFeatureSet,
    config: RollupConfig,
    epoch_schedule: EpochSchedule,
    genesis_time: UnixTimestamp,
    slot: Slot,
    unix_timestamp: UnixTimestamp,
    blockhash: Hash,
    recent_blockhashes: VecDeque<Hash>,
    /// Signatures that landed, by the blockhash they reference. A blockhash that
    /// leaves the recent window takes its signatures with it: those transactions
    /// fail the blockhash check anyway.
    seen_signatures: HashMap<Hash, HashSet<Signature>>,
    state_root: [u8; 32],
    timings: BlockTimings,
    /// The lane's rules and each model's terms, for the block that brings in the lane on a chain
    /// that started without it (`schedule_model_lane`).
    lane_start: Vec<(Pubkey, AccountSharedData)>,
    /// The slot the lane's levels account is made at (`schedule_answer_levels`): from it an Open
    /// may name a level, and until then it can't.
    answer_levels_from: Option<Slot>,
    bigger_models_from: Option<Slot>,
    /// Models whose files this node has ready, for a block that adds them (`provide_model`).
    ready: HashMap<Pubkey, Prepared>,
    /// Each model added since genesis, with the accounts of its weights and their leaves: what
    /// a snapshot leaves out, because the file gives it back.
    added: BTreeMap<Pubkey, Vec<(Pubkey, [u8; 32])>>,
    /// Every account of those weights, by address. They are in the state root by their leaves and
    /// aren't in `accounts`: they never change, so their bytes are read from the model's file
    /// only when a transaction reads one (`weights_source`, `lend_weights`).
    weights: BTreeMap<Pubkey, WeightsPiece>,
    /// What each added model's file is.
    files: BTreeMap<Pubkey, Inspected>,
    weights_source: Option<Arc<dyn WeightsSource>>,
    /// Weights' accounts handed over for the next block, checked against their leaves.
    lent: HashMap<Pubkey, AccountSharedData>,
}

/// One account of an added model's weights: where its bytes are in the model's file, and its
/// leaf in the state root.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WeightsPiece {
    pub account: Pubkey,
    pub model: Pubkey,
    pub index: u32,
    pub offset: u64,
    pub len: usize,
    pub leaf: [u8; 32],
}

impl WeightsPiece {
    /// `bytes` as this account, if they are its bytes.
    pub fn account_of(&self, bytes: &[u8]) -> Result<AccountSharedData, String> {
        if bytes.len() != self.len
            || added::weights_leaf(&self.model, self.index, bytes) != self.leaf
        {
            return Err(format!(
                "the bytes given for account {} of model {}'s weights aren't the ones the chain holds",
                self.index, self.model
            ));
        }
        Ok(added::weights_account(&self.model, bytes))
    }
}

/// The accounts a transaction reads, with the weights' accounts it names put in front of the
/// store the block runs on.
struct WithWeights<'a, S> {
    inner: &'a S,
    weights: HashMap<Pubkey, AccountSharedData>,
}

impl<S: AccountStore> AccountStore for WithWeights<'_, S> {
    fn get(&self, pubkey: &Pubkey) -> Option<AccountSharedData> {
        match self.weights.get(pubkey) {
            Some(account) => Some(account.clone()),
            None => self.inner.get(pubkey),
        }
    }
    fn store(&self, pubkey: Pubkey, account: AccountSharedData) {
        // Nothing writes a weights' account (`refuse_writing_weights`).
        debug_assert!(!self.weights.contains_key(&pubkey));
        self.inner.store(pubkey, account)
    }
}

impl<S: AccountStore> solana_svm_callback::InvokeContextCallback for WithWeights<'_, S> {}

impl<S: AccountStore> solana_svm_callback::TransactionProcessingCallback for WithWeights<'_, S> {
    fn get_account_shared_data(&self, pubkey: &Pubkey) -> Option<AccountSharedData> {
        self.get(pubkey)
    }
}

/// What a rollup is besides its accounts, at its latest block: with the accounts, everything
/// a snapshot needs to carry on from there (`Rollup::meta`, `Rollup::restore`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RollupMeta {
    pub slot: Slot,
    pub unix_timestamp: UnixTimestamp,
    pub blockhash: Hash,
    pub state_root: [u8; 32],
    /// Oldest first; the last is `blockhash`.
    pub recent_blockhashes: Vec<Hash>,
    /// Signatures that landed, by the recent blockhash they reference (duplicate
    /// detection), in `recent_blockhashes` order, each list sorted.
    pub seen_signatures: Vec<(Hash, Vec<Signature>)>,
}

/// Where the last block's time went: running its transactions, and the state root.
#[derive(Debug, Clone, Copy, Default)]
pub struct BlockTimings {
    pub execute: Duration,
    pub state_root: Duration,
}

fn sha256(parts: &[&[u8]]) -> [u8; 32] {
    let mut h = Sha256::new();
    for p in parts {
        h.update(p);
    }
    h.finalize().into()
}

/// A block's hash (slot 0 has its own, `genesis_blockhash`). `lane_root`: on a chain with the model
/// lane at that slot, the root of the block's lane work, zeros when it has none.
pub fn block_hash(
    parent: &Hash,
    slot: Slot,
    unix_timestamp: UnixTimestamp,
    state_root: &[u8; 32],
    transactions_root: &[u8; 32],
    lane_root: Option<&[u8; 32]>,
) -> Hash {
    let (slot, time) = (slot.to_le_bytes(), unix_timestamp.to_le_bytes());
    Hash::new_from_array(match lane_root {
        None => sha256(&[
            b"neuron-block-v2",
            parent.as_ref(),
            &slot,
            &time,
            state_root,
            transactions_root,
        ]),
        Some(lane_root) => sha256(&[
            b"neuron-block-v3",
            parent.as_ref(),
            &slot,
            &time,
            state_root,
            transactions_root,
            lane_root,
        ]),
    })
}

/// Slot 0's blockhash: commits to the genesis time and the whole genesis state.
fn genesis_blockhash(genesis_time: UnixTimestamp, state_root: &[u8; 32]) -> Hash {
    Hash::new_from_array(sha256(&[
        b"neuron-genesis-v2",
        &genesis_time.to_le_bytes(),
        state_root,
    ]))
}

/// One landed transaction in a block's transactions root.
fn transaction_leaf(outcome: &TxOutcome) -> [u8; 32] {
    let err = match &outcome.status {
        Ok(()) => Vec::new(),
        Err(e) => bincode::serialize(e).expect("transaction error serializes"),
    };
    sha256(&[
        b"neuron-tx-v1",
        outcome.signature.as_ref(),
        &[outcome.status.is_ok() as u8],
        &outcome.fee.to_le_bytes(),
        &outcome.compute_units.to_le_bytes(),
        &err,
    ])
}

/// Merkle root over the transactions that landed, in block order. Rejected
/// transactions change nothing and are not part of the block.
pub fn transactions_root(outcomes: &[TxOutcome]) -> [u8; 32] {
    state_root::merkle_root(
        outcomes
            .iter()
            .filter(|o| o.processed)
            .map(transaction_leaf)
            .collect(),
    )
}

impl Rollup {
    /// Empty rollup with the builtins (system, loaders, compute budget) and sysvars.
    /// Deploy programs and fund accounts before the first block.
    pub fn new(genesis_time: UnixTimestamp) -> Self {
        Self::with_config(genesis_time, RollupConfig::default())
    }

    /// `new`, with the chain's configured rules. A model lane that starts after genesis isn't
    /// configured here but scheduled (`schedule_model_lane`), because it comes with accounts.
    pub fn with_config(genesis_time: UnixTimestamp, config: RollupConfig) -> Self {
        assert!(
            config.model_lane_activation_slot.is_none_or(|slot| slot == 0),
            "a model lane that starts after genesis is scheduled (schedule_model_lane), with its rules and terms"
        );
        let feature_set = FEATURE_SET.runtime_features();
        let fork_graph = Arc::new(RwLock::new(LinearForkGraph));
        // What `TransactionBatchProcessor::new` does (a test-only constructor since 4.x).
        let mut processor = TransactionBatchProcessor::new_uninitialized(0, 0);
        processor
            .global_program_cache
            .write()
            .unwrap()
            .set_fork_graph(Arc::downgrade(&fork_graph));
        processor.program_runtime_environment =
            infer::runtime_environment(&feature_set, config.big_models, config.wide_models);
        let mut rollup = Self {
            accounts: AccountsDb::default(),
            _fork_graph: fork_graph,
            processor,
            feature_set,
            config,
            epoch_schedule: EpochSchedule::without_warmup(),
            genesis_time,
            slot: 0,
            unix_timestamp: genesis_time,
            blockhash: Hash::default(),
            recent_blockhashes: VecDeque::new(),
            seen_signatures: HashMap::new(),
            state_root: [0; 32],
            timings: BlockTimings::default(),
            lane_start: Vec::new(),
            answer_levels_from: None,
            bigger_models_from: None,
            ready: HashMap::new(),
            added: BTreeMap::new(),
            weights: BTreeMap::new(),
            files: BTreeMap::new(),
            weights_source: None,
            lent: HashMap::new(),
        };
        rollup.write_sysvars();
        rollup
            .processor
            .fill_missing_sysvar_cache_entries(&rollup.accounts);
        rollup.register_builtins();
        if config.post_quantum_activation_slot == Some(0) {
            rollup.register_post_quantum_builtin();
        }
        if config.model_lane_activation_slot == Some(0) {
            rollup.register_lane_builtin();
        }
        rollup.admin_changed();
        rollup
    }

    pub fn config(&self) -> RollupConfig {
        self.config
    }

    /// Switch post-quantum keys on from the block at `slot`, on a chain that has been running
    /// without them: every block up to `slot - 1` stays exactly what it was, and replaying
    /// the chain needs the same slot (`RollupConfig::post_quantum_activation_slot`), so
    /// whoever calls this has to record it with the chain.
    ///
    /// Lamports someone sent to the program's address beforehand don't stop it: the
    /// activation block puts the program's account there whatever was at the address (no
    /// one holds a key for it, so it can only ever have been lamports).
    pub fn schedule_post_quantum(&mut self, slot: Slot) -> Result<(), String> {
        if let Some(activation) = self.config.post_quantum_activation_slot {
            return Err(format!(
                "post-quantum keys already start at slot {activation}"
            ));
        }
        if slot <= self.slot {
            return Err(format!(
                "post-quantum keys can only start after the tip (slot {}), not at slot {slot}",
                self.slot
            ));
        }
        self.config.post_quantum_activation_slot = Some(slot);
        Ok(())
    }

    /// Whether the block at `slot` has post-quantum keys: their program and its admission rules.
    pub fn post_quantum_active_at(&self, slot: Slot) -> bool {
        self.config
            .post_quantum_activation_slot
            .is_some_and(|activation| slot >= activation)
    }

    /// Add the post-quantum keys program: its account (so it is in the state root from
    /// here on) and its entry in the program cache. Storing the account again is harmless.
    fn register_post_quantum_builtin(&self) {
        self.add_builtin(pq::PROGRAM_ID, pq::PROGRAM_NAME, pq::Entrypoint::register);
    }

    /// Bring in the model lane from the block at `slot`, on a chain that has been running
    /// without it: that block starts by storing the lane program, its `rules` and the terms of
    /// each of `models`, and from it on a block records answers and its hash commits to them.
    /// Every block up to `slot - 1` stays exactly what it was. Replaying the chain needs the same
    /// slot, rules and terms, so whoever calls this has to record them with the chain.
    ///
    /// As with post-quantum keys, lamports sent to those addresses beforehand don't stop it: no
    /// one can sign for them, so they can only ever have been lamports, and the accounts are
    /// stored whatever was there.
    pub fn schedule_model_lane(
        &mut self,
        slot: Slot,
        rules: &lane::Rules,
        models: &[lane::ModelTerms],
    ) -> Result<(), String> {
        if let Some(activation) = self.config.model_lane_activation_slot {
            return Err(format!(
                "the model lane already starts at slot {activation}"
            ));
        }
        if slot <= self.slot {
            return Err(format!(
                "the model lane can only start after the tip (slot {}), not at slot {slot}",
                self.slot
            ));
        }
        self.config.model_lane_activation_slot = Some(slot);
        self.lane_start = lane::accounts(rules, models);
        Ok(())
    }

    /// Have the lane's Open take a level from the block at `slot`, on a chain that has the lane
    /// by then: that block starts by making the levels account (`lane::levels_account`), and
    /// every block before it is what it was. Replaying the chain needs the same slot.
    pub fn schedule_answer_levels(&mut self, slot: Slot) -> Result<(), String> {
        if let Some(from) = self.answer_levels_from {
            return Err(format!("answer levels already start at slot {from}"));
        }
        if !self.model_lane_active_at(slot) {
            return Err(format!(
                "answer levels need the model lane, which this chain doesn't have at slot {slot}"
            ));
        }
        if slot <= self.slot {
            return Err(format!(
                "answer levels can only start after the tip (slot {}), not at slot {slot}",
                self.slot
            ));
        }
        if let Some(there) = self.accounts.get(&lane::levels_address()) {
            if !lane::is_plain_system_account(&there) {
                return Err(format!(
                    "an account that isn't just lamports is at the levels address {} already",
                    lane::levels_address()
                ));
            }
        }
        self.answer_levels_from = Some(slot);
        Ok(())
    }

    /// Whether the block at `slot` takes a level in Open.
    pub fn answer_levels_active_at(&self, slot: Slot) -> bool {
        self.answer_levels_from.is_some_and(|from| slot >= from)
    }

    pub fn schedule_bigger_models(&mut self, slot: Slot) -> Result<(), String> {
        if let Some(from) = self.bigger_models_from {
            return Err(format!("bigger models already start at slot {from}"));
        }
        if self.slot > 0 && slot <= self.slot {
            return Err(format!(
                "bigger models can only start after the tip (slot {}), not at slot {slot}",
                self.slot
            ));
        }
        self.bigger_models_from = Some(slot);
        Ok(())
    }

    pub fn bigger_models_active_at(&self, slot: Slot) -> bool {
        self.bigger_models_from.is_some_and(|from| slot >= from)
    }

    pub fn model_rules_at(&self, slot: Slot) -> ModelRules {
        match self.bigger_models_active_at(slot) {
            true => ModelRules::Bigger,
            false => ModelRules::Chain,
        }
    }

    pub fn can_add_at(&self, model: &Pubkey, slot: Slot) -> bool {
        self.ready
            .get(model)
            .is_none_or(|prepared| prepared.fits(self.model_rules_at(slot)))
    }

    /// Whether the block at `slot` has the model lane.
    pub fn model_lane_active_at(&self, slot: Slot) -> bool {
        self.config
            .model_lane_activation_slot
            .is_some_and(|activation| slot >= activation)
    }

    // ----- models added after genesis (`added`) -----

    /// Hand over a model's file, ready for the block that adds it. A model that isn't announced
    /// can be handed over too: it just waits.
    pub fn provide_model(&mut self, prepared: Prepared) {
        self.ready.insert(prepared.model(), prepared);
    }

    /// Whether this node holds `model`'s file: handed over, or already part of the chain. A block
    /// that adds a model it doesn't hold can't be run yet, which isn't the same as a wrong block.
    pub fn holds_model(&self, model: &Pubkey) -> bool {
        self.ready.contains_key(model) || self.added.contains_key(model)
    }

    /// Forget a file handed over for a model that isn't coming any more.
    pub fn drop_model(&mut self, model: &Pubkey) {
        self.ready.remove(model);
    }

    /// The models added since genesis, with the accounts of each one's weights and their leaves
    /// in the state root.
    pub fn added_models(&self) -> &BTreeMap<Pubkey, Vec<(Pubkey, [u8; 32])>> {
        &self.added
    }

    /// Put an added model's weights in the state, by their leaves, and remember which accounts
    /// they are. Whatever was at their addresses before (only lamports can have been) goes, as it
    /// always has.
    fn store_weights(&mut self, prepared: Prepared) {
        let (model, file) = (prepared.model(), *prepared.file());
        let length = file.length;
        self.files.insert(model, file);
        let leaves = prepared.into_weights();
        for (index, &(account, leaf)) in leaves.iter().enumerate() {
            self.accounts.store(account, AccountSharedData::default());
            let (offset, len) = added::weights_range(length, index as u32);
            let piece = WeightsPiece {
                account,
                model,
                index: index as u32,
                offset,
                len,
                leaf,
            };
            self.weights.insert(account, piece);
        }
        self.added.insert(model, leaves);
    }

    /// `model`'s outline: the facts of its file and the leaves of its weights, for a node that
    /// doesn't keep the file. Of a model added, or handed over and waiting for its block.
    pub fn model_outline(&self, model: &Pubkey) -> Option<Outline> {
        if let Some(prepared) = self.ready.get(model) {
            return Some(prepared.outline());
        }
        Some(Outline {
            file: *self.files.get(model)?,
            leaves: self
                .added
                .get(model)?
                .iter()
                .map(|(_, leaf)| *leaf)
                .collect(),
        })
    }

    /// Where the node reads the bytes of added models' weights when a transaction reads them.
    pub fn set_weights_source(&mut self, source: Arc<dyn WeightsSource>) {
        self.weights_source = Some(source);
    }

    /// `account`, if it is one of an added model's weights.
    pub fn weights_piece(&self, account: &Pubkey) -> Option<WeightsPiece> {
        self.weights.get(account).copied()
    }

    /// The weights' accounts `txs` name that this rollup doesn't have the bytes of for the next
    /// block: each once, in the order named.
    pub fn weights_named(&self, txs: &[Transaction]) -> Vec<WeightsPiece> {
        if self.weights.is_empty() {
            return Vec::new();
        }
        let mut seen = HashSet::new();
        txs.iter()
            .flat_map(|tx| &tx.message.account_keys)
            .filter(|key| !self.lent.contains_key(*key) && seen.insert(**key))
            .filter_map(|key| self.weights_piece(key))
            .collect()
    }

    /// Hand over the bytes of a weights' account for the next block, as a node without the
    /// model's file gets them. They must be the ones the state's leaf says.
    pub fn lend_weights(&mut self, account: &Pubkey, bytes: &[u8]) -> Result<(), String> {
        let piece = self
            .weights_piece(account)
            .ok_or_else(|| format!("{account} holds no model's weights"))?;
        let account_data = piece.account_of(bytes)?;
        self.lent.insert(*account, account_data);
        Ok(())
    }

    /// A weights' account with its bytes: handed over, or read from the model's file and checked
    /// against its leaf. `None`: `account` holds no model's weights.
    pub fn read_weights(&self, account: &Pubkey) -> Option<Result<AccountSharedData, String>> {
        let piece = self.weights_piece(account)?;
        if let Some(lent) = self.lent.get(account) {
            return Some(Ok(lent.clone()));
        }
        let source = match &self.weights_source {
            Some(source) => source,
            None => {
                return Some(Err(format!(
                    "this node has nowhere to read model {}'s weights from",
                    piece.model
                )))
            }
        };
        Some(
            source
                .read(&piece.model, piece.offset, piece.len)
                .and_then(|bytes| piece.account_of(&bytes)),
        )
    }

    /// Read the weights' accounts `txs` name, ahead of the block they go in, and keep them for it.
    /// `Err`: those that can't be read here, and why. A block of such transactions can't be run
    /// until they are handed over (`lend_weights`).
    pub fn gather_weights(
        &mut self,
        txs: &[Transaction],
    ) -> Result<(), Vec<(WeightsPiece, String)>> {
        let mut missing = Vec::new();
        for piece in self.weights_named(txs) {
            match self.read_weights(&piece.account) {
                Some(Ok(account)) => {
                    self.lent.insert(piece.account, account);
                }
                Some(Err(why)) => missing.push((piece, why)),
                None => unreachable!("a weights' account"),
            }
        }
        match missing.is_empty() {
            true => Ok(()),
            false => Err(missing),
        }
    }

    /// The weights' accounts the admitted `txs` read, with their bytes. A block can't be run
    /// without them, so one that can't be read is a fault of this node (`gather_weights` says so
    /// beforehand).
    fn weights_for(
        &self,
        txs: &[&SanitizedTransaction],
    ) -> Result<HashMap<Pubkey, AccountSharedData>, String> {
        let mut found = HashMap::new();
        if self.weights.is_empty() {
            return Ok(found);
        }
        for key in txs.iter().flat_map(|tx| tx.message().account_keys().iter()) {
            if found.contains_key(key) {
                continue;
            }
            if let Some(read) = self.read_weights(key) {
                found.insert(*key, read?);
            }
        }
        Ok(found)
    }

    /// Lamports at `key`, a weights' account's among them.
    fn lamports_at(&self, accounts: &impl AccountStore, key: &Pubkey) -> u64 {
        match self.weights.contains_key(key) {
            true => 1,
            false => accounts.get(key).map(|a| a.lamports()).unwrap_or(0),
        }
    }

    fn balances(&self, accounts: &impl AccountStore, keys: &[Pubkey]) -> Vec<u64> {
        keys.iter().map(|k| self.lamports_at(accounts, k)).collect()
    }

    fn add_model(&mut self, model: &Pubkey, rules: &lane::Rules) -> Result<(), String> {
        let prepared = self
            .ready
            .get(model)
            .ok_or("this node doesn't hold its file")?;
        let (record, terms) = added::apply(
            prepared,
            self.accounts.get(model),
            rules,
            self.model_rules_at(self.slot),
            self.slot,
        )?;
        let prepared = self.ready.remove(model).expect("just read");
        self.accounts.store(*model, record);
        let (key, account) = lane::terms_account(&terms);
        self.accounts.store(key, account);
        self.store_weights(prepared);
        Ok(())
    }

    fn register_lane_builtin(&self) {
        self.add_builtin(
            lane::PROGRAM_ID,
            lane::PROGRAM_NAME,
            lane::Entrypoint::register,
        );
    }

    /// The account keys the block at `slot` won't let a transaction write.
    fn reserved_keys_at(&self, slot: Slot) -> &'static HashSet<Pubkey> {
        reserved_keys(
            self.post_quantum_active_at(slot),
            self.model_lane_active_at(slot),
        )
    }

    /// Add a builtin program: its account and its entry in the program cache. The account is
    /// what Agave 3.0's `add_builtin` stored through the bank's callback (native loader, one
    /// lamport, its name as data); 4.x leaves it to the caller. Storing it again is harmless.
    fn add_builtin(&self, id: Pubkey, name: &str, register: BuiltinFunctionRegisterer) {
        self.accounts.store(
            id,
            AccountSharedData::from(solana_account::Account {
                lamports: 1,
                data: name.as_bytes().to_vec(),
                owner: solana_sdk_ids::native_loader::id(),
                executable: true,
                rent_epoch: 0,
            }),
        );
        self.processor
            .add_builtin(id, ProgramCacheEntry::new_builtin(register));
    }

    fn register_builtins(&self) {
        let builtins: [(Pubkey, &str, BuiltinFunctionRegisterer); 5] = [
            (
                bpf_loader_upgradeable::id(),
                "solana_bpf_loader_upgradeable_program",
                solana_bpf_loader_program::Entrypoint::register,
            ),
            (
                bpf_loader::id(),
                "solana_bpf_loader_program",
                solana_bpf_loader_program::Entrypoint::register,
            ),
            (
                bpf_loader_deprecated::id(),
                "solana_bpf_loader_deprecated_program",
                solana_bpf_loader_program::Entrypoint::register,
            ),
            (
                system_program::id(),
                "system_program",
                solana_system_program::system_processor::Entrypoint::register,
            ),
            (
                compute_budget::id(),
                "compute_budget_program",
                solana_compute_budget_program::Entrypoint::register,
            ),
        ];
        for (id, name, register) in builtins {
            self.add_builtin(id, name, register);
        }
    }

    fn epoch(&self, slot: Slot) -> Epoch {
        self.epoch_schedule.get_epoch(slot)
    }

    fn store_sysvar<T: SysvarId + serde::Serialize>(&self, value: &T) {
        let data = bincode::serialize(value).expect("sysvar serializes");
        let mut account = AccountSharedData::new_with_data(1, vec![0; data.len()], &sysvar::id());
        account.set_data_from_slice(&data);
        self.accounts.store(T::id(), account);
    }

    fn write_clock(&self) {
        self.store_sysvar(&Clock {
            slot: self.slot,
            epoch_start_timestamp: self.genesis_time,
            epoch: self.epoch(self.slot),
            leader_schedule_epoch: self.epoch(self.slot),
            unix_timestamp: self.unix_timestamp,
        });
    }

    fn write_sysvars(&self) {
        self.write_clock();
        self.store_sysvar(&chain_rent());
        self.store_sysvar(&self.epoch_schedule);
    }

    fn compute_state_root(&self) -> [u8; 32] {
        state_root::merkle_root(
            self.state_leaves()
                .into_iter()
                .map(|(_, leaf)| leaf)
                .collect(),
        )
    }

    /// After a genesis/admin write: recompute the state root and, before the first
    /// block, the genesis blockhash (which commits to the genesis state).
    fn admin_changed(&mut self) {
        self.state_root = self.compute_state_root();
        if self.slot == 0 {
            self.blockhash = genesis_blockhash(self.genesis_time, &self.state_root);
            self.recent_blockhashes = VecDeque::from([self.blockhash]);
        }
    }

    // ----- state access -----

    pub fn slot(&self) -> Slot {
        self.slot
    }
    pub fn state_root(&self) -> [u8; 32] {
        self.state_root
    }
    /// How long the last block took to execute and to compute its state root.
    pub fn last_block_timings(&self) -> BlockTimings {
        self.timings
    }
    /// The current state root's leaves in tree order (for account proofs): every account's, the
    /// added models' weights among them.
    pub fn state_leaves(&self) -> Vec<(Pubkey, [u8; 32])> {
        let accounts = self.accounts.state_leaves();
        if self.weights.is_empty() {
            return accounts;
        }
        let weights = self.weights.values().map(|p| (p.account, p.leaf));
        let mut merged = Vec::with_capacity(accounts.len() + self.weights.len());
        let (mut a, mut w) = (accounts.into_iter().peekable(), weights.peekable());
        loop {
            let next = match (a.peek(), w.peek()) {
                (Some(x), Some(y)) if x.0 < y.0 => a.next(),
                (Some(_), Some(_)) | (None, Some(_)) => w.next(),
                (Some(_), None) => a.next(),
                (None, None) => break,
            };
            merged.extend(next);
        }
        merged
    }
    pub fn latest_blockhash(&self) -> Hash {
        self.blockhash
    }
    /// The account at `pubkey`. An added model's weights aren't read here: `read_weights` reads
    /// them from the model's file.
    pub fn get_account(&self, pubkey: &Pubkey) -> Option<AccountSharedData> {
        self.accounts.get(pubkey)
    }
    pub fn balance(&self, pubkey: &Pubkey) -> u64 {
        self.lamports_at(&self.accounts, pubkey)
    }
    pub fn genesis_time(&self) -> UnixTimestamp {
        self.genesis_time
    }
    /// Clock of the latest block.
    pub fn unix_timestamp(&self) -> UnixTimestamp {
        self.unix_timestamp
    }
    /// Whether a transaction referencing `blockhash` would be accepted in the next block.
    pub fn is_blockhash_valid(&self, blockhash: &Hash) -> bool {
        self.recent_blockhashes.contains(blockhash)
    }
    /// Signatures remembered for duplicate detection (those of the last 150 blockhashes),
    /// counting the message marker of each transaction that carried a post-quantum attestation.
    pub fn seen_signature_count(&self) -> usize {
        self.seen_signatures.values().map(HashSet::len).sum()
    }
    /// Visit every live account in pubkey order (for getProgramAccounts and the like).
    pub fn scan_accounts(&self, mut f: impl FnMut(&Pubkey, &AccountSharedData)) {
        self.scan_accounts_while(|k, a| {
            f(k, a);
            true
        })
    }

    /// Like `scan_accounts`, stopping as soon as `f` returns `false`.
    pub fn scan_accounts_while(&self, mut f: impl FnMut(&Pubkey, &AccountSharedData) -> bool) {
        self.accounts.with_all(|map| {
            for (pubkey, account) in map {
                if !f(pubkey, account) {
                    break;
                }
            }
        })
    }

    /// Fee the next block would charge for `message` (signatures plus prioritization fee).
    /// Messages the rollup would refuse (too many keys, duplicates, ...) have no fee.
    pub fn fee_for_message(&self, message: &Message) -> Result<u64, TransactionError> {
        let tx = Transaction {
            signatures: vec![Signature::default(); message.header.num_required_signatures as usize],
            message: message.clone(),
        };
        let post_quantum = self.post_quantum_active_at(self.slot + 1);
        let mut sanitized = sanitize(
            tx,
            self.reserved_keys_at(self.slot + 1),
            self.config.big_models,
        )
        .map_err(|r| r.error)?;
        if post_quantum {
            sanitized.attestations = pq::count_attestations(message);
        }
        Ok(sanitized.checked().fee)
    }

    /// Whether `tx` references a recent blockhash and hasn't landed already (by its first
    /// signature; `check_transaction` also knows a transaction with post-quantum
    /// attestations by its message).
    pub fn check_age_and_status(&self, tx: &Transaction) -> Result<(), Rejection> {
        let signature = tx.signatures.first().copied().unwrap_or_default();
        self.check_age_and_status_of(
            &tx.message.recent_blockhash,
            &signature,
            None,
            &HashSet::new(),
        )
    }

    /// `seen_marker`: what a transaction with post-quantum attestations is also remembered
    /// by, so the same message can't land again under a different Ed25519 signature.
    fn check_age_and_status_of(
        &self,
        blockhash: &Hash,
        signature: &Signature,
        seen_marker: Option<&Signature>,
        in_block: &HashSet<Signature>,
    ) -> Result<(), Rejection> {
        if !self.recent_blockhashes.contains(blockhash) {
            return Err(TransactionError::BlockhashNotFound.into());
        }
        let landed = self.seen_signatures.get(blockhash);
        let seen =
            |s: &Signature| landed.is_some_and(|set| set.contains(s)) || in_block.contains(s);
        if seen(signature) {
            return Err(TransactionError::AlreadyProcessed.into());
        }
        if seen_marker.is_some_and(seen) {
            return Err(Rejection::with(
                TransactionError::AlreadyProcessed,
                "this message already landed with a post-quantum attestation, under another signature",
            ));
        }
        Ok(())
    }

    /// Every admission check the next block applies before execution (except the
    /// block's compute budget and the fee payer, which the SVM checks), against the
    /// current state.
    pub fn check_transaction(
        &self,
        tx: &Transaction,
        verify_signatures: bool,
    ) -> Result<CheckedTransaction, Rejection> {
        self.admit(
            tx.clone(),
            &HashSet::new(),
            Verify::all_or_nothing(verify_signatures),
            self.slot + 1,
        )
        .map(|s| s.checked())
    }

    /// `check_transaction` for a transaction whose Ed25519 signatures the caller has already
    /// verified (`verify_signatures`, which needs no state, so it can run before taking a
    /// lock on the chain): every other check, post-quantum attestations included.
    pub fn check_presigned_transaction(
        &self,
        tx: &Transaction,
    ) -> Result<CheckedTransaction, Rejection> {
        self.admit(
            tx.clone(),
            &HashSet::new(),
            Verify::PostQuantumOnly,
            self.slot + 1,
        )
        .map(|s| s.checked())
    }

    /// Stateless checks, then the post-quantum rules that need no signature check (when the
    /// block at `block_slot` has them), then blockhash and duplicates, then (the expensive
    /// part) signatures: Ed25519, then post-quantum. Reads accounts as they are now, which
    /// for a block is as it started: admission runs before any of its transactions execute.
    fn admit(
        &self,
        tx: Transaction,
        in_block: &HashSet<Signature>,
        verify: Verify,
        block_slot: Slot,
    ) -> Result<Sanitized, Rejection> {
        let post_quantum = self.post_quantum_active_at(block_slot);
        let mut sanitized = sanitize(
            tx,
            self.reserved_keys_at(block_slot),
            self.config.big_models,
        )?;
        if self.config.big_models {
            self.refuse_writing_big_accounts(&sanitized)?;
        }
        if !self.weights.is_empty() {
            self.refuse_writing_weights(&sanitized)?;
        }
        let refused = |refusal| match refusal {
            pq::Refusal::Malformed(detail) => {
                Rejection::with(TransactionError::SanitizeFailure, detail)
            }
            pq::Refusal::Unattested(detail) => {
                Rejection::with(TransactionError::SignatureFailure, detail)
            }
        };
        let attested = match post_quantum {
            true => Some(
                pq::check(legacy_message(&sanitized.tx), |key| self.accounts.get(key))
                    .map_err(refused)?,
            ),
            false => None,
        };
        if let Some(attested) = &attested {
            sanitized.attestations = attested.attestations;
            sanitized.seen_marker = attested.seen;
        }
        self.check_age_and_status_of(
            sanitized.tx.message().recent_blockhash(),
            sanitized.tx.signature(),
            sanitized.seen_marker.as_ref(),
            in_block,
        )?;
        if verify == Verify::Everything {
            sanitized.tx.verify()?;
        }
        if verify != Verify::Nothing {
            if let Some(attested) = &attested {
                attested
                    .verify(legacy_message(&sanitized.tx))
                    .map_err(refused)?;
            }
        }
        Ok(sanitized)
    }

    /// On a chain with big models, a transaction may not take an account over 10 MiB as
    /// writable. Only genesis makes such accounts (a model's unit too big for an ordinary one),
    /// and they are only ever read. Agave 4.x checks the rent of every writable account before
    /// a transaction runs, and that check panics over 10 MiB: without this, one transaction
    /// naming a layer as writable would stop the node. A chain without big models has no such
    /// account, so this never refuses anything there.
    fn refuse_writing_big_accounts(&self, sanitized: &Sanitized) -> Result<(), Rejection> {
        let message = sanitized.tx.message();
        for (i, key) in message.account_keys().iter().enumerate() {
            if !message.is_writable(i) {
                continue;
            }
            if let Some(len) = self
                .accounts
                .get(key)
                .map(|a| a.data().len())
                .filter(|&len| len > crate::models::MAX_ACCOUNT)
            {
                return Err(Rejection::with(
                    TransactionError::InvalidWritableAccount,
                    format!("{key} holds {len} bytes: an account over 10 MiB can only be read"),
                ));
            }
        }
        Ok(())
    }

    /// A transaction may not take the weights of a model added after genesis as writable. Their
    /// owner is no program, so all it could do is send them lamports; refusing that too means
    /// the accounts never change, and the model's file always gives them back.
    fn refuse_writing_weights(&self, sanitized: &Sanitized) -> Result<(), Rejection> {
        let message = sanitized.tx.message();
        for (i, key) in message.account_keys().iter().enumerate() {
            if message.is_writable(i) && self.weights.contains_key(key) {
                return Err(Rejection::with(
                    TransactionError::InvalidWritableAccount,
                    format!("{key} holds a model's weights: it can only be read"),
                ));
            }
        }
        Ok(())
    }

    /// Execute `tx` against a copy-on-write view of the current state, as the next
    /// block would (same checks, minus signature verification unless
    /// `verify_signatures`), without committing anything.
    pub fn simulate(&self, tx: &Transaction, verify_signatures: bool) -> Simulation {
        let signature = tx.signatures.first().copied().unwrap_or_default();
        let keys = &tx.message.account_keys;
        let accounts = OverlayAccounts::new(&self.accounts);
        let admitted = self
            .admit(
                tx.clone(),
                &HashSet::new(),
                Verify::all_or_nothing(verify_signatures),
                self.slot + 1,
            )
            .and_then(|sanitized| {
                let weights = self
                    .weights_for(&[&sanitized.tx])
                    .map_err(|why| Rejection::with(TransactionError::AccountNotFound, why))?;
                Ok((sanitized, weights))
            });
        let outcome = match admitted {
            Err(rejection) => rejected(self.balances(&accounts, keys), signature, rejection),
            Ok((sanitized, weights)) => {
                let with = WithWeights {
                    inner: &accounts,
                    weights,
                };
                self.execute(&with, vec![sanitized], false)
                    .pop()
                    .expect("one outcome per transaction")
            }
        };
        let post_accounts = keys.iter().map(|key| (*key, accounts.get(key))).collect();
        Simulation {
            outcome,
            post_accounts,
        }
    }

    /// Genesis/admin only: write an account directly. Reflected in the next state root.
    pub fn set_account(&mut self, pubkey: Pubkey, account: AccountSharedData) {
        self.accounts.store(pubkey, account);
        self.admin_changed();
    }

    /// Genesis/admin only: credit lamports (creating a system account if needed).
    pub fn airdrop(&mut self, pubkey: &Pubkey, lamports: u64) {
        let mut account = self
            .get_account(pubkey)
            .unwrap_or_else(|| AccountSharedData::empty(0, &system_program::id()));
        account.set_lamports(account.lamports() + lamports);
        self.set_account(*pubkey, account);
    }

    /// Genesis/admin only: deploy an SBF program (as loader-v3, like `solana program deploy`).
    /// Usable from the next block. The ELF runs unchanged.
    pub fn deploy_program(&mut self, program_id: Pubkey, elf: &[u8]) {
        self.deploy_programs([(program_id, elf)]);
    }

    /// Genesis/admin only: deploy several programs, recomputing the state root once.
    pub fn deploy_programs<'a>(&mut self, programs: impl IntoIterator<Item = (Pubkey, &'a [u8])>) {
        self.deploy_programs_with_authority(programs.into_iter().map(|(id, elf)| (id, elf, None)));
    }

    /// `deploy_programs`, recording an upgrade authority in each program's
    /// programdata. The rollup still refuses loader-v3 upgrades, so the authority
    /// is only a marker: programs check it to gate one-time setup (an Anchor
    /// `initialize` that only the upgrade authority may call), exactly as on Solana.
    pub fn deploy_programs_with_authority<'a>(
        &mut self,
        programs: impl IntoIterator<Item = (Pubkey, &'a [u8], Option<Pubkey>)>,
    ) {
        for (program_id, elf, authority) in programs {
            self.store_program(program_id, elf, authority);
        }
        self.admin_changed();
    }

    fn store_program(
        &mut self,
        program_id: Pubkey,
        elf: &[u8],
        upgrade_authority_address: Option<Pubkey>,
    ) {
        let rent = chain_rent();
        let programdata_address = get_program_data_address(&program_id);

        let program_state = bincode::serialize(&UpgradeableLoaderState::Program {
            programdata_address,
        })
        .expect("program state serializes");
        let mut program = AccountSharedData::empty(
            rent.minimum_balance(program_state.len()),
            &bpf_loader_upgradeable::id(),
        );
        program.set_data_from_slice(&program_state);
        program.set_executable(true);

        // The deployment slot is what the program cache checks entries against
        // (`check_program_modification_slot`), so a redeploy takes effect next block.
        let mut programdata_bytes = bincode::serialize(&UpgradeableLoaderState::ProgramData {
            slot: self.slot,
            upgrade_authority_address,
        })
        .expect("programdata state serializes");
        programdata_bytes.resize(UpgradeableLoaderState::size_of_programdata_metadata(), 0);
        programdata_bytes.extend_from_slice(elf);
        let mut programdata = AccountSharedData::empty(
            rent.minimum_balance(programdata_bytes.len()),
            &bpf_loader_upgradeable::id(),
        );
        programdata.set_data_from_slice(&programdata_bytes);

        self.accounts.store(program_id, program);
        self.accounts.store(programdata_address, programdata);
    }

    // ----- snapshots -----

    /// Everything but the accounts, at the latest block.
    pub fn meta(&self) -> RollupMeta {
        RollupMeta {
            slot: self.slot,
            unix_timestamp: self.unix_timestamp,
            blockhash: self.blockhash,
            state_root: self.state_root,
            recent_blockhashes: self.recent_blockhashes.iter().copied().collect(),
            seen_signatures: self
                .recent_blockhashes
                .iter()
                .filter_map(|h| {
                    let seen = self.seen_signatures.get(h)?;
                    let mut sigs: Vec<Signature> = seen.iter().copied().collect();
                    sigs.sort_unstable();
                    Some((*h, sigs))
                })
                .collect(),
        }
    }

    /// Bring a rollup fresh from genesis (slot 0, nothing produced) to a saved point: store
    /// `changed` (every account that differs from genesis), delete `deleted` (genesis
    /// accounts that no longer exist), and take `meta`. The state root is recomputed and must
    /// equal the saved one, so a restored rollup is the saved one, account for account.
    ///
    /// Models added since genesis have their weights left out of `changed`: each is handed over
    /// first (`provide_model`) and named in `models`.
    pub fn restore(
        &mut self,
        meta: RollupMeta,
        changed: Vec<(Pubkey, AccountSharedData)>,
        deleted: &[Pubkey],
        models: &[Pubkey],
    ) -> Result<(), String> {
        if self.slot != 0 {
            return Err(format!(
                "restore needs a rollup at genesis, this one is at slot {}",
                self.slot
            ));
        }
        if meta.recent_blockhashes.last() != Some(&meta.blockhash)
            || meta.recent_blockhashes.len() > MAX_RECENT_BLOCKHASHES
        {
            return Err("the recent blockhashes don't end at the saved blockhash".into());
        }
        for key in deleted {
            self.accounts.store(*key, AccountSharedData::default());
        }
        for model in models {
            let prepared = self.ready.remove(model).ok_or_else(|| {
                format!("the saved state has the model {model}, whose file isn't here")
            })?;
            self.store_weights(prepared);
        }
        for (key, account) in changed {
            self.accounts.store(key, account);
        }
        // The saved chain has the program of each rule change exactly if this rollup's rules say
        // it should by then: restoring across that difference would carry on under other rules
        // than the chain's. Past a mid-chain activation the program is one of the changed
        // accounts; it also has to be in the program cache, as after the activation block.
        self.restore_builtin(
            "post-quantum keys",
            &pq::PROGRAM_ID,
            self.config.post_quantum_activation_slot,
            meta.slot,
            Self::register_post_quantum_builtin,
        )?;
        self.restore_builtin(
            "model lane",
            &lane::PROGRAM_ID,
            self.config.model_lane_activation_slot,
            meta.slot,
            Self::register_lane_builtin,
        )?;
        let root = self.compute_state_root();
        if root != meta.state_root {
            let hex = |b: &[u8; 32]| b.iter().map(|x| format!("{x:02x}")).collect::<String>();
            return Err(format!(
                "the restored accounts hash to state root {}, the snapshot says {}",
                hex(&root),
                hex(&meta.state_root)
            ));
        }
        self.slot = meta.slot;
        self.unix_timestamp = meta.unix_timestamp;
        self.blockhash = meta.blockhash;
        self.state_root = meta.state_root;
        self.recent_blockhashes = meta.recent_blockhashes.into_iter().collect();
        self.seen_signatures = meta
            .seen_signatures
            .into_iter()
            .map(|(h, sigs)| (h, sigs.into_iter().collect()))
            .collect();
        // A processor for the restored slot, reading the restored clock (simulations before
        // the next block see the same slot a block at this point would have).
        let processor = self.processor.new_from(self.slot, self.epoch(self.slot));
        processor.fill_missing_sysvar_cache_entries(&self.accounts);
        self.processor = processor;
        Ok(())
    }

    /// For `restore`: check that the saved state at `slot` has the builtin of a rule change that
    /// starts at `activation` exactly if it should, and put it in the program cache.
    fn restore_builtin(
        &self,
        what: &str,
        id: &Pubkey,
        activation: Option<Slot>,
        slot: Slot,
        register: fn(&Self),
    ) -> Result<(), String> {
        let active = activation.is_some_and(|a| slot >= a);
        let has_program = self
            .accounts
            .get(id)
            .is_some_and(|a| a.executable() && *a.owner() == solana_sdk_ids::native_loader::id());
        if has_program != active {
            return Err(match active {
                true => format!("{what}: active from slot {activation:?}, but the saved state at slot {slot} has no such program"),
                false => format!("the saved state at slot {slot} has the {what} program, but this rollup is configured without it (activation slot {activation:?})"),
            });
        }
        if active && activation != Some(0) {
            register(self);
        }
        Ok(())
    }

    // ----- block production -----

    /// Produce a block at the nominal clock (genesis + slot × 400 ms).
    pub fn produce_block(&mut self, txs: Vec<Transaction>) -> Block {
        let nominal = self.genesis_time + ((self.slot as i64 + 1) * SLOT_MS) / 1000;
        self.produce_block_at(txs, nominal)
    }

    /// Produce a block with an explicit timestamp (recorded in the block, so a
    /// re-execution sees the same clock). Never goes backwards.
    pub fn produce_block_at(
        &mut self,
        txs: Vec<Transaction>,
        unix_timestamp: UnixTimestamp,
    ) -> Block {
        self.produce_block_with_lane(txs, unix_timestamp, lane::LaneWork::default())
            .0
    }

    /// `produce_block_at`, then the model lane's work (`lane`): the expiries and answers of
    /// `work` that apply, in order, after the block's transactions. Those that don't are left
    /// out of the block and returned with the reason: a producer drops them, and a node
    /// re-running a recorded block takes any as a block that doesn't match its record.
    pub fn produce_block_with_lane(
        &mut self,
        txs: Vec<Transaction>,
        unix_timestamp: UnixTimestamp,
        work: lane::LaneWork,
    ) -> (Block, Vec<lane::Refused>) {
        let parent_blockhash = self.blockhash;
        self.timings = BlockTimings::default();
        self.slot += 1;
        self.unix_timestamp = unix_timestamp.max(self.unix_timestamp);

        // New slot: fresh processor (sharing the program cache) with this block's clock.
        let processor = self.processor.new_from(self.slot, self.epoch(self.slot));
        self.write_clock();
        processor.fill_missing_sysvar_cache_entries(&self.accounts);
        self.processor = processor;
        // The activation block is the first with the post-quantum keys program (from
        // genesis, `with_config` already added it).
        if self.config.post_quantum_activation_slot == Some(self.slot) && self.slot > 0 {
            self.register_post_quantum_builtin();
        }
        // And the first with the model lane: its program, its rules and each model's terms.
        if self.config.model_lane_activation_slot == Some(self.slot) && self.slot > 0 {
            self.register_lane_builtin();
            for (key, account) in std::mem::take(&mut self.lane_start) {
                self.accounts.store(key, account);
            }
        }

        if self.answer_levels_from == Some(self.slot) {
            let (key, mut account) = lane::levels_account(self.slot);
            if let Some(there) = self.accounts.get(&key) {
                assert!(
                    lane::is_plain_system_account(&there),
                    "the levels account at {key} was made by something else before slot {}: scheduling answer levels checks it, so this is a fault",
                    self.slot
                );
                account.set_lamports(account.lamports() + there.lamports());
            }
            self.accounts.store(key, account);
        }

        // Admission checks. Rejected transactions never touch state.
        let mut outcomes: Vec<Option<TxOutcome>> = Vec::with_capacity(txs.len());
        let mut runnable: Vec<(usize, Sanitized)> = Vec::new();
        let mut in_block = HashSet::new();
        let mut block_units = 0u64;
        for (i, tx) in txs.into_iter().enumerate() {
            let signature = tx.signatures.first().copied().unwrap_or_default();
            let keys = tx.message.account_keys.clone();
            let admitted = self.admit(tx, &in_block, Verify::Everything, self.slot).and_then(|s| {
                let units = s.limits.compute_unit_limit as u64;
                if block_units + units > MAX_BLOCK_COMPUTE_UNITS {
                    return Err(Rejection::with(
                        TransactionError::WouldExceedMaxBlockCostLimit,
                        format!("requests {units} CU and the block has {} of {MAX_BLOCK_COMPUTE_UNITS} left", MAX_BLOCK_COMPUTE_UNITS - block_units),
                    ));
                }
                block_units += units;
                Ok(s)
            });
            match admitted {
                Ok(sanitized) => {
                    in_block.insert(signature);
                    in_block.extend(sanitized.seen_marker);
                    runnable.push((i, sanitized));
                    outcomes.push(None);
                }
                Err(rejection) => outcomes.push(Some(rejected(
                    self.balances(&self.accounts, &keys),
                    signature,
                    rejection,
                ))),
            }
        }

        if !runnable.is_empty() {
            let (indices, sanitized): (Vec<usize>, Vec<Sanitized>) = runnable.into_iter().unzip();
            let remembered: Vec<(Hash, Option<Signature>)> = sanitized
                .iter()
                .map(|s| (*s.tx.message().recent_blockhash(), s.seen_marker))
                .collect();
            let started = Instant::now();
            let named: Vec<&SanitizedTransaction> = sanitized.iter().map(|s| &s.tx).collect();
            let weights = self.weights_for(&named).unwrap_or_else(|why| {
                panic!(
                    "block {}: {why} (Rollup::gather_weights says so before a block)",
                    self.slot
                )
            });
            let with = WithWeights {
                inner: &self.accounts,
                weights,
            };
            let executed = self.execute(&with, sanitized, true);
            self.timings.execute = started.elapsed();
            for ((index, (blockhash, seen_marker)), outcome) in
                indices.into_iter().zip(remembered).zip(executed)
            {
                // Anything that landed (and so paid a fee) can't be replayed: not under its
                // signature and, with a post-quantum attestation, not as the same message.
                if outcome.processed {
                    let seen = self.seen_signatures.entry(blockhash).or_default();
                    seen.insert(outcome.signature);
                    seen.extend(seen_marker);
                }
                outcomes[index] = Some(outcome);
            }
        }
        let transactions: Vec<TxOutcome> = outcomes
            .into_iter()
            .map(|o| o.expect("every tx has an outcome"))
            .collect();
        self.lent.clear();
        let (lane, refused) = self.apply_lane(work);

        let started = Instant::now();
        self.state_root = self.compute_state_root();
        self.timings.state_root = started.elapsed();
        let transactions_root = transactions_root(&transactions);
        let lane_root = lane::lane_root(&lane);
        let lane_root_in_hash = self.model_lane_active_at(self.slot).then_some(&lane_root);
        self.blockhash = block_hash(
            &parent_blockhash,
            self.slot,
            self.unix_timestamp,
            &self.state_root,
            &transactions_root,
            lane_root_in_hash,
        );
        self.recent_blockhashes.push_back(self.blockhash);
        while self.recent_blockhashes.len() > MAX_RECENT_BLOCKHASHES {
            if let Some(expired) = self.recent_blockhashes.pop_front() {
                self.seen_signatures.remove(&expired);
            }
        }

        let block = Block {
            slot: self.slot,
            unix_timestamp: self.unix_timestamp,
            parent_blockhash,
            blockhash: self.blockhash,
            state_root: self.state_root,
            transactions_root,
            transactions,
            lane,
            lane_root,
        };
        (block, refused)
    }

    /// The model lane's work for the block at `self.slot`, after its transactions: each added
    /// model, expiry and answer that applies is applied and kept; the others are refused. A
    /// block's answers hold at most the rules' `max_positions`.
    fn apply_lane(&mut self, work: lane::LaneWork) -> (lane::LaneWork, Vec<lane::Refused>) {
        let mut applied = lane::LaneWork::default();
        let mut refused = Vec::new();
        if work.is_empty() {
            return (applied, refused);
        }
        let refuse_all = |work: lane::LaneWork, reason: &str| -> Vec<lane::Refused> {
            let request = |conversation, request_slot| lane::Named::Request {
                conversation,
                request_slot,
            };
            let named = work.added.iter().map(|m| lane::Named::Model(*m));
            let named = named.chain(
                work.expired
                    .iter()
                    .map(|e| request(e.conversation, e.request_slot)),
            );
            let named = named.chain(
                work.answers
                    .iter()
                    .map(|a| request(a.conversation, a.request_slot)),
            );
            named
                .map(|what| lane::Refused {
                    what,
                    reason: reason.into(),
                })
                .collect()
        };
        let rules = match self.model_lane_active_at(self.slot) {
            false => {
                return (
                    applied,
                    refuse_all(work, "the chain has no model lane at this slot"),
                )
            }
            true => self
                .accounts
                .get(&lane::rules_address())
                .and_then(|a| lane::Rules::of(&a)),
        };
        let Some(rules) = rules else {
            return (applied, refuse_all(work, "this chain has no lane rules"));
        };
        for model in work.added {
            match self.add_model(&model, &rules) {
                Ok(()) => applied.added.push(model),
                Err(reason) => refused.push(lane::Refused {
                    what: lane::Named::Model(model),
                    reason,
                }),
            }
        }
        for e in work.expired {
            match lane::apply_expired(&e, self.accounts.get(&e.conversation), &rules, self.slot) {
                Ok(account) => {
                    self.accounts.store(e.conversation, account);
                    applied.expired.push(e);
                }
                Err(r) => refused.push(r),
            }
        }
        let mut positions = 0u64;
        for a in work.answers {
            if positions + a.positions() > rules.max_positions {
                refused.push(lane::Refused {
                    what: lane::Named::Request {
                        conversation: a.conversation,
                        request_slot: a.request_slot,
                    },
                    reason: format!(
                        "{} positions over the block's {} left of {}",
                        a.positions(),
                        rules.max_positions - positions,
                        rules.max_positions
                    ),
                });
                continue;
            }
            let account = self.accounts.get(&a.conversation);
            let model = account
                .as_ref()
                .and_then(lane::Conversation::of)
                .map(|c| c.model);
            let terms = model.and_then(|m| {
                let key = lane::model_terms_address(&m);
                self.accounts
                    .get(&key)
                    .and_then(|t| lane::ModelTerms::at(&key, t.owner(), t.data()))
            });
            match lane::apply_answer(&a, account, terms.as_ref(), self.slot) {
                Ok(account) => {
                    self.accounts.store(a.conversation, account);
                    positions += a.positions();
                    applied.answers.push(a);
                }
                Err(r) => refused.push(r),
            }
        }
        (applied, refused)
    }

    /// Run admitted transactions through the SVM in order, committing each result to
    /// `accounts` (the live state for blocks, an overlay for simulation). For a block,
    /// programs deployed, upgraded or closed by a successful transaction go into the
    /// global program cache, as Agave's Bank does after commit.
    fn execute(
        &self,
        accounts: &impl AccountStore,
        admitted: Vec<Sanitized>,
        commit_programs: bool,
    ) -> Vec<TxOutcome> {
        let check_results: Vec<TransactionCheckResult> =
            admitted.iter().map(|s| self.check(s)).collect();
        let sanitized: Vec<SanitizedTransaction> = admitted.into_iter().map(|s| s.tx).collect();
        let runtime = ProgramRuntimeEnvironment::clone(&self.processor.program_runtime_environment);
        let environment = TransactionProcessingEnvironment {
            blockhash: self.blockhash,
            blockhash_lamports_per_signature: LAMPORTS_PER_SIGNATURE,
            alpenglow_migration_succeeded: false,
            epoch_total_stake: 0,
            feature_set: self.feature_set,
            program_runtime_environments: ProgramRuntimeEnvironments::new(
                ProgramRuntimeEnvironment::clone(&runtime),
                runtime,
            ),
            rent: chain_rent(),
        };
        // A cached program is only used if it's at least as new as its program account's
        // deployment slot (always checked since Agave 4.x), so an upgrade or close takes
        // effect even if the cache still holds the old entry, and cache eviction can't change
        // what runs.
        let config = TransactionProcessingConfig {
            recording_config: ExecutionRecordingConfig {
                enable_log_recording: true,
                enable_return_data_recording: true,
                // Recording only (none of these affect execution): inner instructions,
                // and per-transaction balances as seen inside the batch.
                enable_cpi_recording: true,
                enable_transaction_balance_recording: true,
            },
            // A transaction whose fee payer or nonce fails validation is rejected, as before
            // 4.x (only SIMD-0290 and SIMD-0297, both off here, make it a no-op that lands).
            drop_noop_transactions: true,
            ..Default::default()
        };
        let output = self.processor.load_and_execute_sanitized_transactions(
            accounts,
            &sanitized,
            check_results,
            &environment,
            &config,
        );
        // None only if the SVM aborted the whole batch; fall back to reading balances.
        let (native_pre, native_post) = match output.balance_collector {
            Some(collector) => {
                let (pre, post, _, _) = collector.into_vecs();
                (pre, post)
            }
            None => (Vec::new(), Vec::new()),
        };

        let mut modified_programs = Vec::new();
        let mut outcomes = Vec::with_capacity(sanitized.len());
        for (i, (tx, result)) in sanitized.iter().zip(output.processing_results).enumerate() {
            let signature = *tx.signature();
            let keys: Vec<Pubkey> = tx.message().account_keys().iter().copied().collect();
            let pre_balances = native_pre
                .get(i)
                .cloned()
                .unwrap_or_else(|| self.balances(accounts, &keys));
            let mut outcome = match result {
                Ok(ProcessedTransaction::Executed(executed)) => {
                    let details = &executed.execution_details;
                    if details.status.is_ok() {
                        // Account keys are unique (validate_account_locks), so each
                        // writable account is stored exactly once.
                        for (i, (pubkey, account)) in
                            executed.loaded_transaction.accounts.iter().enumerate()
                        {
                            if tx.is_writable(i) {
                                accounts.store(*pubkey, account.clone());
                            }
                        }
                        if commit_programs && !executed.programs_modified_by_tx.is_empty() {
                            modified_programs.push(executed.programs_modified_by_tx.clone());
                        }
                    } else {
                        for (pubkey, account) in &executed.loaded_transaction.rollback_accounts {
                            accounts.store(*pubkey, account.clone());
                        }
                    }
                    TxOutcome {
                        signature,
                        status: details.status.clone(),
                        logs: details.log_messages.clone().unwrap_or_default(),
                        compute_units: details.executed_units,
                        fee: executed.loaded_transaction.fee_details.total_fee(),
                        processed: true,
                        pre_balances,
                        post_balances: Vec::new(),
                        return_data: details.return_data.as_ref().map(|r| ReturnData {
                            program_id: r.program_id,
                            data: r.data.clone(),
                        }),
                        inner_instructions: details.inner_instructions.clone().unwrap_or_default(),
                    }
                }
                Ok(ProcessedTransaction::FeesOnly(fees_only)) => {
                    for (pubkey, account) in &fees_only.rollback_accounts {
                        accounts.store(*pubkey, account.clone());
                    }
                    TxOutcome {
                        signature,
                        status: Err(fees_only.load_error.clone()),
                        logs: Vec::new(),
                        compute_units: 0,
                        fee: fees_only.fee_details.total_fee(),
                        processed: true,
                        pre_balances,
                        post_balances: Vec::new(),
                        return_data: None,
                        inner_instructions: Vec::new(),
                    }
                }
                // Not produced: `drop_noop_transactions` turns these into errors.
                Ok(ProcessedTransaction::NoOp(no_op)) => rejected(
                    self.balances(accounts, &keys),
                    signature,
                    no_op.validation_error.clone().into(),
                ),
                Err(e) => rejected(self.balances(accounts, &keys), signature, e.into()),
            };
            outcome.post_balances = native_post
                .get(i)
                .cloned()
                .unwrap_or_else(|| self.balances(accounts, &keys));
            outcomes.push(outcome);
        }

        if !modified_programs.is_empty() {
            let mut cache = self.processor.global_program_cache.write().unwrap();
            for modified in &modified_programs {
                cache.merge(
                    &self.processor.program_runtime_environment,
                    self.slot,
                    modified,
                );
            }
        }
        outcomes
    }

    /// Compute budget and fee for one transaction (what the Bank computes before handing it to the SVM).
    fn check(&self, s: &Sanitized) -> TransactionCheckResult {
        let fee = fee_details(&s.tx, s.limits.get_prioritization_fee(), s.attestations);
        let budget = s.limits.get_compute_budget_and_limits(
            s.limits.loaded_accounts_bytes,
            fee,
            self.feature_set.raise_cpi_nesting_limit_to_8,
        );
        Ok(CheckedTransactionDetails::new(None, budget))
    }
}

#[cfg(test)]
impl Rollup {
    /// Tests only: add a builtin program, e.g. one that invokes another by CPI.
    pub(crate) fn add_builtin_for_tests(
        &self,
        id: Pubkey,
        name: &str,
        register: BuiltinFunctionRegisterer,
    ) {
        self.add_builtin(id, name, register);
    }
}

/// A transaction that never reached execution: nothing changed, nothing was charged.
/// The rollup-specific reason, if any, is its one log line.
fn rejected(balances: Vec<u64>, signature: Signature, rejection: Rejection) -> TxOutcome {
    TxOutcome {
        signature,
        status: Err(rejection.error),
        logs: rejection
            .detail
            .map(|d| format!("Transaction rejected: {d}"))
            .into_iter()
            .collect(),
        compute_units: 0,
        fee: 0,
        processed: false,
        pre_balances: balances.clone(),
        post_balances: balances,
        return_data: None,
        inner_instructions: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Worked out by hand (Python's hashlib): every block there is was hashed this way, and
    /// anyone checking one from outside has to come to the same.
    #[test]
    fn a_blocks_hash_is_made_as_it_always_was() {
        let hash = |lane_root| {
            block_hash(
                &Hash::new_from_array([1; 32]),
                7,
                1_790_000_000,
                &[2; 32],
                &[3; 32],
                lane_root,
            )
        };
        assert_eq!(
            hex::encode(hash(None)),
            "c9eebfa47cd9d181fac27500a4de9a6132aada86affab39e6d585fc1ffc4dc70"
        );
        assert_eq!(
            hex::encode(hash(Some(&[4; 32]))),
            "165af560a8ad36a3f9c82abde3562359785153bfd37004ae06b6e328838354eb"
        );
    }
}
