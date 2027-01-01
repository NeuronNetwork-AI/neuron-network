//! Genesis: the resolved, self-contained starting state written to `data_dir`.
//!
//! Program ELFs are copied into `data_dir/programs/` and pinned by sha256, so the
//! data dir alone is enough to replay the chain. Everything is fsynced (files and
//! directories) before `genesis.json` appears.

use {
    crate::{
        config::{
            GenesisConfig, GenesisLane, UpgradesConfig, DEFAULT_READ_PRICE, DEFAULT_WRITE_PRICE,
        },
        util::{now_unix, read_keypair},
    },
    anyhow::{bail, Context, Result},
    neuron_sequencer::{lane, Rollup, RollupConfig},
    serde::{Deserialize, Serialize},
    sha2::{Digest, Sha256},
    solana_hash::Hash,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    std::{path::Path, str::FromStr},
};

pub const GENESIS_FILE: &str = "genesis.json";
pub const PROGRAMS_DIR: &str = "programs";
pub const MODELS_DIR: &str = "models";
/// Version 2: the genesis hash commits to the genesis state and blockhashes to each
/// block's transactions. Version 1 data dirs are a different chain.
pub const GENESIS_VERSION: u32 = 2;
/// Version 3 is version 2 with `upgrades`: the same chain rules, plus the rule changes listed
/// there. A chain is written as version 3 from the moment it has an upgrade, because a
/// neuron-node from before upgrades existed reads only version 2: it refuses the data dir,
/// where it would otherwise carry the chain on under the old rules.
pub const GENESIS_VERSION_UPGRADED: u32 = 3;

#[cfg(not(unix))]
pub fn sync_dir(_dir: &Path) -> Result<()> {
    Ok(())
}

/// fsync a directory, so entries created or renamed in it survive a crash.
#[cfg(unix)]
pub fn sync_dir(dir: &Path) -> Result<()> {
    std::fs::File::open(dir)
        .and_then(|d| d.sync_all())
        .with_context(|| format!("syncing directory {}", dir.display()))
}

/// Write `bytes` to `path` and fsync it.
fn write_synced(path: &Path, bytes: &[u8]) -> Result<()> {
    use std::io::Write;
    let mut f =
        std::fs::File::create(path).with_context(|| format!("creating {}", path.display()))?;
    f.write_all(bytes)?;
    f.sync_all()
        .with_context(|| format!("syncing {}", path.display()))
}

/// The first bytes of a model file: its header, which says its shape.
pub fn read_header(path: &Path) -> Result<Vec<u8>> {
    use std::io::Read;
    let file = std::fs::File::open(path).with_context(|| format!("reading {}", path.display()))?;
    let mut header = Vec::new();
    file.take(neuron_llm_core::layout::MODEL_HEADER as u64)
        .read_to_end(&mut header)
        .with_context(|| format!("reading {}", path.display()))?;
    Ok(header)
}

/// The context (in words) a model's header gives.
fn context_of(header: &[u8]) -> Result<u64> {
    Ok(neuron_llm_core::layout::Config::read(header)
        .map_err(|e| anyhow::anyhow!("not a model: {e:?}"))?
        .seq_len as u64)
}

/// A request as long as the model's context has to fit one block's answers.
fn fits_the_lane(path: &Path, context: u64, max_positions: u64) -> Result<()> {
    if context > max_positions {
        bail!(
            "model {}: its context of {context} words is more than one block's answers may hold (genesis.lane.max_positions = \
             {max_positions}), so a long request could never be answered",
            path.display()
        );
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Genesis {
    pub version: u32,
    pub genesis_time: i64,
    pub accounts: Vec<FundedAccount>,
    pub programs: Vec<ProgramRecord>,
    /// Pubkey of the faucet (a funded account) that signs `requestAirdrop` transfers.
    pub faucet: Option<String>,
    /// Blockhash at slot 0 (base58), what the settlement program starts from.
    pub genesis_blockhash: String,
    /// State root at slot 0 (hex).
    pub genesis_state_root: String,
    /// Models in the genesis state. Absent in older genesis files.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub models: Vec<ModelRecord>,
    /// Rule changes this chain has taken on, and from which slot. Absent: none.
    #[serde(default, skip_serializing_if = "Upgrades::is_empty")]
    pub upgrades: Upgrades,
    /// The model lane's rules, on a chain with the model lane, or with a slot it starts at (and
    /// only there).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lane: Option<LaneRecord>,
}

/// The model lane's rules as it starts with them (`neuron_sequencer::lane::Rules`). The authority
/// can change after that, in the chain's state.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct LaneRecord {
    pub expiry_slots: u64,
    pub max_positions: u64,
    /// The key that may add models (base58). Absent: none ever can.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub authority: Option<String>,
}

impl LaneRecord {
    fn new(config: &GenesisLane) -> Result<LaneRecord> {
        let record = LaneRecord {
            expiry_slots: config.expiry_slots,
            max_positions: config.max_positions,
            authority: config.authority.clone(),
        };
        record.rules()?;
        Ok(record)
    }

    pub fn rules(&self) -> Result<lane::Rules> {
        let authority = self
            .authority
            .as_deref()
            .map(Pubkey::from_str)
            .transpose()
            .context("the lane's authority")?;
        Ok(lane::Rules {
            expiry_slots: self.expiry_slots,
            max_positions: self.max_positions,
            authority,
        })
    }
}

/// The rule changes a chain has taken on, each with the slot whose block is the first under
/// it. Like the genesis state they are part of what the chain is: re-executing its blocks
/// needs the same slots, and with another slot the block there no longer hashes to its
/// record. An upgrade this neuron-node doesn't know is an error, not something to skip.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Upgrades {
    /// Post-quantum keys (`neuron_sequencer::pq`). 0: from genesis, where the program's
    /// account is part of the genesis state. Later: the genesis state, blockhash and state
    /// root are what they were, and the program's account appears in that slot's block.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub post_quantum_keys: Option<u64>,
    /// Room for big models (`neuron_sequencer::RollupConfig::big_models`). Always 0: it says
    /// what the genesis state may hold, so a chain has it from genesis or not at all.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub big_models: Option<u64>,
    /// Room for wide models (`neuron_sequencer::RollupConfig::wide_models`), with big models
    /// only. Always 0, like big models.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wide_models: Option<u64>,
    /// The model lane (`neuron_sequencer::lane`). 0: from genesis, where its rules and the
    /// models' prices are genesis accounts. Later: the genesis state, blockhash and state root
    /// are what they were, and those accounts appear in that slot's block.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_lane: Option<u64>,
    /// Levels for the lane's conversations (`neuron_sequencer::lane`), with the model lane only.
    /// 0: from genesis, where the levels account is a genesis account. Later: the genesis state
    /// is what it was, and that account appears in that slot's block.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answer_levels: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bigger_models: Option<u64>,
}

impl Upgrades {
    pub fn is_empty(&self) -> bool {
        *self == Upgrades::default()
    }

    /// What a new chain starts with: everything asked for, from genesis.
    fn from_genesis(config: UpgradesConfig) -> Upgrades {
        Upgrades {
            post_quantum_keys: config.post_quantum_keys.then_some(0),
            big_models: config.big_models.then_some(0),
            wide_models: config.wide_models.then_some(0),
            model_lane: config.model_lane.then_some(0),
            answer_levels: config.answer_levels.then_some(0),
            bigger_models: config.bigger_models.then_some(0),
        }
    }

    fn rollup_config(&self) -> RollupConfig {
        RollupConfig {
            post_quantum_activation_slot: self.post_quantum_keys,
            big_models: self.big_models.is_some(),
            wide_models: self.wide_models.is_some(),
            // A later start comes with accounts, so it is scheduled (`Genesis::rollup`).
            model_lane_activation_slot: self.model_lane.filter(|&slot| slot == 0),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ModelRecord {
    pub address: String,
    pub program_id: String,
    pub authority: String,
    /// Where the blob came from (informational).
    pub source: String,
    /// The copy inside the data dir, relative to it.
    pub file: String,
    pub sha256: String,
    /// Each part's length (the first is in the model account itself).
    pub parts: Vec<usize>,
    /// On a chain with the model lane: lamports per word read and per word written, from the
    /// lane's start.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub read_price: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub write_price: Option<u64>,
}

impl ModelRecord {
    /// The model's terms on the lane: its prices, and what the lane program checks words
    /// against, from the blob (or its header, `read_header`).
    pub fn terms(&self, blob: &[u8]) -> Result<lane::ModelTerms> {
        let cfg = neuron_llm_core::layout::Config::read(blob)
            .map_err(|e| anyhow::anyhow!("model {}: {e:?}", self.address))?;
        let (Some(read_price), Some(write_price)) = (self.read_price, self.write_price) else {
            bail!("model {} has no prices for the model lane", self.address);
        };
        Ok(lane::ModelTerms {
            model: Pubkey::from_str(&self.address)?,
            read_price,
            write_price,
            vocab: cfg.vocab as u32,
            bos: cfg.bos,
            context: cfg.seq_len as u32,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FundedAccount {
    pub pubkey: String,
    pub lamports: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProgramRecord {
    pub program_id: String,
    /// Where the ELF came from (informational).
    pub source: String,
    /// The copy inside the data dir, relative to it.
    pub file: String,
    pub sha256: String,
    /// Upgrade authority recorded in its programdata (base58). Absent in older
    /// genesis files, which means none: their state root is unchanged.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub upgrade_authority: Option<String>,
}

impl Genesis {
    pub fn path(data_dir: &Path) -> std::path::PathBuf {
        data_dir.join(GENESIS_FILE)
    }

    pub fn load(data_dir: &Path) -> Result<Option<Genesis>> {
        let path = Self::path(data_dir);
        if !path.exists() {
            return Ok(None);
        }
        let text = std::fs::read_to_string(&path)
            .with_context(|| format!("reading {}", path.display()))?;
        // The version is read first: a file from a neuron-node with other rules may not
        // even have this one's fields.
        let version = serde_json::from_str::<serde_json::Value>(&text)
            .with_context(|| format!("parsing {}", path.display()))?
            .get("version")
            .and_then(serde_json::Value::as_u64);
        if version != Some(GENESIS_VERSION as u64)
            && version != Some(GENESIS_VERSION_UPGRADED as u64)
        {
            bail!(
                "{} is genesis version {}, this neuron-node uses versions {GENESIS_VERSION} and \
                 {GENESIS_VERSION_UPGRADED} (blockhashes commit to transactions and the genesis state, so it is a \
                 different chain, or one with rules this neuron-node doesn't have): replay it with the \
                 neuron-node that wrote it, or start a new data dir",
                path.display(),
                version.map_or("unknown".into(), |v| v.to_string())
            );
        }
        let genesis: Genesis =
            serde_json::from_str(&text).with_context(|| format!("parsing {}", path.display()))?;
        genesis.check(&path.display().to_string())?;
        Ok(Some(genesis))
    }

    /// Whether the parts of this genesis file (`what`, for the error) hold together.
    pub fn check(&self, what: &str) -> Result<()> {
        if let Some(slot) = self.upgrades.big_models.filter(|&slot| slot != 0) {
            bail!("{} says big models start at slot {slot}: a chain has them from genesis (slot 0) or not at all", what);
        }
        if let Some(slot) = self.upgrades.wide_models.filter(|&slot| slot != 0) {
            bail!("{} says wide models start at slot {slot}: a chain has them from genesis (slot 0) or not at all", what);
        }
        if self.upgrades.wide_models.is_some() && self.upgrades.big_models.is_none() {
            bail!(
                "{} has wide models without big models: wide models need both",
                what
            );
        }
        let priced = self
            .models
            .iter()
            .all(|m| m.read_price.is_some() && m.write_price.is_some());
        let unpriced = self
            .models
            .iter()
            .all(|m| m.read_price.is_none() && m.write_price.is_none());
        match self.upgrades.model_lane {
            Some(_) if self.lane.is_none() || !priced => {
                bail!(
                    "{} has the model lane without its rules or every model's prices",
                    what
                )
            }
            None if self.lane.is_some() || !unpriced => {
                bail!(
                    "{} has the model lane's rules or prices without the model lane",
                    what
                )
            }
            _ => {}
        }
        if self.version != self.version_for_upgrades() {
            bail!(
                "{} says version {} but {}: the file was edited, or written by something else",
                what,
                self.version,
                if self.upgrades.is_empty() {
                    "lists no upgrades (that is version 2)"
                } else {
                    "lists upgrades (that is version 3)"
                }
            );
        }
        if let Some(lane) = &self.lane {
            lane.rules().with_context(|| what.to_string())?;
        }
        if let Some(slot) = self.upgrades.answer_levels {
            match self.upgrades.model_lane {
                Some(lane) if lane <= slot => {}
                _ => bail!(
                    "{} has answer levels from slot {slot} without the model lane by then",
                    what
                ),
            }
        }
        Ok(())
    }

    /// The version a genesis with these upgrades is written as.
    fn version_for_upgrades(&self) -> u32 {
        if self.upgrades.is_empty() {
            GENESIS_VERSION
        } else {
            GENESIS_VERSION_UPGRADED
        }
    }

    /// The data dir's genesis, created from `config` (with `upgrades` from genesis) if the
    /// data dir is new. An existing chain's upgrades are whatever its genesis says: the node
    /// adds one after replaying (`Chain::start_post_quantum_keys`).
    pub fn load_or_create(
        data_dir: &Path,
        config: Option<&GenesisConfig>,
        upgrades: UpgradesConfig,
    ) -> Result<(Genesis, bool)> {
        if let Some(genesis) = Self::load(data_dir)? {
            return Ok((genesis, false));
        }
        let Some(config) = config else {
            bail!(
                "{} has no {GENESIS_FILE}; pass --config to create a chain",
                data_dir.display()
            );
        };
        Ok((Self::create(data_dir, config, upgrades)?, true))
    }

    /// Resolve `config`, copy program ELFs into the data dir and write `genesis.json`.
    pub fn create(
        data_dir: &Path,
        config: &GenesisConfig,
        upgrades: UpgradesConfig,
    ) -> Result<Genesis> {
        if upgrades.wide_models && !upgrades.big_models {
            bail!("[upgrades] wide_models needs big_models = true as well");
        }
        if !upgrades.model_lane
            && (config.lane.is_some()
                || config
                    .models
                    .iter()
                    .any(|m| m.read_price.is_some() || m.write_price.is_some()))
        {
            bail!("[genesis.lane] and models' prices are for a chain with the model lane: add model_lane = true to [upgrades]");
        }
        if let Some(slot) = upgrades.model_lane_from {
            bail!("[upgrades] model_lane_from = {slot} is for a chain that exists already: a new one has the model lane from genesis");
        }
        if let Some(slot) = upgrades.answer_levels_from {
            bail!("[upgrades] answer_levels_from = {slot} is for a chain that exists already: a new one has the levels from genesis");
        }
        if let Some(slot) = upgrades.bigger_models_from {
            bail!("[upgrades] bigger_models_from = {slot} is for a chain that exists already: a new one has bigger models from genesis");
        }
        let lane = match upgrades.model_lane {
            true => Some(LaneRecord::new(&config.lane.clone().unwrap_or_default())?),
            false => None,
        };
        let blocks = crate::store::blocks_path(data_dir);
        if blocks.exists() {
            bail!(
                "{} has a block log but no {GENESIS_FILE}; refusing to create a new genesis under existing blocks",
                data_dir.display()
            );
        }
        std::fs::create_dir_all(data_dir.join(PROGRAMS_DIR))
            .with_context(|| format!("creating {}", data_dir.display()))?;

        let mut accounts = Vec::new();
        for a in &config.accounts {
            let pubkey = match (&a.pubkey, &a.keypair) {
                (Some(p), _) => {
                    Pubkey::from_str(p).with_context(|| format!("genesis account pubkey {p}"))?
                }
                (None, Some(path)) => read_keypair(path)?.pubkey(),
                (None, None) => bail!("genesis account needs `pubkey` or `keypair`"),
            };
            accounts.push(FundedAccount {
                pubkey: pubkey.to_string(),
                lamports: a.lamports,
            });
        }

        let faucet = match &config.faucet_keypair {
            Some(path) => {
                let pubkey = read_keypair(path)?.pubkey().to_string();
                if !accounts
                    .iter()
                    .any(|a| a.pubkey == pubkey && a.lamports > 0)
                {
                    bail!(
                        "faucet {pubkey} ({}) must be funded at genesis: add it to genesis.accounts",
                        path.display()
                    );
                }
                Some(pubkey)
            }
            None => None,
        };

        let mut programs = Vec::new();
        for p in &config.programs {
            let program_id = Pubkey::from_str(&p.program_id)
                .with_context(|| format!("program_id {}", p.program_id))?;
            let upgrade_authority = match &p.upgrade_authority {
                Some(a) => Some(
                    Pubkey::from_str(a)
                        .with_context(|| format!("upgrade_authority {a}"))?
                        .to_string(),
                ),
                None => None,
            };
            let elf = std::fs::read(&p.path)
                .with_context(|| format!("reading program {}", p.path.display()))?;
            let file = format!("{PROGRAMS_DIR}/{program_id}.so");
            write_synced(&data_dir.join(&file), &elf)?;
            programs.push(ProgramRecord {
                program_id: program_id.to_string(),
                source: p.path.display().to_string(),
                file,
                sha256: hex::encode(Sha256::digest(&elf)),
                upgrade_authority,
            });
        }

        sync_dir(&data_dir.join(PROGRAMS_DIR))?;

        let mut models = Vec::new();
        for m in &config.models {
            let address = Pubkey::from_str(&m.address)
                .with_context(|| format!("model address {}", m.address))?;
            Pubkey::from_str(&m.authority)
                .with_context(|| format!("model authority {}", m.authority))?;
            if !programs.iter().any(|p| p.program_id == m.program_id) {
                bail!(
                    "model {address}: its program {} isn't a genesis program",
                    m.program_id
                );
            }
            let blob = std::fs::read(&m.path)
                .with_context(|| format!("reading model {}", m.path.display()))?;
            let parts = neuron_sequencer::models::part_lens(&blob, upgrades.big_models)
                .map_err(|e| anyhow::anyhow!("model {}: {e}", m.path.display()))?;
            if neuron_sequencer::models::needs_wide_models(&blob) && !upgrades.wide_models {
                bail!("model {}: a model of Qwen3's shape needs a chain with wide models: [upgrades] big_models = true and wide_models = true", m.path.display());
            }
            if let Some(lane) = &lane {
                fits_the_lane(
                    &m.path,
                    context_of(&blob).with_context(|| format!("model {}", m.path.display()))?,
                    lane.max_positions,
                )?;
            }
            std::fs::create_dir_all(data_dir.join(MODELS_DIR))?;
            let file = format!("{MODELS_DIR}/{address}.nllm");
            write_synced(&data_dir.join(&file), &blob)?;
            models.push(ModelRecord {
                address: address.to_string(),
                program_id: m.program_id.clone(),
                authority: m.authority.clone(),
                source: m.path.display().to_string(),
                file,
                sha256: hex::encode(Sha256::digest(&blob)),
                parts,
                read_price: lane
                    .as_ref()
                    .map(|_| m.read_price.unwrap_or(DEFAULT_READ_PRICE)),
                write_price: lane
                    .as_ref()
                    .map(|_| m.write_price.unwrap_or(DEFAULT_WRITE_PRICE)),
            });
        }
        if !models.is_empty() {
            sync_dir(&data_dir.join(MODELS_DIR))?;
        }

        let mut genesis = Genesis {
            version: GENESIS_VERSION,
            genesis_time: config.genesis_time.unwrap_or_else(now_unix),
            accounts,
            programs,
            faucet,
            genesis_blockhash: String::new(),
            genesis_state_root: String::new(),
            models,
            upgrades: Upgrades::from_genesis(upgrades),
            lane,
        };
        genesis.version = genesis.version_for_upgrades();
        let rollup = genesis.build(data_dir)?;
        genesis.genesis_blockhash = rollup.latest_blockhash().to_string();
        genesis.genesis_state_root = hex::encode(rollup.state_root());

        genesis.write(data_dir)?;
        if let Some(parent) = data_dir.parent().filter(|p| !p.as_os_str().is_empty()) {
            // The data dir itself may be new.
            let _ = sync_dir(parent);
        }
        Ok(genesis)
    }

    /// Write `genesis.json`, replacing the one there in a single step: after a crash the
    /// file is the old one or the new one, whole.
    fn write(&self, data_dir: &Path) -> Result<()> {
        let path = Self::path(data_dir);
        let tmp = path.with_extension("json.tmp");
        write_synced(
            &tmp,
            (serde_json::to_string_pretty(self)? + "\n").as_bytes(),
        )?;
        std::fs::rename(&tmp, &path).with_context(|| format!("replacing {}", path.display()))?;
        sync_dir(data_dir)
    }

    /// This genesis with post-quantum keys from the block at `slot` (after genesis: the
    /// genesis state stays what it is), written to the data dir. For a chain that has been
    /// running without them; see `Chain::start_post_quantum_keys`, which is what calls this.
    pub fn with_post_quantum_keys_from(&self, data_dir: &Path, slot: u64) -> Result<Genesis> {
        if let Some(at) = self.upgrades.post_quantum_keys {
            bail!("this chain already has post-quantum keys from slot {at}");
        }
        if slot == 0 {
            bail!("only a new chain can have post-quantum keys from genesis");
        }
        let mut genesis = self.clone();
        genesis.upgrades.post_quantum_keys = Some(slot);
        genesis.version = genesis.version_for_upgrades();
        genesis.write(data_dir)?;
        Ok(genesis)
    }

    /// This genesis with the model lane from the block at `slot` (after genesis: the genesis
    /// state stays what it is), written to the data dir. The lane's rules are `config.lane`, and
    /// each genesis model costs what its entry in `config.models` says, or the default. For a
    /// chain that has been running without the lane; see `Chain::start_model_lane`, which is what
    /// calls this.
    pub fn with_model_lane_from(
        &self,
        data_dir: &Path,
        slot: u64,
        config: &GenesisConfig,
    ) -> Result<Genesis> {
        if let Some(at) = self.upgrades.model_lane {
            bail!("this chain already has the model lane from slot {at}");
        }
        if slot == 0 {
            bail!("only a new chain can have the model lane from genesis");
        }
        let lane = LaneRecord::new(&config.lane.clone().unwrap_or_default())?;
        let mut genesis = self.clone();
        for m in &mut genesis.models {
            let path = data_dir.join(&m.file);
            fits_the_lane(
                &path,
                context_of(&read_header(&path)?).with_context(|| format!("model {}", m.address))?,
                lane.max_positions,
            )?;
            let asked = config.models.iter().find(|c| c.address == m.address);
            m.read_price = Some(
                asked
                    .and_then(|c| c.read_price)
                    .unwrap_or(DEFAULT_READ_PRICE),
            );
            m.write_price = Some(
                asked
                    .and_then(|c| c.write_price)
                    .unwrap_or(DEFAULT_WRITE_PRICE),
            );
        }
        genesis.upgrades.model_lane = Some(slot);
        genesis.lane = Some(lane);
        genesis.version = genesis.version_for_upgrades();
        genesis.write(data_dir)?;
        Ok(genesis)
    }

    /// This genesis with answer levels from the block at `slot`, after genesis, written to the
    /// data dir. The chain has to have the model lane by then. For a chain that has been running
    /// without them; see `Chain::start_answer_levels`.
    pub fn with_answer_levels_from(&self, data_dir: &Path, slot: u64) -> Result<Genesis> {
        if let Some(at) = self.upgrades.answer_levels {
            bail!("this chain already has answer levels from slot {at}");
        }
        if slot == 0 {
            bail!("only a new chain can have answer levels from genesis");
        }
        match self.upgrades.model_lane {
            Some(lane) if lane <= slot => {}
            _ => bail!(
                "answer levels need the model lane, which this chain doesn't have at slot {slot}"
            ),
        }
        let mut genesis = self.clone();
        genesis.upgrades.answer_levels = Some(slot);
        genesis.version = genesis.version_for_upgrades();
        genesis.write(data_dir)?;
        Ok(genesis)
    }

    pub fn with_bigger_models_from(&self, data_dir: &Path, slot: u64) -> Result<Genesis> {
        if let Some(at) = self.upgrades.bigger_models {
            bail!("this chain already has bigger models from slot {at}");
        }
        if slot == 0 {
            bail!("only a new chain can have bigger models from genesis");
        }
        let mut genesis = self.clone();
        genesis.upgrades.bigger_models = Some(slot);
        genesis.version = genesis.version_for_upgrades();
        genesis.write(data_dir)?;
        Ok(genesis)
    }

    /// What the lane starts with: its rules, and the terms of each genesis model. `None`
    /// without the lane.
    pub fn lane_start(
        &self,
        data_dir: &Path,
    ) -> Result<Option<(lane::Rules, Vec<lane::ModelTerms>)>> {
        let Some(record) = &self.lane else {
            return Ok(None);
        };
        let terms = self
            .models
            .iter()
            .map(|m| m.terms(&read_header(&data_dir.join(&m.file))?))
            .collect::<Result<_>>()?;
        Ok(Some((record.rules()?, terms)))
    }

    /// `theirs`, the genesis of the same chain as another node now has it, if all it adds to this
    /// one is rule changes that start after `tip`: what a copy of the chain can take on and carry
    /// on from where it is. `None` when the two are the same.
    pub fn taking_on(&self, theirs: &Genesis, tip: u64) -> Result<Option<Genesis>> {
        if self == theirs {
            return Ok(None);
        }
        // Everything that says what the chain was before the changes has to be the same.
        let before = |g: &Genesis| {
            let mut g = g.clone();
            g.version = 0;
            g.upgrades = Upgrades::default();
            g.lane = None;
            for m in &mut g.models {
                (m.read_price, m.write_price) = (None, None);
                m.source = String::new();
            }
            for p in &mut g.programs {
                p.source = String::new();
            }
            g
        };
        if before(self) != before(theirs) {
            bail!("the two genesis files say different things about how the chain started");
        }
        let (mine, new) = (&self.upgrades, &theirs.upgrades);
        for (what, mine, new) in [
            (
                "post-quantum keys",
                mine.post_quantum_keys,
                new.post_quantum_keys,
            ),
            ("big models", mine.big_models, new.big_models),
            ("wide models", mine.wide_models, new.wide_models),
            ("the model lane", mine.model_lane, new.model_lane),
            ("answer levels", mine.answer_levels, new.answer_levels),
            ("bigger models", mine.bigger_models, new.bigger_models),
        ] {
            match (mine, new) {
                (a, b) if a == b => {}
                (None, Some(slot)) if slot > tip => {}
                (None, Some(slot)) => bail!("{what} started at slot {slot}, and this copy is at slot {tip} without it: it can't be taken on any more"),
                (Some(a), b) => bail!("{what} starts at slot {a} here and {} there", b.map_or("never".into(), |b| format!("at slot {b}"))),
                (None, None) => {}
            }
        }
        let priced = |g: &Genesis| {
            g.models
                .iter()
                .map(|m| (m.read_price, m.write_price))
                .collect::<Vec<_>>()
        };
        if mine.model_lane.is_some() && (self.lane != theirs.lane || priced(self) != priced(theirs))
        {
            bail!("the model lane starts with other rules or prices there than here");
        }
        Ok(Some(theirs.clone()))
    }

    /// Write this genesis over the data dir's: a follower takes on the rule changes of the chain
    /// it follows (`taking_on`). It is one the data dir opens with, or the old one stays.
    pub fn replace(&self, data_dir: &Path) -> Result<()> {
        self.check("the new genesis file")?;
        self.lane_start(data_dir)?;
        self.write(data_dir)
    }

    fn build(&self, data_dir: &Path) -> Result<Rollup> {
        let mut rollup = Rollup::with_config(self.genesis_time, self.upgrades.rollup_config());
        let mut programs = Vec::new();
        for p in &self.programs {
            let program_id = Pubkey::from_str(&p.program_id)?;
            let path = data_dir.join(&p.file);
            let elf =
                std::fs::read(&path).with_context(|| format!("reading {}", path.display()))?;
            let sha = hex::encode(Sha256::digest(&elf));
            if sha != p.sha256 {
                bail!(
                    "{} has sha256 {sha}, genesis says {}",
                    path.display(),
                    p.sha256
                );
            }
            let authority = p
                .upgrade_authority
                .as_deref()
                .map(Pubkey::from_str)
                .transpose()?;
            programs.push((program_id, elf, authority));
        }
        rollup.deploy_programs_with_authority(
            programs
                .iter()
                .map(|(id, elf, authority)| (*id, elf.as_slice(), *authority)),
        );
        for a in &self.accounts {
            rollup.airdrop(&Pubkey::from_str(&a.pubkey)?, a.lamports);
        }
        for m in &self.models {
            let path = data_dir.join(&m.file);
            let blob =
                std::fs::read(&path).with_context(|| format!("reading {}", path.display()))?;
            let sha = hex::encode(Sha256::digest(&blob));
            if sha != m.sha256 {
                bail!(
                    "{} has sha256 {sha}, genesis says {}",
                    path.display(),
                    m.sha256
                );
            }
            let (program, address, authority) = (
                Pubkey::from_str(&m.program_id)?,
                Pubkey::from_str(&m.address)?,
                Pubkey::from_str(&m.authority)?,
            );
            let accounts = neuron_sequencer::models::model_accounts(
                &program,
                &address,
                &authority,
                &blob,
                &m.parts,
                self.upgrades.big_models.is_some(),
            )
            .map_err(|e| anyhow::anyhow!("model {address}: {e}"))?;
            drop(blob);
            for (key, account) in accounts {
                rollup.set_account(key, account);
            }
        }
        if self.upgrades.model_lane == Some(0) {
            let (rules, terms) = self
                .lane_start(data_dir)?
                .context("the model lane without its rules")?;
            for (key, account) in lane::accounts(&rules, &terms) {
                rollup.set_account(key, account);
            }
        }
        if self.upgrades.answer_levels == Some(0) {
            let (key, account) = lane::levels_account(0);
            rollup.set_account(key, account);
        }
        Ok(rollup)
    }

    pub fn rollup(&self, data_dir: &Path) -> Result<Rollup> {
        let mut rollup = self.build(data_dir)?;
        let (hash, root) = (
            rollup.latest_blockhash().to_string(),
            hex::encode(rollup.state_root()),
        );
        if hash != self.genesis_blockhash || root != self.genesis_state_root {
            bail!(
                "genesis mismatch: rebuilt blockhash {hash} / state root {root}, recorded {} / {}",
                self.genesis_blockhash,
                self.genesis_state_root
            );
        }
        if let Some(slot) = self.upgrades.model_lane.filter(|&slot| slot > 0) {
            let (rules, terms) = self
                .lane_start(data_dir)?
                .context("the model lane without its rules")?;
            rollup
                .schedule_model_lane(slot, &rules, &terms)
                .map_err(|e| anyhow::anyhow!(e))?;
        }
        if let Some(slot) = self.upgrades.answer_levels.filter(|&slot| slot > 0) {
            rollup
                .schedule_answer_levels(slot)
                .map_err(|e| anyhow::anyhow!(e))?;
        }
        if let Some(slot) = self.upgrades.bigger_models {
            rollup
                .schedule_bigger_models(slot)
                .map_err(|e| anyhow::anyhow!(e))?;
        }
        Ok(rollup)
    }

    pub fn blockhash(&self) -> Result<Hash> {
        Ok(Hash::from_str(&self.genesis_blockhash)?)
    }

    pub fn state_root(&self) -> Result<[u8; 32]> {
        crate::util::parse_hex32(&self.genesis_state_root)
    }

    pub fn faucet_pubkey(&self) -> Result<Option<Pubkey>> {
        self.faucet
            .as_deref()
            .map(Pubkey::from_str)
            .transpose()
            .context("genesis faucet pubkey")
    }
}
