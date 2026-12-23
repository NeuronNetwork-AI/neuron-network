//! `neuron-node write`: an operator's machine that writes answers for a node
//! (docs/outside-cards.md). The node's end is `crate::outside`.
//!
//! The machine calls the node, never the other way round, so it works from behind a home router.
//! It asks for requests when a card is free, writes their answers with the same engine the node
//! runs, and sends them back signed with the operator's key. A request is a conversation as it
//! waits on the chain and nothing else, so the machine needs the chain's models and no copy of
//! the chain.
//!
//! - **Writing.** One call for work is open at a time. What it brings is shared out over the
//!   cards that are free, at most `lane::MAX_BATCH` requests to a card. Words go to the node as
//!   they are written, and each answer when it is whole.
//! - **Starting.** A model that doesn't fit in this machine's free memory, or on its cards, is
//!   left out and said so, before it is loaded. Each card is then checked with each model
//!   against the check's right answers (`lane::card_reference`): kept from an earlier start, or
//!   fetched from the node (`/sync/check/<model>`), or worked out here on the processor when the
//!   node doesn't serve them. A card that fails, or takes too long over a step, isn't used.
//! - **Being checked.** The node reads every answer again on its own cards. Each of its replies
//!   says how many of this key's answers were right, late and wrong, and the machine says so when
//!   that changes. A key that has used up its chances gets no more work, and the machine stops.
//! - **Leaving.** Told to finish, it asks for no more, sends what it is writing, and tells the
//!   node it holds nothing, so that a request it never got goes to another card at once. A
//!   machine that just stops says nothing: what it had goes to another card when its time is up.

use {
    crate::{
        config::LaneConfig,
        follow::{self, fetch_genesis, operator_key, ModelFiles, Source, KEY_FILE},
        genesis::{Genesis, MODELS_DIR},
        lane::{card_reference, ModelCopy, Request, RequestKey, Runner, MAX_BATCH},
        memory::{self, CardsMemory, Needs},
        models::ModelFile,
        outside::{
            Answers, CheckRecord, Checked, CheckedRecord, Given, Join, Joined, Named, Received,
            Seen, Signed, Standing, Take, Words, WordsRecord, ANSWERS, CHECKED, JOIN, KEY_HEADER,
            MAX_WAIT_MS, SIGNATURE_HEADER, TAKE, WORDS,
        },
        store::AnswerRecord,
        util::parse_hex32,
    },
    anyhow::{anyhow, bail, Context, Result},
    log::{debug, error, info, warn},
    neuron_llm_core::layout::MODEL_HEADER,
    neuron_llm_engine::{
        card_check::RunsModel,
        check::Spec,
        pool::{self, Place},
        reference::Reference,
        Options,
    },
    neuron_sequencer::{added::model_address, lane::Answer},
    serde::{de::DeserializeOwned, Deserialize, Serialize},
    serde_json::json,
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    std::{
        collections::{BTreeMap, HashSet},
        path::{Path, PathBuf},
        str::FromStr,
        sync::{Arc, Mutex},
        time::{Duration, Instant},
    },
    tokio::{
        sync::{mpsc, watch, OwnedSemaphorePermit, Semaphore},
        task::JoinSet,
    },
};

/// How often the words written since the last time go to the node.
const WORDS_EVERY: Duration = Duration::from_millis(250);
/// How long to wait before asking again after a call that didn't get through.
const RETRY_AFTER: Duration = Duration::from_secs(5);
/// How often to ask a node that doesn't list this machine's key yet.
const UNLISTED_EVERY: Duration = Duration::from_secs(30);
/// How many times a batch's answers are sent before they are given up.
const ANSWER_TRIES: u32 = 5;
/// The most of a node's reply that is read: a call for work brings at most `lane::MAX_HELD`
/// conversations.
const MAX_REPLY_BYTES: usize = 64 << 20;
/// How often to ask again for a model's right answers that the node is working out.
const ANSWERS_AGAIN_EVERY: Duration = Duration::from_secs(15);

#[derive(Debug, Clone)]
pub struct WriteOptions {
    /// The node to write for: its RPC address, or a site that passes /sync and /rpc on.
    pub from: String,
    /// That node's `rpc_auth_token`, if it has one.
    pub token: Option<String>,
    /// Where the chain's genesis files, the models and the operator's key are kept.
    pub data_dir: PathBuf,
    /// The operator's keypair. `None`: `operator-key.json` in the data dir, made on the first
    /// start.
    pub key: Option<PathBuf>,
    /// The most a new data dir may download, and the largest model fetched later.
    pub max_download_bytes: u64,
    /// Where this machine's engine runs, as `[lane]` says it for a node.
    pub lane: LaneConfig,
    pub models: Option<Vec<Pubkey>>,
    /// The memory this machine has free, said here instead of asked of the system.
    #[cfg(feature = "test-hooks")]
    pub fake_free_memory: Option<u64>,
    #[cfg(feature = "test-hooks")]
    pub fake_cards_memory: Option<CardsMemory>,
}

impl WriteOptions {
    fn free_memory(&self) -> Option<u64> {
        #[cfg(feature = "test-hooks")]
        if let Some(free) = self.fake_free_memory {
            return Some(free);
        }
        memory::free()
    }

    fn engine_options(&self) -> Options {
        Options {
            max_rows: self.lane.max_rows,
        }
    }
}

/// Where a writer's card check got a model's right answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnswersFrom {
    /// Kept in its data dir from an earlier start.
    Kept,
    /// Fetched from the node.
    Node,
    /// Worked out on this machine's processor, as the node doesn't serve them.
    Here,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChainModel {
    pub model: Pubkey,
    pub bytes: Option<u64>,
    /// Where its file is in a data dir, and under the node's `/sync/file/`.
    pub path: String,
    file: Option<ModelFile>,
}

fn choose<'a>(
    live: &'a [ChainModel],
    named: Option<&[Pubkey]>,
) -> Result<(Vec<&'a ChainModel>, Vec<&'a ChainModel>)> {
    let Some(named) = named else {
        return Ok((live.iter().collect(), Vec::new()));
    };
    let missing: Vec<String> = named
        .iter()
        .filter(|n| !live.iter().any(|m| m.model == **n))
        .map(|n| n.to_string())
        .collect();
    if !missing.is_empty() {
        bail!(
            "not models of this chain: {} (the chain has {})",
            missing.join(", "),
            live.iter()
                .map(|m| m.model.to_string())
                .collect::<Vec<_>>()
                .join(", ")
        );
    }
    Ok(live.iter().partition(|m| named.contains(&m.model)))
}

async fn live_models(source: &Source, genesis: &Genesis) -> Result<Vec<ChainModel>> {
    let live = source
        .rpc("getLaneModels", json!([]), MAX_REPLY_BYTES)
        .await
        .context("asking the node for the chain's models")?;
    #[derive(Deserialize)]
    struct Live {
        model: String,
        sha256: Option<String>,
        length: Option<u64>,
    }
    let live: Vec<Live> = serde_json::from_value(live["value"]["live"].clone())
        .context("the node's list of models")?;
    let mut models = Vec::new();
    for m in &live {
        let model =
            Pubkey::from_str(&m.model).map_err(|_| anyhow!("{:?} isn't a model", m.model))?;
        if let (Some(sha256), Some(length)) = (&m.sha256, m.length) {
            let sha256 = parse_hex32(sha256)?;
            if model_address(&sha256) != model {
                bail!("the node says model {model} has a file whose hash gives another address");
            }
            models.push(ChainModel {
                model,
                bytes: Some(length),
                path: format!("{MODELS_DIR}/{model}.nllm"),
                file: Some(ModelFile {
                    model,
                    sha256,
                    length,
                }),
            });
        } else {
            let at_genesis = genesis.models.iter().find(|g| g.address == m.model);
            let bytes = at_genesis
                .map(|g| g.parts.iter().map(|p| *p as u64).sum::<u64>())
                .filter(|total| *total > 0);
            models.push(ChainModel {
                model,
                bytes,
                path: at_genesis.map_or(format!("{MODELS_DIR}/{model}.nllm"), |g| g.file.clone()),
                file: None,
            });
        }
    }
    Ok(models)
}

pub async fn chain_models(options: &WriteOptions) -> Result<Vec<ChainModel>> {
    let source = Source::new(&options.from, options.token.clone())?;
    let (genesis, _) = reach(&source, options).await?;
    live_models(&source, &genesis).await
}

/// The first bytes of a model's file: from the data dir when it is there, else from the node.
async fn header(source: &Source, data_dir: &Path, m: &ChainModel) -> Option<Vec<u8>> {
    let local = memory::header_of(&data_dir.join(&m.path));
    if local.is_some() {
        return local;
    }
    let path = format!("/sync/file/{}", m.path);
    source.first_bytes(&path, MODEL_HEADER).await.ok()
}

/// Every model of the chain, with what it needs on this machine (`--list-models`).
pub async fn list_models(options: &WriteOptions) -> Result<Vec<(ChainModel, Needs)>> {
    let source = Source::new(&options.from, options.token.clone())?;
    let (genesis, _) = reach(&source, options).await?;
    let places = places(options)?;
    let mut listed = Vec::new();
    for m in live_models(&source, &genesis).await? {
        let header = header(&source, &options.data_dir, &m).await;
        let needs = memory::needs(
            m.bytes.unwrap_or(0),
            header.as_deref(),
            &places,
            options.engine_options(),
            options.free_memory(),
        );
        listed.push((m, needs));
    }
    Ok(listed)
}

fn places(options: &WriteOptions) -> Result<Vec<Place>> {
    let cards = options.lane.cards.as_deref().unwrap_or("processor");
    pool::places_here(cards).map_err(|e| anyhow!("cards {cards:?}: {e}"))
}

/// What model `m`, whose file is in the data dir, needs on this machine now.
fn needs_here(options: &WriteOptions, places: &[Place], m: &ChainModel) -> Needs {
    let file = options.data_dir.join(&m.path);
    let length = std::fs::metadata(&file).map(|f| f.len()).ok().or(m.bytes);
    memory::needs(
        length.unwrap_or(0),
        memory::header_of(&file).as_deref(),
        places,
        options.engine_options(),
        options.free_memory(),
    )
}

/// Model `model`'s right answers from the node, if it serves them. While it is working them out
/// it is asked again every `ANSWERS_AGAIN_EVERY`, up to the time it has to work them out.
async fn answers_from_node(
    source: &Source,
    model: &Pubkey,
    specs: &[Spec],
) -> Result<Reference, String> {
    let path = format!("/sync/check/{model}");
    let asked = Instant::now();
    loop {
        let response = source.get(&path).await.map_err(|e| format!("{e:#}"))?;
        match response.status() {
            reqwest::StatusCode::OK => {
                let said = follow::body(response, MAX_REPLY_BYTES)
                    .await
                    .map_err(|e| format!("{e:#}"))?;
                return card_reference::accept(&said, model, specs)
                    .map_err(|why| format!("the node's answers can't be used: {why}"));
            }
            reqwest::StatusCode::ACCEPTED if asked.elapsed() < card_reference::WORK_OUT_LIMIT => {
                info!(
                    "model {model}: the node is working out the card check's answers ({:.0?} so far); asking again in {ANSWERS_AGAIN_EVERY:?}",
                    asked.elapsed()
                );
                tokio::time::sleep(ANSWERS_AGAIN_EVERY).await;
            }
            reqwest::StatusCode::ACCEPTED => {
                return Err(format!(
                    "the node was still working out the card check's answers after {:?}",
                    card_reference::WORK_OUT_LIMIT
                ))
            }
            reqwest::StatusCode::NOT_FOUND => {
                return Err(
                    "the node doesn't serve the card check's answers (an older neuron-node)".into(),
                )
            }
            status => {
                let said = follow::note(response).await;
                return Err(format!("{:#}", source.refusal(&path, status, &said)));
            }
        }
    }
}

/// Model `model`'s right answers for the card check, and where they came from: kept here from
/// an earlier start, from the node, or worked out on this machine's processor. Whatever isn't
/// kept yet is kept for the next start.
async fn right_answers(
    source: &Source,
    runner: &Arc<Runner>,
    data_dir: &Path,
    model: Pubkey,
) -> Result<(Reference, AnswersFrom), String> {
    let read = {
        let runner = runner.clone();
        tokio::task::spawn_blocking(move || runner.model(&model))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?
    };
    let specs = card_reference::specs_of(read);
    match card_reference::read(data_dir, &model, &specs) {
        Some(Ok(kept)) => return Ok((kept, AnswersFrom::Kept)),
        Some(Err(why)) => warn!(
            "model {model}: the card check's answers kept in {} can't be used ({why}), so they are got again",
            card_reference::path(data_dir, &model).display()
        ),
        None => {}
    }
    let (reference, from) = match answers_from_node(source, &model, &specs).await {
        Ok(reference) => (reference, AnswersFrom::Node),
        Err(why) => {
            info!("model {model}: {why}; working the card check's answers out on this machine's processor instead");
            let runner = runner.clone();
            let worked = tokio::task::spawn_blocking(move || {
                runner.work_out_answers(&model, card_reference::WORK_OUT_LIMIT)
            });
            (worked.await.map_err(|e| e.to_string())??, AnswersFrom::Here)
        }
    };
    if let Err(e) = card_reference::keep(data_dir, &model, &reference) {
        warn!("model {model}: the card check's answers couldn't be kept for the next start: {e}");
    }
    Ok((reference, from))
}

async fn reach(source: &Source, options: &WriteOptions) -> Result<(Genesis, u64)> {
    let info = source.info().await?;
    let data_dir = options.data_dir.clone();
    let mut budget = options.max_download_bytes;
    if !Genesis::path(&data_dir).exists() {
        info!(
            "new data dir {}: getting the genesis of chain {} from {}",
            data_dir.display(),
            info.genesis.blockhash,
            source.base()
        );
        fetch_genesis(source, &info, &data_dir, &mut budget).await?;
    }
    let genesis = Genesis::load(&data_dir)?.context("the data dir has no genesis file")?;
    if genesis.genesis_blockhash != info.genesis.blockhash {
        bail!(
            "{} holds chain {}, and {} is chain {}: write for that one from another data dir",
            data_dir.display(),
            genesis.genesis_blockhash,
            source.base(),
            info.genesis.blockhash
        );
    }
    Ok((genesis, budget))
}

impl ChainModel {
    pub fn size(&self) -> String {
        self.bytes.map_or("size unknown".to_string(), |b| {
            format!("{:.1} MB", b as f64 / 1e6)
        })
    }
}

/// What a writer is asked to do.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pace {
    Write,
    /// Take no more work, and send what is being written.
    Finish,
    /// Leave now. What was in hand goes to another card once its time is up.
    Stop,
}

/// A call the node didn't take.
#[derive(Debug, thiserror::Error)]
pub enum CallError {
    /// It refused, and said why: `error` is the reason's name (`crate::outside`). The same call
    /// would be refused again.
    #[error("{message}")]
    Refused {
        status: u16,
        error: String,
        message: String,
    },
    /// It didn't get through, or whatever stands before the node was busy or down: worth
    /// another try.
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

/// A node's `/sync/work` routes, called with an operator's key.
pub struct Client {
    source: Source,
    key: Keypair,
    /// The chain: its genesis blockhash.
    genesis: String,
}

impl Client {
    pub fn new(source: Source, key: Keypair, genesis: &str) -> Client {
        Client {
            source,
            key,
            genesis: genesis.to_string(),
        }
    }

    pub fn key(&self) -> Pubkey {
        self.key.pubkey()
    }

    /// Signs `call` and sends it. `None`: the node took it and had nothing to say.
    pub(crate) async fn call<T: Serialize, R: DeserializeOwned>(
        &self,
        path: &str,
        heading: &str,
        call: T,
    ) -> Result<Option<R>, CallError> {
        let (body, signature) = Signed::new(&self.genesis, call).sign(heading, &self.key);
        let key = self.key.pubkey().to_string();
        let response = self
            .source
            .post(
                path,
                body,
                &[
                    (KEY_HEADER, key.as_str()),
                    (SIGNATURE_HEADER, signature.as_str()),
                ],
            )
            .await?;
        let status = response.status();
        if status == reqwest::StatusCode::NO_CONTENT {
            return Ok(None);
        }
        if !status.is_success() {
            #[derive(Deserialize)]
            struct Said {
                error: String,
                message: String,
            }
            let said = follow::note(response).await;
            // Too many calls at once, or a server in front that can't reach the node, passes.
            let passes =
                status == reqwest::StatusCode::TOO_MANY_REQUESTS || status.is_server_error();
            return Err(match serde_json::from_slice::<Said>(&said) {
                Ok(Said { error, message }) if !passes => CallError::Refused {
                    status: status.as_u16(),
                    error,
                    message,
                },
                _ => self.source.refusal(path, status, &said).into(),
            });
        }
        let said = follow::body(response, MAX_REPLY_BYTES)
            .await
            .with_context(|| format!("{}{path}", self.source.base()))?;
        let said = serde_json::from_slice(&said).with_context(|| {
            format!(
                "{}{path} didn't answer as a neuron-node does",
                self.source.base()
            )
        })?;
        Ok(Some(said))
    }

    fn answered<R>(&self, path: &str, said: Option<R>) -> Result<R, CallError> {
        said.ok_or_else(|| anyhow!("{}{path} answered nothing", self.source.base()).into())
    }

    /// Asks for requests to write (`/sync/work/take`).
    pub async fn take(&self, take: Take) -> Result<Given, CallError> {
        let said = self.call("/sync/work/take", TAKE, take).await?;
        self.answered("/sync/work/take", said)
    }

    /// Asks to be let in (`/sync/work/join`): "waiting" or "invited".
    pub async fn join(&self) -> Result<String, CallError> {
        let said: Option<Joined> = self.call("/sync/work/join", JOIN, Join {}).await?;
        said.map(|joined| joined.state)
            .ok_or_else(|| anyhow!("{}/sync/work/join answered nothing", self.source.base()).into())
    }

    /// Sends words written so far (`/sync/work/words`).
    pub async fn words(&self, words: Vec<WordsRecord>) -> Result<(), CallError> {
        self.call::<_, serde_json::Value>("/sync/work/words", WORDS, Words { words })
            .await
            .map(|_| ())
    }

    /// Sends what it found reading answers again (`/sync/work/checked`).
    pub async fn checked(&self, checks: Vec<CheckedRecord>) -> Result<Seen, CallError> {
        let said = self
            .call("/sync/work/checked", CHECKED, Checked { checks })
            .await?;
        self.answered("/sync/work/checked", said)
    }

    /// Sends finished answers (`/sync/work/answers`).
    pub async fn answers(&self, answers: &[Answer]) -> Result<Received, CallError> {
        let answers = answers.iter().map(AnswerRecord::new).collect();
        let said = self
            .call("/sync/work/answers", ANSWERS, Answers { answers })
            .await?;
        self.answered("/sync/work/answers", said)
    }
}

/// What a card's thread tells the task that talks to the node, in the order it happened.
enum Note {
    /// The `index`th word of the answer to a request.
    Word(RequestKey, u32, u32),
    /// A batch is done: its answers, and the requests it couldn't write.
    Done {
        answers: Vec<Answer>,
        dropped: Vec<RequestKey>,
    },
    /// Answers of other machines read again: what was found.
    Checked(Vec<CheckedRecord>),
}

/// An operator's machine, ready to write for a node.
pub struct Writer {
    client: Arc<Client>,
    runner: Arc<Runner>,
    /// The models it holds and has started.
    models: Vec<Pubkey>,
    left_out: Vec<ChainModel>,
    /// What the node last said of this key.
    standing: Mutex<Option<Standing>>,
    unlisted_every: Duration,
    answers_from: BTreeMap<Pubkey, AnswersFrom>,
    #[cfg(feature = "test-hooks")]
    fake_cards_memory: Option<CardsMemory>,
}

impl Writer {
    pub async fn open(options: &WriteOptions) -> Result<Writer> {
        Writer::open_with(options, |card| card).await
    }

    pub async fn open_with<C: RunsModel + Send + Sync + 'static>(
        options: &WriteOptions,
        wrap: impl Fn(ModelCopy) -> C + Send + 'static,
    ) -> Result<Writer> {
        let source = Source::new(&options.from, options.token.clone())?;
        let data_dir = options.data_dir.clone();
        let (genesis, _) = reach(&source, options).await?;
        let key = operator_key(
            &options
                .key
                .clone()
                .unwrap_or_else(|| data_dir.join(KEY_FILE)),
        )?;

        let live = live_models(&source, &genesis).await?;
        let named = options.models.as_deref();
        let (chosen, left) = choose(&live, named)?;
        let left_out: Vec<ChainModel> = left.into_iter().cloned().collect();
        for m in &left_out {
            info!(
                "model {} ({}) is on the chain and this machine doesn't offer it: add it to --models and restart to host it",
                m.model,
                m.size()
            );
        }
        let files = ModelFiles::new(source.clone(), data_dir.clone(), options.max_download_bytes);
        let mut held: Vec<&ChainModel> = Vec::new();
        for m in chosen {
            if let Some(file) = &m.file {
                if let Err(e) = files
                    .get(file, &mut options.max_download_bytes.clone())
                    .await
                {
                    if named.is_some() {
                        bail!("model {} can't be fetched: {e:#}", m.model);
                    }
                    warn!("model {} isn't offered: {e:#}", m.model);
                    continue;
                }
            }
            held.push(m);
        }

        let runner = {
            let (genesis, data_dir, lane) =
                (genesis.clone(), data_dir.clone(), options.lane.clone());
            tokio::task::spawn_blocking(move || Runner::new(&genesis, &data_dir, lane)).await??
        };
        let runner = Arc::new(runner);
        let places = places(options)?;
        let mut models = Vec::new();
        for m in held {
            let model = m.model;
            if let Some(short) = needs_here(options, &places, m).short(&model) {
                if named.is_some() {
                    bail!("{short}");
                }
                warn!("{short}");
                continue;
            }
            let runner = runner.clone();
            match tokio::task::spawn_blocking(move || runner.warm(&model)).await? {
                Ok(()) => models.push(model),
                Err(e) if named.is_some() => bail!("model {model} can't run on this machine: {e}"),
                Err(e) => warn!("model {model} isn't offered: {e}"),
            }
        }
        let mut checked_against = Vec::new();
        let mut answers_from = BTreeMap::new();
        for model in models {
            match right_answers(&source, &runner, &data_dir, model).await {
                Ok((reference, from)) => {
                    checked_against.push((model, Arc::new(reference)));
                    answers_from.insert(model, from);
                }
                Err(why) if named.is_some() => {
                    bail!("model {model} can't be checked on this machine: {why}")
                }
                Err(why) => {
                    warn!("model {model} isn't offered: its card check can't be run: {why}")
                }
            }
        }
        if checked_against.is_empty() {
            bail!(
                "none of the chain's {} models runs on this machine",
                live.len()
            );
        }
        let checked = runner.clone();
        let offered = tokio::task::spawn_blocking(move || {
            checked.keep_cards_that_pass(&checked_against, wrap)
        })
        .await?
        .map_err(|e| anyhow!(e))?;
        if offered.models.is_empty() {
            bail!(
                "no card of this machine passed its check, so it asks for no work: {}",
                offered.failed.join("; ")
            );
        }
        let models = offered.models;
        if let Some(named) = named {
            let dropped: Vec<String> = named
                .iter()
                .filter(|n| !models.contains(n))
                .map(|n| n.to_string())
                .collect();
            if !dropped.is_empty() {
                bail!(
                    "no card of this machine can run {}: {}",
                    dropped.join(", "),
                    offered.failed.join("; ")
                );
            }
        }
        info!(
            "writing for {} with the operator's key {}: {} models on {} copies",
            source.base(),
            key.pubkey(),
            models.len(),
            runner.copies()
        );
        Ok(Writer {
            client: Arc::new(Client::new(source, key, &genesis.genesis_blockhash)),
            runner,
            models,
            left_out,
            standing: Mutex::new(None),
            unlisted_every: UNLISTED_EVERY,
            answers_from,
            #[cfg(feature = "test-hooks")]
            fake_cards_memory: options.fake_cards_memory,
        })
    }

    fn cards_memory(&self) -> Option<CardsMemory> {
        #[cfg(feature = "test-hooks")]
        if let Some(said) = self.fake_cards_memory {
            return Some(said);
        }
        self.runner.cards_memory()
    }

    /// Where the card check got model `model`'s right answers.
    pub fn answers_from(&self, model: &Pubkey) -> Option<AnswersFrom> {
        self.answers_from.get(model).copied()
    }

    /// How often to ask a node that doesn't list this machine's key yet.
    pub fn asking_again_every(mut self, every: Duration) -> Writer {
        self.unlisted_every = every;
        self
    }

    /// The operator's key, which the node has to list before it gives this machine work.
    pub fn key(&self) -> Pubkey {
        self.client.key()
    }

    /// The models this machine holds and has started.
    pub fn models(&self) -> &[Pubkey] {
        &self.models
    }

    pub fn left_out(&self) -> &[ChainModel] {
        &self.left_out
    }

    /// Says what the node knows of this key, when that has changed.
    fn hear(&self, now: Standing, chances: Option<u64>) {
        let mut said = self.standing.lock().unwrap_or_else(|e| e.into_inner());
        let before = said.replace(now).unwrap_or(now);
        if now.wrong > before.wrong {
            let of = chances.map_or(String::new(), |c| format!(" of {c} chances"));
            error!(
                "the node read an answer from this machine again and it wasn't the model's: {} wrong{of}. Check this machine's cards before it writes more",
                now.wrong
            );
        }
        if now.late > before.late {
            warn!(
                "{} requests were still with this machine when their time was up, and went to another card, and it is offered less work until it has sent {} more answers in time",
                now.late, now.behind
            );
        }
    }

    /// Writes for the node until `pace` says to finish or stop, or the node takes no more from
    /// this key.
    pub async fn run(&self, mut pace: watch::Receiver<Pace>) -> Result<()> {
        let cards = Arc::new(Semaphore::new(self.runner.copies()));
        let holding: Arc<Mutex<HashSet<RequestKey>>> = Arc::default();
        let (notes, heard) = mpsc::unbounded_channel();
        let sender = tokio::spawn(send(self.client.clone(), heard, holding.clone()));
        let mut batches = JoinSet::new();
        // What the log has said of the node, so that it says it once and not with every try.
        let (mut unlisted, mut unreached, mut asked_to_join) = (false, false, false);
        let (mut paused, mut blocked) = (false, false);
        // Whether to tell the node how many answers this machine can read again: an older node
        // refuses a call that says so, and then it is left out for the rest of the session.
        let mut offers_checks = true;
        let mut tells_cards_memory = true;

        let ended = loop {
            // A free card first, then work for every card that is free, but one kept to read
            // other machines' answers again when two or more are.
            let mut free: Vec<OwnedSemaphorePermit> = tokio::select! {
                biased;
                _ = told(&mut pace, |p| *p != Pace::Write) => break Ok(()),
                card = cards.clone().acquire_owned() => vec![card.expect("never closed")],
            };
            while let Ok(card) = cards.clone().try_acquire_owned() {
                free.push(card);
            }
            while let Some(ended) = batches.try_join_next() {
                if let Err(e) = ended {
                    error!("a card's thread stopped: {e}");
                }
            }
            let keeps_a_card_to_read = offers_checks && free.len() > 1;
            let room = (free.len() - usize::from(keeps_a_card_to_read)) * MAX_BATCH;
            let cards_memory = tells_cards_memory.then(|| self.cards_memory()).flatten();
            let take = Take {
                models: self.models.iter().map(|m| m.to_string()).collect(),
                room,
                holding: lock(&holding).iter().map(Named::of).collect(),
                wait_ms: MAX_WAIT_MS,
                checks: if keeps_a_card_to_read { MAX_BATCH } else { 0 },
                cards: self.runner.cards(),
                card_bytes: cards_memory.map(|said| said.bytes),
                shared: cards_memory.is_some_and(|said| said.shared),
            };
            let asked_for_checks = take.checks > 0;
            let told_cards_memory = take.card_bytes.is_some();
            let given = tokio::select! {
                biased;
                _ = told(&mut pace, |p| *p != Pace::Write) => break Ok(()),
                given = self.client.take(take) => given,
            };
            let wait = match given {
                Ok(given) => {
                    if std::mem::take(&mut unlisted) {
                        info!("the node lists this machine's key now");
                    }
                    if std::mem::take(&mut blocked) {
                        info!("the team let this machine's wallet lend again: it writes again");
                    }
                    if std::mem::take(&mut paused) {
                        info!("this machine's wallet passes the gate again: it writes again");
                    }
                    if std::mem::take(&mut unreached) {
                        info!("the node answers again");
                    }
                    self.hear(given.standing, Some(given.chances));
                    let mut requests = Vec::new();
                    for job in &given.jobs {
                        match job.decode() {
                            Some((conversation, state))
                                if self.models.contains(&state.model) && requests.len() < room =>
                            {
                                if lock(&holding).insert((conversation, state.request_slot)) {
                                    requests.push(Request {
                                        conversation,
                                        state,
                                    });
                                }
                            }
                            _ => warn!(
                                "the node gave a request this machine can't take ({} at slot {}): left alone",
                                job.conversation, job.request_slot
                            ),
                        }
                    }
                    let checks = readable(&given.checks, &self.models);
                    if keeps_a_card_to_read && !checks.is_empty() {
                        let card = free.pop().expect("a card kept to read");
                        let (runner, notes) = (self.runner.clone(), notes.clone());
                        batches.spawn_blocking(move || read(&runner, checks, &notes, card));
                    }
                    if !requests.is_empty() {
                        let each = requests.len().div_ceil(free.len()).min(MAX_BATCH);
                        for batch in requests.chunks(each) {
                            let card = free.pop().expect("a card for each batch");
                            let (runner, notes) = (self.runner.clone(), notes.clone());
                            let batch = batch.to_vec();
                            batches.spawn_blocking(move || write(&runner, batch, &notes, card));
                        }
                    }
                    continue;
                }
                Err(CallError::Refused {
                    status: 400, error, ..
                }) if error == "call" && told_cards_memory => {
                    tells_cards_memory = false;
                    warn!("the node doesn't take calls that say how much memory this machine's cards have, so it is an older neuron-node: this machine writes for it without saying");
                    continue;
                }
                Err(CallError::Refused {
                    status: 400, error, ..
                }) if error == "call" && asked_for_checks => {
                    offers_checks = false;
                    warn!("the node doesn't take calls that say how many answers this machine can read again, so it is an older neuron-node: this machine writes for it and doesn't read other machines' answers");
                    continue;
                }
                Err(CallError::Refused { error, message, .. }) if error == "out" => {
                    break Err(anyhow!("{message} Check this machine's cards, then ask the node's operator to let the key back in."));
                }
                Err(CallError::Refused { error, message, .. }) if error == "blocked" => {
                    if !std::mem::replace(&mut blocked, true) {
                        warn!("{message} Asking again every {:?}", self.unlisted_every);
                    }
                    self.unlisted_every
                }
                Err(CallError::Refused { error, message, .. }) if error == "paused" => {
                    if !std::mem::replace(&mut paused, true) {
                        warn!("{message} Asking again every {:?}", self.unlisted_every);
                    }
                    self.unlisted_every
                }
                Err(CallError::Refused { error, .. }) if error == "key" => {
                    if !std::mem::replace(&mut unlisted, true) {
                        warn!(
                            "the node doesn't list this machine's key yet: {} waits to be let in. Asking again every {:?}",
                            self.key(),
                            self.unlisted_every
                        );
                    }
                    if !asked_to_join {
                        match self.client.join().await {
                            Ok(state) => {
                                asked_to_join = true;
                                info!("asked the node to let this machine in: {state}");
                            }
                            Err(e) => warn!("couldn't ask the node to let this machine in: {e:#}"),
                        }
                    }
                    self.unlisted_every
                }
                Err(CallError::Refused {
                    status: 404,
                    message,
                    ..
                }) => {
                    break Err(anyhow!("{message}"));
                }
                Err(e) => {
                    if std::mem::replace(&mut unreached, true) {
                        debug!("asking for work: {e:#}");
                    } else {
                        warn!("asking for work: {e:#}. Asking again every {RETRY_AFTER:?}");
                    }
                    RETRY_AFTER
                }
            };
            drop(free);
            tokio::select! {
                biased;
                _ = told(&mut pace, |p| *p != Pace::Write) => break Ok(()),
                _ = tokio::time::sleep(wait) => {}
            }
        };

        // What is being written is finished and sent, unless told to leave now.
        drop(notes);
        let in_hand = lock(&holding).len();
        if in_hand > 0 && ended.is_ok() {
            info!("finishing the {in_hand} requests in hand");
        }
        let finish = async {
            while batches.join_next().await.is_some() {}
            let _ = sender.await;
            if ended.is_ok() {
                // The node may count requests as this machine's that never reached it: the call
                // for work that was open when it was told to finish can have brought some.
                let leaving = Take {
                    models: Vec::new(),
                    room: 0,
                    holding: lock(&holding).iter().map(Named::of).collect(),
                    wait_ms: 0,
                    checks: 0,
                    cards: 0,
                    card_bytes: None,
                    shared: false,
                };
                if let Err(e) = self.client.take(leaving).await {
                    warn!("couldn't tell the node this machine is leaving: {e:#}");
                }
            }
        };
        tokio::select! {
            biased;
            _ = told(&mut pace, |p| *p == Pace::Stop) => {}
            _ = finish => {}
        }
        ended
    }
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Resolves once `pace` is one that `is` holds for. If nobody is left to set it, never.
async fn told(pace: &mut watch::Receiver<Pace>, is: impl FnMut(&Pace) -> bool) {
    if pace.wait_for(is).await.is_err() {
        std::future::pending::<()>().await;
    }
}

/// Writes a batch on one card, telling `notes` of each word as it comes and of the answers at
/// the end. The card is free again when this returns.
fn write(
    runner: &Runner,
    batch: Vec<Request>,
    notes: &mpsc::UnboundedSender<Note>,
    _card: OwnedSemaphorePermit,
) {
    let keys: Vec<RequestKey> = batch
        .iter()
        .map(|r| (r.conversation, r.state.request_slot))
        .collect();
    let mut counts = vec![0u32; batch.len()];
    let results = runner.run_batch(&batch, |i, token| {
        let _ = notes.send(Note::Word(keys[i], counts[i], token));
        counts[i] += 1;
    });
    let (mut answers, mut dropped) = (Vec::new(), Vec::new());
    for (key, result) in keys.into_iter().zip(results) {
        match result {
            Ok(written) => answers.push(written.answer),
            Err(e) => {
                warn!("can't write the {} request at slot {}: {e}", key.0, key.1);
                dropped.push(key);
            }
        }
    }
    let _ = notes.send(Note::Done { answers, dropped });
}

/// Passes on to the node what the cards' threads report, in order: words every `WORDS_EVERY`,
/// and a batch's answers after the last of its words.
async fn send(
    client: Arc<Client>,
    mut notes: mpsc::UnboundedReceiver<Note>,
    holding: Arc<Mutex<HashSet<RequestKey>>>,
) {
    // The words not sent yet, for each request: the place of the first, and the words.
    let mut words: BTreeMap<RequestKey, (u32, Vec<u32>)> = BTreeMap::new();
    let mut tick = tokio::time::interval(WORDS_EVERY);
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            note = notes.recv() => match note {
                Some(Note::Word(request, index, token)) => {
                    words.entry(request).or_insert((index, Vec::new())).1.push(token);
                }
                Some(Note::Done { answers, dropped }) => {
                    send_words(&client, &mut words).await;
                    let done: Vec<RequestKey> = answers
                        .iter()
                        .map(|a| (a.conversation, a.request_slot))
                        .chain(dropped)
                        .collect();
                    send_answers(&client, &answers).await;
                    let mut holding = lock(&holding);
                    for request in &done {
                        // Words that never got through have no use once the answer has gone.
                        words.remove(request);
                        holding.remove(request);
                    }
                }
                Some(Note::Checked(found)) => send_checked(&client, found).await,
                None => return send_words(&client, &mut words).await,
            },
            _ = tick.tick(), if !words.is_empty() => send_words(&client, &mut words).await,
        }
    }
}

/// Sends the words waiting. They are kept for the next try when the node can't be reached.
async fn send_words(client: &Client, words: &mut BTreeMap<RequestKey, (u32, Vec<u32>)>) {
    if words.is_empty() {
        return;
    }
    let records = words
        .iter()
        .map(
            |((conversation, request_slot), (from, tokens))| WordsRecord {
                conversation: conversation.to_string(),
                request_slot: *request_slot,
                from: *from,
                tokens: tokens.clone(),
            },
        )
        .collect();
    match client.words(records).await {
        Ok(()) | Err(CallError::Refused { .. }) => words.clear(),
        Err(CallError::Other(_)) => {}
    }
}

/// Sends a batch's answers, again after a while when the node can't be reached, and says what the
/// node made of each.
async fn send_answers(client: &Client, answers: &[Answer]) {
    if answers.is_empty() {
        return;
    }
    for tried in 1..=ANSWER_TRIES {
        match client.answers(answers).await {
            Ok(received) => {
                for (a, took) in answers.iter().zip(&received.answers) {
                    match took.as_str() {
                        "taken" => {}
                        "wrong" => error!(
                            "the node says what this machine sent for the {} request at slot {} can't be an answer to it",
                            a.conversation, a.request_slot
                        ),
                        _ => warn!(
                            "the {} request at slot {} was no longer this machine's when its answer arrived",
                            a.conversation, a.request_slot
                        ),
                    }
                }
                let taken = received.answers.iter().filter(|t| *t == "taken").count();
                info!(
                    "sent {} answers, {taken} taken to be read again; so far {} right, {} late, {} wrong",
                    answers.len(),
                    received.standing.written,
                    received.standing.late,
                    received.standing.wrong
                );
                return;
            }
            Err(CallError::Refused { message, .. }) => {
                return warn!("the node didn't take {} answers: {message}", answers.len());
            }
            Err(CallError::Other(e)) if tried < ANSWER_TRIES => {
                warn!(
                    "sending {} answers: {e:#}; again in {RETRY_AFTER:?}",
                    answers.len()
                );
                tokio::time::sleep(RETRY_AFTER).await;
            }
            Err(CallError::Other(e)) => {
                return warn!("{} answers couldn't be sent: {e:#}", answers.len());
            }
        }
    }
}

/// The answers the node gave to read again that this machine can read.
fn readable(given: &[CheckRecord], models: &[Pubkey]) -> Vec<(Request, Answer)> {
    let mut out = Vec::new();
    for check in given {
        let request = check.job.decode().map(|(conversation, state)| Request {
            conversation,
            state,
        });
        let answer = check.answer.decode().ok();
        match (request, answer) {
            (Some(request), Some(answer))
                if models.contains(&request.state.model)
                    && request.key() == (answer.conversation, answer.request_slot) =>
            {
                out.push((request, answer));
            }
            _ => warn!(
                "the node gave an answer this machine can't read again ({} at slot {}): left alone",
                check.job.conversation, check.job.request_slot
            ),
        }
    }
    out
}

/// Reads other machines' answers again on one card, and tells `notes` what was found.
fn read(
    runner: &Runner,
    checks: Vec<(Request, Answer)>,
    notes: &mpsc::UnboundedSender<Note>,
    _card: OwnedSemaphorePermit,
) {
    let pairs: Vec<(&Request, &Answer)> = checks.iter().map(|(r, a)| (r, a)).collect();
    let readings = runner.read_again(&pairs);
    let mut found = Vec::new();
    for ((request, _), reading) in checks.iter().zip(readings) {
        match reading {
            Ok(reading) => found.push(CheckedRecord {
                conversation: request.conversation.to_string(),
                request_slot: request.state.request_slot,
                right: reading.differs.is_none(),
            }),
            Err(e) => warn!(
                "can't read the {} request at slot {} again: {e}",
                request.conversation, request.state.request_slot
            ),
        }
    }
    let _ = notes.send(Note::Checked(found));
}

async fn send_checked(client: &Client, found: Vec<CheckedRecord>) {
    if found.is_empty() {
        return;
    }
    let count = found.len();
    match client.checked(found).await {
        Ok(seen) => {
            let taken = seen.checks.iter().filter(|t| *t == "taken").count();
            info!("read {count} answers of other machines again, {taken} taken");
        }
        Err(CallError::Refused { message, .. }) => {
            warn!("the node didn't take {count} answers read again: {message}")
        }
        Err(CallError::Other(e)) => warn!("sending {count} answers read again: {e:#}"),
    }
}
