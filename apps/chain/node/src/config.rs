//! Node configuration: a TOML (`.toml`) or JSON file, plus CLI overrides.
//!
//! Relative paths in the file are resolved against the file's directory. Secrets
//! can come from the environment: `${NAME}` is expanded in `rpc_auth_token`,
//! `settlement.solana_rpc_url`, `settlement.headers` values and every keypair path.

use {
    crate::{
        lane::Share,
        util::{expand_env, expand_env_path, resolve_path},
        version::Oldest,
    },
    anyhow::{bail, Context, Result},
    serde::Deserialize,
    std::{
        collections::BTreeMap,
        net::SocketAddr,
        path::{Path, PathBuf},
    },
};

pub const DEFAULT_RPC_ADDR: &str = "127.0.0.1:8999";
pub const DEFAULT_BLOCK_TIME_MS: u64 = 400;
pub const DEFAULT_EMPTY_BLOCK_MS: u64 = 2_000;
/// Largest `requestAirdrop`: 10 SOL.
pub const DEFAULT_AIRDROP_MAX_LAMPORTS: u64 = 10_000_000_000;

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub data_dir: PathBuf,
    #[serde(default = "default_rpc_addr")]
    pub rpc_addr: SocketAddr,
    /// Mempool is drained into a block this often (when it has transactions).
    #[serde(default = "default_block_time_ms")]
    pub block_time_ms: u64,
    /// An empty block is produced when nothing else happened for this long, so slots
    /// and blockhashes keep advancing.
    #[serde(default = "default_empty_block_ms")]
    pub empty_block_ms: u64,
    /// When set, every JSON-RPC and PubSub request needs `Authorization: Bearer <token>`
    /// (or `?token=<token>` in the URL, for clients that can't set headers).
    #[serde(default)]
    pub rpc_auth_token: Option<String>,
    /// Browser origins allowed to call the RPC (CORS), e.g. `["https://app.example.com"]`.
    /// Empty (the default): no CORS headers, and browser WebSocket connections are refused.
    #[serde(default)]
    pub rpc_cors_origins: Vec<String>,
    /// Largest `requestAirdrop` in lamports; 0 disables airdrops.
    #[serde(default = "default_airdrop_max_lamports")]
    pub airdrop_max_lamports: u64,
    /// Keep transactions (getTransaction, getSignatureStatuses) for this many slots in
    /// memory; unset keeps all of them. The block log on disk always has everything.
    #[serde(default)]
    pub tx_history_slots: Option<u64>,
    #[serde(default)]
    pub genesis: GenesisConfig,
    #[serde(default)]
    pub settlement: Option<SettlementConfig>,
    /// The deposit relayer for `neuron_bridge` (needs `[settlement]`: same Solana RPC and chain id).
    #[serde(default)]
    pub bridge: Option<BridgeConfig>,
    /// Snapshots and a bounded block log. Unset: neither, and a restart re-executes every
    /// block since genesis.
    #[serde(default)]
    pub storage: Option<StorageConfig>,
    /// Rule changes this chain takes on.
    #[serde(default)]
    pub upgrades: UpgradesConfig,
    /// How this node runs the model lane's engine (a chain with `[upgrades] model_lane`).
    #[serde(default)]
    pub lane: LaneConfig,
}

/// How the node runs the model lane (`crate::lane`): where the engine runs, how much it keeps
/// in memory, and whether recorded answers are run again when blocks are replayed. None of it
/// is part of the chain's rules.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LaneConfig {
    /// Run the engine on a graphics card (a neuron-node built with `--features gpu`): the first
    /// one it can use, unless `cards` names others.
    #[serde(default)]
    pub gpu: bool,
    /// Where the engine keeps copies of each model, so that several batches of requests run at
    /// once: `"all"` is a copy on every graphics card, `"0,2"` one on each of two, `"0+1,2+3"`
    /// two copies split over two cards each, and `"processor"` one on the processor
    /// (`neuron_llm_engine::pool::places`; `neuron-llm cards` lists the cards).
    #[serde(default)]
    pub cards: Option<String>,
    /// The most positions one engine round takes through the layers, over every reply running.
    #[serde(default = "default_lane_max_rows")]
    pub max_rows: usize,
    /// Memory for conversations' working memory (their key/value caches) between turns, in MB.
    /// A conversation whose cache was dropped is read again from its words.
    #[serde(default = "default_lane_cache_mb")]
    pub cache_mb: usize,
    /// Apply recorded answers without running them again, when replaying or following. For a
    /// node without the hardware: it then can't tell a wrong answer from a right one.
    #[serde(default)]
    pub trust_answers: bool,
    /// Which recorded answers are run again: `auto` (every one while the node keeps up, else as
    /// many as it can), `all`, a share such as `1/20`, or `none`. A secret the node makes at its
    /// start picks the conversations, and `trust_answers` overrides it with `none`.
    #[serde(default = "default_check_answers")]
    pub check_answers: Share,
    /// Which answers this node's own cards write are read again on another of its cards before
    /// a block holds them, while a card is idle: `all`, a share such as `1/10`, or `none`.
    /// (`auto` isn't a share of this.) A node with one card has no other to read on.
    #[serde(default = "default_second_look_idle")]
    pub second_look_idle: Share,
    /// The same, while every card is busy.
    #[serde(default = "default_second_look_busy")]
    pub second_look_busy: Share,
    /// How long a level 1 answer waits for another operator's machine to read it again before
    /// this node's own cards do (milliseconds). On a node with one card the same wait comes
    /// before its one card reads its own answer again, since no other card of its own can.
    #[serde(default = "default_check_wait_ms")]
    pub check_wait_ms: u64,
    /// For how many blocks an answer can still be proven (getAnswerProof), and so checked with
    /// `neuron-node check-answer`. The block headers it takes are held for as long, however soon
    /// `tx_history_slots` drops the transactions. Proofs don't outlast a restart, but for the
    /// blocks after the snapshot it starts from.
    #[serde(default = "default_lane_proof_slots")]
    pub proof_slots: u64,
    /// Operators' machines that write answers for this node, on a node that makes the blocks
    /// (`[lane.outside]`). Without it only the node's own cards write.
    #[serde(default)]
    pub outside: Option<OutsideConfig>,
    #[serde(default)]
    pub oldest: Option<Oldest>,
    /// The models added after genesis this node runs, by address, or `["none"]` for none of them.
    /// Unset: every one. This node
    /// takes the answers of any other as recorded, as `trust_answers` does for all of them, and
    /// keeps only its outline (the facts of its file and the hashes of its pieces), not its file.
    /// A node that makes blocks never writes or reads the answers of one it doesn't run: those
    /// go to operators' machines (`[lane.outside]`).
    #[serde(default)]
    pub models: Option<Vec<String>>,
}

impl Default for LaneConfig {
    fn default() -> Self {
        LaneConfig {
            gpu: false,
            cards: None,
            max_rows: default_lane_max_rows(),
            cache_mb: default_lane_cache_mb(),
            trust_answers: false,
            check_answers: default_check_answers(),
            second_look_idle: default_second_look_idle(),
            second_look_busy: default_second_look_busy(),
            check_wait_ms: default_check_wait_ms(),
            proof_slots: default_lane_proof_slots(),
            outside: None,
            oldest: None,
            models: None,
        }
    }
}

impl LaneConfig {
    /// The models added after genesis this node runs, parsed.
    pub fn chosen(&self) -> Result<crate::models::Chosen> {
        let Some(models) = &self.models else {
            return Ok(crate::models::Chosen::All);
        };
        let parsed = models.iter().filter(|m| *m != "none").map(|m| {
            m.parse()
                .map_err(|_| anyhow::anyhow!("lane.models: {m:?} isn't a model's address"))
        });
        Ok(crate::models::Chosen::These(parsed.collect::<Result<_>>()?))
    }

    pub fn share(&self) -> Share {
        match self.trust_answers {
            true => Share::None,
            false => self.check_answers,
        }
    }
}

fn default_check_answers() -> Share {
    Share::Auto
}

fn default_second_look_idle() -> Share {
    Share::All
}

fn default_check_wait_ms() -> u64 {
    10_000
}

fn default_second_look_busy() -> Share {
    Share::Of(1, 10)
}

/// Who may write answers for this node from another machine (`neuron-node write`,
/// `crate::outside`), and what such a machine is given. Every answer one sends is read again on
/// this node's own cards before a block holds it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OutsideConfig {
    /// The operators' keys that may take work (base58): what `neuron-node write` prints when it
    /// starts. Only the first list: once the node has kept one in its data dir
    /// (`outside::INVITED_FILE`), that one is used, and changes to it are made with `invite_key`.
    #[serde(default)]
    pub keys: Vec<String>,
    /// The key (base58) whose signature changes the list of invited keys, with no restart
    /// (`neuron-node invite`). It is for that alone: it never takes work.
    #[serde(default)]
    pub invite_key: Option<String>,
    #[serde(default)]
    pub gate_key: Option<String>,
    #[serde(default)]
    pub site: Option<String>,
    /// Joining is open: any key may take work, and the list isn't looked at.
    #[serde(default)]
    pub open: bool,
    /// Wrong answers before a key gets no more work.
    #[serde(default = "default_outside_chances")]
    pub chances: u32,
    /// Whether this node's own cards write answers as well. `false`: they only read operators'
    /// answers again, and a request waits until an operator's machine takes it.
    #[serde(default = "default_outside_write_here")]
    pub write_here: bool,
    /// Owners (base58) of the conversations this node's own cards keep: those are never handed
    /// to an operator's machine, such as the site's live story. Every other conversation goes
    /// to a machine that hosts its model first, and this node's cards write it only when none
    /// takes it within `follow_ms`, or one runs late. Ignored with `write_here = false`.
    #[serde(default)]
    pub keep_owners: Vec<String>,
    /// The time a machine has for a request: `job_ms`, and `word_ms` more for every word the
    /// request may read or write. After that the request goes to another card.
    #[serde(default = "default_outside_job_ms")]
    pub job_ms: u64,
    #[serde(default = "default_outside_word_ms")]
    pub word_ms: u64,
    /// How long a request waits for an operator's machine before another writer may take it: a
    /// follow-up for the machine that wrote its conversation's last turn, and a request that
    /// goes to a machine first (see `keep_owners`).
    #[serde(default = "default_outside_follow_ms")]
    pub follow_ms: u64,
    /// How much of its share a machine loses for each request it ran out of time with that it
    /// hasn't made up for yet, in percent of the full share.
    #[serde(default = "default_outside_late_cut_pct")]
    pub late_cut_pct: u64,
    /// The least a machine is given, in percent of the full share, however often it was late.
    #[serde(default = "default_outside_late_floor_pct")]
    pub late_floor_pct: u64,
    /// The answers in time that make up for one request it ran out of time with.
    #[serde(default = "default_outside_late_recover")]
    pub late_recover: u64,
}

impl OutsideConfig {
    /// The keys, parsed.
    pub fn keys(&self) -> Result<Vec<solana_pubkey::Pubkey>> {
        self.keys
            .iter()
            .map(|k| {
                k.parse()
                    .map_err(|_| anyhow::anyhow!("lane.outside.keys: {k:?} isn't a key"))
            })
            .collect()
    }

    /// The owners whose conversations stay on this node's cards, parsed.
    pub fn keep_owners(&self) -> Result<Vec<solana_pubkey::Pubkey>> {
        self.keep_owners
            .iter()
            .map(|k| {
                k.parse()
                    .map_err(|_| anyhow::anyhow!("lane.outside.keep_owners: {k:?} isn't a key"))
            })
            .collect()
    }

    pub fn gate_key(&self) -> Result<Option<solana_pubkey::Pubkey>> {
        self.gate_key
            .as_deref()
            .map(|k| {
                k.parse()
                    .map_err(|_| anyhow::anyhow!("lane.outside.gate_key: {k:?} isn't a key"))
            })
            .transpose()
    }

    /// The key that changes the list, parsed.
    pub fn invite_key(&self) -> Result<Option<solana_pubkey::Pubkey>> {
        self.invite_key
            .as_deref()
            .map(|k| {
                k.parse()
                    .map_err(|_| anyhow::anyhow!("lane.outside.invite_key: {k:?} isn't a key"))
            })
            .transpose()
    }
}

/// Rule changes to switch on. A chain created with one has it from genesis. A chain that
/// already exists takes it on from the block after its tip the next time the node starts,
/// and records that slot in its `genesis.json`, because replaying the chain needs it. Once
/// on, an upgrade stays on: taking it out of this file afterwards changes nothing.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UpgradesConfig {
    /// Post-quantum keys (`neuron_sequencer::pq`): an account can register an ML-DSA-44 key
    /// and require its signature, next to the Ed25519 one, on everything it signs.
    #[serde(default)]
    pub post_quantum_keys: bool,
    /// Room for big models (`neuron_sequencer::RollupConfig::big_models`): a model placed at
    /// genesis may keep a layer that's too big for a 10 MiB account in an account of its
    /// own, and a transaction may ask for more compute and load more data than on Solana.
    /// Only a new chain can have it: it is part of what the genesis state may hold.
    #[serde(default)]
    pub big_models: bool,
    /// Room for wide models (`neuron_sequencer::RollupConfig::wide_models`), with big models
    /// only: models of Qwen3's shape (heads of their own size, a norm for each head's query and
    /// key, a vocabulary past 65,535 tokens whose classifier is more than one transaction's
    /// work). Only a new chain can have it, as with big models.
    #[serde(default)]
    pub wide_models: bool,
    /// The model lane (`neuron_sequencer::lane`): conversations with the chain's models, whose
    /// answers the node's engine writes and its blocks record. Its rules are `[genesis.lane]` and
    /// each model's prices its `read_price` and `write_price`: genesis accounts on a new chain,
    /// and accounts of the block it starts with on a chain that exists already (which reads those
    /// parts of `[genesis]` once, the day the lane is switched on).
    #[serde(default)]
    pub model_lane: bool,
    /// The slot the model lane starts at, on a chain that exists already: a later one than its
    /// tip, so that whoever follows the chain hears of it in time (about 216,000 slots a day at
    /// a block every 400 ms, 43,200 at one every 2 s). Unset: the next block.
    #[serde(default)]
    pub model_lane_from: Option<u64>,
    /// Levels for the model lane's conversations (`neuron_sequencer::lane`, docs/checking-answers.md):
    /// an Open may name how many times its answers are checked. Needs `model_lane`. A new chain
    /// has it from genesis; a chain that exists already, from the block at `answer_levels_from`,
    /// and every block before that replays as it did.
    #[serde(default)]
    pub answer_levels: bool,
    /// The slot the levels start at, on a chain that exists already: a later one than its tip.
    /// Unset: the next block.
    #[serde(default)]
    pub answer_levels_from: Option<u64>,
    #[serde(default)]
    pub bigger_models: bool,
    #[serde(default)]
    pub bigger_models_from: Option<u64>,
}

/// How a long-running chain keeps restarts quick and its disk bounded. Every
/// `snapshot_every_slots` slots, and when the node stops, it writes a snapshot
/// (`data_dir/snapshots`) and rolls the block log over into an archive (`data_dir/blocks`),
/// which is then gzipped. A restart restores the newest snapshot and re-executes only the
/// blocks after it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StorageConfig {
    #[serde(default = "default_snapshot_every_slots")]
    pub snapshot_every_slots: u64,
    /// Snapshots kept, newest first (at least 1).
    #[serde(default = "default_snapshots_keep")]
    pub snapshots_keep: usize,
    /// Bytes of archived blocks kept on disk: past this, the oldest archives are deleted,
    /// but never one that the oldest kept snapshot doesn't cover yet. 0 keeps every block.
    #[serde(default)]
    pub archive_max_bytes: u64,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GenesisConfig {
    /// Unix seconds. Defaults to the time the data dir is first created.
    pub genesis_time: Option<i64>,
    #[serde(default)]
    pub accounts: Vec<GenesisAccount>,
    #[serde(default)]
    pub programs: Vec<GenesisProgram>,
    /// Signs `requestAirdrop` transfers. Must be one of the funded accounts.
    pub faucet_keypair: Option<PathBuf>,
    /// Language models in the genesis state, finalized: their accounts are part of slot 0, so
    /// nothing is uploaded and the genesis state root commits to every weight.
    #[serde(default)]
    pub models: Vec<GenesisModel>,
    /// The model lane's rules, on a chain with `[upgrades] model_lane` (defaults if absent).
    #[serde(default)]
    pub lane: Option<GenesisLane>,
}

/// The model lane's rules (`neuron_sequencer::lane::Rules`), part of the state from its start.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GenesisLane {
    /// A request still waiting after this many slots is expired and refunded in full.
    #[serde(default = "default_lane_expiry_slots")]
    pub expiry_slots: u64,
    /// The most positions (words read plus words written) one block's answers may hold. At
    /// least every lane model's context, so any request fits in a block.
    #[serde(default = "default_lane_max_positions")]
    pub max_positions: u64,
    /// The key that may add models to the running chain (`neuron_sequencer::added`), base58.
    /// Unset: none can ever be added.
    #[serde(default)]
    pub authority: Option<String>,
}

impl Default for GenesisLane {
    fn default() -> Self {
        GenesisLane {
            expiry_slots: default_lane_expiry_slots(),
            max_positions: default_lane_max_positions(),
            authority: None,
        }
    }
}

/// A model placed at genesis (see `neuron_sequencer::models`).
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GenesisModel {
    /// The model blob (`NLM1`, from `neuron-llm convert`).
    pub path: PathBuf,
    /// The model account's address (base58). Its parts' addresses follow from it.
    pub address: String,
    /// The Neuron LLM program (one of the genesis programs), which owns the accounts.
    pub program_id: String,
    /// Recorded as the model's authority (base58). A finalized model can't be changed by anyone.
    pub authority: String,
    /// On a chain with the model lane: lamports per word a request reads and per word its
    /// answer writes. Placeholders until fees are decided (docs/model-lane.md, decision 2).
    #[serde(default)]
    pub read_price: Option<u64>,
    #[serde(default)]
    pub write_price: Option<u64>,
}

/// A funded system account, given by pubkey or by a keypair file.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GenesisAccount {
    pub pubkey: Option<String>,
    pub keypair: Option<PathBuf>,
    pub lamports: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GenesisProgram {
    pub program_id: String,
    pub path: PathBuf,
    /// Recorded as the program's upgrade authority (base58 pubkey). The rollup
    /// refuses upgrades, so it only lets that key run the program's one-time setup
    /// (e.g. `neuron_bridge`'s `rollup_initialize`), as the upgrade authority can on Solana.
    #[serde(default)]
    pub upgrade_authority: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SettlementConfig {
    /// Usually a private provider URL with an API key: write it as
    /// `https://mainnet.helius-rpc.com/?api-key=${HELIUS_API_KEY}`. Never logged
    /// with its credentials.
    pub solana_rpc_url: String,
    pub chain_id: u64,
    /// Signs (and pays for) `post_checkpoint`. Must be the sequencer set at `initialize`.
    pub sequencer_keypair: PathBuf,
    #[serde(default = "default_every_blocks")]
    pub every_blocks: u64,
    /// Extra HTTP headers for every request to `solana_rpc_url` (header-auth
    /// providers), e.g. `{ "x-api-key" = "${PROVIDER_KEY}" }`. Values are never logged.
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    /// Keep the state root's leaves at this many recent checkpoint slots (multiples
    /// of `every_blocks`), so accounts can be proven against them (`getAccountProof`).
    /// Memory: 64 bytes per account per snapshot.
    #[serde(default = "default_proof_snapshots")]
    pub proof_snapshots: usize,
}

impl SettlementConfig {
    /// For a node that only reads the chain's checkpoints.
    pub fn reading(solana_rpc_url: &str, chain_id: u64) -> SettlementConfig {
        SettlementConfig {
            solana_rpc_url: solana_rpc_url.to_string(),
            chain_id,
            sequencer_keypair: PathBuf::new(),
            every_blocks: 0,
            headers: BTreeMap::new(),
            proof_snapshots: 0,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BridgeConfig {
    /// Signs `rollup_relay_deposit` on the rollup and pays for wrapped mints and
    /// recipients' token accounts there: fund it at genesis. Must be the relayer
    /// set by `rollup_initialize`. Its own key, not the sequencer's or the faucet's.
    pub relayer_keypair: PathBuf,
    /// How often to look for new deposits on Solana (read at finalized commitment).
    #[serde(default = "default_bridge_poll_ms")]
    pub poll_ms: u64,
}

fn default_rpc_addr() -> SocketAddr {
    DEFAULT_RPC_ADDR.parse().unwrap()
}
fn default_block_time_ms() -> u64 {
    DEFAULT_BLOCK_TIME_MS
}
fn default_empty_block_ms() -> u64 {
    DEFAULT_EMPTY_BLOCK_MS
}
fn default_airdrop_max_lamports() -> u64 {
    DEFAULT_AIRDROP_MAX_LAMPORTS
}
fn default_every_blocks() -> u64 {
    10
}
fn default_proof_snapshots() -> usize {
    32
}
fn default_bridge_poll_ms() -> u64 {
    2_000
}
fn default_snapshot_every_slots() -> u64 {
    1_000
}
fn default_snapshots_keep() -> usize {
    3
}
fn default_lane_max_rows() -> usize {
    256
}
fn default_lane_proof_slots() -> u64 {
    crate::chain::PROOF_SLOTS
}
fn default_lane_cache_mb() -> usize {
    2_048
}
fn default_outside_chances() -> u32 {
    3
}
fn default_outside_write_here() -> bool {
    true
}
/// Half a minute to get going, and half a second a word: a 200-word answer to a 50-word question
/// has about two and a half minutes. No card but one laptop's has been measured.
fn default_outside_job_ms() -> u64 {
    30_000
}
fn default_outside_word_ms() -> u64 {
    500
}
fn default_outside_follow_ms() -> u64 {
    2_000
}
fn default_outside_late_cut_pct() -> u64 {
    25
}
fn default_outside_late_floor_pct() -> u64 {
    10
}
fn default_outside_late_recover() -> u64 {
    2
}
/// 3,000 slots: 20 minutes at a block every 400 ms.
pub fn default_lane_expiry_slots() -> u64 {
    3_000
}
/// 4,096: two answers that fill a 2,048-word context. Measured with Qwen3-4B on a laptop's
/// processor (docs/model-lane.md, milestone 3), a block of 1,864 positions took 22.5 s to run
/// again, so a full block takes under a minute there, and much less on a graphics card.
pub fn default_lane_max_positions() -> u64 {
    4_096
}
/// What a lane model's words cost when its genesis entry doesn't say (lamports per word).
pub const DEFAULT_READ_PRICE: u64 = 100;
pub const DEFAULT_WRITE_PRICE: u64 = 1_000;

impl Config {
    pub fn load(path: &Path) -> Result<Config> {
        let text = std::fs::read_to_string(path)
            .with_context(|| format!("reading config {}", path.display()))?;
        let mut config: Config = if path.extension().is_some_and(|e| e == "toml") {
            toml::from_str(&text).with_context(|| format!("parsing {}", path.display()))?
        } else {
            serde_json::from_str(&text).with_context(|| format!("parsing {}", path.display()))?
        };
        config
            .expand_env()
            .with_context(|| format!("expanding environment variables in {}", path.display()))?;
        let base = path.parent().map(Path::to_path_buf).unwrap_or_default();
        config.resolve_paths(&base);
        config.validate()?;
        Ok(config)
    }

    fn expand_env(&mut self) -> Result<()> {
        if let Some(token) = &mut self.rpc_auth_token {
            *token = expand_env(token).context("rpc_auth_token")?;
        }
        if let Some(p) = &mut self.genesis.faucet_keypair {
            *p = expand_env_path(p).context("genesis.faucet_keypair")?;
        }
        for a in &mut self.genesis.accounts {
            if let Some(p) = &mut a.keypair {
                *p = expand_env_path(p).context("genesis.accounts keypair")?;
            }
        }
        if let Some(s) = &mut self.settlement {
            s.solana_rpc_url =
                expand_env(&s.solana_rpc_url).context("settlement.solana_rpc_url")?;
            s.sequencer_keypair =
                expand_env_path(&s.sequencer_keypair).context("settlement.sequencer_keypair")?;
            for (name, value) in &mut s.headers {
                *value = expand_env(value).with_context(|| format!("settlement.headers.{name}"))?;
            }
        }
        if let Some(b) = &mut self.bridge {
            b.relayer_keypair =
                expand_env_path(&b.relayer_keypair).context("bridge.relayer_keypair")?;
        }
        Ok(())
    }

    fn resolve_paths(&mut self, base: &Path) {
        self.data_dir = resolve_path(base, &self.data_dir);
        if let Some(p) = &mut self.genesis.faucet_keypair {
            *p = resolve_path(base, p);
        }
        for a in &mut self.genesis.accounts {
            if let Some(p) = &mut a.keypair {
                *p = resolve_path(base, p);
            }
        }
        for p in &mut self.genesis.programs {
            p.path = resolve_path(base, &p.path);
        }
        for m in &mut self.genesis.models {
            m.path = resolve_path(base, &m.path);
        }
        if let Some(s) = &mut self.settlement {
            s.sequencer_keypair = resolve_path(base, &s.sequencer_keypair);
        }
        if let Some(b) = &mut self.bridge {
            b.relayer_keypair = resolve_path(base, &b.relayer_keypair);
        }
    }

    pub fn validate(&self) -> Result<()> {
        if self.upgrades.wide_models && !self.upgrades.big_models {
            bail!("[upgrades] wide_models needs big_models = true as well");
        }
        if !self.upgrades.answer_levels {
            if self.upgrades.answer_levels_from.is_some() {
                bail!("[upgrades] answer_levels_from says when the levels start: add answer_levels = true as well");
            }
        } else if !self.upgrades.model_lane {
            bail!("[upgrades] answer_levels needs model_lane = true as well");
        }
        if !self.upgrades.bigger_models {
            if self.upgrades.bigger_models_from.is_some() {
                bail!("[upgrades] bigger_models_from says when bigger models start: add bigger_models = true as well");
            }
        } else if !self.upgrades.model_lane {
            bail!("[upgrades] bigger_models needs model_lane = true as well");
        }
        if !self.upgrades.model_lane {
            if self.upgrades.model_lane_from.is_some() {
                bail!("[upgrades] model_lane_from says when the model lane starts: add model_lane = true as well");
            }
            if self.genesis.lane.is_some() {
                bail!("[genesis.lane] is for a chain with the model lane: add model_lane = true to [upgrades]");
            }
            if self
                .genesis
                .models
                .iter()
                .any(|m| m.read_price.is_some() || m.write_price.is_some())
            {
                bail!("a model's read_price and write_price are for a chain with the model lane: add model_lane = true to [upgrades]");
            }
        }
        if let Some(lane) = &self.genesis.lane {
            if lane.expiry_slots == 0 || lane.max_positions == 0 {
                bail!("genesis.lane.expiry_slots and genesis.lane.max_positions must be > 0");
            }
            if let Some(a) = &lane.authority {
                a.parse::<solana_pubkey::Pubkey>().map_err(|_| {
                    anyhow::anyhow!("genesis.lane.authority isn't an address: {a:?}")
                })?;
            }
        }
        if self.lane.max_rows == 0 {
            bail!("lane.max_rows must be > 0");
        }
        for (name, share) in [
            ("second_look_idle", self.lane.second_look_idle),
            ("second_look_busy", self.lane.second_look_busy),
        ] {
            if share == Share::Auto {
                bail!("lane.{name} is all, none or a share such as 1/10, not auto");
            }
        }
        if let Some(outside) = &self.lane.outside {
            outside.keys()?;
            if let Some(invite_key) = outside.invite_key()? {
                if outside.keys()?.contains(&invite_key) {
                    bail!("lane.outside.invite_key can't also be one of the keys that take work");
                }
            }
            if let Some(gate_key) = outside.gate_key()? {
                if outside.keys()?.contains(&gate_key) || outside.invite_key()? == Some(gate_key) {
                    bail!("lane.outside.gate_key can't also be one of the keys that take work or the invite key");
                }
            }
            if outside.chances == 0 {
                bail!("lane.outside.chances must be > 0");
            }
            if outside.late_cut_pct > 100 {
                bail!("lane.outside.late_cut_pct must be at most 100");
            }
            if !(1..=100).contains(&outside.late_floor_pct) {
                bail!("lane.outside.late_floor_pct must be from 1 to 100");
            }
            if outside.late_recover == 0 {
                bail!("lane.outside.late_recover must be > 0");
            }
        }
        if self.block_time_ms == 0 {
            bail!("block_time_ms must be > 0");
        }
        if self.rpc_addr.port() == u16::MAX {
            bail!("rpc_addr port must leave room for the websocket port (port + 1)");
        }
        if let Some(token) = &self.rpc_auth_token {
            if token.len() < 16 {
                bail!("rpc_auth_token must be at least 16 characters");
            }
        }
        for origin in &self.rpc_cors_origins {
            if origin != "*" && axum::http::HeaderValue::from_str(origin).is_err() {
                bail!("rpc_cors_origins: invalid origin {origin:?}");
            }
        }
        for a in &self.genesis.accounts {
            if a.pubkey.is_some() == a.keypair.is_some() {
                bail!("each genesis account needs exactly one of `pubkey` or `keypair`");
            }
        }
        if let Some(s) = &self.storage {
            if s.snapshot_every_slots == 0 || s.snapshots_keep == 0 {
                bail!("storage.snapshot_every_slots and storage.snapshots_keep must be > 0");
            }
        }
        if let Some(b) = &self.bridge {
            if self.settlement.is_none() {
                bail!("[bridge] needs a [settlement] section (it uses its solana_rpc_url and chain_id)");
            }
            if b.poll_ms == 0 {
                bail!("bridge.poll_ms must be > 0");
            }
        }
        if let Some(s) = &self.settlement {
            if s.every_blocks == 0 {
                bail!("settlement.every_blocks must be > 0");
            }
            for (name, value) in &s.headers {
                if reqwest::header::HeaderName::from_bytes(name.as_bytes()).is_err() {
                    bail!("settlement.headers: invalid header name {name:?}");
                }
                // The value may be a secret: don't echo it.
                if reqwest::header::HeaderValue::from_str(value).is_err() {
                    bail!("settlement.headers.{name}: invalid header value");
                }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secrets_come_from_the_environment() {
        let dir = std::env::temp_dir().join(format!("neuron-config-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::env::set_var("NEURON_TEST_CFG_KEY", "abc-123");
        std::env::set_var("NEURON_TEST_CFG_TOKEN", "0123456789abcdef0123");
        std::env::set_var("NEURON_TEST_CFG_KEYDIR", "/keys");
        let path = dir.join("node.toml");
        std::fs::write(
            &path,
            r#"
data_dir = "data"
rpc_auth_token = "${NEURON_TEST_CFG_TOKEN}"
rpc_cors_origins = ["https://app.example.com"]
airdrop_max_lamports = 0

[settlement]
solana_rpc_url = "https://mainnet.helius-rpc.com/?api-key=${NEURON_TEST_CFG_KEY}"
chain_id = 1
sequencer_keypair = "${NEURON_TEST_CFG_KEYDIR}/sequencer.json"
headers = { "x-api-key" = "${NEURON_TEST_CFG_KEY}" }
"#,
        )
        .unwrap();
        let config = Config::load(&path).unwrap();
        let s = config.settlement.unwrap();
        assert_eq!(
            s.solana_rpc_url,
            "https://mainnet.helius-rpc.com/?api-key=abc-123"
        );
        // "/keys" is a full path on Unix, and on Windows one on the config's own drive.
        assert_eq!(s.sequencer_keypair, dir.join("/keys/sequencer.json"));
        assert_eq!(s.headers["x-api-key"], "abc-123");
        assert_eq!(
            config.rpc_auth_token.as_deref(),
            Some("0123456789abcdef0123")
        );
        assert_eq!(config.airdrop_max_lamports, 0);

        std::fs::write(
            &path,
            "data_dir = \"data\"\nrpc_auth_token = \"${NEURON_TEST_CFG_UNSET_XYZ}\"\n",
        )
        .unwrap();
        let err = format!("{:#}", Config::load(&path).unwrap_err());
        assert!(
            err.contains("NEURON_TEST_CFG_UNSET_XYZ is not set"),
            "{err}"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn upgrades_are_off_unless_asked_for() {
        let dir =
            std::env::temp_dir().join(format!("neuron-config-upgrades-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("node.toml");
        std::fs::write(&path, "data_dir = \"data\"\n").unwrap();
        assert_eq!(
            Config::load(&path).unwrap().upgrades,
            UpgradesConfig::default()
        );
        assert!(!UpgradesConfig::default().post_quantum_keys);
        std::fs::write(
            &path,
            "data_dir = \"data\"\n\n[upgrades]\npost_quantum_keys = true\n",
        )
        .unwrap();
        assert!(Config::load(&path).unwrap().upgrades.post_quantum_keys);
        // The same file as JSON, which is what the story's terminal writes.
        let json = dir.join("node.json");
        std::fs::write(
            &json,
            r#"{ "data_dir": "data", "upgrades": { "post_quantum_keys": true } }"#,
        )
        .unwrap();
        assert!(Config::load(&json).unwrap().upgrades.post_quantum_keys);
        // A misspelt upgrade is an error, not an upgrade quietly left off.
        std::fs::write(
            &path,
            "data_dir = \"data\"\n\n[upgrades]\npost_quantum = true\n",
        )
        .unwrap();
        assert!(format!("{:#}", Config::load(&path).unwrap_err()).contains("post_quantum"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_shares_of_answers_read_again_on_a_second_card_are_lane_settings() {
        let dir = std::env::temp_dir().join(format!("neuron-config-look-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("node.toml");
        let load = |lane: &str| {
            std::fs::write(&path, format!("data_dir = \"data\"\n\n[lane]\n{lane}\n")).unwrap();
            Config::load(&path).map_err(|e| format!("{e:#}"))
        };
        let lane = load("").unwrap().lane;
        assert_eq!(
            (lane.second_look_idle, lane.second_look_busy),
            (Share::All, Share::Of(1, 10))
        );
        let lane = load("second_look_idle = \"1/2\"\nsecond_look_busy = \"none\"")
            .unwrap()
            .lane;
        assert_eq!(
            (lane.second_look_idle, lane.second_look_busy),
            (Share::Of(1, 2), Share::None)
        );
        for setting in ["second_look_idle", "second_look_busy"] {
            let err = load(&format!("{setting} = \"auto\"")).unwrap_err();
            assert!(err.contains(setting) && err.contains("auto"), "{err}");
        }
        for share in ["1/0", "5/3", "0/5", "1/", "all/2"] {
            for setting in ["second_look_idle", "second_look_busy"] {
                let err = load(&format!("{setting} = \"{share}\"")).unwrap_err();
                assert!(err.contains(setting), "{setting} = {share}: {err}");
            }
        }
        let err = load("second_look_busy = \"some\"").unwrap_err();
        assert!(err.contains("second_look_busy"), "{err}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn operators_keys_are_listed_and_checked() {
        let dir =
            std::env::temp_dir().join(format!("neuron-config-outside-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("node.toml");
        let load = |outside: &str| {
            std::fs::write(
                &path,
                format!("data_dir = \"data\"\n\n[lane.outside]\n{outside}\n"),
            )
            .unwrap();
            Config::load(&path).map_err(|e| format!("{e:#}"))
        };
        assert_eq!(LaneConfig::default().outside, None);
        let key = solana_pubkey::Pubkey::new_unique();
        let outside = load(&format!("keys = [\"{key}\"]"))
            .unwrap()
            .lane
            .outside
            .unwrap();
        assert_eq!(outside.keys().unwrap(), [key]);
        assert_eq!(
            (
                outside.chances,
                outside.write_here,
                outside.job_ms,
                outside.word_ms,
                outside.follow_ms
            ),
            (3, true, 30_000, 500, 2_000)
        );
        assert_eq!(
            (
                outside.late_cut_pct,
                outside.late_floor_pct,
                outside.late_recover
            ),
            (25, 10, 2)
        );
        for (bad, said) in [
            ("late_cut_pct = 101", "late_cut_pct must be at most 100"),
            ("late_floor_pct = 0", "late_floor_pct must be from 1 to 100"),
            (
                "late_floor_pct = 101",
                "late_floor_pct must be from 1 to 100",
            ),
            ("late_recover = 0", "late_recover must be > 0"),
        ] {
            let err = load(&format!("keys = [\"{key}\"]\n{bad}")).unwrap_err();
            assert!(err.contains(said), "{err}");
        }
        let err = load("keys = [\"someone\"]").unwrap_err();
        assert!(err.contains("\"someone\" isn't a key"), "{err}");
        let err = load(&format!("keys = [\"{key}\"]\nchances = 0")).unwrap_err();
        assert!(err.contains("chances must be > 0"), "{err}");
        let err = load(&format!("keys = [\"{key}\"]\ninvite_key = \"{key}\"")).unwrap_err();
        assert!(
            err.contains("invite_key can't also be one of the keys"),
            "{err}"
        );
        // A setting this version doesn't have is an error, not one quietly left off.
        let err = load(&format!("keys = [\"{key}\"]\ngate_key = \"{key}\"")).unwrap_err();
        assert!(err.contains("gate_key can't also be"), "{err}");
        let err = load(&format!("invite_key = \"{key}\"\ngate_key = \"{key}\"")).unwrap_err();
        assert!(err.contains("gate_key can't also be"), "{err}");
        let err = load("gate_key = \"someone\"").unwrap_err();
        assert!(err.contains("\"someone\" isn't a key"), "{err}");
        let err = load(&format!("keys = [\"{key}\"]\ncheck = \"all\"")).unwrap_err();
        assert!(err.contains("check"), "{err}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
