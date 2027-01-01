//! Sending a model's file to the node that makes a chain's blocks, over the same address the rest
//! of the chain is read from (`crate::sync`), so whoever may add models needs no way into the
//! machine it runs on. `neuron-node model upload` is the sending end ([`send`]).
//!
//! The chain has to say the model is coming first (an announcement, `neuron_sequencer::added`): that
//! gives the file's hash and length, and no piece is taken for a model that isn't announced, is live
//! already, or past that length. A piece comes one of two ways:
//!
//! - **Signed** by the lane's authority, the key that signed the announcement, over the chain, the
//!   model, where the piece goes and the piece's own hash ([`message`]). The signature is checked
//!   before any of the piece is read. Whole, the file takes the model's place, and the node checks
//!   it against the announced hash like any other (`crate::models`).
//! - **Without the key**, from a sender that gives a name of its own in `X-Neuron-Sender`
//!   ([`sender_name`]), so a file can be sent from any machine that has it. The file is then its
//!   sender's until `HELD_FOR` after its last piece: another name's pieces are refused before any of
//!   them is read, and after that another may start the file again from the beginning. One such
//!   piece is read at a time, and only while the disk keeps room for the rest of every announced
//!   file and the chain's reserve. The node hashes the file as it arrives, and checks the whole
//!   before its last piece goes in: one that isn't the announced file is thrown away. A signed piece
//!   always takes over a file sent without the key, which starts again from the beginning.
//!
//! - `GET /sync/upload/<model>`: how much of the file is here and what came of it ([`Progress`]).
//! - `POST /sync/upload/<model>?at=<offset>`: the next piece, `MAX_PIECE` bytes at most, with its
//!   SHA-256 in `X-Neuron-Sha256` (hex), and the signature in `X-Neuron-Signature` (base64) or the
//!   sender's name in `X-Neuron-Sender`. Pieces go in order. One for another place gets 409 and
//!   `have`, where the next one goes, which is how a sender that was cut off finds its place again.
//!
//! What has arrived is kept in `models/<address>.nllm.upload`, across restarts too, and the name of
//! a sender without the key in `models/<address>.nllm.sender`. Whole, it takes the place of the
//! model's file.

// What went wrong is the answer the sender gets, as it is.
#![allow(clippy::result_large_err)]

use {
    crate::{
        disk::{self, RESERVE},
        genesis::{sync_dir, MODELS_DIR},
        models::{self, ModelFile},
        node::Node,
        server::{authorized, unauthorized},
        sync::refuse,
    },
    anyhow::{bail, Context, Result},
    axum::{
        body::{to_bytes, Bytes},
        extract::{Path as UrlPath, Query, Request, State},
        http::{HeaderMap, StatusCode, Uri},
        response::{IntoResponse, Response},
        routing::get,
        Json, Router,
    },
    base64::{engine::general_purpose::STANDARD, Engine},
    log::{info, warn},
    neuron_sequencer::{
        added::ModelRecord,
        lane::{self, Rules},
    },
    serde::{Deserialize, Serialize},
    serde_json::json,
    sha2::{Digest, Sha256},
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signature::Signature,
    solana_signer::Signer,
    std::{
        collections::HashMap,
        fs::OpenOptions,
        io::{Read, Write},
        path::{Path, PathBuf},
        str::FromStr,
        sync::Arc,
        time::{Duration, Instant, SystemTime},
    },
};

/// The most one piece may hold. Small enough for a home connection to send in a few seconds, so
/// one that is lost costs little.
pub const MAX_PIECE: usize = 8 << 20;
/// How long one piece may take to arrive.
const PIECE_TIMEOUT: Duration = Duration::from_secs(300);
/// The first line of what is signed, so a signature made for anything else is never one for this.
pub const HEADING: &str = "Neuron Network: a piece of a model's file";
pub const SHA_HEADER: &str = "x-neuron-sha256";
pub const SIGNATURE_HEADER: &str = "x-neuron-signature";
pub const SENDER_HEADER: &str = "x-neuron-sender";
const EXTENSION: &str = "nllm.upload";
const SENDER_EXTENSION: &str = "nllm.sender";
/// How long a file sent without the key stays its sender's after its last piece.
pub const HELD_FOR: Duration = Duration::from_secs(600);
/// How long a sender's name may be, in letters, digits, `-` and `_`.
const NAME_LENGTHS: std::ops::RangeInclusive<usize> = 32..=128;
/// How much of the file `sender_name` reads.
const NAMED_FROM: usize = 64 << 20;
/// The first line of what a sender's name is made from.
const NAME_HEADING: &str = "Neuron Network: who sends a model's file";
const READ_AT_ONCE: usize = 1 << 20;

/// What the authority signs to send the piece with this SHA-256 (hex), which goes at `at`.
pub fn message(genesis: &str, model: &Pubkey, at: u64, sha256: &str) -> String {
    format!("{HEADING}\n{genesis}\n{model}\n{at}\n{sha256}")
}

/// The name `neuron-node model upload` gives when it sends without the key. It is made from the
/// file's first 64 MiB, so the same file sent again, from any machine, carries on where it
/// stopped, and a sender without the file can't tell it.
pub fn sender_name(genesis: &str, model: &Pubkey, blob: &[u8]) -> String {
    let mut name = Sha256::new();
    name.update(format!("{NAME_HEADING}\n{genesis}\n{model}\n"));
    name.update(&blob[..blob.len().min(NAMED_FROM)]);
    hex::encode(name.finalize())
}

/// How far a model's file is on a node.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    /// The chain's genesis blockhash, which each piece is signed for.
    pub genesis: String,
    pub model: String,
    /// The file's length, as announced.
    pub length: u64,
    /// How many bytes of it are here: where the next piece goes.
    pub have: u64,
    /// "no file", "preparing" or "ready" (`models::UpcomingModel`), or "live".
    pub status: String,
    /// What was wrong with the file that was here.
    pub why: Option<String>,
    /// The slot it may go live from.
    pub from_slot: u64,
}

/// Where what has arrived of a model's file is kept.
pub fn partial(data_dir: &Path, model: &Pubkey) -> PathBuf {
    models::path(data_dir, model).with_extension(EXTENSION)
}

/// Where the name of the sender without the key whose file is arriving is kept: the SHA-256 of
/// the name it gave.
pub fn sender_path(data_dir: &Path, model: &Pubkey) -> PathBuf {
    models::path(data_dir, model).with_extension(SENDER_EXTENSION)
}

/// Removes what had arrived of a model's file, and who sent it.
pub fn forget(data_dir: &Path, model: &Pubkey) {
    let _ = std::fs::remove_file(partial(data_dir, model));
    let _ = std::fs::remove_file(sender_path(data_dir, model));
}

/// For a node that starts: puts a file that had arrived whole in its place, and removes what arrived
/// of models that no longer wait for one. `waiting`: the length of a model's file, if it does.
pub fn tidy(data_dir: &Path, waiting: impl Fn(&Pubkey) -> Option<u64>) {
    let Ok(entries) = std::fs::read_dir(data_dir.join(MODELS_DIR)) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Some(model) = name
            .strip_suffix(EXTENSION)
            .and_then(|n| n.strip_suffix('.'))
        else {
            continue;
        };
        let model = Pubkey::from_str(model).ok();
        let here = entry.metadata().map_or(0, |m| m.len());
        let _ = match model.and_then(|m| Some((m, waiting(&m)?))) {
            Some((_, length)) if here < length => continue,
            Some((model, length)) if here == length => {
                std::fs::rename(entry.path(), models::path(data_dir, &model))
            }
            _ => std::fs::remove_file(entry.path()),
        };
    }
    // Who sends a file that has stopped arriving, or has arrived.
    let Ok(entries) = std::fs::read_dir(data_dir.join(MODELS_DIR)) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Some(stem) = name.strip_suffix(SENDER_EXTENSION) else {
            continue;
        };
        if !entry
            .path()
            .with_file_name(format!("{stem}{EXTENSION}"))
            .exists()
        {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// Why `left` more bytes can't be taken in with `free` on the disk (`None`: it can't be told, and
/// then the write itself says).
fn no_room(free: Option<u64>, left: u64) -> Option<String> {
    let free = free.filter(|&free| free < left.saturating_add(RESERVE))?;
    let mb = |b: u64| b / 1_000_000;
    Some(format!("There isn't room for it: {} MB are free, {} MB of the file are left to send, and {} MB stay free for the chain's blocks.", mb(free), mb(left), mb(RESERVE)))
}

// ----- the node's end -----

pub fn routes() -> Router<Arc<Node>> {
    Router::new().route("/sync/upload/{model}", get(progress).post(receive))
}

fn busy() -> Response {
    refuse(
        StatusCode::SERVICE_UNAVAILABLE,
        "busy",
        "This node couldn't look at that just now. Send it again.",
    )
}

/// A model the chain says is coming, or has.
struct Asked {
    file: ModelFile,
    progress: Progress,
    authority: Option<Pubkey>,
}

fn asked(node: &Node, model: &str) -> Result<Asked, Response> {
    if node.options.follows {
        return Err(refuse(
            StatusCode::FORBIDDEN,
            "follows",
            "This node follows another one, and gets models' files from there.",
        ));
    }
    let Some(upcoming) = node.upcoming() else {
        return Err(refuse(
            StatusCode::NOT_FOUND,
            "lane",
            "This chain doesn't have the model lane.",
        ));
    };
    let none = || {
        refuse(
            StatusCode::NOT_FOUND,
            "none",
            "No model with that address has been announced on this chain.",
        )
    };
    let key = Pubkey::from_str(model)
        .ok()
        .filter(|m| m.to_string() == model)
        .ok_or_else(none)?;
    let (record, authority, genesis) = {
        let chain = node.chain();
        let record = chain
            .rollup
            .get_account(&key)
            .and_then(|a| ModelRecord::of(&a))
            .ok_or_else(none)?;
        let rules = chain
            .rollup
            .get_account(&lane::rules_address())
            .and_then(|a| Rules::of(&a));
        (
            record,
            rules.and_then(|r| r.authority),
            chain.genesis.genesis_blockhash.clone(),
        )
    };
    let file = ModelFile::of(&record);
    let (status, why) = match upcoming.list().into_iter().find(|m| m.file.model == key) {
        Some(m) => (m.status, m.why),
        None if record.live => ("live", None),
        None => {
            return Err(refuse(
                StatusCode::CONFLICT,
                "refused",
                "This chain can't take that model: the node's log says why.",
            ))
        }
    };
    let length = |path: PathBuf| std::fs::metadata(path).map_or(0, |m| m.len());
    let have = match status {
        // Whole and in its place, and the node hasn't got to it yet.
        "no file"
            if why.is_none() && length(models::path(node.data_dir(), &key)) == file.length =>
        {
            file.length
        }
        "no file" => length(partial(node.data_dir(), &key)),
        _ => file.length,
    };
    let progress = Progress {
        genesis,
        model: model.to_string(),
        length: file.length,
        have,
        status: status.to_string(),
        why,
        from_slot: record.from_slot,
    };
    Ok(Asked {
        file,
        progress,
        authority,
    })
}

async fn progress(
    State(node): State<Arc<Node>>,
    headers: HeaderMap,
    uri: Uri,
    UrlPath(model): UrlPath<String>,
) -> Response {
    if !authorized(&node, &headers, &uri) {
        return unauthorized();
    }
    match tokio::task::spawn_blocking(move || asked(&node, &model)).await {
        Ok(Ok(a)) => Json(a.progress).into_response(),
        Ok(Err(refused)) => refused,
        Err(_) => busy(),
    }
}

/// What a node keeps of the files being sent to it (`Node::uploads`).
pub struct Uploads {
    /// Held while a piece is written: two senders would write over each other.
    writing: tokio::sync::Mutex<()>,
    /// Held while a piece sent without the key arrives, so that only one at a time is read.
    reading: tokio::sync::Semaphore,
    /// The SHA-256 so far of each file arriving without the key, and how far it is.
    sums: std::sync::Mutex<HashMap<Pubkey, (u64, Sha256)>>,
}

impl Default for Uploads {
    fn default() -> Uploads {
        Uploads {
            writing: tokio::sync::Mutex::new(()),
            reading: tokio::sync::Semaphore::new(1),
            sums: std::sync::Mutex::new(HashMap::new()),
        }
    }
}

impl Uploads {
    fn sums(&self) -> std::sync::MutexGuard<'_, HashMap<Pubkey, (u64, Sha256)>> {
        self.sums.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The SHA-256 of the first `have` bytes of `tmp`: as it was kept, or read again (after a
    /// restart).
    fn sum(&self, model: &Pubkey, tmp: &Path, have: u64) -> std::io::Result<Sha256> {
        let mut sum = Sha256::new();
        if have == 0 {
            return Ok(sum);
        }
        if let Some((_, kept)) = self.sums().get(model).filter(|(at, _)| *at == have) {
            return Ok(kept.clone());
        }
        let mut file = std::fs::File::open(tmp)?.take(have);
        let mut buffer = vec![0; READ_AT_ONCE];
        loop {
            match file.read(&mut buffer)? {
                0 => return Ok(sum),
                n => sum.update(&buffer[..n]),
            }
        }
    }
}

#[derive(Debug, Deserialize)]
struct PieceQuery {
    at: u64,
}

/// Who sends a piece.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Sender {
    /// The key that adds models: it signed the piece.
    Key,
    /// Anyone, by the SHA-256 (hex) of the name it gave.
    Named(String),
}

const BY_KEY: &str = "The key that adds models is sending this file. Send it again once that is done, if it isn't live by then.";
const BY_ANOTHER: &str = "Another sender is sending this file. It is taken from the beginning again once nothing of it has arrived for 10 minutes.";

/// Whose the file arriving for a model is, to `sender`.
enum Standing {
    /// `sender`'s own: it carries on where it is.
    Theirs,
    /// Nothing is here, or what is may go: `sender` starts the file from the beginning.
    Free,
    /// Another sender's.
    Taken(&'static str),
}

fn standing(data_dir: &Path, model: &Pubkey, sender: &Sender) -> Standing {
    let (tmp, named) = (partial(data_dir, model), sender_path(data_dir, model));
    let holder = std::fs::read_to_string(&named).ok();
    if !tmp.exists() && holder.is_none() {
        return Standing::Free;
    }
    let quiet = [&tmp, &named]
        .iter()
        .filter_map(|p| std::fs::metadata(p).ok()?.modified().ok())
        .max()
        .and_then(|last| SystemTime::now().duration_since(last).ok())
        .unwrap_or(Duration::ZERO);
    match (sender, holder) {
        (Sender::Key, None) => Standing::Theirs,
        (Sender::Key, Some(_)) => Standing::Free,
        (Sender::Named(_), None) => Standing::Taken(BY_KEY),
        (Sender::Named(me), Some(them)) if *me == them => Standing::Theirs,
        (Sender::Named(_), Some(_)) if quiet >= HELD_FOR => Standing::Free,
        (Sender::Named(_), Some(_)) => Standing::Taken(BY_ANOTHER),
    }
}

/// `sender` starts `model`'s file from the beginning: what was here goes.
fn start(node: &Node, model: &Pubkey, sender: &Sender) -> std::io::Result<()> {
    forget(node.data_dir(), model);
    node.uploads.sums().remove(model);
    match sender {
        Sender::Key => Ok(()),
        Sender::Named(who) => std::fs::write(sender_path(node.data_dir(), model), who),
    }
}

/// Who sent the piece `headers` come with, or why it can't be taken.
fn sender_of(a: &Asked, at: u64, sha256: &str, headers: &HeaderMap) -> Result<Sender, Response> {
    let text = |name: &str| headers.get(name).and_then(|v| v.to_str().ok());
    if let Some(signed) = text(SIGNATURE_HEADER) {
        let signature = STANDARD
            .decode(signed)
            .ok()
            .and_then(|b| Signature::try_from(b.as_slice()).ok());
        let signed = a.authority.zip(signature).is_some_and(|(key, s)| {
            s.verify(
                key.as_ref(),
                message(&a.progress.genesis, &a.file.model, at, sha256).as_bytes(),
            )
        });
        return match signed {
            true => Ok(Sender::Key),
            false => Err(refuse(StatusCode::FORBIDDEN, "signature", "Only the key that adds models to this chain can sign their files' pieces, and this isn't signed by it.")),
        };
    }
    let named = text(SENDER_HEADER).filter(|name| {
        NAME_LENGTHS.contains(&name.len())
            && name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    });
    match named {
        Some(name) => Ok(Sender::Named(hex::encode(Sha256::digest(name)))),
        None => Err(refuse(StatusCode::FORBIDDEN, "signature", "A piece is signed by the key that adds models to this chain, or comes with its sender's name in X-Neuron-Sender: 32 to 128 letters, digits, - or _.")),
    }
}

async fn receive(
    State(node): State<Arc<Node>>,
    UrlPath(model): UrlPath<String>,
    query: Result<Query<PieceQuery>, axum::extract::rejection::QueryRejection>,
    request: Request,
) -> Response {
    let (head, body) = request.into_parts();
    if !authorized(&node, &head.headers, &head.uri) {
        return unauthorized();
    }
    let Ok(Query(PieceQuery { at })) = query else {
        return refuse(
            StatusCode::BAD_REQUEST,
            "query",
            "Say where the piece goes: ?at=<offset>.",
        );
    };
    // Who sends it, before any of it is read.
    let (looks, name) = (node.clone(), model.clone());
    let a = match tokio::task::spawn_blocking(move || asked(&looks, &name)).await {
        Ok(Ok(a)) => a,
        Ok(Err(refused)) => return refused,
        Err(_) => return busy(),
    };
    let sha256 = head
        .headers
        .get(SHA_HEADER)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .to_string();
    let sender = match sender_of(&a, at, &sha256, &head.headers) {
        Ok(sender) => sender,
        Err(refused) => return refused,
    };
    if a.progress.status != "no file" || a.progress.have == a.file.length {
        return Json(a.progress).into_response();
    }
    let _reading = match &sender {
        Sender::Key => None,
        Sender::Named(_) => {
            let (looks, who, key) = (node.clone(), sender.clone(), a.file.model);
            let now = tokio::task::spawn_blocking(move || standing(looks.data_dir(), &key, &who));
            if let Ok(Standing::Taken(why)) = now.await {
                return refuse(StatusCode::CONFLICT, "taken", why);
            }
            match node.uploads.reading.try_acquire() {
                Ok(permit) => Some(permit),
                Err(_) => {
                    return refuse(
                        StatusCode::SERVICE_UNAVAILABLE,
                        "busy",
                        "Another piece sent without the key is arriving. Send it again.",
                    )
                }
            }
        }
    };
    let room = (a.file.length - at.min(a.file.length)).min(MAX_PIECE as u64) as usize;
    let piece = match tokio::time::timeout(PIECE_TIMEOUT, to_bytes(body, room)).await {
        Ok(Ok(piece)) if !piece.is_empty() => piece,
        Ok(_) => {
            return refuse(
                StatusCode::PAYLOAD_TOO_LARGE,
                "size",
                format!("A piece is 1 to {MAX_PIECE} bytes, and ends where the file does."),
            )
        }
        Err(_) => {
            return refuse(
                StatusCode::REQUEST_TIMEOUT,
                "slow",
                "The piece took too long to arrive. Send it again.",
            )
        }
    };
    let _one = node.uploads.writing.lock().await;
    let writes = node.clone();
    let piece = Piece {
        at,
        sha256,
        bytes: piece,
    };
    match tokio::task::spawn_blocking(move || {
        store(&writes, &a.file, &piece, &sender).and_then(|()| asked(&writes, &model))
    })
    .await
    {
        Ok(Ok(a)) => Json(a.progress).into_response(),
        Ok(Err(refused)) => refused,
        Err(_) => busy(),
    }
}

/// A piece that has arrived: where it goes, the SHA-256 its sender gave, and its bytes.
struct Piece {
    at: u64,
    sha256: String,
    bytes: Bytes,
}

/// How much of the files announced and not here yet is still to arrive, with `file` at `have`.
fn left_to_arrive(node: &Node, file: &ModelFile, have: u64) -> u64 {
    let Some(upcoming) = node.upcoming() else {
        return file.length.saturating_sub(have);
    };
    let length = |path: PathBuf| std::fs::metadata(path).map_or(0, |m| m.len());
    let left = |m: &models::UpcomingModel| match m.file.model == file.model {
        true => file.length.saturating_sub(have),
        // Whole and in its place, and the node hasn't got to it yet.
        false
            if m.why.is_none()
                && length(models::path(node.data_dir(), &m.file.model)) == m.file.length =>
        {
            0
        }
        false => m
            .file
            .length
            .saturating_sub(length(partial(node.data_dir(), &m.file.model))),
    };
    let waiting = upcoming
        .list()
        .into_iter()
        .filter(|m| m.status == "no file");
    waiting.map(|m| left(&m)).sum()
}

/// Puts `piece` at the end of what is here of `file`, which has to be where it goes. With the
/// last one the file is whole and takes its place. A file sent without the key is hashed as it
/// arrives, and thrown away before its last piece goes in unless it is the announced one.
fn store(node: &Node, file: &ModelFile, piece: &Piece, sender: &Sender) -> Result<(), Response> {
    if hex::encode(Sha256::digest(&piece.bytes)) != piece.sha256 {
        return Err(refuse(
            StatusCode::BAD_REQUEST,
            "piece",
            "The piece doesn't have the SHA-256 it was sent with. Send it again.",
        ));
    }
    let failed = |e: std::io::Error| {
        refuse(
            StatusCode::INSUFFICIENT_STORAGE,
            "disk",
            format!("The piece couldn't be written: {e}."),
        )
    };
    let data_dir = node.data_dir();
    let (tmp, dest) = (
        partial(data_dir, &file.model),
        models::path(data_dir, &file.model),
    );
    let dir = dest.parent().expect("a file in a folder");
    std::fs::create_dir_all(dir).map_err(failed)?;
    match standing(data_dir, &file.model, sender) {
        Standing::Taken(why) => return Err(refuse(StatusCode::CONFLICT, "taken", why)),
        Standing::Free => start(node, &file.model, sender).map_err(failed)?,
        Standing::Theirs => {}
    }
    let have = std::fs::metadata(&tmp).map_or(0, |m| m.len());
    if piece.at != have {
        let body = json!({"error": "at", "message": format!("The next piece goes at {have}, not {}.", piece.at), "have": have});
        return Err((StatusCode::CONFLICT, Json(body)).into_response());
    }
    let left = match sender {
        Sender::Key => file.length.saturating_sub(have),
        Sender::Named(_) => left_to_arrive(node, file, have),
    };
    if let Some(why) = no_room(disk::free(dir), left) {
        return Err(refuse(StatusCode::INSUFFICIENT_STORAGE, "disk", why));
    }
    let whole = have + piece.bytes.len() as u64 == file.length;
    let sum = match sender {
        Sender::Key => None,
        Sender::Named(_) => {
            let mut sum = node.uploads.sum(&file.model, &tmp, have).map_err(failed)?;
            sum.update(&piece.bytes);
            let hashed: [u8; 32] = sum.clone().finalize().into();
            if whole && hashed != file.sha256 {
                forget(data_dir, &file.model);
                node.uploads.sums().remove(&file.model);
                warn!("model {}: a file sent without the key isn't the one announced, and was thrown away", file.model);
                return Err(refuse(StatusCode::BAD_REQUEST, "file", "The whole file doesn't have the SHA-256 the chain announced for it, so what had arrived was thrown away."));
            }
            Some(sum)
        }
    };
    if have == 0 {
        info!(
            "model {}: its file is being sent here, {:.1} MB{}",
            file.model,
            file.length as f64 / 1e6,
            if sum.is_some() {
                ", without the key"
            } else {
                ""
            }
        );
    }
    let mut out = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&tmp)
        .map_err(failed)?;
    // Through a handle opened to write: Windows refuses to cut a file through one opened to
    // append.
    let cut_back = || {
        let _ = OpenOptions::new()
            .write(true)
            .open(&tmp)
            .and_then(|f| f.set_len(have));
    };
    if let Err(e) = out.write_all(&piece.bytes).and_then(|()| out.sync_data()) {
        drop(out);
        cut_back();
        return Err(failed(e));
    }
    drop(out);
    if let Some(sum) = sum {
        node.uploads
            .sums()
            .insert(file.model, (have + piece.bytes.len() as u64, sum));
    }
    if whole {
        if let Err(e) = std::fs::rename(&tmp, &dest) {
            // Without its last piece it is asked for again.
            cut_back();
            return Err(failed(e));
        }
        let _ = std::fs::remove_file(sender_path(data_dir, &file.model));
        node.uploads.sums().remove(&file.model);
        let _ = sync_dir(dir);
        info!(
            "model {}: its whole file has arrived, at {}",
            file.model,
            dest.display()
        );
        if let Some(upcoming) = node.upcoming() {
            upcoming.arrived(&file.model);
        }
    }
    Ok(())
}

// ----- the sending end -----

/// How often a piece that didn't get through is sent again before giving up.
const TRIES: u32 = 30;
const LONGEST_WAIT: Duration = Duration::from_secs(30);
/// How often the node is asked whether it has got the file ready.
const LOOK_EVERY: Duration = Duration::from_secs(2);

/// One answer of the node's: what it says, or why it didn't take the piece.
enum Said {
    Progress(Progress),
    /// The next piece goes somewhere else.
    At(u64),
    /// Not now: worth sending again.
    Later(String),
}

struct Receiver {
    base: String,
    token: Option<String>,
    http: reqwest::Client,
}

impl Receiver {
    async fn ask(&self, request: reqwest::RequestBuilder) -> Result<Said> {
        let request = match &self.token {
            Some(token) => request.bearer_auth(token),
            None => request,
        };
        let response = match request.send().await {
            Ok(r) => r,
            Err(e) => return Ok(Said::Later(format!("{e}"))),
        };
        let status = response.status();
        let body = match response.bytes().await {
            Ok(b) => b,
            Err(e) => return Ok(Said::Later(format!("{e}"))),
        };
        if status.is_success() {
            let progress = serde_json::from_slice(&body)
                .with_context(|| format!("{} didn't answer as a neuron-node does", self.base))?;
            return Ok(Said::Progress(progress));
        }
        let said: serde_json::Value = serde_json::from_slice(&body).unwrap_or_default();
        if let Some(have) = said["have"].as_u64() {
            return Ok(Said::At(have));
        }
        let why = match said["message"].as_str() {
            Some(m) => format!("{} answered: {m}", self.base),
            None => format!("{} answered {status}", self.base),
        };
        // A full disk stays full; the rest of these pass, and a file another sender has is free
        // again once it stops.
        let passes = status.as_u16() == 429
            || status.as_u16() == 408
            || (status.is_server_error() && status.as_u16() != 507)
            || said["error"] == "piece"
            || said["error"] == "taken";
        if passes {
            return Ok(Said::Later(why));
        }
        bail!("{why}");
    }
}

/// How many times in a row something didn't get through.
#[derive(Default)]
struct Patience {
    tries: u32,
}

impl Patience {
    /// Waits before the next try, longer each time, or gives up.
    async fn wait(&mut self, why: String, say: &mut impl FnMut(&str)) -> Result<()> {
        self.tries += 1;
        if self.tries > TRIES {
            bail!("{why}. It was tried {TRIES} times; run this again to carry on where it stopped");
        }
        let wait = Duration::from_secs(1 << self.tries.min(10)).min(LONGEST_WAIT);
        say(&format!("{why}; trying again in {wait:?}"));
        tokio::time::sleep(wait).await;
        Ok(())
    }
}

/// Sends `blob`, the file of the announced model `file`, to the node at `to` (its RPC address, or a
/// site that passes /sync on to it), carrying on where an earlier try stopped, and waits until the
/// node has checked it. Each piece is signed by `authority`, or without it sent under the name
/// [`sender_name`] makes from the file. `say` is told how it goes.
pub async fn send(
    to: &str,
    token: Option<String>,
    authority: Option<&Keypair>,
    file: &ModelFile,
    blob: &[u8],
    piece: usize,
    mut say: impl FnMut(&str),
) -> Result<Progress> {
    let base = to.trim_end_matches('/').to_string();
    let url = reqwest::Url::parse(&base).with_context(|| format!("{to} isn't a URL"))?;
    if !matches!(url.scheme(), "http" | "https") {
        bail!("{to}: send to an http:// or https:// address");
    }
    let http = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(PIECE_TIMEOUT)
        .user_agent(crate::sync::software())
        .build()
        .context("building the HTTP client")?;
    let node = Receiver {
        base: base.clone(),
        token,
        http,
    };
    let path = format!("{base}/sync/upload/{}", file.model);
    let mut patience = Patience::default();
    let mut progress = loop {
        match node.ask(node.http.get(&path)).await? {
            Said::Progress(p) => break p,
            Said::At(_) => bail!("{base} didn't answer as a neuron-node does"),
            Said::Later(why) => patience.wait(why, &mut say).await?,
        }
    };
    if progress.have > 0 && progress.status == "no file" {
        say(&format!(
            "{:.1} MB of it are there already",
            progress.have as f64 / 1e6
        ));
    }
    let (started, first) = (Instant::now(), progress.have);
    let mut told = Instant::now();
    let mut name = None;
    while progress.status == "no file" && progress.have < file.length {
        let at = progress.have;
        let end = (at + piece.clamp(1, MAX_PIECE) as u64).min(file.length);
        let bytes = blob
            .get(at as usize..end as usize)
            .context("the file is shorter than the chain says")?;
        let sha256 = hex::encode(Sha256::digest(bytes));
        let (header, value) = match authority {
            Some(key) => {
                let signed = message(&progress.genesis, &file.model, at, &sha256);
                let signature = key.sign_message(signed.as_bytes());
                (SIGNATURE_HEADER, STANDARD.encode(signature.as_ref()))
            }
            None => (
                SENDER_HEADER,
                name.get_or_insert_with(|| sender_name(&progress.genesis, &file.model, blob))
                    .clone(),
            ),
        };
        let request = node
            .http
            .post(format!("{path}?at={at}"))
            .header(SHA_HEADER, &sha256)
            .header(header, value)
            .body(bytes.to_vec());
        match node.ask(request).await? {
            Said::Progress(p) => {
                progress = p;
                if progress.have <= at {
                    bail!(
                        "the node can't use the file: {}",
                        progress
                            .why
                            .unwrap_or_else(|| "it has less of it than before".into())
                    );
                }
                patience = Patience::default();
            }
            Said::At(have) => progress.have = have,
            Said::Later(why) => patience.wait(why, &mut say).await?,
        }
        if told.elapsed() > Duration::from_secs(10) {
            told = Instant::now();
            let rate = progress.have.saturating_sub(first) as f64
                / started.elapsed().as_secs_f64().max(0.001);
            let left = (file.length - progress.have) as f64 / rate.max(1.0);
            say(&format!(
                "{:.0} of {:.0} MB, {:.1} MB/s, about {:.0} minutes left",
                progress.have as f64 / 1e6,
                file.length as f64 / 1e6,
                rate / 1e6,
                (left / 60.0).ceil()
            ));
        }
    }
    if progress.status == "no file" {
        say("all of it is there; the node is checking it");
    }
    loop {
        match node.ask(node.http.get(&path)).await? {
            Said::Progress(p) if p.status == "ready" || p.status == "live" => return Ok(p),
            Said::Progress(Progress { why: Some(why), .. }) => {
                bail!("the node can't use the file: {why}")
            }
            Said::Later(why) => patience.wait(why, &mut say).await?,
            _ => tokio::time::sleep(LOOK_EVERY).await,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_taken_in_only_if_the_chain_keeps_its_room() {
        let free_here = disk::free(&std::env::temp_dir());
        assert!(cfg!(not(unix)) || free_here.is_some_and(|free| free > 0));
        assert_eq!(disk::free(Path::new("/no such place")), None);
        assert_eq!(
            (no_room(None, 1), no_room(Some(RESERVE + 5), 5)),
            (None, None)
        );
        let why = no_room(Some(RESERVE + 4), 5).unwrap();
        assert!(
            why.starts_with("There isn't room for it: 2147 MB are free"),
            "{why}"
        );
    }
}
