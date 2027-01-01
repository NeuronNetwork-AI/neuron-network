//! The running node: chain state, mempool, the block loop and block events.

use {
    crate::{
        chain::{
            replay_data_dir_checking, restore_data_dir_checking, Chain, IndexedTx, NotReplayed,
            ProofSnapshotOptions,
        },
        config::{
            GenesisConfig, LaneConfig, StorageConfig, UpgradesConfig, DEFAULT_AIRDROP_MAX_LAMPORTS,
            DEFAULT_BLOCK_TIME_MS, DEFAULT_EMPTY_BLOCK_MS,
        },
        genesis::Genesis,
        lane::{Answers, Landed, Lane, Operators, Picker, Runner, Share},
        models::{self, ModelNeeded, Upcoming},
        outside::Outside,
        snapshot,
        store::{list_archives, tidy_archives, BlockLog, BlockRecord},
        util::now_unix,
    },
    anyhow::{bail, Result},
    log::{error, info, warn},
    neuron_sequencer::{
        added::ModelRecord,
        lane::{Conversation, Named},
        sanitize_transaction, verify_signatures, Block, Rejection, Simulation,
        MAX_BLOCK_COMPUTE_UNITS,
    },
    solana_clock::Slot,
    solana_compute_budget_interface::ComputeBudgetInstruction,
    solana_hash::Hash,
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signature::Signature,
    solana_signer::Signer,
    solana_system_interface::instruction::transfer,
    solana_transaction::Transaction,
    solana_transaction_error::TransactionError,
    std::{
        collections::{HashSet, VecDeque},
        path::{Path, PathBuf},
        sync::{
            atomic::{AtomicBool, AtomicUsize, Ordering},
            Arc, Condvar, Mutex, MutexGuard, RwLock, RwLockReadGuard,
        },
        thread::JoinHandle,
        time::{Duration, Instant},
    },
    tokio::sync::{broadcast, watch},
};

pub const MAX_MEMPOOL: usize = 50_000;
/// The mempool also holds at most this many bytes of transactions.
pub const MAX_MEMPOOL_BYTES: usize = 64 * 1024 * 1024;
pub const MAX_BLOCK_TXS: usize = 2_000;
/// The least time between blocks, for readers and new transactions.
pub const BLOCK_GAP: Duration = Duration::from_millis(10);
/// How often the block loop looks for pending transactions.
const BLOCK_POLL: Duration = Duration::from_millis(2);
/// Unhealthy when no block was produced for this many empty-block intervals.
pub const HEALTH_STALE_INTERVALS: u32 = 3;

/// Limits on what RPC clients can make the node do, and who may call it.
#[derive(Debug, Clone)]
pub struct RpcOptions {
    /// Required as `Authorization: Bearer <token>` (or `?token=`) when set.
    pub auth_token: Option<String>,
    /// Browser origins allowed (CORS, and the WebSocket `Origin` check). Empty: none.
    pub cors_origins: Vec<String>,
    /// Requests per JSON-RPC batch.
    pub max_batch: usize,
    /// Simulations and account scans running at once (they hold the chain read lock
    /// and are CPU-heavy); more wait up to `heavy_wait`, then fail as busy.
    pub max_concurrent_heavy: usize,
    pub heavy_wait: Duration,
    /// Account data (bytes, before encoding) in one getProgramAccounts,
    /// getTokenAccountsByOwner, getMultipleAccounts or simulateTransaction response.
    pub max_response_bytes: usize,
    pub max_ws_connections: usize,
    pub max_ws_subscriptions: usize,
    /// Largest WebSocket message (and frame) accepted from a client.
    pub max_ws_message_bytes: usize,
}

impl Default for RpcOptions {
    fn default() -> Self {
        RpcOptions {
            auth_token: None,
            cors_origins: Vec::new(),
            max_batch: 100,
            max_concurrent_heavy: std::thread::available_parallelism()
                .map(|n| n.get())
                .unwrap_or(4)
                .clamp(2, 16),
            heavy_wait: Duration::from_secs(2),
            max_response_bytes: 16 * 1024 * 1024,
            max_ws_connections: 1_024,
            max_ws_subscriptions: 100,
            max_ws_message_bytes: 64 * 1024,
        }
    }
}

#[derive(Debug, Clone)]
pub struct NodeOptions {
    pub data_dir: PathBuf,
    pub block_time_ms: u64,
    pub empty_block_ms: u64,
    /// Largest `requestAirdrop`; 0 disables airdrops.
    pub airdrop_max_lamports: u64,
    /// Keep landed transactions in memory for this many slots (`None`: all).
    pub tx_history_slots: Option<u64>,
    /// Keep state root leaves at checkpoint slots, for `getAccountProof`.
    pub proof_snapshots: Option<ProofSnapshotOptions>,
    /// Snapshots and a bounded block log (`None`: neither; a restart replays from genesis).
    pub storage: Option<StorageConfig>,
    /// Rule changes to switch on: from genesis on a new chain, from the next block on a
    /// chain that doesn't have them yet. What a chain already has stays, asked for or not.
    pub upgrades: UpgradesConfig,
    /// This node follows another (`crate::follow`): it makes no blocks of its own, so it
    /// takes no transactions and gives no airdrops.
    pub follows: bool,
    /// The checkpoints this node posts to Solana, for whoever follows it to compare with.
    pub settlement: Option<SettlementInfo>,
    /// How this node runs the model lane, on a chain that has it.
    pub lane: LaneConfig,
    pub rpc: RpcOptions,
}

/// Where a chain's checkpoints go: the chain id it is registered under in the settlement
/// program, and how many blocks apart they are.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SettlementInfo {
    pub chain_id: u64,
    pub every_blocks: u64,
}

impl Default for NodeOptions {
    fn default() -> Self {
        NodeOptions {
            data_dir: PathBuf::new(),
            block_time_ms: DEFAULT_BLOCK_TIME_MS,
            empty_block_ms: DEFAULT_EMPTY_BLOCK_MS,
            airdrop_max_lamports: DEFAULT_AIRDROP_MAX_LAMPORTS,
            tx_history_slots: None,
            proof_snapshots: None,
            storage: None,
            upgrades: UpgradesConfig::default(),
            follows: false,
            settlement: None,
            lane: LaneConfig::default(),
            rpc: RpcOptions::default(),
        }
    }
}

/// What a new block tells subscribers.
#[derive(Debug)]
pub struct BlockEvent {
    pub slot: Slot,
    pub parent: Slot,
    /// Transactions that landed.
    pub landed: Vec<Arc<IndexedTx>>,
    /// Transactions rejected before execution (with their error).
    pub rejected: Vec<(Signature, TransactionError)>,
}

/// Latest block, for the settlement poster.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Tip {
    pub slot: Slot,
    pub blockhash: Hash,
    pub state_root: [u8; 32],
}

/// A checked transaction waiting for a block.
struct Pending {
    tx: Transaction,
    signature: Signature,
    bytes: usize,
    compute_units: u64,
}

#[derive(Default)]
struct Mempool {
    txs: VecDeque<Pending>,
    pending: HashSet<Signature>,
    bytes: usize,
}

#[derive(Debug, thiserror::Error)]
pub enum SubmitError {
    #[error("mempool is full")]
    MempoolFull,
    #[error("{0}")]
    Rejected(Rejection),
    #[error(
        "this node follows the chain and makes no blocks: send transactions to the node it follows"
    )]
    Follower,
}

/// Too many simulations / scans in flight.
#[derive(Debug, thiserror::Error)]
#[error("server busy: too many concurrent simulations and account scans; retry")]
pub struct Busy;

/// A counting semaphore for blocking (spawn_blocking) RPC work.
pub struct Limiter {
    available: Mutex<usize>,
    freed: Condvar,
}

pub struct Permit<'a>(&'a Limiter);

impl Limiter {
    pub fn new(permits: usize) -> Self {
        Limiter {
            available: Mutex::new(permits.max(1)),
            freed: Condvar::new(),
        }
    }

    /// Wait up to `wait` for a permit.
    pub fn acquire(&self, wait: Duration) -> Option<Permit<'_>> {
        let deadline = Instant::now() + wait;
        let mut available = self.available.lock().unwrap_or_else(|e| e.into_inner());
        while *available == 0 {
            let now = Instant::now();
            if now >= deadline {
                return None;
            }
            available = self
                .freed
                .wait_timeout(available, deadline - now)
                .unwrap_or_else(|e| e.into_inner())
                .0;
        }
        *available -= 1;
        Some(Permit(self))
    }
}

impl Drop for Permit<'_> {
    fn drop(&mut self) {
        *self.0.available.lock().unwrap_or_else(|e| e.into_inner()) += 1;
        self.0.freed.notify_one();
    }
}

pub struct Node {
    chain: RwLock<Chain>,
    mempool: Mutex<Mempool>,
    log: Mutex<BlockLog>,
    events: broadcast::Sender<Arc<BlockEvent>>,
    tip: watch::Sender<Tip>,
    faucet: Option<Keypair>,
    last_block: Mutex<Instant>,
    heavy: Limiter,
    ws_connections: AtomicUsize,
    /// The newest snapshot's slot (0: none).
    last_snapshot: Mutex<Slot>,
    /// Archives are being compressed or old files pruned (one pass at a time).
    upkeep: Arc<Mutex<Upkeep>>,
    disagreed: AtomicBool,
    /// The model lane's requests and engine, on a chain with the lane that this node makes
    /// blocks for.
    lane: Option<Arc<Lane>>,
    /// The operators whose machines write for this node, when it takes any (`[lane.outside]`).
    outside: Option<Arc<Outside>>,
    /// The lane's engine, on a chain with the lane (a follower's too).
    runner: Option<Arc<Runner>>,
    /// The models announced on the chain and not live yet, on a chain with the lane.
    upcoming: Option<Arc<Upcoming>>,
    /// Held while a piece of a model's file that was sent here is written (`crate::upload`).
    pub(crate) uploads: tokio::sync::Mutex<()>,
    pub options: NodeOptions,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Upkeep {
    Idle,
    Running,
    RunningWithAnotherPassAsked,
}

impl Upkeep {
    fn ask(&mut self) -> Upkeep {
        let before = *self;
        *self = match before {
            Upkeep::Idle => Upkeep::Running,
            Upkeep::Running | Upkeep::RunningWithAnotherPassAsked => {
                Upkeep::RunningWithAnotherPassAsked
            }
        };
        before
    }

    fn finish_pass(&mut self) -> Upkeep {
        *self = match *self {
            Upkeep::RunningWithAnotherPassAsked => Upkeep::Running,
            Upkeep::Running | Upkeep::Idle => Upkeep::Idle,
        };
        *self
    }
}

const LANE_STOPS_WITHIN: Duration = Duration::from_secs(10);

impl Drop for Node {
    fn drop(&mut self) {
        if let Some(lane) = &self.lane {
            lane.stop_within(LANE_STOPS_WITHIN);
        }
        if let Some(upcoming) = &self.upcoming {
            upcoming.stop();
        }
        // A background pass may still be compressing or pruning the files the next open of
        // this data dir reads.
        self.wait_for_upkeep();
    }
}

impl Node {
    /// Open (or create) the data dir: genesis, then replay every recorded block. A block
    /// that doesn't re-execute to its recorded hashes stops the node from starting.
    pub fn open(
        options: NodeOptions,
        genesis_config: Option<&GenesisConfig>,
        faucet: Option<Keypair>,
    ) -> Result<Node> {
        let data_dir = options.data_dir.clone();
        let (genesis, created) =
            Genesis::load_or_create(&data_dir, genesis_config, options.upgrades)?;
        if created {
            info!(
                "created genesis in {}: blockhash {}",
                data_dir.display(),
                genesis.genesis_blockhash
            );
        }
        match (&faucet, genesis.faucet_pubkey()?) {
            (Some(kp), Some(pk)) if kp.pubkey() != pk => {
                bail!(
                    "faucet keypair {} is not the genesis faucet {pk}",
                    kp.pubkey()
                )
            }
            (Some(kp), None) => bail!(
                "faucet keypair {} given but genesis has no faucet",
                kp.pubkey()
            ),
            _ => {}
        }

        // One engine for replaying recorded answers and for writing new ones.
        let mut runner = match genesis.upgrades.model_lane {
            Some(_) => Some(Arc::new(Runner::new(
                &genesis,
                &data_dir,
                options.lane.clone(),
            )?)),
            None => None,
        };
        let share = options.lane.share();
        let picker = Picker::new(
            Keypair::new().secret_bytes()[..32]
                .try_into()
                .expect("32 bytes"),
        );
        let answers_by = |r: &Arc<Runner>| match share {
            Share::None => Answers::Trust,
            Share::All => Answers::Run(r.clone()),
            share => Answers::Pick {
                runner: r.clone(),
                picker: picker.clone(),
                share,
            },
        };
        let answers = runner.as_ref().map(answers_by);
        if share == Share::None && runner.is_some() {
            warn!("lane: recorded answers are applied without being run again (trust_answers): this node can't tell a wrong answer");
        }

        let started = Instant::now();
        let replayed = if options.storage.is_some() {
            tidy_archives(&data_dir)?;
            snapshot::tidy(&data_dir)?;
            restore_data_dir_checking(
                &data_dir,
                options.tx_history_slots,
                options.proof_snapshots,
                answers,
                |_| {},
            )?
        } else {
            replay_data_dir_checking(
                &data_dir,
                options.tx_history_slots,
                options.proof_snapshots,
                answers,
                |_| {},
            )?
        };
        if let Some(reason) = &replayed.torn_tail {
            warn!("dropping an incomplete last block record ({reason})");
        }
        if let Some(slot) = replayed.from_snapshot {
            info!(
                "started from the snapshot at slot {slot}, with {} blocks of history before it",
                replayed.history
            );
        }
        if replayed.blocks > 0 || replayed.from_snapshot.is_some() {
            info!(
                "replayed {} blocks to slot {} in {:.1?}, state root {}",
                replayed.blocks,
                replayed.chain.slot(),
                started.elapsed(),
                hex::encode(replayed.chain.rollup.state_root())
            );
        }
        let log = BlockLog::open(
            &data_dir,
            replayed.valid_len,
            replayed.active_first,
            replayed.active_last,
        )?;
        let last_snapshot = snapshot::list(&data_dir)?
            .last()
            .map_or(0, |(slot, _)| *slot);
        let mut chain = replayed.chain;
        chain.set_proof_slots(options.lane.proof_slots);
        // An upgrade asked for that this chain doesn't have yet starts with its next block.
        // The block log is settled by now (an incomplete last record is gone), so the tip is
        // the tip, and nothing is waiting to go into a block.
        match chain.genesis.upgrades.post_quantum_keys {
            Some(0) => info!("post-quantum keys: part of this chain from genesis"),
            Some(slot) => info!("post-quantum keys: part of this chain from slot {slot}"),
            None if options.upgrades.post_quantum_keys => {
                let slot = chain.start_post_quantum_keys(&data_dir)?;
                warn!(
                    "post-quantum keys start with the next block, slot {slot}. That is now recorded in {} and is part \
                     of this chain for good: an older neuron-node will refuse this data dir",
                    Genesis::path(&data_dir).display()
                );
            }
            None => {}
        }
        match chain.genesis.upgrades.big_models {
            Some(_) => info!("big models: part of this chain from genesis"),
            None if options.upgrades.big_models => bail!(
                "this chain was created without room for big models, and only a new chain can have it: it is part of \
                 what the genesis state may hold. Start a new data dir with [upgrades] big_models = true, or take it \
                 out of the config to carry this chain on"
            ),
            None => {}
        }
        match chain.genesis.upgrades.wide_models {
            Some(_) => info!("wide models: part of this chain from genesis"),
            None if options.upgrades.wide_models => bail!(
                "this chain was created without room for wide models, and only a new chain can have it. Start a new \
                 data dir with [upgrades] big_models = true and wide_models = true, or take it out of the config to \
                 carry this chain on"
            ),
            None => {}
        }
        match chain.genesis.upgrades.model_lane {
            Some(0) => info!("model lane: part of this chain from genesis"),
            Some(slot) if slot <= chain.slot() => {
                info!("model lane: part of this chain from slot {slot}")
            }
            Some(slot) => info!(
                "model lane: starts at slot {slot}, {} blocks from now",
                slot - chain.slot()
            ),
            None if options.upgrades.model_lane => {
                let config = genesis_config.cloned().unwrap_or_default();
                let slot =
                    chain.start_model_lane(&data_dir, options.upgrades.model_lane_from, &config)?;
                let r = Arc::new(Runner::new(
                    &chain.genesis,
                    &data_dir,
                    options.lane.clone(),
                )?);
                chain.set_answers(answers_by(&r));
                runner = Some(r);
                warn!(
                    "the model lane starts with the block at slot {slot}, {} blocks from now. That is now recorded in {} \
                     and is part of this chain for good: an older neuron-node will refuse this data dir, and a node \
                     that follows this one has to take the change on before that slot (neuron-node follow --accept-upgrades)",
                    slot - chain.slot(),
                    Genesis::path(&data_dir).display()
                );
            }
            None => {}
        }
        match chain.genesis.upgrades.answer_levels {
            Some(0) => info!("answer levels: part of this chain from genesis"),
            Some(slot) if slot <= chain.slot() => {
                info!("answer levels: part of this chain from slot {slot}")
            }
            Some(slot) => info!(
                "answer levels: start at slot {slot}, {} blocks from now",
                slot - chain.slot()
            ),
            None if options.upgrades.answer_levels => {
                let slot =
                    chain.start_answer_levels(&data_dir, options.upgrades.answer_levels_from)?;
                warn!(
                    "answer levels start with the block at slot {slot}, {} blocks from now. That is now recorded in {} \
                     and is part of this chain for good: an older neuron-node will refuse this data dir, and a node \
                     that follows this one has to take the change on before that slot (neuron-node follow --accept-upgrades)",
                    slot - chain.slot(),
                    Genesis::path(&data_dir).display()
                );
            }
            None => {}
        }
        match chain.genesis.upgrades.bigger_models {
            Some(0) => info!("bigger models: part of this chain from genesis"),
            Some(slot) if slot <= chain.slot() => {
                info!("bigger models: part of this chain from slot {slot}")
            }
            Some(slot) => info!(
                "bigger models: start at slot {slot}, {} blocks from now",
                slot - chain.slot()
            ),
            None if options.upgrades.bigger_models => {
                let slot =
                    chain.start_bigger_models(&data_dir, options.upgrades.bigger_models_from)?;
                warn!(
                    "bigger models start with the block at slot {slot}, {} blocks from now. That is now recorded in {} \
                     and is part of this chain for good: an older neuron-node will refuse this data dir, and a node \
                     that follows this one has to take the change on before that slot (neuron-node follow --accept-upgrades)",
                    slot - chain.slot(),
                    Genesis::path(&data_dir).display()
                );
            }
            None => {}
        }
        if let (Some(asked), Some(slot)) = (
            options.upgrades.model_lane_from,
            chain.genesis.upgrades.model_lane,
        ) {
            if asked != slot {
                warn!("[upgrades] model_lane_from = {asked} changes nothing: the chain has recorded slot {slot}");
            }
        }
        // A node that makes blocks runs the requests waiting on the chain; a follower takes
        // answers from the blocks it follows.
        let mut outside = None;
        let lane = match (&runner, &chain.genesis.lane) {
            (Some(runner), Some(record)) if !options.follows => {
                if let Some(config) = &options.lane.outside {
                    let opened =
                        Outside::open(config, &data_dir, &chain.genesis.genesis_blockhash)?;
                    info!(
                        "model lane: {} operators' keys may write answers{}",
                        config.keys.len(),
                        if config.write_here {
                            ""
                        } else {
                            ", and this node's cards only read them again"
                        }
                    );
                    outside = Some(Arc::new(opened));
                }
                let operators = outside.clone().map(|o| o as Arc<dyn Operators>);
                let lane = Lane::new(runner.clone(), record.rules()?, operators);
                lane.set_answer_levels_from(chain.genesis.upgrades.answer_levels);
                lane.scan(&chain.rollup);
                lane.spawn();
                Some(lane)
            }
            _ => {
                if options.lane.outside.is_some() {
                    warn!(
                        "[lane.outside] changes nothing: {}",
                        if options.follows {
                            "this node follows another, which is the one that takes answers"
                        } else {
                            "this chain has no model lane"
                        }
                    );
                }
                None
            }
        };
        let upcoming = match chain.expects_lane() {
            true => {
                let runs: models::Runs = match (&runner, options.follows && share == Share::None) {
                    (_, true) => Arc::new(|_: &Pubkey| false),
                    (Some(runner), false) => {
                        let runner = runner.clone();
                        Arc::new(move |model: &Pubkey| runner.runs(model))
                    }
                    (None, false) => Arc::new(|_: &Pubkey| true),
                };
                Some(Upcoming::start(&data_dir, &chain.rollup, runs)?)
            }
            false => None,
        };
        let tip = Tip {
            slot: chain.slot(),
            blockhash: chain.tip().blockhash,
            state_root: chain.tip().state_root,
        };
        let (events, _) = broadcast::channel(1024);
        Ok(Node {
            chain: RwLock::new(chain),
            mempool: Mutex::new(Mempool::default()),
            log: Mutex::new(log),
            events,
            tip: watch::channel(tip).0,
            faucet,
            last_block: Mutex::new(Instant::now()),
            heavy: Limiter::new(options.rpc.max_concurrent_heavy),
            ws_connections: AtomicUsize::new(0),
            last_snapshot: Mutex::new(last_snapshot),
            upkeep: Arc::new(Mutex::new(Upkeep::Idle)),
            disagreed: AtomicBool::new(false),
            lane,
            outside,
            runner,
            upcoming,
            uploads: tokio::sync::Mutex::new(()),
            options,
        })
        .inspect(|node| node.spawn_maintenance())
    }

    // ----- snapshots and the block log on disk -----

    /// Write a snapshot of the tip (when snapshots are on and there's anything since the last
    /// one) and roll the block log over into an archive; then compress and prune in the
    /// background. Called by the block loop every `snapshot_every_slots` slots, and when the
    /// node stops. Returns the snapshot's slot.
    pub fn save_snapshot(&self) -> Result<Option<Slot>> {
        if self.options.storage.is_none() {
            return Ok(None);
        }
        let started = Instant::now();
        let (snapshot, held) = {
            let chain = self.chain();
            let slot = chain.slot();
            if self.disagreed()
                || slot == 0
                || slot <= *self.last_snapshot.lock().unwrap_or_else(|e| e.into_inner())
            {
                return Ok(None);
            }
            (chain.snapshot(), chain.pending_held())
        };
        let slot = snapshot.slot();
        snapshot::write_held(self.data_dir(), slot, &held)?;
        snapshot.write(self.data_dir())?;
        *self.last_snapshot.lock().unwrap_or_else(|e| e.into_inner()) = slot;
        // The archive's blocks are all at or before the snapshot. If the log can't be rolled
        // over, its state is unknown: stop, and let a restart pick up from the snapshot.
        if let Err(e) = self.log.lock().unwrap().rotate() {
            error!("FATAL: cannot roll the block log over at slot {slot}: {e:#}");
            std::process::exit(70);
        }
        info!(
            "snapshot at slot {slot}: {} accounts, {:.1} MB of account data, in {:.1?}",
            snapshot.changed.len(),
            snapshot.data_bytes() as f64 / 1e6,
            started.elapsed()
        );
        self.spawn_maintenance();
        Ok(Some(slot))
    }

    /// A block didn't re-execute to its record (`apply`): the chain in memory isn't the chain.
    /// Set before the chain is unlocked, so read it with the chain locked.
    pub fn disagreed(&self) -> bool {
        self.disagreed.load(Ordering::Acquire)
    }

    /// Wait for the background storage passes (compressing, pruning) asked for so far to finish.
    pub fn wait_for_upkeep(&self) {
        while *self.upkeep.lock().unwrap() != Upkeep::Idle {
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    /// In the background, one pass at a time: gzip archives not compressed yet, keep the
    /// newest snapshots, and delete the oldest archives past `archive_max_bytes` (never one
    /// the oldest kept snapshot doesn't cover). A pass asked for while one runs starts after it,
    /// because the running one may have listed the archives before the newest was made.
    fn spawn_maintenance(&self) {
        let Some(storage) = self.options.storage.clone() else {
            return;
        };
        if self.upkeep.lock().unwrap().ask() != Upkeep::Idle {
            return;
        }
        let data_dir = self.data_dir().to_path_buf();
        let upkeep = self.upkeep.clone();
        let spawned = std::thread::Builder::new()
            .name("storage".into())
            .spawn(move || loop {
                if let Err(e) = maintain(&data_dir, &storage) {
                    warn!("storage upkeep: {e:#}");
                }
                if upkeep.lock().unwrap().finish_pass() == Upkeep::Idle {
                    break;
                }
            });
        if let Err(e) = spawned {
            warn!("storage upkeep: can't start a thread: {e}");
            *self.upkeep.lock().unwrap() = Upkeep::Idle;
        }
    }

    pub fn data_dir(&self) -> &Path {
        &self.options.data_dir
    }

    /// The model lane's queue, on a chain with the lane that this node makes blocks for.
    pub fn lane(&self) -> Option<&Arc<Lane>> {
        self.lane.as_ref()
    }

    /// The operators whose machines write for this node, when it takes any (`[lane.outside]`).
    pub fn outside(&self) -> Option<&Arc<Outside>> {
        self.outside.as_ref()
    }

    /// The model lane's engine, on a chain with the lane.
    pub fn lane_runner(&self) -> Option<&Arc<Runner>> {
        self.runner.as_ref()
    }

    /// The models announced on the chain and not live yet, on a chain with the lane.
    pub fn upcoming(&self) -> Option<&Arc<Upcoming>> {
        self.upcoming.as_ref()
    }

    pub fn chain(&self) -> RwLockReadGuard<'_, Chain> {
        self.chain.read().unwrap()
    }

    pub fn credit_only_after(&self, slot: Slot) {
        self.chain.write().unwrap().credit_only_after(slot);
    }

    pub fn set_credit_cap(&self, cap: u64) {
        self.chain.write().unwrap().set_credit_cap(cap);
    }

    pub fn set_lag(&self, slots: u64) {
        self.chain.write().unwrap().set_lag(slots);
    }

    /// The mempool's invariants hold between statements, so a panic elsewhere while
    /// it was locked doesn't make it unusable.
    fn mempool(&self) -> MutexGuard<'_, Mempool> {
        self.mempool.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn subscribe_events(&self) -> broadcast::Receiver<Arc<BlockEvent>> {
        self.events.subscribe()
    }

    pub fn subscribe_tip(&self) -> watch::Receiver<Tip> {
        self.tip.subscribe()
    }

    pub fn faucet_pubkey(&self) -> Option<Pubkey> {
        self.faucet.as_ref().map(|k| k.pubkey())
    }

    pub fn mempool_len(&self) -> usize {
        self.mempool().txs.len()
    }

    pub fn is_pending(&self, signature: &Signature) -> bool {
        self.mempool().pending.contains(signature)
    }

    /// Healthy while blocks keep coming: `Err(age of the last block)` once none was
    /// produced for `HEALTH_STALE_INTERVALS` empty-block intervals.
    pub fn health(&self) -> Result<(), Duration> {
        let age = self
            .last_block
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .elapsed();
        let interval =
            Duration::from_millis(self.options.empty_block_ms.max(self.options.block_time_ms));
        if age > interval * HEALTH_STALE_INTERVALS {
            Err(age)
        } else {
            Ok(())
        }
    }

    /// A slot for a simulation or account scan (bounded concurrency). Take it before
    /// the chain lock.
    pub fn heavy_permit(&self) -> Result<Permit<'_>, Busy> {
        self.heavy.acquire(self.options.rpc.heavy_wait).ok_or(Busy)
    }

    /// Reserve a WebSocket connection slot; false when at `max_ws_connections`.
    /// Pair with `release_ws_connection`.
    pub fn try_reserve_ws_connection(&self) -> bool {
        let max = self.options.rpc.max_ws_connections;
        self.ws_connections
            .fetch_update(Ordering::Relaxed, Ordering::Relaxed, |n| {
                (n < max).then_some(n + 1)
            })
            .is_ok()
    }

    pub fn release_ws_connection(&self) {
        self.ws_connections.fetch_sub(1, Ordering::Relaxed);
    }

    pub fn simulate(&self, tx: &Transaction, verify_signatures: bool) -> Result<Simulation, Busy> {
        let _permit = self.heavy_permit()?;
        Ok(self.chain().rollup.simulate(tx, verify_signatures))
    }

    /// Queue a transaction for the next block, after the same admission checks the
    /// block applies (whatever the client's preflight setting): size and shape, account
    /// key and lock limits, blockhash, duplicates, then signatures, post-quantum
    /// attestations among them on a chain that has them. Idempotent per signature: a
    /// transaction already pending or already landed returns its signature without being
    /// queued again.
    pub fn submit(&self, tx: Transaction) -> Result<Signature, SubmitError> {
        if self.options.follows {
            return Err(SubmitError::Follower);
        }
        let checked = sanitize_transaction(&tx).map_err(SubmitError::Rejected)?;
        let signature = checked.signature;
        let landed = match self.chain().rollup.check_age_and_status(&tx) {
            Ok(()) => false,
            Err(r) if r.error == TransactionError::AlreadyProcessed => true,
            Err(r) => return Err(SubmitError::Rejected(r)),
        };
        // Ed25519 needs no state, so it is verified here, without a lock on the chain (the
        // work is bounded by the checks above), and before the signature is trusted to say
        // which transaction this is.
        verify_signatures(&tx).map_err(SubmitError::Rejected)?;
        if landed {
            return Ok(signature);
        }
        // Then everything else the next block will check: the cheap checks again and, on a
        // chain with post-quantum keys, every attestation a required key owes. A transaction
        // the block would refuse for one is refused here, with the reason, instead of
        // waiting for a block.
        // What it asks for is read here too: on a chain with big models a transaction may
        // ask for more compute than the stateless checks know of.
        let checked = self
            .chain()
            .rollup
            .check_presigned_transaction(&tx)
            .map_err(SubmitError::Rejected)?;
        let bytes = bincode::serialized_size(&tx)
            .map(|n| n as usize)
            .unwrap_or(usize::MAX);
        let mut mempool = self.mempool();
        if mempool.pending.contains(&signature) {
            return Ok(signature);
        }
        if mempool.txs.len() >= MAX_MEMPOOL
            || mempool.bytes.saturating_add(bytes) > MAX_MEMPOOL_BYTES
        {
            return Err(SubmitError::MempoolFull);
        }
        mempool.pending.insert(signature);
        mempool.bytes += bytes;
        mempool.txs.push_back(Pending {
            tx,
            signature,
            bytes,
            compute_units: checked.compute_unit_limit,
        });
        Ok(signature)
    }

    /// Produce the next block from the mempool, persist it, then publish it. Takes
    /// transactions in arrival order while they fit the block's transaction count
    /// and compute budget; the rest wait for the next block.
    pub fn produce_block(&self, unix_timestamp: i64) -> Block {
        let txs = {
            let mut mempool = self.mempool();
            let mut units = 0u64;
            let mut txs = Vec::new();
            while let Some(next) = mempool.txs.front() {
                if txs.len() >= MAX_BLOCK_TXS
                    || units + next.compute_units > MAX_BLOCK_COMPUTE_UNITS
                {
                    break;
                }
                let next = mempool.txs.pop_front().expect("front exists");
                units += next.compute_units;
                mempool.bytes -= next.bytes;
                mempool.pending.remove(&next.signature);
                txs.push(next.tx);
            }
            txs
        };

        let mut chain = self.chain.write().unwrap();
        let txs = chain.readable(txs);
        let Some(lane) = &self.lane else {
            let (block, record) = chain.produce(txs, unix_timestamp);
            self.commit(chain, &block, &record);
            return block;
        };
        let slot = chain.slot() + 1;
        let mut work = lane.take_work(slot);
        if let Some(upcoming) = &self.upcoming {
            for prepared in upcoming.take_ready() {
                chain.rollup.provide_model(prepared);
            }
            if chain.rollup.model_lane_active_at(slot) {
                work.added = upcoming.due(slot, |model| chain.rollup.can_add_at(model, slot));
            }
        }
        let (block, record, refused) = chain.produce_with_lane(txs, unix_timestamp, work);
        for r in &refused {
            if let (Named::Model(model), Some(upcoming)) = (&r.what, &self.upcoming) {
                upcoming.refused(model);
                chain.rollup.drop_model(model);
            }
        }
        let keys = written_keys(&chain, &block);
        self.note_models(&mut chain, &block, &keys);
        let rollup = &chain.rollup;
        let landed = Landed {
            block: &block,
            refused: &refused,
            written: keys,
        };
        lane.after_block(landed, |key| {
            rollup.get_account(key).as_ref().and_then(Conversation::of)
        });
        self.commit(chain, &block, &record);
        block
    }

    /// Take the next block from the node this one follows: re-execute it, compare the result
    /// with `record` and, when they agree, persist and publish it like a block made here.
    /// What goes into the log is this node's own record of the block.
    ///
    /// After a mismatch the chain in memory has run the block its own way: nothing of it is
    /// persisted or given to a node that follows this one, and the caller stops the node (a
    /// restart is back at the last block that agreed).
    pub fn apply(&self, record: &BlockRecord) -> Result<Block, NotReplayed> {
        let mut chain = self.chain.write().unwrap();
        let (block, own) = chain.replay_recorded(record).inspect_err(|e| {
            let differs = matches!(e, NotReplayed::Differs(_));
            self.disagreed.fetch_or(differs, Ordering::Release);
        })?;
        if self.upcoming.is_some() {
            let keys = written_keys(&chain, &block);
            self.note_models(&mut chain, &block, &keys);
        }
        self.commit(chain, &block, &own);
        Ok(block)
    }

    /// Before `apply`: hold the files of the models `record`'s block adds, or the outlines of
    /// those this node doesn't run. A file is read and hashed here if that wasn't done while the
    /// model was announced. An error says which file or outline isn't in the data dir.
    pub fn hold_models(&self, record: &BlockRecord) -> Result<(), ModelNeeded> {
        if record.added.is_empty() {
            return Ok(());
        }
        let needed = self.chain().models_needed(record);
        for file in needed {
            let runs = self.runs(&file.model);
            let prepared = match &self.upcoming {
                Some(upcoming) => upcoming.get(&file),
                None => models::ready(self.data_dir(), &file, runs),
            };
            let prepared = prepared.map_err(|why| ModelNeeded {
                slot: record.slot,
                file,
                path: match runs {
                    true => models::path(self.data_dir(), &file.model),
                    false => models::outline_path(self.data_dir(), &file.model),
                },
                why,
            })?;
            self.chain.write().unwrap().rollup.provide_model(prepared);
        }
        Ok(())
    }

    /// Whether this node runs `model`'s answers again, and so keeps its file (`Chain::runs`).
    pub fn runs(&self, model: &Pubkey) -> bool {
        self.chain().runs(model)
    }

    /// The bytes of a piece of an added model's weights, for a block `apply` says needs them.
    pub fn lend_weights(&self, account: &Pubkey, bytes: &[u8]) -> Result<(), String> {
        self.chain.write().unwrap().lend_weights(account, bytes)
    }

    /// After a block: the models it added, and those its transactions announced or took back.
    fn note_models(&self, chain: &mut Chain, block: &Block, keys: &[Pubkey]) {
        let Some(upcoming) = &self.upcoming else {
            return;
        };
        for model in &block.lane.added {
            info!(
                "model {model} is live from slot {}: the hash of every piece of it is in the chain's state",
                block.slot
            );
        }
        for key in keys.iter().chain(&block.lane.added) {
            let record = chain
                .rollup
                .get_account(key)
                .as_ref()
                .and_then(ModelRecord::of);
            if upcoming.note(*key, record) && record.is_none() {
                chain.rollup.drop_model(key);
            }
        }
    }

    /// Persist a block the chain has just run, then publish it.
    fn commit(
        &self,
        chain: std::sync::RwLockWriteGuard<'_, Chain>,
        block: &Block,
        record: &BlockRecord,
    ) {
        let timings = chain.rollup.last_block_timings();
        // Persist before anyone can observe the block. If the block can't be written,
        // the in-memory state is ahead of the log: stop rather than diverge.
        if let Err(e) = self.log.lock().unwrap().append(record) {
            error!("FATAL: cannot persist block {}: {e:#}", block.slot);
            std::process::exit(70);
        }
        let event = BlockEvent {
            slot: block.slot,
            parent: block.slot - 1,
            landed: block
                .transactions
                .iter()
                .filter(|o| o.processed)
                .filter_map(|o| chain.get_transaction(&o.signature))
                .collect(),
            rejected: block
                .transactions
                .iter()
                .filter(|o| !o.processed)
                .filter_map(|o| o.status.clone().err().map(|e| (o.signature, e)))
                .collect(),
        };
        drop(chain);
        *self.last_block.lock().unwrap_or_else(|e| e.into_inner()) = Instant::now();

        // A follower says how far it is every so often (`crate::follow`), not once a block.
        if !block.transactions.is_empty() && !self.options.follows {
            let failed = block
                .transactions
                .iter()
                .filter(|o| o.status.is_err())
                .count();
            info!(
                "slot {} txs {} ({} failed) state root {} (ran in {} ms, root in {} ms)",
                block.slot,
                block.transactions.len(),
                failed,
                hex::encode(&block.state_root[..8]),
                timings.execute.as_millis(),
                timings.state_root.as_millis()
            );
        }
        let _ = self.events.send(Arc::new(event));
        self.tip.send_replace(Tip {
            slot: block.slot,
            blockhash: block.blockhash,
            state_root: block.state_root,
        });
        if self
            .options
            .storage
            .as_ref()
            .is_some_and(|s| block.slot % s.snapshot_every_slots == 0)
        {
            // A snapshot that can't be written isn't fatal: the log still has every block.
            if let Err(e) = self.save_snapshot() {
                error!("snapshot at slot {} failed: {e:#}", block.slot);
            }
        }
    }

    /// A system transfer from the genesis-funded faucet, queued like any transaction.
    pub fn request_airdrop(&self, to: &Pubkey, lamports: u64) -> Result<Signature, AirdropError> {
        if self.options.follows {
            return Err(AirdropError::Submit(SubmitError::Follower));
        }
        let faucet = self.faucet.as_ref().ok_or(AirdropError::NoFaucet)?;
        let max = self.options.airdrop_max_lamports;
        if max == 0 {
            return Err(AirdropError::Disabled);
        }
        if lamports > max {
            return Err(AirdropError::TooLarge {
                requested: lamports,
                max,
            });
        }
        let blockhash = self.chain().rollup.latest_blockhash();
        // The same (recipient, amount, blockhash) gives the same signature, which the
        // chain would reject as a duplicate; vary a no-op compute limit until it's fresh.
        for nonce in 0..1_000u32 {
            let mut ixs = Vec::new();
            if nonce > 0 {
                ixs.push(ComputeBudgetInstruction::set_compute_unit_limit(
                    200_000 + nonce,
                ));
            }
            ixs.push(transfer(&faucet.pubkey(), to, lamports));
            let tx = Transaction::new_signed_with_payer(
                &ixs,
                Some(&faucet.pubkey()),
                &[faucet],
                blockhash,
            );
            let signature = tx.signatures[0];
            if self.is_pending(&signature) || self.chain().status(&signature).is_some() {
                continue;
            }
            let simulation = self.simulate(&tx, false).map_err(|_| AirdropError::Busy)?;
            if let Err(e) = simulation.outcome.status {
                return Err(AirdropError::Failed(e, simulation.outcome.logs));
            }
            return self.submit(tx).map_err(AirdropError::Submit);
        }
        Err(AirdropError::Busy)
    }

    /// Produce blocks until `stop` is set: as soon as transactions are pending, at most one
    /// every `block_time_ms` (counted from the start of the last block, so a block that took
    /// longer is followed after only `BLOCK_GAP`: time for reads and new transactions, which
    /// wait while a block is produced), and an empty block when nothing happened for
    /// `empty_block_ms`. A busy node doesn't sit idle.
    ///
    /// A panic while producing a block exits the process (status 70): the chain lock
    /// is poisoned and the in-memory state may be half-updated, but nothing of the
    /// block was persisted, so a restart replays the log to the last good block.
    pub fn spawn_block_loop(self: &Arc<Self>, stop: Arc<AtomicBool>) -> JoinHandle<()> {
        let node = self.clone();
        std::thread::Builder::new()
            .name("block-loop".into())
            .spawn(move || {
                let produce = |node: &Node| {
                    if std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| node.produce_block(now_unix()))).is_err() {
                        error!("FATAL: block production panicked; exiting so a restart can replay the block log");
                        std::process::exit(70);
                    }
                };
                let tick = Duration::from_millis(node.options.block_time_ms);
                let idle = Duration::from_millis(node.options.empty_block_ms.max(node.options.block_time_ms));
                let mut last = Instant::now();
                let mut started = Instant::now();
                // A new chain gets slot 1 right away: programs deployed at genesis are
                // usable from the next slot, so this makes them simulatable.
                if node.chain().slot() == 0 {
                    produce(&node);
                    last = Instant::now();
                }
                while !stop.load(Ordering::Relaxed) {
                    std::thread::sleep(BLOCK_POLL);
                    let waiting = node.mempool_len() > 0 || node.lane.as_ref().is_some_and(|l| l.has_ready());
                    let due = waiting && started.elapsed() >= tick && last.elapsed() >= BLOCK_GAP;
                    if due || last.elapsed() >= idle {
                        started = Instant::now();
                        produce(&node);
                        last = Instant::now();
                    }
                }
            })
            .expect("spawn block loop")
    }
}

/// The accounts the block's transactions wrote: an Ask (made directly or by a program) needs its
/// conversation writable, and an announcement its model's record.
fn written_keys(chain: &Chain, block: &Block) -> Vec<Pubkey> {
    let mut keys = Vec::new();
    for outcome in block
        .transactions
        .iter()
        .filter(|o| o.processed && o.status.is_ok())
    {
        if let Some(t) = chain.get_transaction(&outcome.signature) {
            let (h, n) = (&t.tx.message.header, t.tx.message.account_keys.len());
            let signers = h.num_required_signatures as usize;
            let writable = |i: usize| match i < signers {
                true => i < signers.saturating_sub(h.num_readonly_signed_accounts as usize),
                false => i < n.saturating_sub(h.num_readonly_unsigned_accounts as usize),
            };
            keys.extend(
                t.tx.message
                    .account_keys
                    .iter()
                    .enumerate()
                    .filter(|(i, _)| writable(*i))
                    .map(|(_, k)| *k),
            );
        }
    }
    keys
}

/// One pass of storage upkeep (see `Node::spawn_maintenance`).
fn maintain(data_dir: &Path, storage: &StorageConfig) -> Result<()> {
    for archive in list_archives(data_dir)? {
        if !archive.compressed {
            let started = Instant::now();
            let before = archive.bytes();
            let done = archive.compress()?;
            info!(
                "archived blocks {}..={}: {:.1} MB, gzipped to {:.1} MB in {:.1?}",
                done.first,
                done.last,
                before as f64 / 1e6,
                done.bytes() as f64 / 1e6,
                started.elapsed()
            );
        }
    }
    let oldest_kept = snapshot::prune(data_dir, storage.snapshots_keep)?;
    if storage.archive_max_bytes > 0 {
        let archives = list_archives(data_dir)?;
        let mut total: u64 = archives.iter().map(|a| a.bytes()).sum();
        for a in archives {
            if total <= storage.archive_max_bytes || oldest_kept.is_none_or(|kept| a.last > kept) {
                break;
            }
            total -= a.bytes();
            std::fs::remove_file(&a.path)?;
            info!(
                "deleted archived blocks {}..={} (over the {} MB budget)",
                a.first,
                a.last,
                storage.archive_max_bytes / 1_000_000
            );
        }
    }
    Ok(())
}

#[derive(Debug, thiserror::Error)]
pub enum AirdropError {
    #[error("airdrops are disabled: no faucet_keypair in the genesis config")]
    NoFaucet,
    #[error("airdrops are disabled on this node (airdrop_max_lamports = 0)")]
    Disabled,
    #[error(
        "airdrop failed: {requested} lamports is more than this node's per-request limit of {max}"
    )]
    TooLarge { requested: u64, max: u64 },
    #[error("airdrop failed: {0}")]
    Failed(TransactionError, Vec<String>),
    #[error("{0}")]
    Submit(SubmitError),
    #[error("too many identical airdrops in one block, or the node is busy; retry")]
    Busy,
}
