//! A node that follows another: it makes no blocks of its own. It takes the other node's
//! blocks (`crate::sync`), re-executes every one, and stops at the first whose result differs
//! from what the other node recorded.
//!
//! - **Starting.** A new data dir gets the chain's genesis files (each checked against the
//!   sha256 the genesis file gives, and the genesis rebuilt from them must hash to the genesis
//!   blockhash) and the newest snapshot the other node has. The snapshot's accounts must hash
//!   to its own state root, which says the file is whole, not that it is the chain's state:
//!   that is settled by the first checkpoint on Solana that matches after it, because a block
//!   re-executed from a wrong state has another state root and so another blockhash.
//! - **Following.** Blocks are re-executed in order with `Node::apply`. What goes into this
//!   node's block log is its own record of each block, so its data dir is a chain's data dir
//!   like any other: `neuron-node replay` checks it, and a restart carries on from it.
//! - **Solana.** Where the chain posts checkpoints, the newest one is read from Solana itself
//!   and compared with this node's block at that slot.
//! - **Reports.** Every so often the node signs what it has reached with its own key and
//!   sends it to whoever collects reports. A report is this node's word: it says what the
//!   node computed, and nothing in it proves the work was done.
//! - **Answers.** On a chain with the model lane, re-executing a block runs its answers again
//!   with the engine, unless the node takes them as recorded (`--trust-answers`, for a node
//!   without the hardware). Its reports say which: from what block it has run every answer
//!   again, or that it hasn't.

use {
    crate::{
        chain::Chain,
        config::{SettlementConfig, StorageConfig},
        genesis::{sync_dir, Genesis, GENESIS_FILE},
        node::{Node, NodeOptions, RpcOptions},
        settlement::{RollupState, Settlement},
        snapshot::{self, Snapshot},
        store::{blocks_path, list_archives, BlockRecord},
        sync::{self, genesis_files, Info},
        util::{b64, now_unix, read_keypair, unb64},
    },
    anyhow::{anyhow, bail, Context, Result},
    log::{info, warn},
    serde::{Deserialize, Serialize},
    sha2::{Digest, Sha256},
    solana_clock::Slot,
    solana_hash::Hash,
    solana_keypair::Keypair,
    solana_signer::Signer,
    std::{
        collections::BTreeMap,
        future::Future,
        path::{Path, PathBuf},
        sync::{
            atomic::{AtomicBool, Ordering},
            Arc,
        },
        time::{Duration, Instant},
    },
    tokio::io::AsyncWriteExt,
};

pub const KEY_FILE: &str = "operator-key.json";
pub const STATE_FILE: &str = "operator.json";
/// The first line of every report, so that what the key signs can't be taken for anything else.
pub const REPORT_HEADING: &str = "Neuron Network: an operator's report";
/// How long a request for blocks is held open at the tip.
const TIP_WAIT: Duration = Duration::from_secs(5);
const SOLANA_EVERY: Duration = Duration::from_secs(60);
const SAY_EVERY: Duration = Duration::from_secs(30);
/// The most of an answer this node holds in memory, counted after any gzip is undone: past it the
/// answer is refused, so the node it follows (or anything on the way) can't make it run out of
/// memory. `/sync` is a few hundred bytes and the genesis file a few KB; a batch of blocks is
/// about 8 MiB and always holds one whole block (`sync::MAX_BATCH_BYTES`). Downloads to disk
/// have their own limit (`--max-download-mb`).
const MAX_INFO_BYTES: usize = 1 << 20;
const MAX_GENESIS_BYTES: usize = 16 << 20;
const MAX_BLOCKS_BYTES: usize = 64 << 20;
/// Of an error's text, or a collector's answer, this much is read; the rest is dropped.
const MAX_NOTE_BYTES: usize = 64 << 10;

#[derive(Debug, Clone)]
pub struct FollowOptions {
    /// The node to follow: the address of its RPC, or of a proxy that passes `/sync` on.
    pub from: String,
    /// That node's `rpc_auth_token`, if it has one.
    pub token: Option<String>,
    pub data_dir: PathBuf,
    /// The key that signs reports (`KEY_FILE` in the data dir when unset, made on first start).
    pub key: Option<PathBuf>,
    /// Compare with the chain's checkpoints on Solana (`None`: don't).
    pub solana: Option<SolanaOptions>,
    /// Send signed reports (`None`: don't).
    pub report: Option<ReportOptions>,
    /// The most a new data dir may download: genesis files and the first snapshot.
    pub max_download_bytes: u64,
    pub storage: StorageConfig,
    pub tx_history_slots: Option<u64>,
    /// How the model lane's answers are checked, on a chain that has it: run again with the
    /// engine (the default), or trusted (`trust_answers`).
    pub lane: crate::config::LaneConfig,
    pub rpc: RpcOptions,
}

#[derive(Debug, Clone)]
pub struct SolanaOptions {
    pub rpc_url: String,
    /// The chain id the chain is registered under (`None`: what the followed node says).
    pub chain_id: Option<u64>,
}

#[derive(Debug, Clone)]
pub struct ReportOptions {
    /// Where reports are posted.
    pub to: String,
    pub every: Duration,
}

/// What this data dir is, kept in `STATE_FILE`.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub struct FollowerState {
    /// When it first started (unix seconds).
    pub since: i64,
    /// The slot it started from: the snapshot it was given, or 0 for genesis. It has
    /// re-executed every block after that, up to its tip.
    pub from: Slot,
    /// On a chain with the model lane: it has run again every answer in the blocks after this
    /// slot. `None` while it takes them as recorded (`--trust-answers`); a start that runs them
    /// again after that counts from its tip then.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answers_from: Option<Slot>,
}

/// The other node recorded one thing for a block and this one computed another.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, thiserror::Error)]
#[error("block {slot} doesn't re-execute to what the followed node recorded: {}", details.join("; "))]
pub struct Disagreement {
    pub slot: Slot,
    pub details: Vec<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum FollowError {
    #[error("{0}")]
    Disagrees(Disagreement),
    #[error(
        "the followed node no longer has the block after slot {tip} (its blocks start at slot {from}): this copy was \
         away too long to catch up block by block. Start again in a new data dir"
    )]
    TooFarBehind { tip: Slot, from: Slot },
    /// Something that may pass: the network, a busy node.
    #[error("{0:#}")]
    Source(anyhow::Error),
    #[error("{0:#}")]
    Fatal(anyhow::Error),
}

/// The chain id on Solana is registered for another chain than the one this node holds: it was
/// given the wrong chain, or the wrong chain id. Following it on would compare nothing.
#[derive(Debug, thiserror::Error)]
#[error("chain id {chain_id} on Solana is registered for the chain with genesis {registered}, and this one's genesis is {mine}")]
pub struct OtherChain {
    pub chain_id: u64,
    pub registered: String,
    pub mine: String,
}

/// Nothing at the address reports go to takes them.
#[derive(Debug, thiserror::Error)]
#[error("nothing at {0} collects reports")]
pub struct NobodyCollects(pub String);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    /// Nothing new within the wait.
    AtTip,
    Applied {
        blocks: usize,
        tip: Slot,
        /// The followed node's tip when it answered.
        source_tip: Slot,
    },
    /// Asked to stop in the middle of a batch.
    Stopped,
}

/// The newest checkpoint on Solana, next to this node's chain.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Checkpoint {
    Matches { slot: Slot },
    /// It is of a block this node hasn't reached yet, or no longer holds the header of.
    OutOfReach { slot: Slot },
    Differs { slot: Slot, solana: String, mine: String },
}

/// Compare the rollup state read from Solana with `chain`. An error when it is registered
/// for another chain (another genesis).
pub fn compare_checkpoint(state: &RollupState, chain: &Chain) -> Result<Checkpoint> {
    let genesis = chain.genesis_hash();
    if state.genesis_blockhash != genesis.to_bytes() {
        return Err(OtherChain { chain_id: state.chain_id, registered: Hash::new_from_array(state.genesis_blockhash).to_string(), mine: genesis.to_string() }.into());
    }
    let slot = state.latest_slot;
    let header = match chain.header(slot) {
        Some(header) if slot <= chain.slot() => header,
        _ => return Ok(Checkpoint::OutOfReach { slot }),
    };
    let side = |blockhash: &Hash, root: &[u8; 32]| format!("blockhash {blockhash}, state root {}", hex::encode(root));
    if header.blockhash.to_bytes() == state.latest_blockhash && header.state_root == state.latest_state_root {
        Ok(Checkpoint::Matches { slot })
    } else {
        Ok(Checkpoint::Differs {
            slot,
            solana: side(&Hash::new_from_array(state.latest_blockhash), &state.latest_state_root),
            mine: side(&header.blockhash, &header.state_root),
        })
    }
}

/// What a report says, as the JSON on its second line.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub v: u32,
    /// The chain: its genesis blockhash.
    pub genesis: String,
    /// The follower's key.
    pub key: String,
    /// The newest block it re-executed that agreed.
    pub slot: Slot,
    pub blockhash: String,
    pub state_root: String,
    pub since: i64,
    pub from: Slot,
    /// Blocks re-executed by this data dir: `slot - from`.
    pub checked: u64,
    /// The newest checkpoint on Solana that matched this node's block.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub solana: Option<Slot>,
    /// A block whose result differs from what the followed node recorded.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disagrees: Option<Disagreement>,
    /// On a chain with the model lane (and only there, in a report of version 2): whether this
    /// node runs the answers again.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answers: Option<AnswersChecked>,
    pub software: String,
    /// Unix seconds.
    pub at: i64,
}

/// What a report on a chain with the model lane says of the answers in its blocks.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub struct AnswersChecked {
    /// Every answer in the blocks after `from`, up to the report's slot, was run again here
    /// and came out as recorded. `false`: they were taken as recorded (`--trust-answers`).
    pub checked: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from: Option<Slot>,
}

impl AnswersChecked {
    fn of(answers_from: Option<Slot>) -> AnswersChecked {
        AnswersChecked { checked: answers_from.is_some(), from: answers_from }
    }
}

/// A report as it is sent: the text that was signed and the signature (base64, as in the
/// other logs the reports are kept beside).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SignedReport {
    pub message: String,
    pub signature: String,
}

impl Report {
    pub fn sign(&self, key: &Keypair) -> SignedReport {
        let message = format!("{REPORT_HEADING}\n{}", serde_json::to_string(self).expect("a report serializes"));
        let signature = b64(key.sign_message(message.as_bytes()).as_ref());
        SignedReport { message, signature }
    }
}

impl SignedReport {
    /// The report inside, if the text is one and the key it names signed it.
    pub fn verify(&self) -> Result<Report> {
        let body = self.message.strip_prefix(REPORT_HEADING).and_then(|rest| rest.strip_prefix('\n')).context("not an operator's report")?;
        let report: Report = serde_json::from_str(body).context("not an operator's report")?;
        let key: solana_pubkey::Pubkey = report.key.parse().map_err(|_| anyhow!("the report's key isn't one"))?;
        let signature = unb64(&self.signature).ok().and_then(|bytes| solana_signature::Signature::try_from(bytes.as_slice()).ok());
        let signature = signature.context("the signature isn't one")?;
        if !signature.verify(key.as_ref(), self.message.as_bytes()) {
            bail!("the signature isn't the report's key's");
        }
        Ok(report)
    }
}

// ----- the node being followed -----

/// The followed node's `/sync` routes.
pub struct Source {
    base: String,
    token: Option<String>,
    http: reqwest::Client,
}

/// What `Source::blocks` got.
enum Blocks {
    Records { records: Vec<BlockRecord>, tip: Slot },
    Pruned { from: Slot },
}

impl Source {
    pub fn new(from: &str, token: Option<String>) -> Result<Source> {
        let base = from.trim_end_matches('/').to_string();
        let url = reqwest::Url::parse(&base).with_context(|| format!("{from} isn't a URL"))?;
        if !matches!(url.scheme(), "http" | "https") {
            bail!("{from}: follow an http:// or https:// address");
        }
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(60))
            .user_agent(sync::software())
            .build()
            .context("building the HTTP client")?;
        Ok(Source { base, token, http })
    }

    pub fn base(&self) -> &str {
        &self.base
    }

    async fn get(&self, path: &str) -> Result<reqwest::Response> {
        let mut request = self.http.get(format!("{}{path}", self.base));
        if let Some(token) = &self.token {
            request = request.bearer_auth(token);
        }
        // A reqwest error names the URL: fine here, the address is the user's own argument
        // and the token travels in a header.
        request.send().await.with_context(|| format!("asking {}{path}", self.base))
    }

    async fn ok(&self, path: &str) -> Result<reqwest::Response> {
        let response = self.get(path).await?;
        if !response.status().is_success() {
            let status = response.status();
            let said = String::from_utf8_lossy(&note(response).await).into_owned();
            bail!("{}{path} answered {status}{}", self.base, if said.is_empty() { String::new() } else { format!(": {}", said.chars().take(200).collect::<String>()) });
        }
        Ok(response)
    }

    /// `path`'s answer, all of it, if it is a success of at most `max` bytes.
    async fn read(&self, path: &str, max: usize) -> Result<Vec<u8>> {
        let response = self.ok(path).await?;
        body(response, max).await.with_context(|| format!("{}{path}", self.base))
    }

    pub async fn info(&self) -> Result<Info> {
        let info: Info = serde_json::from_slice(&self.read("/sync", MAX_INFO_BYTES).await?).with_context(|| format!("{}/sync didn't answer as a neuron-node does", self.base))?;
        if info.version != sync::VERSION {
            bail!("{} speaks version {} of this, and this neuron-node version {}", self.base, info.version, sync::VERSION);
        }
        Ok(info)
    }

    /// Download `path` to `dest` (through a `.part` file), spending `budget`. Returns the
    /// sha256 of what was written.
    async fn download(&self, path: &str, dest: &Path, budget: &mut u64) -> Result<String> {
        let mut response = self.ok(path).await?;
        if response.content_length().is_some_and(|len| len > *budget) {
            bail!("{}{path} is {} MB, more than is left of the download limit", self.base, response.content_length().unwrap_or(0) / 1_000_000);
        }
        let part = PathBuf::from(format!("{}.part", dest.display()));
        let mut file = tokio::fs::File::create(&part).await.with_context(|| format!("creating {}", part.display()))?;
        let mut sha = Sha256::new();
        while let Some(chunk) = response.chunk().await.with_context(|| format!("downloading {}{path}", self.base))? {
            *budget = budget.checked_sub(chunk.len() as u64).with_context(|| format!("{}{path} is larger than the download limit allows", self.base))?;
            sha.update(&chunk);
            file.write_all(&chunk).await.with_context(|| format!("writing {}", part.display()))?;
        }
        file.sync_all().await.with_context(|| format!("syncing {}", part.display()))?;
        drop(file);
        tokio::fs::rename(&part, dest).await.with_context(|| format!("moving {} into place", part.display()))?;
        Ok(hex::encode(sha.finalize()))
    }

    async fn blocks(&self, after: Slot, wait: Duration) -> Result<Blocks> {
        let path = format!("/sync/blocks?after={after}&wait={}", wait.as_millis());
        let response = self.get(&path).await?;
        if response.status() == reqwest::StatusCode::GONE {
            let said: serde_json::Value = serde_json::from_slice(&note(response).await).unwrap_or_default();
            return Ok(Blocks::Pruned { from: said.get("from").and_then(|v| v.as_u64()).unwrap_or(0) });
        }
        if !response.status().is_success() {
            bail!("{}{path} answered {}", self.base, response.status());
        }
        let tip = response.headers().get(sync::TIP_HEADER).and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).unwrap_or(after);
        let body = body(response, MAX_BLOCKS_BYTES).await.with_context(|| format!("reading blocks from {}", self.base))?;
        let records = body
            .split(|&b| b == b'\n')
            .filter(|line| !line.is_empty())
            .map(|line| serde_json::from_slice::<BlockRecord>(line).context("a block from the followed node isn't a block record"))
            .collect::<Result<Vec<_>>>()?;
        Ok(Blocks::Records { records, tip })
    }
}

/// All of `response`'s body (after any gzip is undone), or an error once it passes `max` bytes.
async fn body(mut response: reqwest::Response, max: usize) -> Result<Vec<u8>> {
    let too_big = || anyhow!("the answer is larger than {} KB, more than a neuron-node sends", max >> 10);
    if response.content_length().is_some_and(|len| len > max as u64) {
        return Err(too_big());
    }
    let mut out = Vec::new();
    while let Some(chunk) = response.chunk().await.context("reading the answer")? {
        if out.len() + chunk.len() > max {
            return Err(too_big());
        }
        out.extend_from_slice(&chunk);
    }
    Ok(out)
}

/// The first `MAX_NOTE_BYTES` of `response`'s body: enough for an error's text or a short JSON
/// answer. Whatever can't be read is left out.
async fn note(mut response: reqwest::Response) -> Vec<u8> {
    let mut out = Vec::new();
    while out.len() < MAX_NOTE_BYTES {
        match response.chunk().await {
            Ok(Some(chunk)) => out.extend_from_slice(&chunk[..chunk.len().min(MAX_NOTE_BYTES - out.len())]),
            _ => break,
        }
    }
    out
}

/// A path the genesis file may name: `programs/<name>` or `models/<name>`, nothing that
/// leaves the data dir.
fn safe_genesis_path(file: &str) -> bool {
    let name = file.strip_prefix("programs/").or_else(|| file.strip_prefix("models/"));
    name.is_some_and(|n| !n.is_empty() && n != "." && n != ".." && n.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-')))
}

/// Give a new data dir the chain's genesis: the files it names, each checked against its
/// sha256, then the genesis file itself, last, so that a data dir with a genesis file has
/// everything it names.
async fn fetch_genesis(source: &Source, info: &Info, data_dir: &Path, budget: &mut u64) -> Result<()> {
    let text = String::from_utf8(source.read("/sync/genesis.json", MAX_GENESIS_BYTES).await?).context("the followed node's genesis file isn't text")?;
    let genesis: Genesis = serde_json::from_str(&text).context("the followed node's genesis file doesn't read as one")?;
    if genesis.genesis_blockhash != info.genesis.blockhash {
        bail!("the followed node's genesis file is for {}, and it says its chain is {}", genesis.genesis_blockhash, info.genesis.blockhash);
    }
    tokio::fs::create_dir_all(data_dir).await.with_context(|| format!("creating {}", data_dir.display()))?;
    for (file, sha256) in genesis_files(&genesis) {
        if !safe_genesis_path(file) {
            bail!("the followed node's genesis file names {file:?}, which isn't a file in programs/ or models/");
        }
        let dest = data_dir.join(file);
        let have = {
            let dest = dest.clone();
            tokio::task::spawn_blocking(move || sha256_file(&dest)).await?
        };
        if have.as_deref() == Some(sha256) {
            continue;
        }
        tokio::fs::create_dir_all(dest.parent().expect("a path in a folder")).await?;
        let started = Instant::now();
        let got = source.download(&format!("/sync/file/{file}"), &dest, budget).await?;
        if got != sha256 {
            let _ = tokio::fs::remove_file(&dest).await;
            bail!("{file} from the followed node has sha256 {got}, and its genesis file says {sha256}");
        }
        let bytes = tokio::fs::metadata(&dest).await.map(|m| m.len()).unwrap_or(0);
        info!("got {file}: {:.1} MB in {:.1?}, sha256 as the genesis file says", bytes as f64 / 1e6, started.elapsed());
    }
    let path = data_dir.join(GENESIS_FILE);
    let tmp = data_dir.join(format!("{GENESIS_FILE}.tmp"));
    tokio::fs::write(&tmp, text.as_bytes()).await?;
    tokio::fs::File::open(&tmp).await?.sync_all().await?;
    tokio::fs::rename(&tmp, &path).await?;
    let data_dir = data_dir.to_path_buf();
    tokio::task::spawn_blocking(move || sync_dir(&data_dir)).await??;
    Ok(())
}

fn sha256_file(path: &Path) -> Option<String> {
    let mut file = std::fs::File::open(path).ok()?;
    let mut sha = Sha256::new();
    std::io::copy(&mut file, &mut sha).ok()?;
    Some(hex::encode(sha.finalize()))
}

/// The data dir has no block and no snapshot of its own yet.
fn is_new(data_dir: &Path) -> Result<bool> {
    Ok(snapshot::list(data_dir)?.is_empty() && list_archives(data_dir)?.is_empty() && std::fs::metadata(blocks_path(data_dir)).map_or(true, |m| m.len() == 0))
}

// ----- the follower -----

pub struct Follower {
    pub node: Arc<Node>,
    pub state: FollowerState,
    source: Source,
    key: Keypair,
    solana: Option<Settlement>,
    /// The newest checkpoint on Solana that matched.
    anchored: Option<Slot>,
    report: Option<ReportOptions>,
    stop: Arc<AtomicBool>,
    /// Blocks re-executed since this start.
    pub applied: u64,
    /// The followed node's tip, as of its last answer.
    pub source_tip: Slot,
}

impl Follower {
    /// Open the data dir, giving a new one the chain's genesis and the newest snapshot the
    /// followed node has, and restore the chain in it.
    pub async fn open(options: &FollowOptions) -> Result<Follower> {
        let source = Source::new(&options.from, options.token.clone())?;
        let info = source.info().await?;
        let data_dir = options.data_dir.clone();
        let mut budget = options.max_download_bytes;

        let mut state = read_state(&data_dir)?;
        if !Genesis::path(&data_dir).exists() {
            info!("new data dir {}: getting the genesis of chain {} from {}", data_dir.display(), info.genesis.blockhash, source.base());
            fetch_genesis(&source, &info, &data_dir, &mut budget).await?;
        }
        let genesis = Genesis::load(&data_dir)?.context("the data dir has no genesis file")?;
        if genesis.genesis_blockhash != info.genesis.blockhash {
            bail!(
                "{} holds chain {}, and {} is chain {}: follow that one from another data dir",
                data_dir.display(),
                genesis.genesis_blockhash,
                source.base(),
                info.genesis.blockhash
            );
        }
        let mut given = None;
        if is_new(&data_dir)? {
            if let Some(newest) = info.snapshots.last() {
                let dest = snapshot::path(&data_dir, newest.slot);
                tokio::fs::create_dir_all(dest.parent().expect("a path in a folder")).await?;
                let started = Instant::now();
                source.download(&format!("/sync/snapshot/{}", newest.slot), &dest, &mut budget).await?;
                let checked = {
                    let dest = dest.clone();
                    tokio::task::spawn_blocking(move || Snapshot::read(&dest)).await?
                };
                match checked {
                    Ok(s) if s.genesis_blockhash.to_string() == genesis.genesis_blockhash && s.slot() == newest.slot => {}
                    other => {
                        let _ = tokio::fs::remove_file(&dest).await;
                        match other {
                            Ok(_) => bail!("the snapshot from the followed node is of another chain or slot than it said"),
                            Err(e) => return Err(e.context("the snapshot from the followed node")),
                        }
                    }
                }
                info!("got the snapshot at slot {}: {:.1} MB in {:.1?}", newest.slot, newest.bytes as f64 / 1e6, started.elapsed());
                given = Some(newest.slot);
            }
            // A new copy: it has re-executed nothing before where it starts.
            let from = given.unwrap_or(0);
            let answers_from = (genesis.lane.is_some() && !options.lane.trust_answers).then_some(from);
            state = Some(FollowerState { since: now_unix(), from, answers_from });
            write_state(&data_dir, state.as_ref().expect("just set"))?;
        }
        let mut state = match state {
            Some(state) => state,
            None => bail!("{} holds a chain but no {STATE_FILE}: it isn't an operator's data dir", data_dir.display()),
        };

        let key_path = options.key.clone().unwrap_or_else(|| data_dir.join(KEY_FILE));
        let key = if key_path.exists() {
            read_keypair(&key_path)?
        } else {
            let key = Keypair::new();
            solana_keypair::write_keypair_file(&key, &key_path).map_err(|e| anyhow!("writing {}: {e}", key_path.display()))?;
            info!("made this operator's key: {} ({})", key.pubkey(), key_path.display());
            key
        };

        let node_options = NodeOptions {
            data_dir: data_dir.clone(),
            tx_history_slots: options.tx_history_slots,
            storage: Some(options.storage.clone()),
            follows: true,
            lane: options.lane,
            rpc: options.rpc.clone(),
            ..NodeOptions::default()
        };
        let node = tokio::task::spawn_blocking(move || Node::open(node_options, None, None)).await??;
        if let Some(slot) = given.filter(|&slot| node.chain().slot() < slot) {
            bail!("the snapshot at slot {slot} from the followed node didn't restore: its accounts don't hash to its state root");
        }
        // Whether the answers are run again can change from one start to the next: what this
        // data dir can say of them is kept with it.
        let answers_from = match (node.chain().has_lane(), node.chain().checks_answers()) {
            (false, _) => None,
            (true, false) => None,
            (true, true) => Some(state.answers_from.unwrap_or_else(|| node.chain().slot())),
        };
        if answers_from != state.answers_from {
            state.answers_from = answers_from;
            write_state(&data_dir, &state)?;
        }

        let solana = match &options.solana {
            Some(solana) => match solana.chain_id.or(info.settlement.map(|s| s.chain_id)) {
                Some(chain_id) => Some(Settlement::new(&SettlementConfig {
                    solana_rpc_url: solana.rpc_url.clone(),
                    chain_id,
                    sequencer_keypair: PathBuf::new(),
                    every_blocks: info.settlement.map_or(0, |s| s.every_blocks),
                    headers: BTreeMap::new(),
                    proof_snapshots: 0,
                })),
                None => {
                    info!("{} doesn't post checkpoints to Solana: there is nothing there to compare with", source.base());
                    None
                }
            },
            None => None,
        };
        let source_tip = info.tip.slot;
        Ok(Follower {
            node: Arc::new(node),
            state,
            source,
            key,
            solana,
            anchored: None,
            report: options.report.clone(),
            stop: Arc::new(AtomicBool::new(false)),
            applied: 0,
            source_tip,
        })
    }

    pub fn key(&self) -> solana_pubkey::Pubkey {
        self.key.pubkey()
    }

    /// The newest checkpoint on Solana that matched this node's block.
    pub fn anchored(&self) -> Option<Slot> {
        self.anchored
    }

    /// Ask for the blocks after this node's tip (waiting up to `wait` when there are none)
    /// and re-execute them.
    pub async fn step(&mut self, wait: Duration) -> Result<Step, FollowError> {
        let records = self.fetch(wait).await?;
        self.apply(records).await
    }

    /// The blocks after this node's tip, as the followed node gives them.
    async fn fetch(&mut self, wait: Duration) -> Result<Vec<BlockRecord>, FollowError> {
        let tip = self.node.chain().slot();
        match self.source.blocks(tip, wait).await.map_err(FollowError::Source)? {
            Blocks::Records { records, tip } => {
                self.source_tip = tip;
                Ok(records)
            }
            Blocks::Pruned { from } => Err(FollowError::TooFarBehind { tip, from }),
        }
    }

    /// Re-execute `records` in order. Once it has begun a block it finishes it: asked to
    /// stop, it stops between two blocks.
    async fn apply(&mut self, records: Vec<BlockRecord>) -> Result<Step, FollowError> {
        if records.is_empty() {
            return Ok(Step::AtTip);
        }
        let (node, stop) = (self.node.clone(), self.stop.clone());
        let applied = tokio::task::spawn_blocking(move || {
            let mut done = 0usize;
            for record in &records {
                if stop.load(Ordering::Relaxed) {
                    break;
                }
                node.apply(record).map_err(|m| Disagreement { slot: m.slot, details: m.details })?;
                done += 1;
            }
            Ok::<_, Disagreement>((done, done == records.len()))
        })
        .await
        .map_err(|e| FollowError::Fatal(anyhow!("re-executing a block panicked: {e}")))?;
        match applied {
            Ok((blocks, finished)) => {
                self.applied += blocks as u64;
                if finished {
                    Ok(Step::Applied { blocks, tip: self.node.chain().slot(), source_tip: self.source_tip })
                } else {
                    Ok(Step::Stopped)
                }
            }
            Err(disagreement) => Err(FollowError::Disagrees(disagreement)),
        }
    }

    /// Read the chain's newest checkpoint from Solana and compare it with this node's block.
    /// `None` without `--solana-rpc`, or when the chain isn't registered there.
    pub async fn check_solana(&mut self) -> Result<Option<Checkpoint>> {
        let Some(solana) = &self.solana else { return Ok(None) };
        let Some(state) = solana.fetch_state().await? else { return Ok(None) };
        let checkpoint = compare_checkpoint(&state, &self.node.chain())?;
        if let Checkpoint::Matches { slot } = checkpoint {
            self.anchored = Some(self.anchored.map_or(slot, |a| a.max(slot)));
        }
        Ok(Some(checkpoint))
    }

    /// What this node has reached, signed. With `disagreement`, the block that differed.
    pub fn report(&self, disagreement: Option<&Disagreement>) -> SignedReport {
        let chain = self.node.chain();
        // After a disagreement the chain in memory has run the block its own way: what
        // agreed ends at the block before it.
        let header = match disagreement {
            Some(d) => chain.header(d.slot.saturating_sub(1)).unwrap_or_else(|| chain.tip()),
            None => chain.tip(),
        };
        Report {
            // Version 2 says what was done with the answers: one that collects only version 1
            // turns it down, rather than read it as a report that checked them.
            v: if chain.has_lane() { 2 } else { 1 },
            genesis: chain.genesis_hash().to_string(),
            key: self.key.pubkey().to_string(),
            slot: header.slot,
            blockhash: header.blockhash.to_string(),
            state_root: hex::encode(header.state_root),
            since: self.state.since,
            from: self.state.from,
            checked: header.slot.saturating_sub(self.state.from),
            solana: self.anchored,
            // Kept short: a report is a small thing.
            disagrees: disagreement.map(|d| Disagreement { slot: d.slot, details: d.details.iter().map(|s| s.chars().take(300).collect()).take(8).collect() }),
            answers: chain.has_lane().then(|| AnswersChecked::of(self.state.answers_from)),
            software: sync::software(),
            at: now_unix(),
        }
        .sign(&self.key)
    }

    pub async fn send_report(&self, report: &SignedReport) -> Result<()> {
        let Some(options) = &self.report else { return Ok(()) };
        let response = self
            .source
            .http
            .post(&options.to)
            .timeout(Duration::from_secs(15))
            .json(report)
            .send()
            .await
            .with_context(|| format!("sending a report to {}", options.to))?;
        // Whoever collects reports answers `{"ok": true}`. A node's own RPC address answers
        // any POST as JSON-RPC, and a plain site with "not found": neither collects them.
        let status = response.status();
        let said: serde_json::Value = serde_json::from_slice(&note(response).await).unwrap_or_default();
        if said.get("ok").and_then(|v| v.as_bool()) == Some(true) && status.is_success() {
            return Ok(());
        }
        if matches!(status, reqwest::StatusCode::NOT_FOUND | reqwest::StatusCode::METHOD_NOT_ALLOWED) || said.get("jsonrpc").is_some() || said.is_null() {
            return Err(anyhow!(NobodyCollects(options.to.clone())));
        }
        let why = said.get("message").and_then(|v| v.as_str()).map(|m| m.chars().take(200).collect::<String>());
        bail!("{} answered {status}{}", options.to, why.map_or(String::new(), |w| format!(": {w}")))
    }

    /// Follow until `shutdown` resolves, a block disagrees, or the followed node can no
    /// longer give the next block. Saves a snapshot on the way out.
    pub async fn run(mut self, shutdown: impl Future<Output = ()> + Send + 'static) -> Result<()> {
        let stop = self.stop.clone();
        let (stopping, mut stopped) = tokio::sync::watch::channel(false);
        tokio::spawn(async move {
            shutdown.await;
            stop.store(true, Ordering::Relaxed);
            let _ = stopping.send(true);
        });
        info!(
            "following {} as {}: chain {}, at slot {} of {}, every block from slot {} re-executed here{}",
            self.source.base(),
            self.key.pubkey(),
            self.node.chain().genesis_hash(),
            self.node.chain().slot(),
            self.source_tip,
            self.state.from + 1,
            match (self.node.chain().has_lane(), self.state.answers_from) {
                (false, _) => String::new(),
                (true, Some(from)) => format!(", and every answer from slot {} run again", from + 1),
                (true, None) => ". Answers are taken as recorded, NOT run again (--trust-answers), and the reports say so".to_string(),
            }
        );
        let started = Instant::now();
        let mut said = Instant::now();
        let mut solana_checked: Option<Instant> = None;
        let mut reported: Option<Instant> = None;
        let mut failing: Option<String> = None;
        let mut backoff = Duration::from_secs(1);
        let outcome = loop {
            if self.stop.load(Ordering::Relaxed) {
                break Ok(());
            }
            // Waiting for the next block ends at once when asked to stop; a block being
            // re-executed is finished first.
            let fetched = tokio::select! {
                fetched = self.fetch(TIP_WAIT) => fetched,
                _ = stopped.wait_for(|stop| *stop) => break Ok(()),
            };
            let stepped = match fetched {
                Ok(records) => self.apply(records).await,
                Err(e) => Err(e),
            };
            match stepped {
                Ok(Step::Stopped) => break Ok(()),
                Ok(_) => {
                    if failing.take().is_some() {
                        info!("{} is answering again", self.source.base());
                    }
                    backoff = Duration::from_secs(1);
                }
                Err(FollowError::Source(e)) => {
                    let why = format!("{e:#}");
                    if failing.as_deref() != Some(why.as_str()) {
                        warn!("{why}; trying again");
                        failing = Some(why);
                    }
                    tokio::time::sleep(backoff).await;
                    backoff = (backoff * 2).min(Duration::from_secs(30));
                    continue;
                }
                Err(FollowError::Disagrees(d)) => {
                    let hint = self.genesis_changed().await;
                    let report = self.report(Some(&d));
                    if let Err(e) = self.send_report(&report).await {
                        warn!("couldn't send the report of it: {e:#}");
                    }
                    break Err(anyhow!("{d}{}", hint.map_or(String::new(), |h| format!(". {h}"))));
                }
                Err(e) => break Err(anyhow!("{e}")),
            }
            let tip = self.node.chain().slot();
            let caught_up = tip >= self.source_tip;
            if self.solana.is_some() && caught_up && solana_checked.is_none_or(|at| at.elapsed() >= SOLANA_EVERY) {
                solana_checked = Some(Instant::now());
                let before = self.anchored;
                match self.check_solana().await {
                    Ok(Some(Checkpoint::Matches { slot })) if before != Some(slot) => {
                        info!("the checkpoint at slot {slot} on Solana matches this node's block")
                    }
                    Ok(Some(Checkpoint::Differs { slot, solana, mine })) => {
                        let d = Disagreement { slot, details: vec![format!("the checkpoint on Solana says {solana}; this node has {mine}")] };
                        let report = self.report(Some(&d));
                        if let Err(e) = self.send_report(&report).await {
                            warn!("couldn't send the report of it: {e:#}");
                        }
                        break Err(anyhow!("Solana has another block at slot {slot}: its checkpoint says {solana}, and this node has {mine}"));
                    }
                    Ok(_) => {}
                    // The chain id belongs to another chain: this copy (or the chain id it was
                    // given) is wrong, and following on would compare nothing.
                    Err(e) if e.downcast_ref::<OtherChain>().is_some() => {
                        break Err(anyhow!(
                            "{e}. This copy isn't the chain registered on Solana under that chain id: check --from and --chain-id, and start again in a new data dir"
                        ));
                    }
                    Err(e) => warn!("couldn't compare with Solana: {e:#}"),
                }
            }
            if let Some(every) = self.report.as_ref().map(|r| r.every) {
                if caught_up && reported.is_none_or(|at| at.elapsed() >= every) {
                    reported = Some(Instant::now());
                    match self.send_report(&self.report(None)).await {
                        Ok(()) => info!("reported slot {tip}"),
                        Err(e) if e.downcast_ref::<NobodyCollects>().is_some() => {
                            info!("{e}: carrying on without reports");
                            self.report = None;
                        }
                        Err(e) => warn!("couldn't report: {e:#}"),
                    }
                }
            }
            if said.elapsed() >= SAY_EVERY {
                said = Instant::now();
                let behind = self.source_tip.saturating_sub(tip);
                info!(
                    "slot {tip}{}: {} blocks re-executed in {:.0?}{}, all as recorded{}",
                    if behind > 0 { format!(", {behind} behind") } else { String::new() },
                    self.applied,
                    started.elapsed(),
                    self.answers_run(),
                    self.anchored.map_or(String::new(), |slot| format!("; Solana's checkpoint at slot {slot} matched"))
                );
            }
        };
        if outcome.is_ok() {
            let node = self.node.clone();
            match tokio::task::spawn_blocking(move || node.save_snapshot()).await {
                Ok(Ok(Some(slot))) => info!("saved a snapshot at slot {slot}"),
                Ok(Ok(None)) => {}
                Ok(Err(e)) => warn!("couldn't save a snapshot on the way out: {e:#}"),
                Err(e) => warn!("couldn't save a snapshot on the way out: {e}"),
            }
            info!("stopped at slot {}: {} blocks re-executed since this start{}, all as recorded", self.node.chain().slot(), self.applied, self.answers_run());
        }
        outcome
    }

    /// For the log: the answers run again since this start, on a chain that runs them.
    fn answers_run(&self) -> String {
        let chain = self.node.chain();
        if !chain.checks_answers() {
            return String::new();
        }
        let run = chain.answers_run();
        format!(" with {} answers ({} positions) run again", run.answers, run.positions)
    }

    /// After a disagreement: whether the followed chain has taken on a rule change this data
    /// dir's genesis file doesn't have, which is what the block would then differ by.
    async fn genesis_changed(&self) -> Option<String> {
        let text = self.source.read("/sync/genesis.json", MAX_GENESIS_BYTES).await.ok()?;
        let theirs: Genesis = serde_json::from_slice(&text).ok()?;
        (theirs.upgrades != self.node.chain().genesis.upgrades).then(|| {
            "The followed chain has taken on a rule change since this copy got its genesis file, so this copy runs the \
             block under the old rules: start again in a new data dir"
                .to_string()
        })
    }
}

fn read_state(data_dir: &Path) -> Result<Option<FollowerState>> {
    let path = data_dir.join(STATE_FILE);
    match std::fs::read(&path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map(Some).with_context(|| format!("reading {}", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e).with_context(|| format!("reading {}", path.display())),
    }
}

fn write_state(data_dir: &Path, state: &FollowerState) -> Result<()> {
    let path = data_dir.join(STATE_FILE);
    let tmp = data_dir.join(format!("{STATE_FILE}.tmp"));
    std::fs::write(&tmp, serde_json::to_vec(state)?).with_context(|| format!("writing {}", tmp.display()))?;
    std::fs::rename(&tmp, &path).with_context(|| format!("replacing {}", path.display()))?;
    sync_dir(data_dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_genesis_file_can_only_name_files_in_its_two_folders() {
        for ok in ["programs/978xckFS.so", "models/85exBgCA.nllm", "models/a-b_c.1"] {
            assert!(safe_genesis_path(ok), "{ok}");
        }
        for bad in ["", "programs/", "programs/..", "programs/../x", "models/a/b", "../models/x", "/etc/passwd", "snapshots/x", "models/a b", "programs\\x", "models/."] {
            assert!(!safe_genesis_path(bad), "{bad}");
        }
    }

    #[test]
    fn a_report_is_signed_by_the_key_it_names() {
        let key = Keypair::new_from_array([7; 32]);
        let report = Report {
            v: 1,
            genesis: "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B".into(),
            key: key.pubkey().to_string(),
            slot: 1_200,
            blockhash: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin".into(),
            state_root: "ab".repeat(32),
            since: 1_797_000_000,
            from: 1_000,
            checked: 200,
            solana: Some(1_050),
            disagrees: None,
            answers: None,
            software: "neuron-node 0.1.0".into(),
            at: 1_797_000_600,
        };
        let signed = report.sign(&key);
        // The exact text and signature: llm/operators.test.cjs checks the same pair, so what
        // this side signs is what the side that collects reports reads.
        assert_eq!(
            signed.message,
            "Neuron Network: an operator's report\n{\"v\":1,\"genesis\":\"2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B\",\"key\":\"GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB\",\"slot\":1200,\"blockhash\":\"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin\",\"stateRoot\":\"abababababababababababababababababababababababababababababababab\",\"since\":1797000000,\"from\":1000,\"checked\":200,\"solana\":1050,\"software\":\"neuron-node 0.1.0\",\"at\":1797000600}"
        );
        assert_eq!(signed.signature, "3vC4pHkNnjjdbZe3qMpxeoarG24kkTOwD+XSl8asdLAc40MBoyjEpEECHPBETLlrVmvCWdi72Cf7I/ilPqa9DA==");
        assert!(signed.message.starts_with("Neuron Network: an operator's report\n{"));
        assert_eq!(signed.verify().unwrap(), report);

        // Another key's signature, or a changed report, doesn't verify.
        let other = Report { key: Keypair::new_from_array([8; 32]).pubkey().to_string(), ..report.clone() };
        let forged = SignedReport { message: other.sign(&key).message, signature: signed.signature.clone() };
        assert!(forged.verify().is_err());
        let changed = SignedReport { message: signed.message.replace("\"slot\":1200", "\"slot\":1201"), signature: signed.signature.clone() };
        assert!(changed.verify().is_err());
        let bare = SignedReport { message: signed.message.trim_start_matches(REPORT_HEADING).trim_start().to_string(), signature: signed.signature };
        assert!(bare.verify().is_err());

        // On a chain with the model lane: version 2, which says what was done with the answers.
        // llm/operators.test.cjs checks this pair too.
        let lane = Report { v: 2, solana: None, answers: Some(AnswersChecked::of(Some(1_100))), ..report.clone() };
        let signed = lane.sign(&key);
        assert_eq!(
            signed.message,
            "Neuron Network: an operator's report\n{\"v\":2,\"genesis\":\"2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B\",\"key\":\"GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB\",\"slot\":1200,\"blockhash\":\"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin\",\"stateRoot\":\"abababababababababababababababababababababababababababababababab\",\"since\":1797000000,\"from\":1000,\"checked\":200,\"answers\":{\"checked\":true,\"from\":1100},\"software\":\"neuron-node 0.1.0\",\"at\":1797000600}"
        );
        assert_eq!(signed.signature, "DQrOjJEk8KInSvtyeCfkevpySwjbExP/8bk9TdMIp5VZ+smXQo9ma/yaFs8HVBA/TBRdNpn4lW2WJjZsMkhLBw==");
        assert_eq!(signed.verify().unwrap(), lane);
        let trusted = Report { answers: Some(AnswersChecked::of(None)), ..lane };
        assert!(trusted.sign(&key).message.contains("\"answers\":{\"checked\":false},"));
    }
}
