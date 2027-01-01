//! What a node gives to a node that follows it (`crate::follow`): the chain's genesis files, a
//! snapshot to start from, and the blocks after any slot; and to a machine that writes for it
//! (`crate::write`), the card check's right answers for a model. All of it is what the chain is
//! made of, or worked out from its models alone, and is public wherever the chain's RPC is;
//! nothing else in the data dir is served.
//!
//! `GET` routes on the RPC address, behind the same token as the RPC when one is set:
//!
//! - `/sync`: which chain this is, its tip and the snapshots it has (`Info`).
//! - `/sync/genesis.json`: the genesis file.
//! - `/sync/file/<path>`: a program or model the genesis file names, by the path it gives, or a
//!   model announced or added since (`models/<address>.nllm`), once this node has its file.
//! - `/sync/model/<address>/outline`: the outline of a model added since genesis
//!   (`neuron_sequencer::added::Outline`): the facts of its file and the hash of each 10 MiB piece
//!   of it, as the chain's state has them. A node that doesn't run the model needs only this.
//! - `/sync/model/<address>/piece/<index>`: one piece of an added model's file, once this node has
//!   the file, checked against the chain's hash of it. A node without the file asks for the pieces
//!   a block's transactions read.
//! - `/sync/check/<model>`: the card check's right answers for a model of the chain
//!   (`crate::lane::card_reference`), which a writer holds its cards to before it offers the
//!   model. The first call for a model starts working them out on this node's processor: until
//!   they are ready the answer is 202 with `{"state": "working"}`, and the writer asks again. A
//!   node that doesn't run the model answers 404, and the writer works them out itself.
//! - `/sync/snapshot/<slot>`: a snapshot (`crate::snapshot`).
//! - `/sync/blocks?after=<slot>[&limit=<n>][&wait=<ms>]`: the block records after `slot`, in
//!   order, one JSON object a line, as in the block log. At most `limit` (200 by default,
//!   1,000 at most) and about 8 MiB; `X-Neuron-Tip` is the tip's slot. With `wait`, a request
//!   that is already at the tip is held until the next block or that long (20 s at most).
//!   Recent blocks come from memory. Older ones are read from the block log and its archives;
//!   once those are pruned the answer is 410 with the oldest slot it can still give.

use {
    crate::{
        chain::{Header, IndexedTx},
        genesis::{Genesis, GENESIS_FILE, MODELS_DIR},
        lane::card_reference::Asked,
        models,
        node::Node,
        server::{authorized, unauthorized},
        snapshot,
        store::{for_each_block_after, AnswerRecord, BlockRecord, ExpiredRecord, TxRecord},
        version::{Version, PROGRAM},
    },
    axum::{
        body::Body,
        extract::{Path as UrlPath, Query, State},
        http::{header, HeaderMap, HeaderValue, StatusCode, Uri},
        response::{IntoResponse, Response},
        routing::get,
        Json, Router,
    },
    flate2::{write::GzEncoder, Compression},
    neuron_sequencer::lane::LaneWork,
    serde::{Deserialize, Serialize},
    serde_json::json,
    solana_clock::Slot,
    solana_pubkey::Pubkey,
    std::{
        io::Write,
        path::PathBuf,
        str::FromStr,
        sync::Arc,
        time::{Duration, Instant},
    },
    tokio_util::io::ReaderStream,
};

/// The version of these routes and of `Info`.
pub const VERSION: u32 = 1;
pub const DEFAULT_BLOCKS: usize = 200;
pub const MAX_BLOCKS: usize = 1_000;
/// A batch of blocks stops growing past this many bytes (it always holds one block).
pub const MAX_BATCH_BYTES: usize = 8 << 20;
pub const MAX_WAIT_MS: u64 = 20_000;
pub const TIP_HEADER: &str = "x-neuron-tip";
/// How long a call for a model's right answers waits for them before it says they are being
/// worked out.
const ANSWERS_WITHIN: Duration = Duration::from_secs(5);

/// `GET /sync`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    pub version: u32,
    /// `neuron-node <version>`.
    pub software: String,
    pub genesis: GenesisInfo,
    pub tip: TipInfo,
    /// The snapshots it has, oldest first.
    pub snapshots: Vec<SnapshotInfo>,
    /// Where it posts checkpoints, when it does.
    pub settlement: Option<SettlementInfo>,
    /// It follows another node itself.
    pub follows: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub oldest: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GenesisInfo {
    /// Base58.
    pub blockhash: String,
    /// Hex.
    pub state_root: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TipInfo {
    pub slot: Slot,
    pub blockhash: String,
    pub state_root: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SnapshotInfo {
    pub slot: Slot,
    pub bytes: u64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SettlementInfo {
    pub chain_id: u64,
    pub every_blocks: u64,
}

pub fn software() -> String {
    format!("{PROGRAM} {}", Version::running())
}

pub fn routes() -> Router<Arc<Node>> {
    Router::new()
        .route("/sync", get(info))
        .route("/sync/genesis.json", get(genesis))
        .route("/sync/file/{*path}", get(file))
        .route("/sync/check/{model}", get(check_answers))
        .route("/sync/model/{model}/outline", get(model_outline))
        .route("/sync/model/{model}/piece/{index}", get(model_piece))
        .route("/sync/snapshot/{slot}", get(snapshot_file))
        .route("/sync/blocks", get(blocks))
}

pub(crate) fn refuse(status: StatusCode, error: &str, message: impl Into<String>) -> Response {
    (
        status,
        Json(json!({"error": error, "message": message.into()})),
    )
        .into_response()
}

/// To whoever follows this node, once it has run a block to another result than the one recorded:
/// nothing it holds from there on is the chain, and it is about to stop.
fn disagreed() -> Response {
    refuse(
        StatusCode::SERVICE_UNAVAILABLE,
        "disagreed",
        "This node ran a block to another result than the one it was given, and is stopping.",
    )
}

async fn info(State(node): State<Arc<Node>>, headers: HeaderMap, uri: Uri) -> Response {
    if !authorized(&node, &headers, &uri) {
        return unauthorized();
    }
    let data_dir = node.data_dir().to_path_buf();
    let snapshots = tokio::task::spawn_blocking(move || snapshot::list(&data_dir)).await;
    let snapshots = match snapshots {
        Ok(Ok(list)) => list
            .into_iter()
            .filter_map(|(slot, path)| {
                Some(SnapshotInfo {
                    slot,
                    bytes: std::fs::metadata(path).ok()?.len(),
                })
            })
            .collect(),
        _ => {
            return refuse(
                StatusCode::SERVICE_UNAVAILABLE,
                "busy",
                "The snapshots can't be listed right now.",
            )
        }
    };
    let chain = node.chain();
    if node.disagreed() {
        return disagreed();
    }
    let tip = chain.tip();
    Json(Info {
        version: VERSION,
        software: software(),
        genesis: GenesisInfo {
            blockhash: chain.genesis.genesis_blockhash.clone(),
            state_root: chain.genesis.genesis_state_root.clone(),
        },
        tip: TipInfo {
            slot: tip.slot,
            blockhash: tip.blockhash.to_string(),
            state_root: hex::encode(tip.state_root),
        },
        snapshots,
        settlement: node.options.settlement.map(|s| SettlementInfo {
            chain_id: s.chain_id,
            every_blocks: s.every_blocks,
        }),
        follows: node.options.follows,
        oldest: node.options.lane.oldest.clone().map(String::from),
    })
    .into_response()
}

/// A file of the data dir, streamed.
async fn send_file(path: PathBuf, content_type: &'static str) -> Response {
    let Ok(file) = tokio::fs::File::open(&path).await else {
        return refuse(
            StatusCode::NOT_FOUND,
            "none",
            "This node doesn't have that file.",
        );
    };
    let len = file.metadata().await.ok().map(|m| m.len());
    let mut response = Response::new(Body::from_stream(ReaderStream::with_capacity(
        file,
        64 * 1024,
    )));
    response
        .headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    if let Some(len) = len {
        response
            .headers_mut()
            .insert(header::CONTENT_LENGTH, HeaderValue::from(len));
    }
    response
}

async fn genesis(State(node): State<Arc<Node>>, headers: HeaderMap, uri: Uri) -> Response {
    if !authorized(&node, &headers, &uri) {
        return unauthorized();
    }
    send_file(node.data_dir().join(GENESIS_FILE), "application/json").await
}

/// The files a genesis names (programs and models), by the paths it gives them.
pub fn genesis_files(genesis: &Genesis) -> impl Iterator<Item = (&str, &str)> {
    let programs = genesis
        .programs
        .iter()
        .map(|p| (p.file.as_str(), p.sha256.as_str()));
    programs.chain(
        genesis
            .models
            .iter()
            .map(|m| (m.file.as_str(), m.sha256.as_str())),
    )
}

async fn file(
    State(node): State<Arc<Node>>,
    headers: HeaderMap,
    uri: Uri,
    UrlPath(path): UrlPath<String>,
) -> Response {
    if !authorized(&node, &headers, &uri) {
        return unauthorized();
    }
    // Only a file the genesis names, spelled as it names it, or a model the chain's state names:
    // never a path taken from the URL.
    let named = {
        let chain = node.chain();
        let genesis = genesis_files(&chain.genesis)
            .find(|(file, _)| *file == path)
            .map(|(file, _)| node.data_dir().join(file));
        genesis.or_else(|| {
            models::asked_for(&chain.rollup, &path)
                .map(|model| models::path(node.data_dir(), &model))
        })
    };
    match named {
        Some(path) => send_file(path, "application/octet-stream").await,
        None => refuse(
            StatusCode::NOT_FOUND,
            "none",
            "This chain names no such file.",
        ),
    }
}

/// The model of this chain `address` names, spelled as the chain spells it.
fn chain_model(node: &Node, address: &str) -> Option<Pubkey> {
    let model = Pubkey::from_str(address)
        .ok()
        .filter(|m| m.to_string() == address)?;
    let chain = node.chain();
    let at_genesis = chain.genesis.models.iter().any(|m| m.address == address);
    let added = || models::asked_for(&chain.rollup, &format!("{MODELS_DIR}/{address}.nllm"));
    (at_genesis || added().is_some()).then_some(model)
}

async fn check_answers(
    State(node): State<Arc<Node>>,
    headers: HeaderMap,
    uri: Uri,
    UrlPath(address): UrlPath<String>,
) -> Response {
    if !authorized(&node, &headers, &uri) {
        return unauthorized();
    }
    let Some(model) = chain_model(&node, &address) else {
        return refuse(
            StatusCode::NOT_FOUND,
            "none",
            "This chain has no such model.",
        );
    };
    let Some(runner) = node.lane_runner().cloned() else {
        return refuse(StatusCode::NOT_FOUND, "none", "This node runs no models.");
    };
    if !runner.runs(&model) {
        return refuse(
            StatusCode::NOT_FOUND,
            "none",
            "This node doesn't run that model.",
        );
    }
    let asked_at = Instant::now();
    loop {
        match runner.answers_for_writers(&model) {
            Asked::Ready(path) => return send_file(path, "application/json").await,
            Asked::Working if asked_at.elapsed() < ANSWERS_WITHIN => {
                tokio::time::sleep(Duration::from_millis(100)).await
            }
            Asked::Working => {
                return (
                    StatusCode::ACCEPTED,
                    Json(json!({
                        "state": "working",
                        "message": "This node is working out the check's answers for that model. Ask again in a little while.",
                    })),
                )
                    .into_response()
            }
            Asked::Failed(why) => {
                return refuse(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "failed",
                    format!("This node couldn't work out the check's answers for that model: {why}"),
                )
            }
        }
    }
}

fn octets(bytes: Vec<u8>) -> Response {
    let mut response = Response::new(Body::from(bytes));
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

/// The model added since genesis `address` names, spelled as the chain spells it.
fn added_model(address: &str) -> Option<Pubkey> {
    Pubkey::from_str(address)
        .ok()
        .filter(|m| m.to_string() == address)
}

async fn model_outline(
    State(node): State<Arc<Node>>,
    headers: HeaderMap,
    uri: Uri,
    UrlPath(address): UrlPath<String>,
) -> Response {
    if !authorized(&node, &headers, &uri) {
        return unauthorized();
    }
    let outline = added_model(&address).and_then(|m| node.chain().rollup.model_outline(&m));
    match outline {
        Some(outline) => octets(outline.to_bytes()),
        None => refuse(
            StatusCode::NOT_FOUND,
            "none",
            "This node has no such model added, nor its file ready to add.",
        ),
    }
}

async fn model_piece(
    State(node): State<Arc<Node>>,
    headers: HeaderMap,
    uri: Uri,
    UrlPath((address, index)): UrlPath<(String, u32)>,
) -> Response {
    if !authorized(&node, &headers, &uri) {
        return unauthorized();
    }
    let piece = added_model(&address)
        .map(|model| neuron_sequencer::added::weights_address(&model, index))
        .filter(|account| node.chain().rollup.weights_piece(account).is_some());
    let Some(account) = piece else {
        return refuse(
            StatusCode::NOT_FOUND,
            "none",
            "The chain has no such piece of an added model.",
        );
    };
    let node = node.clone();
    let read =
        tokio::task::spawn_blocking(move || node.chain().rollup.read_weights(&account)).await;
    match read {
        Ok(Some(Ok(account))) => {
            use solana_account::ReadableAccount;
            octets(account.data().to_vec())
        }
        Ok(Some(Err(why))) => refuse(StatusCode::NOT_FOUND, "none", why),
        _ => refuse(
            StatusCode::SERVICE_UNAVAILABLE,
            "busy",
            "That piece can't be read right now.",
        ),
    }
}

async fn snapshot_file(
    State(node): State<Arc<Node>>,
    headers: HeaderMap,
    uri: Uri,
    UrlPath(slot): UrlPath<Slot>,
) -> Response {
    if !authorized(&node, &headers, &uri) {
        return unauthorized();
    }
    send_file(
        snapshot::path(node.data_dir(), slot),
        "application/octet-stream",
    )
    .await
}

#[derive(Debug, Deserialize)]
struct BlocksQuery {
    after: Slot,
    limit: Option<usize>,
    wait: Option<u64>,
}

/// Blocks as the lines of a block log, and the tip when they were gathered.
#[derive(Debug, Default)]
pub struct Batch {
    pub lines: Vec<u8>,
    pub blocks: usize,
    pub tip: Slot,
}

#[derive(Debug, PartialEq, Eq)]
pub enum BatchError {
    /// The block after the one asked for is gone; `from` is the oldest that can be given.
    Pruned {
        from: Slot,
    },
    Busy,
    /// This node ran a block its own way (`Node::disagreed`): what it has isn't the chain.
    Disagreed,
    Failed(String),
}

/// Stops a scan of the block log once a batch is full.
#[derive(Debug)]
struct Enough;

impl std::fmt::Display for Enough {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str("the batch is full")
    }
}

impl std::error::Error for Enough {}

fn record_of(header: &Header, txs: &[Arc<IndexedTx>], lane: Option<&LaneWork>) -> BlockRecord {
    BlockRecord {
        slot: header.slot,
        unix_timestamp: header.unix_timestamp,
        parent_blockhash: header.parent_blockhash.to_string(),
        blockhash: header.blockhash.to_string(),
        state_root: hex::encode(header.state_root),
        transactions: txs
            .iter()
            .map(|t| TxRecord::new(&t.tx, &t.outcome))
            .collect(),
        added: lane
            .iter()
            .flat_map(|w| w.added.iter().map(|m| m.to_string()))
            .collect(),
        expired: lane
            .iter()
            .flat_map(|w| w.expired.iter().map(ExpiredRecord::new))
            .collect(),
        answers: lane
            .iter()
            .flat_map(|w| w.answers.iter().map(AnswerRecord::new))
            .collect(),
    }
}

/// The blocks after `after`, at most `limit` of them and about `MAX_BATCH_BYTES`.
pub fn batch(node: &Node, after: Slot, limit: usize) -> Result<Batch, BatchError> {
    let limit = limit.clamp(1, MAX_BLOCKS);
    let mut out = Batch::default();
    let push = |out: &mut Batch, record: &BlockRecord| -> bool {
        serde_json::to_writer(&mut out.lines, record).expect("a block record serializes");
        out.lines.push(b'\n');
        out.blocks += 1;
        out.blocks < limit && out.lines.len() < MAX_BATCH_BYTES
    };
    // Recent blocks are in memory. The chain is locked only to pick them up: turning them
    // into records, the slow part, happens after, so a block being made doesn't wait for it.
    let held = {
        let chain = node.chain();
        if node.disagreed() {
            return Err(BatchError::Disagreed);
        }
        out.tip = chain.slot();
        if after >= out.tip {
            return Ok(out);
        }
        (after + 1 >= chain.first_available_slot().max(1)).then(|| {
            (after + 1..=out.tip.min(after.saturating_add(limit as u64)))
                .map_while(|slot| {
                    Some((
                        chain.header(slot)?.clone(),
                        chain.block_transactions(slot),
                        chain.block_lane(slot),
                    ))
                })
                .collect::<Vec<_>>()
        })
    };
    if let Some(held) = held.filter(|held| !held.is_empty()) {
        for (header, txs, lane) in &held {
            if !push(&mut out, &record_of(header, txs, lane.as_deref())) {
                break;
            }
        }
        return Ok(out);
    }
    // Older ones are on disk, in the block log and its archives.
    let _permit = node.heavy_permit().map_err(|_| BatchError::Busy)?;
    let mut first = None;
    let scanned = for_each_block_after(node.data_dir(), after, |record| {
        if *first.get_or_insert(record.slot) != after + 1 || !push(&mut out, &record) {
            return Err(Enough.into());
        }
        Ok(())
    });
    match (scanned, first) {
        (Err(e), _) if e.downcast_ref::<Enough>().is_none() => {
            Err(BatchError::Failed(format!("{e:#}")))
        }
        (_, Some(first)) if first != after + 1 => Err(BatchError::Pruned { from: first }),
        // Nothing on disk after `after`, though the tip is past it: the blocks were pruned
        // from memory and the log both (a short history and no archives).
        (_, None) => Err(BatchError::Pruned {
            from: node.chain().first_available_slot().max(1),
        }),
        _ => Ok(out),
    }
}

fn accepts_gzip(headers: &HeaderMap) -> bool {
    headers
        .get(header::ACCEPT_ENCODING)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| {
            v.split(',').any(|e| {
                e.trim()
                    .split(';')
                    .next()
                    .is_some_and(|e| e.trim().eq_ignore_ascii_case("gzip"))
            })
        })
}

async fn blocks(
    State(node): State<Arc<Node>>,
    headers: HeaderMap,
    uri: Uri,
    query: Result<Query<BlocksQuery>, axum::extract::rejection::QueryRejection>,
) -> Response {
    if !authorized(&node, &headers, &uri) {
        return unauthorized();
    }
    let Ok(Query(query)) = query else {
        return refuse(
            StatusCode::BAD_REQUEST,
            "query",
            "Ask with ?after=<slot>, and optionally &limit=<blocks> and &wait=<milliseconds>.",
        );
    };
    // At the tip already: hold the request until the next block, if asked to.
    let wait = Duration::from_millis(query.wait.unwrap_or(0).min(MAX_WAIT_MS));
    if !wait.is_zero() {
        let mut tip = node.subscribe_tip();
        let _ = tokio::time::timeout(wait, tip.wait_for(|tip| tip.slot > query.after)).await;
    }
    let gzip = accepts_gzip(&headers);
    let limit = query.limit.unwrap_or(DEFAULT_BLOCKS);
    let gathered = tokio::task::spawn_blocking(move || {
        let batch = batch(&node, query.after, limit)?;
        if !gzip || batch.lines.len() < 1024 {
            return Ok((batch.tip, batch.lines, false));
        }
        let mut encoder = GzEncoder::new(
            Vec::with_capacity(batch.lines.len() / 4),
            Compression::fast(),
        );
        encoder
            .write_all(&batch.lines)
            .and_then(|_| encoder.finish())
            .map(|zipped| (batch.tip, zipped, true))
            .map_err(|e| BatchError::Failed(e.to_string()))
    })
    .await;
    match gathered {
        Ok(Ok((tip, body, zipped))) => {
            let mut response = Response::new(Body::from(body));
            let h = response.headers_mut();
            h.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/x-ndjson"));
            h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            h.insert(TIP_HEADER, HeaderValue::from(tip));
            if zipped {
                h.insert(header::CONTENT_ENCODING, HeaderValue::from_static("gzip"));
            }
            response
        }
        Ok(Err(BatchError::Pruned { from })) => (
            StatusCode::GONE,
            Json(json!({"error": "pruned", "message": format!("This node no longer has the block after slot {}: its blocks start at slot {from}.", query.after), "from": from})),
        )
            .into_response(),
        Ok(Err(BatchError::Busy)) => refuse(StatusCode::SERVICE_UNAVAILABLE, "busy", "Too many requests for old blocks at once; try again."),
        Ok(Err(BatchError::Disagreed)) => disagreed(),
        Ok(Err(BatchError::Failed(why))) => {
            // The log is being rolled over or compressed under the read: a retry finds it settled.
            log::debug!("sync: blocks after {}: {why}", query.after);
            refuse(StatusCode::SERVICE_UNAVAILABLE, "busy", "The block log is being rolled over; try again.")
        }
        Err(_) => refuse(StatusCode::INTERNAL_SERVER_ERROR, "internal", "Internal error"),
    }
}
