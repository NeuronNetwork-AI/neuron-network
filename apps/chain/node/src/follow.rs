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
//!   with the engine, as many as `--check-answers` says: every one, a secret share of the
//!   conversations (`auto` takes fewer the further behind the node is), or none (for a node
//!   without the hardware). Its reports say how many answers it saw and how many it ran.
//! - **Rule changes.** A chain can take on a rule change from a set slot (post-quantum keys, the
//!   model lane). This node reads the followed node's genesis file now and then, says so when
//!   there is one, and stops before the first block under it, rather than run that block by the
//!   old rules. With `--accept-upgrades` it takes the change on and carries on.
//! - **New models.** When the chain announces one, its file is fetched from the followed node
//!   ahead of the block that adds it, and checked against the hash the chain has for it.

use {
    crate::{
        chain::{AnswersRun, Chain, NotReplayed},
        config::{SettlementConfig, StorageConfig},
        difference::{in_words, Difference, Told},
        fault::{Fault, ToldFault},
        genesis::{sync_dir, Genesis, Upgrades, GENESIS_FILE},
        lane::{coarse_run, conversation_credit, Share},
        models::{self, ModelFile, ModelNeeded, NotReady},
        node::{Node, NodeOptions, RpcOptions},
        settlement::{RollupState, Settlement},
        snapshot::{self, Snapshot},
        store::{self, blocks_path, list_archives, BlockRecord},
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
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    std::{
        collections::{BTreeMap, BTreeSet},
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
const PARTS_TOLD: usize = 8;
const TROUBLE_VERSION: u32 = 5;
const CANT_CHECK_RETRY: Duration = Duration::from_secs(30);
const CANT_CHECK_RETRY_MOST: Duration = Duration::from_secs(300);
/// How long a request for blocks is held open at the tip.
const TIP_WAIT: Duration = Duration::from_secs(5);
const SOLANA_EVERY: Duration = Duration::from_secs(60);
const SAY_EVERY: Duration = Duration::from_secs(30);
/// How often the followed node is asked whether the chain has taken on a rule change.
const RULES_EVERY: Duration = Duration::from_secs(60);
/// How often the files of announced models are looked for, and how long one that the followed
/// node didn't give is left before it is asked for again.
const MODELS_EVERY: Duration = Duration::from_secs(1);
const MODELS_RETRY: Duration = Duration::from_secs(30);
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
    /// The most a new data dir may download (genesis files, the first snapshot and the files of
    /// models added since genesis), and the most the file of one model added later may be.
    pub max_download_bytes: u64,
    /// Take on the rule changes the followed chain has scheduled.
    pub accept_upgrades: bool,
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
    /// What this data dir did with the answers since `answers_from`: another setting counts anew.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answers_mode: Option<AnswersMode>,
    /// The answers in the blocks since `answers_from`, and how many of them were run again (under
    /// `Picked`, a conversation counts for at most `conversation_credit` at each check).
    #[serde(default)]
    pub answers_seen: u64,
    #[serde(default)]
    pub answers_run: u64,
    /// The answers since `answers_from` of models this machine had no room to run, taken as
    /// recorded and not in `answers_seen`.
    #[serde(default)]
    pub answers_taken: u64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AnswersMode {
    All,
    Picked,
    None,
}

impl AnswersMode {
    fn of(share: Share) -> AnswersMode {
        match share {
            Share::All => AnswersMode::All,
            Share::None => AnswersMode::None,
            Share::Auto | Share::Of(..) => AnswersMode::Picked,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error(
    "block {slot} doesn't re-execute to what the followed node recorded: {}",
    in_words(details)
)]
pub struct Disagreement {
    pub slot: Slot,
    pub details: Vec<Difference>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ToldDisagreement {
    pub slot: Slot,
    pub parts: Vec<Told>,
}

impl Disagreement {
    fn told(&self) -> ToldDisagreement {
        let parts = self.details.iter().take(PARTS_TOLD);
        ToldDisagreement {
            slot: self.slot,
            parts: parts.map(|d| d.told.clone()).collect(),
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum FollowError {
    #[error("{0}")]
    Disagrees(Disagreement),
    #[error("{0}")]
    CantCheck(Fault),
    #[error(
        "the followed node no longer has the block after slot {tip} (its blocks start at slot {from}): this copy was \
         away too long to catch up block by block. Start again in a new data dir"
    )]
    TooFarBehind { tip: Slot, from: Slot },
    /// The next block is under a rule this copy doesn't have: it can't tell whether it is right.
    #[error("{0}")]
    NewRules(RuleChange),
    /// Something that may pass: the network, a busy node.
    #[error("{0:#}")]
    Source(anyhow::Error),
    #[error("{0:#}")]
    Fatal(anyhow::Error),
}

/// A rule change the followed chain has and this copy doesn't.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error(
    "the followed chain has {what} from slot {slot}, and this copy doesn't know of it: it can check blocks up to the one \
     before. Update neuron-node if it is older than the followed one, and start again with --accept-upgrades"
)]
pub struct RuleChange {
    pub what: String,
    pub slot: Slot,
}

impl RuleChange {
    /// The first that `theirs` has and `mine` doesn't, or has from another slot.
    fn between(mine: &Upgrades, theirs: &Upgrades) -> Option<RuleChange> {
        [
            (
                "post-quantum keys",
                mine.post_quantum_keys,
                theirs.post_quantum_keys,
            ),
            ("big models", mine.big_models, theirs.big_models),
            ("wide models", mine.wide_models, theirs.wide_models),
            ("the model lane", mine.model_lane, theirs.model_lane),
            ("answer levels", mine.answer_levels, theirs.answer_levels),
        ]
        .into_iter()
        .filter(|(_, mine, theirs)| mine != theirs)
        .filter_map(|(what, _, theirs)| {
            Some(RuleChange {
                what: what.into(),
                slot: theirs?,
            })
        })
        .min_by_key(|c| c.slot)
    }
}

/// How `Follower::run` ended, when nothing was wrong.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Ended {
    /// Asked to stop.
    Stopped,
    /// The chain has a rule change this copy can take on (`accept_upgrades`): open it again.
    TakeOn(RuleChange),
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
    Matches {
        slot: Slot,
    },
    /// It is of a block this node hasn't reached yet, or no longer holds the header of.
    OutOfReach {
        slot: Slot,
    },
    Differs {
        slot: Slot,
        solana: String,
        mine: String,
        roots: Told,
    },
}

/// Compare the rollup state read from Solana with `chain`. An error when it is registered
/// for another chain (another genesis).
pub fn compare_checkpoint(state: &RollupState, chain: &Chain) -> Result<Checkpoint> {
    let genesis = chain.genesis_hash();
    if state.genesis_blockhash != genesis.to_bytes() {
        return Err(OtherChain {
            chain_id: state.chain_id,
            registered: Hash::new_from_array(state.genesis_blockhash).to_string(),
            mine: genesis.to_string(),
        }
        .into());
    }
    let slot = state.latest_slot;
    let header = match chain.header(slot) {
        Some(header) if slot <= chain.slot() => header,
        _ => return Ok(Checkpoint::OutOfReach { slot }),
    };
    let side = |blockhash: &Hash, root: &[u8; 32]| {
        format!("blockhash {blockhash}, state root {}", hex::encode(root))
    };
    if header.blockhash.to_bytes() == state.latest_blockhash
        && header.state_root == state.latest_state_root
    {
        Ok(Checkpoint::Matches { slot })
    } else {
        Ok(Checkpoint::Differs {
            slot,
            solana: side(
                &Hash::new_from_array(state.latest_blockhash),
                &state.latest_state_root,
            ),
            mine: side(&header.blockhash, &header.state_root),
            roots: Told::Checkpoint {
                recorded: hex::encode(state.latest_state_root),
                ran: hex::encode(header.state_root),
            },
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
    pub disagrees: Option<ToldDisagreement>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fault: Option<ToldFault>,
    /// On a chain with the model lane (and only there, in a report of version 2, 3 or 4): what
    /// this node did with the answers.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answers: Option<AnswersChecked>,
    pub software: String,
    /// Unix seconds.
    pub at: i64,
}

/// What a report on a chain with the model lane says of the answers in its blocks.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(untagged)]
pub enum AnswersChecked {
    /// Versions 3 and 4: how many answers the node saw after `from` and how many it ran again.
    /// Version 4 is a node that took some models' answers as recorded, for want of room to run
    /// them: `taken` counts those answers, apart from `seen`, and `recorded` names the models it
    /// takes as recorded now (none, after a start where they fit again). Version 3 has neither.
    Counted {
        mode: AnswersMode,
        #[serde(skip_serializing_if = "Option::is_none")]
        from: Option<Slot>,
        seen: u64,
        run: u64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        taken: Option<u64>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        recorded: Vec<String>,
    },
    /// Version 2, which a node no longer signs: every answer after `from` was run again, or none.
    Whether {
        checked: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        from: Option<Slot>,
    },
}

impl AnswersChecked {
    fn of(state: &FollowerState, recorded: &[Pubkey]) -> AnswersChecked {
        let mode = state.answers_mode.unwrap_or(AnswersMode::None);
        let run = match mode {
            AnswersMode::Picked => coarse_run(state.answers_seen, state.answers_run),
            _ => state.answers_run,
        };
        // Taking every answer as recorded already says it of each model.
        let recorded: Vec<String> = match mode {
            AnswersMode::None => Vec::new(),
            _ => recorded.iter().map(Pubkey::to_string).collect(),
        };
        let some_taken =
            mode != AnswersMode::None && (state.answers_taken > 0 || !recorded.is_empty());
        AnswersChecked::Counted {
            mode,
            from: state.answers_from,
            seen: state.answers_seen,
            run,
            taken: some_taken.then_some(state.answers_taken),
            recorded,
        }
    }

    /// The report version that says this: 4 when some answers were taken as recorded for want of
    /// room, which a collector of version 3 alone would read as more than it says.
    fn version(&self) -> u32 {
        match self {
            AnswersChecked::Counted { taken: Some(_), .. } => 4,
            AnswersChecked::Counted { .. } => 3,
            AnswersChecked::Whether { .. } => 2,
        }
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
        let message = format!(
            "{REPORT_HEADING}\n{}",
            serde_json::to_string(self).expect("a report serializes")
        );
        let signature = b64(key.sign_message(message.as_bytes()).as_ref());
        SignedReport { message, signature }
    }
}

impl SignedReport {
    /// The report inside, if the text is one and the key it names signed it.
    pub fn verify(&self) -> Result<Report> {
        let body = self
            .message
            .strip_prefix(REPORT_HEADING)
            .and_then(|rest| rest.strip_prefix('\n'))
            .context("not an operator's report")?;
        let report: Report = serde_json::from_str(body).context("not an operator's report")?;
        let key: Pubkey = report
            .key
            .parse()
            .map_err(|_| anyhow!("the report's key isn't one"))?;
        let signature = unb64(&self.signature)
            .ok()
            .and_then(|bytes| solana_signature::Signature::try_from(bytes.as_slice()).ok());
        let signature = signature.context("the signature isn't one")?;
        if !signature.verify(key.as_ref(), self.message.as_bytes()) {
            bail!("the signature isn't the report's key's");
        }
        Ok(report)
    }
}

// ----- the node being followed -----

/// The followed node's `/sync` routes.
#[derive(Clone)]
pub struct Source {
    base: String,
    token: Option<String>,
    http: reqwest::Client,
}

/// What `Source::blocks` got.
enum Blocks {
    Records {
        records: Vec<BlockRecord>,
        tip: Slot,
    },
    Pruned {
        from: Slot,
    },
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

    pub(crate) async fn get(&self, path: &str) -> Result<reqwest::Response> {
        let mut request = self.http.get(format!("{}{path}", self.base));
        if let Some(token) = &self.token {
            request = request.bearer_auth(token);
        }
        // A reqwest error names the URL: fine here, the address is the user's own argument
        // and the token travels in a header.
        request
            .send()
            .await
            .with_context(|| format!("asking {}{path}", self.base))
    }

    async fn ok(&self, path: &str) -> Result<reqwest::Response> {
        let response = self.get(path).await?;
        if !response.status().is_success() {
            let status = response.status();
            return Err(self.refusal(path, status, &note(response).await));
        }
        Ok(response)
    }

    /// What to say of an answer to `path` that isn't a success: its status, and the start of
    /// what came with it.
    pub(crate) fn refusal(
        &self,
        path: &str,
        status: reqwest::StatusCode,
        said: &[u8],
    ) -> anyhow::Error {
        let said = String::from_utf8_lossy(said);
        anyhow!(
            "{}{path} answered {status}{}",
            self.base,
            if said.is_empty() {
                String::new()
            } else {
                format!(": {}", said.chars().take(200).collect::<String>())
            }
        )
    }

    /// The first `n` bytes of `path`'s answer, or all of it if it is shorter. The rest isn't read.
    pub(crate) async fn first_bytes(&self, path: &str, n: usize) -> Result<Vec<u8>> {
        let mut response = self.ok(path).await?;
        let mut out = Vec::new();
        while out.len() < n {
            let Some(chunk) = response
                .chunk()
                .await
                .with_context(|| format!("reading {}{path}", self.base))?
            else {
                break;
            };
            out.extend_from_slice(&chunk[..chunk.len().min(n - out.len())]);
        }
        Ok(out)
    }

    /// `path`'s answer, all of it, if it is a success of at most `max` bytes.
    async fn read(&self, path: &str, max: usize) -> Result<Vec<u8>> {
        let response = self.ok(path).await?;
        body(response, max)
            .await
            .with_context(|| format!("{}{path}", self.base))
    }

    pub async fn info(&self) -> Result<Info> {
        let info: Info = serde_json::from_slice(&self.read("/sync", MAX_INFO_BYTES).await?)
            .with_context(|| format!("{}/sync didn't answer as a neuron-node does", self.base))?;
        if info.version != sync::VERSION {
            bail!(
                "{} speaks version {} of this, and this neuron-node version {}",
                self.base,
                info.version,
                sync::VERSION
            );
        }
        Ok(info)
    }

    /// Download `path` to `dest` (through a `.part` file), spending `budget`. Returns the
    /// sha256 of what was written.
    pub(crate) async fn download(
        &self,
        path: &str,
        dest: &Path,
        budget: &mut u64,
    ) -> Result<String> {
        let mut response = self.ok(path).await?;
        if response.content_length().is_some_and(|len| len > *budget) {
            bail!(
                "{}{path} is {} MB, more than is left of the download limit",
                self.base,
                response.content_length().unwrap_or(0) / 1_000_000
            );
        }
        let part = PathBuf::from(format!("{}.part", dest.display()));
        let mut file = tokio::fs::File::create(&part)
            .await
            .with_context(|| format!("creating {}", part.display()))?;
        let mut sha = Sha256::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .with_context(|| format!("downloading {}{path}", self.base))?
        {
            *budget = budget.checked_sub(chunk.len() as u64).with_context(|| {
                format!(
                    "{}{path} is larger than the download limit allows",
                    self.base
                )
            })?;
            sha.update(&chunk);
            file.write_all(&chunk)
                .await
                .with_context(|| format!("writing {}", part.display()))?;
        }
        file.sync_all()
            .await
            .with_context(|| format!("syncing {}", part.display()))?;
        drop(file);
        tokio::fs::rename(&part, dest)
            .await
            .with_context(|| format!("moving {} into place", part.display()))?;
        Ok(hex::encode(sha.finalize()))
    }

    /// `POST path` with `body` and `headers`, whatever the node answers.
    pub(crate) async fn post(
        &self,
        path: &str,
        body: String,
        headers: &[(&str, &str)],
    ) -> Result<reqwest::Response> {
        let mut request = self.http.post(format!("{}{path}", self.base)).body(body);
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        if let Some(token) = &self.token {
            request = request.bearer_auth(token);
        }
        request
            .send()
            .await
            .with_context(|| format!("asking {}{path}", self.base))
    }

    /// One JSON-RPC call to the node, at `/rpc`: a site that passes it on has it there, and a node
    /// takes it at any path. Its answer may be `max` bytes.
    pub(crate) async fn rpc(
        &self,
        method: &str,
        params: serde_json::Value,
        max: usize,
    ) -> Result<serde_json::Value> {
        let mut request = self.http.post(format!("{}/rpc", self.base)).json(
            &serde_json::json!({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}),
        );
        if let Some(token) = &self.token {
            request = request.bearer_auth(token);
        }
        let response = request
            .send()
            .await
            .with_context(|| format!("asking {}/rpc", self.base))?;
        let status = response.status();
        let said = body(response, max)
            .await
            .with_context(|| format!("{}/rpc", self.base))?;
        let mut said: serde_json::Value = serde_json::from_slice(&said).map_err(|_| {
            anyhow!(
                "{}/rpc answered {status}, and not as a neuron-node's RPC does",
                self.base
            )
        })?;
        if let Some(message) = said.pointer("/error/message").and_then(|m| m.as_str()) {
            bail!(
                "{} answered {method} with: {}",
                self.base,
                message
                    .chars()
                    .filter(|c| !c.is_control())
                    .take(300)
                    .collect::<String>()
            );
        }
        match said.get_mut("result") {
            Some(result) if status.is_success() => Ok(result.take()),
            _ => bail!(
                "{}/rpc answered {status}, and not as a neuron-node's RPC does",
                self.base
            ),
        }
    }

    async fn blocks(&self, after: Slot, wait: Duration) -> Result<Blocks> {
        let path = format!("/sync/blocks?after={after}&wait={}", wait.as_millis());
        let response = self.get(&path).await?;
        if response.status() == reqwest::StatusCode::GONE {
            let said: serde_json::Value =
                serde_json::from_slice(&note(response).await).unwrap_or_default();
            return Ok(Blocks::Pruned {
                from: said.get("from").and_then(|v| v.as_u64()).unwrap_or(0),
            });
        }
        if !response.status().is_success() {
            bail!("{}{path} answered {}", self.base, response.status());
        }
        let tip = response
            .headers()
            .get(sync::TIP_HEADER)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.parse().ok())
            .unwrap_or(after);
        let body = body(response, MAX_BLOCKS_BYTES)
            .await
            .with_context(|| format!("reading blocks from {}", self.base))?;
        let records = body
            .split(|&b| b == b'\n')
            .filter(|line| !line.is_empty())
            .map(|line| {
                serde_json::from_slice::<BlockRecord>(line)
                    .context("a block from the followed node isn't a block record")
            })
            .collect::<Result<Vec<_>>>()?;
        Ok(Blocks::Records { records, tip })
    }
}

/// All of `response`'s body (after any gzip is undone), or an error once it passes `max` bytes.
pub(crate) async fn body(mut response: reqwest::Response, max: usize) -> Result<Vec<u8>> {
    let too_big = || {
        anyhow!(
            "the answer is larger than {} KB, more than a neuron-node sends",
            max >> 10
        )
    };
    if response
        .content_length()
        .is_some_and(|len| len > max as u64)
    {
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
pub(crate) async fn note(mut response: reqwest::Response) -> Vec<u8> {
    let mut out = Vec::new();
    while out.len() < MAX_NOTE_BYTES {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                out.extend_from_slice(&chunk[..chunk.len().min(MAX_NOTE_BYTES - out.len())])
            }
            _ => break,
        }
    }
    out
}

/// A path the genesis file may name: `programs/<name>` or `models/<name>`, nothing that
/// leaves the data dir.
pub(crate) fn safe_genesis_path(file: &str) -> bool {
    let name = file
        .strip_prefix("programs/")
        .or_else(|| file.strip_prefix("models/"));
    name.is_some_and(|n| {
        !n.is_empty()
            && n != "."
            && n != ".."
            && n.bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    })
}

/// Give a new data dir the chain's genesis: the files it names, each checked against its
/// sha256, then the genesis file itself, last, so that a data dir with a genesis file has
/// everything it names.
pub(crate) async fn fetch_genesis(
    source: &Source,
    info: &Info,
    data_dir: &Path,
    budget: &mut u64,
) -> Result<()> {
    let text = String::from_utf8(source.read("/sync/genesis.json", MAX_GENESIS_BYTES).await?)
        .context("the followed node's genesis file isn't text")?;
    let genesis: Genesis = serde_json::from_str(&text)
        .context("the followed node's genesis file doesn't read as one")?;
    if genesis.genesis_blockhash != info.genesis.blockhash {
        bail!(
            "the followed node's genesis file is for {}, and it says its chain is {}",
            genesis.genesis_blockhash,
            info.genesis.blockhash
        );
    }
    genesis.check("the followed node's genesis file")?;
    tokio::fs::create_dir_all(data_dir)
        .await
        .with_context(|| format!("creating {}", data_dir.display()))?;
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
        let got = source
            .download(&format!("/sync/file/{file}"), &dest, budget)
            .await?;
        if got != sha256 {
            let _ = tokio::fs::remove_file(&dest).await;
            bail!("{file} from the followed node has sha256 {got}, and its genesis file says {sha256}");
        }
        let bytes = tokio::fs::metadata(&dest)
            .await
            .map(|m| m.len())
            .unwrap_or(0);
        info!(
            "got {file}: {:.1} MB in {:.1?}, sha256 as the genesis file says",
            bytes as f64 / 1e6,
            started.elapsed()
        );
    }
    let path = data_dir.join(GENESIS_FILE);
    let tmp = data_dir.join(format!("{GENESIS_FILE}.tmp"));
    tokio::fs::write(&tmp, text.as_bytes()).await?;
    tokio::fs::OpenOptions::new()
        .write(true)
        .open(&tmp)
        .await?
        .sync_all()
        .await?;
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

/// The genesis file the followed node has now: the one it started with, and the rule changes the
/// chain has taken on since.
pub(crate) async fn their_genesis(source: &Source) -> Result<Genesis> {
    serde_json::from_slice(&source.read("/sync/genesis.json", MAX_GENESIS_BYTES).await?)
        .context("the followed node's genesis file doesn't read as one")
}

/// Gets the files of models added to the chain, one at a time, into their place in the data dir.
pub(crate) struct ModelFiles {
    source: Source,
    data_dir: PathBuf,
    /// The largest file taken.
    max_bytes: u64,
    one: tokio::sync::Mutex<()>,
}

impl ModelFiles {
    pub(crate) fn new(source: Source, data_dir: PathBuf, max_bytes: u64) -> ModelFiles {
        ModelFiles {
            source,
            data_dir,
            max_bytes,
            one: Default::default(),
        }
    }

    /// `file` is in its place after this: it was already, or it came from the followed node.
    /// Spends `budget`.
    pub(crate) async fn get(&self, file: &ModelFile, budget: &mut u64) -> Result<()> {
        let _one = self.one.lock().await;
        let dest = models::path(&self.data_dir, &file.model);
        let sha256 = hex::encode(file.sha256);
        let have = {
            let (dest, length) = (dest.clone(), file.length);
            tokio::task::spawn_blocking(move || {
                std::fs::metadata(&dest)
                    .is_ok_and(|m| m.len() == length)
                    .then(|| sha256_file(&dest))
                    .flatten()
            })
            .await?
        };
        if have.as_ref() == Some(&sha256) {
            return Ok(());
        }
        if file.length > *budget {
            bail!(
                "model {} is {:.1} MB, more than this node may download: start it with a larger --max-download-mb, or put the file at {} yourself",
                file.model,
                file.length as f64 / 1e6,
                dest.display()
            );
        }
        tokio::fs::create_dir_all(dest.parent().expect("a path in a folder")).await?;
        let started = Instant::now();
        info!(
            "getting model {} from {}: {:.1} MB",
            file.model,
            self.source.base(),
            file.length as f64 / 1e6
        );
        // Never in place before it is checked: the node takes a file that is there as the model's.
        let new = dest.with_extension("nllm.new");
        let mut most = file.length;
        let got = self
            .source
            .download(
                &format!(
                    "/sync/file/{}/{}.nllm",
                    crate::genesis::MODELS_DIR,
                    file.model
                ),
                &new,
                &mut most,
            )
            .await?;
        *budget -= file.length;
        if got != sha256 {
            let _ = tokio::fs::remove_file(&new).await;
            bail!("the file of model {} from the followed node has sha256 {got}, and the chain says {sha256}", file.model);
        }
        tokio::fs::rename(&new, &dest)
            .await
            .with_context(|| format!("moving {} into place", new.display()))?;
        let dir = dest.parent().expect("a path in a folder").to_path_buf();
        tokio::task::spawn_blocking(move || sync_dir(&dir)).await??;
        info!(
            "got model {}: {:.1} MB in {:.1?}, sha256 as the chain says",
            file.model,
            file.length as f64 / 1e6,
            started.elapsed()
        );
        Ok(())
    }

    /// Get the files of the models the chain announces, ahead of the blocks that add them, for
    /// as long as it is polled.
    async fn keep_getting(&self, node: &Node) {
        let Some(upcoming) = node.upcoming() else {
            return std::future::pending().await;
        };
        let mut left: BTreeMap<Pubkey, (Instant, String)> = BTreeMap::new();
        let mut got = BTreeSet::new();
        loop {
            for (file, from_slot) in upcoming.missing() {
                // One that is here already is being prepared, or is the announced file and isn't
                // a model this node can run, which getting it again won't change.
                let here =
                    got.contains(&file.model) && models::path(&self.data_dir, &file.model).exists();
                if here
                    || left
                        .get(&file.model)
                        .is_some_and(|(at, _)| at.elapsed() < MODELS_RETRY)
                {
                    continue;
                }
                match self.get(&file, &mut self.max_bytes.clone()).await {
                    Ok(()) => {
                        got.insert(file.model);
                    }
                    Err(e) => {
                        let why = format!("{e:#}");
                        if left.get(&file.model).is_none_or(|(_, said)| *said != why) {
                            warn!("couldn't get model {}, which goes live from slot {from_slot}: {why}; trying again every {MODELS_RETRY:?}", file.model);
                        }
                        left.insert(file.model, (Instant::now(), why));
                    }
                }
            }
            tokio::time::sleep(MODELS_EVERY).await;
        }
    }
}

/// The operator's key at `path`, made there when there is none yet.
pub(crate) fn operator_key(path: &Path) -> Result<Keypair> {
    if path.exists() {
        return read_keypair(path);
    }
    let key = Keypair::new();
    solana_keypair::write_keypair_file(&key, path)
        .map_err(|e| anyhow!("writing {}: {e}", path.display()))?;
    info!(
        "made this operator's key: {} ({})",
        key.pubkey(),
        path.display()
    );
    Ok(key)
}

/// The data dir has no block and no snapshot of its own yet.
fn is_new(data_dir: &Path) -> Result<bool> {
    Ok(snapshot::list(data_dir)?.is_empty()
        && list_archives(data_dir)?.is_empty()
        && std::fs::metadata(blocks_path(data_dir)).map_or(true, |m| m.len() == 0))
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
    files: Arc<ModelFiles>,
    accept_upgrades: bool,
    /// The followed chain's next rule change that this copy doesn't have.
    change: Option<RuleChange>,
    stop: Arc<AtomicBool>,
    /// Blocks re-executed since this start.
    pub applied: u64,
    /// The followed node's tip, as of its last answer.
    pub source_tip: Slot,
    data_dir: PathBuf,
    counted: AnswersRun,
}

impl Follower {
    /// Open the data dir, giving a new one the chain's genesis and the newest snapshot the
    /// followed node has, and restore the chain in it.
    pub async fn open(options: &FollowOptions) -> Result<Follower> {
        let source = Source::new(&options.from, options.token.clone())?;
        let info = source.info().await?;
        let data_dir = options.data_dir.clone();
        let mut budget = options.max_download_bytes;
        let files = Arc::new(ModelFiles::new(
            source.clone(),
            data_dir.clone(),
            options.max_download_bytes,
        ));

        let mut state = read_state(&data_dir)?;
        if !Genesis::path(&data_dir).exists() {
            info!(
                "new data dir {}: getting the genesis of chain {} from {}",
                data_dir.display(),
                info.genesis.blockhash,
                source.base()
            );
            fetch_genesis(&source, &info, &data_dir, &mut budget).await?;
        }
        let mut genesis = Genesis::load(&data_dir)?.context("the data dir has no genesis file")?;
        if genesis.genesis_blockhash != info.genesis.blockhash {
            bail!(
                "{} holds chain {}, and {} is chain {}: follow that one from another data dir",
                data_dir.display(),
                genesis.genesis_blockhash,
                source.base(),
                info.genesis.blockhash
            );
        }
        let theirs = their_genesis(&source).await?;
        let mut change = RuleChange::between(&genesis.upgrades, &theirs.upgrades);
        if let Some(c) = change.take_if(|_| options.accept_upgrades) {
            let tip = {
                let data_dir = data_dir.clone();
                tokio::task::spawn_blocking(move || store::last_slot(&data_dir)).await??
            };
            if let Some(taken_on) = genesis
                .taking_on(&theirs, tip)
                .context("taking on the followed chain's rule changes")?
            {
                taken_on
                    .replace(&data_dir)
                    .context("taking on the followed chain's rule changes")?;
                genesis = Genesis::load(&data_dir)?.context("the data dir has no genesis file")?;
                warn!("this copy has taken on {} from slot {}, as the followed chain has: it is recorded in {} for good", c.what, c.slot, Genesis::path(&data_dir).display());
            }
        }
        let mut given = None;
        if is_new(&data_dir)? {
            if let Some(newest) = info.snapshots.last() {
                // Under another name until everything that goes with it is here: a data dir with a
                // snapshot isn't new any more, and the next start would not get the rest.
                let incoming = snapshot::incoming(&data_dir);
                tokio::fs::create_dir_all(incoming.parent().expect("a path in a folder")).await?;
                let started = Instant::now();
                source
                    .download(
                        &format!("/sync/snapshot/{}", newest.slot),
                        &incoming,
                        &mut budget,
                    )
                    .await?;
                let checked = {
                    let incoming = incoming.clone();
                    tokio::task::spawn_blocking(move || Snapshot::read(&incoming)).await?
                };
                let models = match checked {
                    Ok(s)
                        if s.genesis_blockhash.to_string() == genesis.genesis_blockhash
                            && s.slot() == newest.slot =>
                    {
                        s.models
                    }
                    other => {
                        let _ = tokio::fs::remove_file(&incoming).await;
                        match other {
                            Ok(_) => bail!("the snapshot from the followed node is of another chain or slot than it said"),
                            Err(e) => return Err(e.context("the snapshot from the followed node")),
                        }
                    }
                };
                info!(
                    "got the snapshot at slot {}: {:.1} MB in {:.1?}",
                    newest.slot,
                    newest.bytes as f64 / 1e6,
                    started.elapsed()
                );
                for file in &models {
                    files.get(file, &mut budget).await?;
                }
                given = Some(newest.slot);
            }
            // A new copy: it has re-executed nothing before where it starts.
            let from = given.unwrap_or(0);
            let answers_from =
                (genesis.lane.is_some() && options.lane.share() != Share::None).then_some(from);
            state = Some(FollowerState {
                since: now_unix(),
                from,
                answers_from,
                answers_mode: genesis
                    .lane
                    .is_some()
                    .then(|| AnswersMode::of(options.lane.share())),
                answers_seen: 0,
                answers_run: 0,
                answers_taken: 0,
            });
            write_state(&data_dir, state.as_ref().expect("just set"))?;
            if let Some(slot) = given {
                let dest = snapshot::path(&data_dir, slot);
                tokio::fs::rename(snapshot::incoming(&data_dir), &dest)
                    .await
                    .with_context(|| format!("moving {} into place", dest.display()))?;
                let dir = dest.parent().expect("a path in a folder").to_path_buf();
                tokio::task::spawn_blocking(move || sync_dir(&dir)).await??;
            }
        }
        let mut state = match state {
            Some(state) => state,
            None => bail!(
                "{} holds a chain but no {STATE_FILE}: it isn't an operator's data dir",
                data_dir.display()
            ),
        };

        let key = operator_key(
            &options
                .key
                .clone()
                .unwrap_or_else(|| data_dir.join(KEY_FILE)),
        )?;

        let node_options = NodeOptions {
            data_dir: data_dir.clone(),
            tx_history_slots: options.tx_history_slots,
            storage: Some(options.storage.clone()),
            follows: true,
            lane: options.lane.clone(),
            rpc: options.rpc.clone(),
            ..NodeOptions::default()
        };
        let node =
            tokio::task::spawn_blocking(move || Node::open(node_options, None, None)).await??;
        if let Some(slot) = given.filter(|&slot| node.chain().slot() < slot) {
            bail!("the snapshot at slot {slot} from the followed node didn't restore: its accounts don't hash to its state root");
        }
        // Whether the answers are run again can change from one start to the next: what this
        // data dir can say of them is kept with it.
        let expects = node.chain().expects_lane();
        let mode = expects.then(|| AnswersMode::of(options.lane.share()));
        let before = match state.answers_mode {
            Some(mode) => Some(mode),
            None if state.answers_from.is_some() => Some(AnswersMode::All),
            None => expects.then_some(AnswersMode::None),
        };
        let answers_from = match (expects, node.chain().checks_answers()) {
            (true, true) if mode == before => {
                Some(state.answers_from.unwrap_or_else(|| node.chain().slot()))
            }
            (true, true) => Some(node.chain().slot()),
            _ => None,
        };
        if mode != before {
            state.answers_seen = 0;
            state.answers_run = 0;
            state.answers_taken = 0;
        }
        if answers_from != state.answers_from || mode != state.answers_mode {
            state.answers_from = answers_from;
            state.answers_mode = mode;
            write_state(&data_dir, &state)?;
        }

        let solana = match &options.solana {
            Some(solana) => match solana.chain_id.or(info.settlement.map(|s| s.chain_id)) {
                Some(chain_id) => Some(Settlement::new(&SettlementConfig::reading(
                    &solana.rpc_url,
                    chain_id,
                ))),
                None => {
                    info!("{} doesn't post checkpoints to Solana: there is nothing there to compare with", source.base());
                    None
                }
            },
            None => None,
        };
        let source_tip = info.tip.slot;
        let tip = node.chain().slot();
        node.credit_only_after(tip);
        let counted = node.chain().answers_run();
        Ok(Follower {
            node: Arc::new(node),
            state,
            source,
            key,
            solana,
            anchored: None,
            report: options.report.clone(),
            files,
            accept_upgrades: options.accept_upgrades,
            change,
            stop: Arc::new(AtomicBool::new(false)),
            applied: 0,
            source_tip,
            data_dir,
            counted,
        })
    }

    pub fn key(&self) -> Pubkey {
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
        match self
            .source
            .blocks(tip, wait)
            .await
            .map_err(FollowError::Source)?
        {
            Blocks::Records { records, tip } => {
                self.source_tip = tip;
                Ok(records)
            }
            Blocks::Pruned { from } => Err(FollowError::TooFarBehind { tip, from }),
        }
    }

    /// Re-execute `records` in order. Once it has begun a block it finishes it: asked to
    /// stop, it stops between two blocks.
    async fn apply(&mut self, mut records: Vec<BlockRecord>) -> Result<Step, FollowError> {
        if records.is_empty() {
            return Ok(Step::AtTip);
        }
        if let Some(change) = &self.change {
            records.retain(|r| r.slot < change.slot);
            if records.is_empty() {
                return Err(FollowError::NewRules(change.clone()));
            }
        }
        let mut blocks = 0;
        let mut got: Option<Pubkey> = None;
        loop {
            let lag = self.source_tip.saturating_sub(self.node.chain().slot());
            self.node.set_lag(lag);
            if self.state.answers_mode == Some(AnswersMode::Picked) {
                self.node
                    .set_credit_cap(conversation_credit(self.state.answers_seen));
            }
            let (node, stop) = (self.node.clone(), self.stop.clone());
            let (rest, ran) = tokio::task::spawn_blocking(move || {
                let mut done = 0;
                let ran = run_blocks(&node, &records, &stop, &mut done);
                records.drain(..done);
                (records, ran.map(|()| done).map_err(|e| (done, e)))
            })
            .await
            .map_err(|e| FollowError::Fatal(anyhow!("re-executing a block panicked: {e}")))?;
            records = rest;
            let done = match &ran {
                Ok(done) | Err((done, _)) => *done,
            };
            blocks += done;
            self.applied += done as u64;
            self.count_answers()?;
            match ran {
                Ok(_) if records.is_empty() => {
                    return Ok(Step::Applied {
                        blocks,
                        tip: self.node.chain().slot(),
                        source_tip: self.source_tip,
                    })
                }
                Ok(_) => return Ok(Step::Stopped),
                Err((_, NotRun::Disagrees(d))) => return Err(FollowError::Disagrees(d)),
                Err((_, NotRun::CantCheck(fault))) => return Err(FollowError::CantCheck(fault)),
                // Its file wasn't here in time. What it must be is in this copy's own state, so
                // it may come from the followed node like any other.
                Err((_, NotRun::Needs(needed))) => {
                    let model = needed.file.model;
                    if got == Some(model) {
                        // The file is the one the chain says, and it still isn't held: getting it
                        // again would change nothing.
                        return Err(match &needed.why {
                            NotReady::NotThis(why) => FollowError::Fatal(anyhow!(
                                "block {} adds model {model}, which this neuron-node can't run ({why}): update neuron-node and start again",
                                needed.slot
                            )),
                            NotReady::NotNow(_) => FollowError::Source(anyhow!("{needed}")),
                        });
                    }
                    warn!("{needed}. Getting it from the followed node");
                    let fetched = self
                        .files
                        .get(&needed.file, &mut self.files.max_bytes.clone())
                        .await;
                    fetched
                        .with_context(|| {
                            format!("block {} can't be run without model {model}", needed.slot)
                        })
                        .map_err(FollowError::Source)?;
                    got = Some(model);
                }
            }
        }
    }

    fn count_answers(&mut self) -> Result<(), FollowError> {
        let now = self.node.chain().answers_run();
        if now == self.counted {
            return Ok(());
        }
        self.state.answers_seen += now.seen - self.counted.seen;
        self.state.answers_taken += now.taken - self.counted.taken;
        self.state.answers_run += now.credited - self.counted.credited;
        self.counted = now;
        write_state(&self.data_dir, &self.state).map_err(FollowError::Fatal)
    }

    /// Ask the followed node whether the chain has a rule change this copy doesn't have.
    async fn look_for_changes(&mut self) -> Result<()> {
        let theirs = their_genesis(&self.source).await?;
        let change = RuleChange::between(&self.node.chain().genesis.upgrades, &theirs.upgrades);
        if change != self.change {
            if let (Some(c), false) = (&change, self.accept_upgrades) {
                warn!("{c}");
            }
            self.change = change;
        }
        Ok(())
    }

    /// Read the chain's newest checkpoint from Solana and compare it with this node's block.
    /// `None` without `--solana-rpc`, or when the chain isn't registered there.
    pub async fn check_solana(&mut self) -> Result<Option<Checkpoint>> {
        let Some(solana) = &self.solana else {
            return Ok(None);
        };
        let Some(state) = solana.fetch_state().await? else {
            return Ok(None);
        };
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
            Some(d) => chain
                .header(d.slot.saturating_sub(1))
                .unwrap_or_else(|| chain.tip()),
            None => chain.tip(),
        };
        let answers = chain
            .has_lane()
            .then(|| AnswersChecked::of(&self.state, &chain.taken_as_recorded()));
        let fault = match disagreement {
            Some(_) => None,
            None => chain.fault().map(Fault::told),
        };
        let v = match disagreement.is_some() || fault.is_some() {
            true => TROUBLE_VERSION,
            false => answers.as_ref().map_or(1, AnswersChecked::version),
        };
        Report {
            v,
            genesis: chain.genesis_hash().to_string(),
            key: self.key.pubkey().to_string(),
            slot: header.slot,
            blockhash: header.blockhash.to_string(),
            state_root: hex::encode(header.state_root),
            since: self.state.since,
            from: self.state.from,
            checked: header.slot.saturating_sub(self.state.from),
            solana: self.anchored,
            disagrees: disagreement.map(Disagreement::told),
            fault,
            answers,
            software: sync::software(),
            at: now_unix(),
        }
        .sign(&self.key)
    }

    pub async fn send_report(&self, report: &SignedReport) -> Result<()> {
        let Some(options) = &self.report else {
            return Ok(());
        };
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
        let said: serde_json::Value =
            serde_json::from_slice(&note(response).await).unwrap_or_default();
        if said.get("ok").and_then(|v| v.as_bool()) == Some(true) && status.is_success() {
            return Ok(());
        }
        if matches!(
            status,
            reqwest::StatusCode::NOT_FOUND | reqwest::StatusCode::METHOD_NOT_ALLOWED
        ) || said.get("jsonrpc").is_some()
            || said.is_null()
        {
            return Err(anyhow!(NobodyCollects(options.to.clone())));
        }
        let why = said
            .get("message")
            .and_then(|v| v.as_str())
            .map(|m| m.chars().take(200).collect::<String>());
        bail!(
            "{} answered {status}{}",
            options.to,
            why.map_or(String::new(), |w| format!(": {w}"))
        )
    }

    /// Follow until `shutdown` resolves, a block disagrees, or the followed node can no
    /// longer give the next block. Saves a snapshot on the way out. After `Ended::TakeOn` the
    /// data dir can be opened again, but whatever else holds this `node` (a server) has to let
    /// go of it: the chain in its memory may have run a block by the old rules.
    pub async fn run(
        mut self,
        shutdown: impl Future<Output = ()> + Send + 'static,
    ) -> Result<Ended> {
        let (files, node) = (self.files.clone(), self.node.clone());
        let ended = tokio::select! {
            ended = self.follow(shutdown) => ended,
            _ = files.keep_getting(&node) => unreachable!("it doesn't end"),
        };
        if matches!(ended, Ok(Ended::TakeOn(_))) {
            // The data dir is about to be opened again: nothing may still be at work in it.
            tokio::task::spawn_blocking(move || node.wait_for_upkeep()).await?;
        }
        ended
    }

    async fn follow(
        &mut self,
        shutdown: impl Future<Output = ()> + Send + 'static,
    ) -> Result<Ended> {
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
            match (self.node.chain().expects_lane(), self.state.answers_from) {
                (false, _) => String::new(),
                (true, Some(from)) if self.state.answers_mode == Some(AnswersMode::Picked) => format!(
                    ", and the answers from slot {} checked as far as it can (a secret share, every one while it keeps up)",
                    from + 1
                ),
                (true, Some(from)) => format!(", and every answer from slot {} run again", from + 1),
                (true, None) => ". Answers are taken as recorded, NOT run again (--check-answers none), and the reports say so".to_string(),
            }
        );
        let started = Instant::now();
        let mut said = Instant::now();
        let mut solana_checked: Option<Instant> = None;
        let mut reported: Option<Instant> = None;
        let mut failing: Option<String> = None;
        let mut backoff = Duration::from_secs(1);
        let mut unable: Option<Fault> = None;
        let mut pause = CANT_CHECK_RETRY;
        if let Some(change) = &self.change {
            warn!("{change}");
        }
        let mut rules_read = Instant::now();
        let outcome = loop {
            if self.stop.load(Ordering::Relaxed) {
                break Ok(Ended::Stopped);
            }
            if let Some(change) = self.change.as_ref().filter(|_| self.accept_upgrades) {
                break Ok(Ended::TakeOn(change.clone()));
            }
            // Waiting for the next block ends at once when asked to stop; a block being
            // re-executed is finished first.
            let fetched = tokio::select! {
                fetched = self.fetch(TIP_WAIT) => fetched,
                _ = stopped.wait_for(|stop| *stop) => break Ok(Ended::Stopped),
            };
            let stepped = match fetched {
                Ok(records) => self.apply(records).await,
                Err(e) => Err(e),
            };
            match stepped {
                Ok(Step::Stopped) => break Ok(Ended::Stopped),
                Ok(_) => {
                    if failing.take().is_some() {
                        info!("{} is answering again", self.source.base());
                    }
                    backoff = Duration::from_secs(1);
                    pause = CANT_CHECK_RETRY;
                    let fault = self.node.chain().fault().cloned();
                    reported.take_if(|_| fault.is_some() && unable.is_none());
                    if unable.is_some() && fault.is_none() {
                        info!("this machine can check answers again");
                    }
                    unable = fault;
                }
                Err(FollowError::CantCheck(fault)) => {
                    if unable.as_ref() != Some(&fault) {
                        warn!("{fault}. Trying again until it can");
                        reported.take_if(|_| unable.is_none());
                        unable = Some(fault);
                    }
                    self.report_if_due(&mut reported).await;
                    tokio::select! {
                        _ = tokio::time::sleep(pause) => {}
                        _ = stopped.wait_for(|stop| *stop) => break Ok(Ended::Stopped),
                    }
                    pause = (pause * 2).min(CANT_CHECK_RETRY_MOST);
                    continue;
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
                    // A rule change that came too fast to be heard of: the block was run under
                    // the old rules, which says nothing about it.
                    if self.look_for_changes().await.is_ok() {
                        if let Some(change) = self.change.clone().filter(|c| c.slot <= d.slot) {
                            break match self.accept_upgrades {
                                // The block it ran its own way is in memory only.
                                true => return Ok(Ended::TakeOn(change)),
                                false => Err(anyhow!("{change}. (Run under the old rules, {d})")),
                            };
                        }
                    }
                    let report = self.report(Some(&d));
                    if let Err(e) = self.send_report(&report).await {
                        warn!("couldn't send the report of it: {e:#}");
                    }
                    break Err(anyhow!("{d}"));
                }
                Err(e) => break Err(anyhow!("{e}")),
            }
            if rules_read.elapsed() >= RULES_EVERY {
                rules_read = Instant::now();
                // The followed node not answering is said where its blocks are asked for.
                let _ = self.look_for_changes().await;
            }
            let tip = self.node.chain().slot();
            let caught_up = tip >= self.source_tip;
            if self.solana.is_some()
                && caught_up
                && solana_checked.is_none_or(|at| at.elapsed() >= SOLANA_EVERY)
            {
                solana_checked = Some(Instant::now());
                let before = self.anchored;
                match self.check_solana().await {
                    Ok(Some(Checkpoint::Matches { slot })) if before != Some(slot) => {
                        info!("the checkpoint at slot {slot} on Solana matches this node's block")
                    }
                    Ok(Some(Checkpoint::Differs {
                        slot,
                        solana,
                        mine,
                        roots,
                    })) => {
                        let d = Disagreement {
                            slot,
                            details: vec![Difference::new(
                                roots,
                                format!(
                                    "the checkpoint on Solana says {solana}; this node has {mine}"
                                ),
                            )],
                        };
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
            if caught_up {
                self.report_if_due(&mut reported).await;
            }
            if said.elapsed() >= SAY_EVERY {
                said = Instant::now();
                let behind = self.source_tip.saturating_sub(tip);
                info!(
                    "slot {tip}{}: {} blocks re-executed in {:.0?}{}, all as recorded{}",
                    if behind > 0 {
                        format!(", {behind} behind")
                    } else {
                        String::new()
                    },
                    self.applied,
                    started.elapsed(),
                    self.answers_run(),
                    self.anchored.map_or(String::new(), |slot| format!(
                        "; Solana's checkpoint at slot {slot} matched"
                    ))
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
            info!(
                "stopped at slot {}: {} blocks re-executed since this start{}, all as recorded",
                self.node.chain().slot(),
                self.applied,
                self.answers_run()
            );
        }
        outcome
    }

    async fn report_if_due(&mut self, reported: &mut Option<Instant>) {
        let Some(every) = self.report.as_ref().map(|r| r.every) else {
            return;
        };
        if reported.is_some_and(|at| at.elapsed() < every) {
            return;
        }
        *reported = Some(Instant::now());
        let report = self.report(None);
        match self.send_report(&report).await {
            Ok(()) => info!("reported slot {}", self.node.chain().slot()),
            Err(e) if e.downcast_ref::<NobodyCollects>().is_some() => {
                info!("{e}: carrying on without reports");
                self.report = None;
            }
            Err(e) => warn!("couldn't report: {e:#}"),
        }
    }

    /// For the log: the answers run again since this start, on a chain that runs them.
    fn answers_run(&self) -> String {
        let chain = self.node.chain();
        if !chain.checks_answers() {
            return String::new();
        }
        let run = chain.answers_run();
        format!(
            " with {} answers ({} positions) run again",
            run.answers, run.positions
        )
    }
}

/// Why a block wasn't run through.
enum NotRun {
    Disagrees(Disagreement),
    CantCheck(Fault),
    Needs(ModelNeeded),
}

/// Re-execute `records` in order, counting them in `done`, until one can't be or `stop`.
fn run_blocks(
    node: &Node,
    records: &[BlockRecord],
    stop: &AtomicBool,
    done: &mut usize,
) -> Result<(), NotRun> {
    for record in records {
        if stop.load(Ordering::Relaxed) {
            break;
        }
        node.hold_models(record).map_err(NotRun::Needs)?;
        node.apply(record).map_err(|e| match e {
            NotReplayed::Differs(m) => NotRun::Disagrees(Disagreement {
                slot: m.slot,
                details: m.details,
            }),
            NotReplayed::Fault(fault) => NotRun::CantCheck(fault),
        })?;
        *done += 1;
    }
    Ok(())
}

fn read_state(data_dir: &Path) -> Result<Option<FollowerState>> {
    let path = data_dir.join(STATE_FILE);
    match std::fs::read(&path) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .with_context(|| format!("reading {}", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e).with_context(|| format!("reading {}", path.display())),
    }
}

fn write_state(data_dir: &Path, state: &FollowerState) -> Result<()> {
    let path = data_dir.join(STATE_FILE);
    let tmp = data_dir.join(format!("{STATE_FILE}.tmp"));
    std::fs::write(&tmp, serde_json::to_vec(state)?)
        .with_context(|| format!("writing {}", tmp.display()))?;
    std::fs::rename(&tmp, &path).with_context(|| format!("replacing {}", path.display()))?;
    sync_dir(data_dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_genesis_file_can_only_name_files_in_its_two_folders() {
        for ok in [
            "programs/978xckFS.so",
            "models/85exBgCA.nllm",
            "models/a-b_c.1",
        ] {
            assert!(safe_genesis_path(ok), "{ok}");
        }
        for bad in [
            "",
            "programs/",
            "programs/..",
            "programs/../x",
            "models/a/b",
            "../models/x",
            "/etc/passwd",
            "snapshots/x",
            "models/a b",
            "programs\\x",
            "models/.",
        ] {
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
            fault: None,
            answers: None,
            software: "neuron-node 0.1.0".into(),
            at: 1_797_000_600,
        };
        let signed = report.sign(&key);
        assert_eq!(
            signed.message,
            "Neuron Network: an operator's report\n{\"v\":1,\"genesis\":\"2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B\",\"key\":\"GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB\",\"slot\":1200,\"blockhash\":\"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin\",\"stateRoot\":\"abababababababababababababababababababababababababababababababab\",\"since\":1797000000,\"from\":1000,\"checked\":200,\"solana\":1050,\"software\":\"neuron-node 0.1.0\",\"at\":1797000600}"
        );
        assert_eq!(signed.signature, "3vC4pHkNnjjdbZe3qMpxeoarG24kkTOwD+XSl8asdLAc40MBoyjEpEECHPBETLlrVmvCWdi72Cf7I/ilPqa9DA==");
        assert!(signed
            .message
            .starts_with("Neuron Network: an operator's report\n{"));
        assert_eq!(signed.verify().unwrap(), report);

        // Another key's signature, or a changed report, doesn't verify.
        let other = Report {
            key: Keypair::new_from_array([8; 32]).pubkey().to_string(),
            ..report.clone()
        };
        let forged = SignedReport {
            message: other.sign(&key).message,
            signature: signed.signature.clone(),
        };
        assert!(forged.verify().is_err());
        let changed = SignedReport {
            message: signed.message.replace("\"slot\":1200", "\"slot\":1201"),
            signature: signed.signature.clone(),
        };
        assert!(changed.verify().is_err());
        let bare = SignedReport {
            message: signed
                .message
                .trim_start_matches(REPORT_HEADING)
                .trim_start()
                .to_string(),
            signature: signed.signature,
        };
        assert!(bare.verify().is_err());

        // On a chain with the model lane: version 3, which says how many answers were seen and
        // how many were run again. apps/api/operators/reports/tests/operators.test.ts checks this pair too.
        let lane = Report {
            v: 3,
            solana: None,
            answers: Some(AnswersChecked::Counted {
                mode: AnswersMode::Picked,
                from: Some(1_100),
                seen: 81_200,
                run: 4_060,
                taken: None,
                recorded: vec![],
            }),
            ..report.clone()
        };
        let signed = lane.sign(&key);
        assert_eq!(
            signed.message,
            "Neuron Network: an operator's report\n{\"v\":3,\"genesis\":\"2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B\",\"key\":\"GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB\",\"slot\":1200,\"blockhash\":\"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin\",\"stateRoot\":\"abababababababababababababababababababababababababababababababab\",\"since\":1797000000,\"from\":1000,\"checked\":200,\"answers\":{\"mode\":\"picked\",\"from\":1100,\"seen\":81200,\"run\":4060},\"software\":\"neuron-node 0.1.0\",\"at\":1797000600}"
        );
        assert_eq!(signed.signature, "Aj8JKqLr3m+/xyCeAmjbQ19JFC3gkbv/hWTy8w04Na0hMkK8StitkmlyLpRNvrzGC1vJYecvAiWTAnqZlOzABQ==");
        assert_eq!(signed.verify().unwrap(), lane);
        let state = FollowerState {
            since: 0,
            from: 1_000,
            answers_from: Some(1_100),
            answers_mode: Some(AnswersMode::Picked),
            answers_seen: 10_000,
            answers_run: 1_234,
            answers_taken: 0,
        };
        assert_eq!(
            AnswersChecked::of(&state, &[]),
            AnswersChecked::Counted {
                mode: AnswersMode::Picked,
                from: Some(1_100),
                seen: 10_000,
                run: 1_000,
                taken: None,
                recorded: vec![],
            }
        );
        let every = FollowerState {
            answers_mode: Some(AnswersMode::All),
            answers_run: 10_000,
            ..state
        };
        assert_eq!(
            AnswersChecked::of(&every, &[]),
            AnswersChecked::Counted {
                mode: AnswersMode::All,
                from: Some(1_100),
                seen: 10_000,
                run: 10_000,
                taken: None,
                recorded: vec![],
            }
        );
        let trusted = Report {
            answers: Some(AnswersChecked::Counted {
                mode: AnswersMode::None,
                from: None,
                seen: 7,
                run: 0,
                taken: None,
                recorded: vec![],
            }),
            ..lane
        };
        assert!(trusted
            .sign(&key)
            .message
            .contains("\"answers\":{\"mode\":\"none\",\"seen\":7,\"run\":0},"));

        // Version 4 counts the answers taken as recorded for want of room apart from `seen`, so
        // `all` still runs every answer it counts as seen, and names the models taken as recorded
        // now. Version 3, which never has them, still reads, and versions 2 and 3 are what the
        // others are.
        let model = Pubkey::new_from_array([7; 32]);
        let short = FollowerState {
            answers_taken: 4_000,
            ..every
        };
        let named = AnswersChecked::of(&short, &[model]);
        assert_eq!(named.version(), 4);
        assert_eq!(AnswersChecked::of(&every, &[]).version(), 3);
        // After a start where the model fits again, the answers taken before are still counted.
        assert_eq!(
            AnswersChecked::of(&short, &[]),
            AnswersChecked::Counted {
                mode: AnswersMode::All,
                from: Some(1_100),
                seen: 10_000,
                run: 10_000,
                taken: Some(4_000),
                recorded: vec![],
            }
        );
        // Taking every answer as recorded is version 3's `none`, whatever was taken before.
        let trusting = FollowerState {
            answers_mode: Some(AnswersMode::None),
            ..short
        };
        assert_eq!(AnswersChecked::of(&trusting, &[model]).version(), 3);
        assert_eq!(
            AnswersChecked::Whether {
                checked: true,
                from: Some(1)
            }
            .version(),
            2
        );
        let four = Report {
            v: 4,
            answers: Some(named),
            ..trusted
        };
        let signed = four.sign(&key);
        assert!(signed.message.contains(&format!(
            "\"answers\":{{\"mode\":\"all\",\"from\":1100,\"seen\":10000,\"run\":10000,\"taken\":4000,\"recorded\":[\"{model}\"]}},"
        )));
        assert_eq!(signed.verify().unwrap(), four);
    }

    #[test]
    fn every_rule_change_a_genesis_can_have_is_one_a_follower_hears_of() {
        let every = Upgrades {
            post_quantum_keys: Some(5),
            big_models: Some(5),
            wide_models: Some(5),
            model_lane: Some(5),
            answer_levels: Some(5),
        };
        let serde_json::Value::Object(fields) = serde_json::to_value(every).unwrap() else {
            panic!("upgrades are an object")
        };
        for (field, slot) in fields {
            let theirs: Upgrades =
                serde_json::from_value(serde_json::json!({ field.clone(): slot })).unwrap();
            let change = RuleChange::between(&Upgrades::default(), &theirs);
            assert_eq!(change.map(|c| c.slot), Some(5), "{field}");
        }
    }
}
