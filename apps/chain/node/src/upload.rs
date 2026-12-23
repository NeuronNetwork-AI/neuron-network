//! Sending a model's file to the node that makes a chain's blocks, over the same address the rest
//! of the chain is read from (`crate::sync`), so whoever may add models needs no way into the
//! machine it runs on. `neuron-node model upload` is the sending end ([`send`]).
//!
//! The chain has to say the model is coming first (an announcement, `neuron_sequencer::added`): that
//! gives the file's hash and length. Each piece is signed by the lane's authority, the key that
//! signed the announcement, over the chain, the model, where the piece goes and the piece's own
//! hash ([`message`]). The signature is checked before any of the piece is read, so nobody else can
//! make a node store or hash anything.
//!
//! - `GET /sync/upload/<model>`: how much of the file is here and what came of it ([`Progress`]).
//! - `POST /sync/upload/<model>?at=<offset>`: the next piece, `MAX_PIECE` bytes at most, with its
//!   SHA-256 in `X-Neuron-Sha256` (hex) and the signature in `X-Neuron-Signature` (base64). Pieces
//!   go in order. One for another place gets 409 and `have`, where the next one goes, which is how
//!   a sender that was cut off finds its place again.
//!
//! What has arrived is kept in `models/<address>.nllm.upload`, across restarts too. Whole, it takes
//! the place of the model's file, which the node then checks against the announced hash like any
//! other (`crate::models`).

// What went wrong is the answer the sender gets, as it is.
#![allow(clippy::result_large_err)]

use {
    crate::{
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
    log::info,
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
        fs::OpenOptions,
        io::Write,
        path::{Path, PathBuf},
        str::FromStr,
        sync::Arc,
        time::{Duration, Instant},
    },
};

/// The most one piece may hold. Small enough for a home connection to send in a few seconds, so
/// one that is lost costs little.
pub const MAX_PIECE: usize = 8 << 20;
/// What has to stay free on the disk once the whole file is there: the chain writes its blocks and
/// snapshots to the same one, and stops when it is full.
pub const RESERVE: u64 = 2 << 30;
/// How long one piece may take to arrive.
const PIECE_TIMEOUT: Duration = Duration::from_secs(300);
/// The first line of what is signed, so a signature made for anything else is never one for this.
pub const HEADING: &str = "Neuron Network: a piece of a model's file";
pub const SHA_HEADER: &str = "x-neuron-sha256";
pub const SIGNATURE_HEADER: &str = "x-neuron-signature";
const EXTENSION: &str = "nllm.upload";

/// What the authority signs to send the piece with this SHA-256 (hex), which goes at `at`.
pub fn message(genesis: &str, model: &Pubkey, at: u64, sha256: &str) -> String {
    format!("{HEADING}\n{genesis}\n{model}\n{at}\n{sha256}")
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
}

#[cfg(not(unix))]
fn free_bytes(_path: &Path) -> Option<u64> {
    None
}

/// Bytes free for this process on the disk `path` is on.
#[cfg(unix)]
fn free_bytes(path: &Path) -> Option<u64> {
    use std::os::unix::ffi::OsStrExt;
    let path = std::ffi::CString::new(path.as_os_str().as_bytes()).ok()?;
    let mut stat = std::mem::MaybeUninit::<libc::statvfs>::uninit();
    // SAFETY: `path` is a C string and `stat` is big enough for what statvfs writes, which it
    // has written when it returns 0.
    let stat = unsafe {
        if libc::statvfs(path.as_ptr(), stat.as_mut_ptr()) != 0 {
            return None;
        }
        stat.assume_init()
    };
    #[allow(clippy::unnecessary_cast)] // u32 on a Mac, u64 on Linux
    Some((stat.f_bavail as u64).saturating_mul(stat.f_frsize as u64))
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

#[derive(Debug, Deserialize)]
struct PieceQuery {
    at: u64,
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
    let text = |name: &str| {
        head.headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default()
            .to_string()
    };
    let sha256 = text(SHA_HEADER);
    let signature = STANDARD
        .decode(text(SIGNATURE_HEADER))
        .ok()
        .and_then(|b| Signature::try_from(b.as_slice()).ok());
    let signed = a.authority.zip(signature).is_some_and(|(key, s)| {
        s.verify(
            key.as_ref(),
            message(&a.progress.genesis, &a.file.model, at, &sha256).as_bytes(),
        )
    });
    if !signed {
        return refuse(StatusCode::FORBIDDEN, "signature", "Only the key that adds models to this chain can send their files, and this isn't signed by it.");
    }
    if a.progress.status != "no file" || a.progress.have == a.file.length {
        return Json(a.progress).into_response();
    }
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
    // One at a time from here: two senders would write over each other.
    let _one = node.uploads.lock().await;
    let writes = node.clone();
    match tokio::task::spawn_blocking(move || {
        store(&writes, &a.file, at, &sha256, &piece).and_then(|()| asked(&writes, &model))
    })
    .await
    {
        Ok(Ok(a)) => Json(a.progress).into_response(),
        Ok(Err(refused)) => refused,
        Err(_) => busy(),
    }
}

/// Puts `piece` at the end of what is here of `file`, which has to be `at`. With the last one the
/// file is whole and takes its place.
fn store(
    node: &Node,
    file: &ModelFile,
    at: u64,
    sha256: &str,
    piece: &Bytes,
) -> Result<(), Response> {
    if hex::encode(Sha256::digest(piece)) != sha256 {
        return Err(refuse(
            StatusCode::BAD_REQUEST,
            "piece",
            "The piece doesn't have the SHA-256 it was signed with. Send it again.",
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
    let have = std::fs::metadata(&tmp).map_or(0, |m| m.len());
    if at != have {
        let body = json!({"error": "at", "message": format!("The next piece goes at {have}, not {at}."), "have": have});
        return Err((StatusCode::CONFLICT, Json(body)).into_response());
    }
    if let Some(why) = no_room(free_bytes(dir), file.length.saturating_sub(have)) {
        return Err(refuse(StatusCode::INSUFFICIENT_STORAGE, "disk", why));
    }
    if have == 0 {
        info!(
            "model {}: its file is being sent here, {:.1} MB",
            file.model,
            file.length as f64 / 1e6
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
    if let Err(e) = out.write_all(piece).and_then(|()| out.sync_data()) {
        drop(out);
        cut_back();
        return Err(failed(e));
    }
    drop(out);
    if have + piece.len() as u64 == file.length {
        if let Err(e) = std::fs::rename(&tmp, &dest) {
            // Without its last piece it is asked for again.
            cut_back();
            return Err(failed(e));
        }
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
        // A full disk stays full; the rest of these pass.
        let passes = status.as_u16() == 429
            || status.as_u16() == 408
            || (status.is_server_error() && status.as_u16() != 507)
            || said["error"] == "piece";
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
/// node has checked it. `say` is told how it goes.
pub async fn send(
    to: &str,
    token: Option<String>,
    authority: &Keypair,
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
    while progress.status == "no file" && progress.have < file.length {
        let at = progress.have;
        let end = (at + piece.clamp(1, MAX_PIECE) as u64).min(file.length);
        let bytes = blob
            .get(at as usize..end as usize)
            .context("the file is shorter than the chain says")?;
        let sha256 = hex::encode(Sha256::digest(bytes));
        let signature = STANDARD.encode(
            authority
                .sign_message(message(&progress.genesis, &file.model, at, &sha256).as_bytes())
                .as_ref(),
        );
        let request = node
            .http
            .post(format!("{path}?at={at}"))
            .header(SHA_HEADER, &sha256)
            .header(SIGNATURE_HEADER, signature)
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
        let free_here = free_bytes(&std::env::temp_dir());
        assert!(cfg!(not(unix)) || free_here.is_some_and(|free| free > 0));
        assert_eq!(free_bytes(Path::new("/no such place")), None);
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
