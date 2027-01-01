//! Models added to the running chain (`neuron_sequencer::added`), on the node: where their files
//! are, and getting them ready before the block that needs them.
//!
//! A model's file is `data_dir/models/<address>.nllm`, the same place a genesis model's is. The
//! operator puts it there ([`place`], `neuron-node model place`), or whoever may add models sends
//! it (`crate::upload`); a node that follows another downloads it. Its address follows from its SHA-256, and the chain says the hash and the length,
//! so a file is never taken on trust: one that isn't the announced model is left alone and said so.
//!
//! [`Upcoming`] keeps the models announced and not live yet, and a thread of its own that prepares
//! each file as soon as it is there (minutes of hashing for a big one). The block loop never waits
//! for it: a model goes into a block once it is ready and its slot has come, however late that is.
//!
//! No node keeps a model's weights in memory for the chain: the chain's state holds the leaf of
//! each 10 MiB piece, and the bytes are read from the file when a transaction reads them
//! ([`FileWeights`]). A node runs the models it is told to ([`Chosen`], `--models`). For any other
//! it needs only the model's outline, `models/<address>.leaves`: the facts of its file and the
//! leaves of its pieces ([`Outline`]). A node that prepares a file writes its outline beside it;
//! one that follows another without the file gets the outline from there, and the state root of
//! the block that adds the model, or of the snapshot it starts from, shows whether it is right.

use {
    crate::genesis::{sync_dir, MODELS_DIR},
    anyhow::{bail, Context, Result},
    log::{info, warn},
    neuron_sequencer::{
        added::{inspect, model_address, Inspected, ModelRecord, Outline, Prepared, WeightsSource},
        lane, Rollup,
    },
    sha2::{Digest, Sha256},
    solana_account::ReadableAccount,
    solana_clock::Slot,
    solana_pubkey::Pubkey,
    std::{
        collections::{BTreeMap, BTreeSet},
        io::{Read, Seek, SeekFrom},
        path::{Path, PathBuf},
        str::FromStr,
        sync::{Arc, Condvar, Mutex, MutexGuard},
        time::{Duration, Instant, SystemTime},
    },
};

/// How often the thread looks for files that weren't there.
const LOOK_EVERY: Duration = Duration::from_secs(1);
/// How long a file that couldn't be read is left before it is tried again.
const RETRY_AFTER: Duration = Duration::from_secs(10);

/// A model added after genesis, by its file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ModelFile {
    pub model: Pubkey,
    pub sha256: [u8; 32],
    pub length: u64,
}

impl ModelFile {
    pub fn of(record: &ModelRecord) -> ModelFile {
        ModelFile {
            model: record.address(),
            sha256: record.sha256,
            length: record.length,
        }
    }
}

/// Where a model's file is in a data dir, or goes.
pub fn path(data_dir: &Path, model: &Pubkey) -> PathBuf {
    data_dir.join(MODELS_DIR).join(format!("{model}.nllm"))
}

/// Where a model's outline is in a data dir, or goes.
pub fn outline_path(data_dir: &Path, model: &Pubkey) -> PathBuf {
    data_dir.join(MODELS_DIR).join(format!("{model}.leaves"))
}

/// Which of the models added after genesis a node runs: it runs their answers again and keeps
/// their files. It takes every other one's answers as recorded and keeps only its outline. The
/// models of the genesis are always run, unless the node takes every answer as recorded.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub enum Chosen {
    /// Every one (the default).
    #[default]
    All,
    /// Those named (`--models`).
    These(BTreeSet<Pubkey>),
    /// None (a node that takes every answer as recorded).
    Nothing,
}

impl Chosen {
    pub fn runs(&self, model: &Pubkey) -> bool {
        match self {
            Chosen::All => true,
            Chosen::These(models) => models.contains(model),
            Chosen::Nothing => false,
        }
    }
}

/// Where a node without a model's file keeps a piece of it that a block's transactions read, once
/// it has had it from the node it follows.
pub fn piece_path(data_dir: &Path, model: &Pubkey, index: u32) -> PathBuf {
    data_dir
        .join(MODELS_DIR)
        .join(format!("{model}.pieces"))
        .join(index.to_string())
}

/// Keeps a piece of a model's file that this node had from another (`piece_path`), so that
/// replaying the block again needs nobody. A node that can't write it only does without it.
pub fn keep_piece(data_dir: &Path, model: &Pubkey, index: u32, bytes: &[u8]) {
    let dest = piece_path(data_dir, model, index);
    let write = || -> std::io::Result<()> {
        let dir = dest.parent().expect("a file in a folder");
        std::fs::create_dir_all(dir)?;
        let tmp = dest.with_extension("part");
        std::fs::write(&tmp, bytes)?;
        std::fs::rename(&tmp, &dest)
    };
    if let Err(e) = write() {
        warn!(
            "piece {index} of model {model} can't be kept at {}: {e}",
            dest.display()
        );
    }
}

/// Reads added models' weights from their files in a data dir, for the rollup, or from the pieces
/// kept of a model whose file isn't here. The rollup checks what is read against the chain's hash.
pub struct FileWeights(pub PathBuf);

impl WeightsSource for FileWeights {
    fn read(&self, model: &Pubkey, offset: u64, len: usize) -> Result<Vec<u8>, String> {
        let path = path(&self.0, model);
        let read = || -> std::io::Result<Vec<u8>> {
            let mut file = std::fs::File::open(&path)?;
            file.seek(SeekFrom::Start(offset))?;
            let mut bytes = vec![0; len];
            file.read_exact(&mut bytes)?;
            Ok(bytes)
        };
        let index = (offset / neuron_sequencer::added::WEIGHTS_ACCOUNT as u64) as u32;
        let kept = || std::fs::read(piece_path(&self.0, model, index)).ok();
        read()
            .or_else(|e| kept().ok_or(e))
            .map_err(|e| match e.kind() {
                std::io::ErrorKind::NotFound => {
                    format!(
                        "this node doesn't have model {model}'s file at {}",
                        path.display()
                    )
                }
                _ => format!(
                    "model {model}'s file at {} can't be read: {e}",
                    path.display()
                ),
            })
    }
}

/// The outline kept for `file`, if there is one and it is of that file.
pub fn read_outline(data_dir: &Path, file: &ModelFile) -> Option<Outline> {
    let bytes = std::fs::read(outline_path(data_dir, &file.model)).ok()?;
    Outline::from_bytes(&bytes)
        .ok()
        .filter(|o| o.file.sha256 == file.sha256 && o.file.length == file.length)
}

/// Keeps `outline` in the data dir, whole or not at all. A node that can't write it only does
/// without it.
pub fn write_outline(data_dir: &Path, outline: &Outline) {
    let model = model_address(&outline.file.sha256);
    let dest = outline_path(data_dir, &model);
    let write = || -> std::io::Result<()> {
        let dir = dest.parent().expect("a file in a folder");
        std::fs::create_dir_all(dir)?;
        let tmp = dest.with_extension("leaves.part");
        std::fs::write(&tmp, outline.to_bytes())?;
        std::fs::rename(&tmp, &dest)?;
        sync_dir(dir).map_err(std::io::Error::other)
    };
    if let Err(e) = write() {
        warn!(
            "model {model}: its outline can't be kept at {}: {e}",
            dest.display()
        );
    }
}

/// `file`, ready for the block that adds it: from the file itself for a model this node runs,
/// and from its outline for one it doesn't, the file's when there is no outline yet.
pub fn ready(data_dir: &Path, file: &ModelFile, runs: bool) -> Result<Prepared, NotReady> {
    if !runs {
        if let Some(outline) = read_outline(data_dir, file) {
            return Ok(Prepared::from_outline(&outline));
        }
    }
    match prepare(data_dir, file) {
        Err(NotReady::NotNow(why)) if !runs => Err(NotReady::NotNow(format!(
            "{why}, nor its outline at {}",
            outline_path(data_dir, &file.model).display()
        ))),
        other => other,
    }
}

/// The model `file` names (`models/<address>.nllm`), if the chain's state knows it as one
/// announced or added after genesis.
pub fn asked_for(rollup: &Rollup, file: &str) -> Option<Pubkey> {
    let address = file
        .strip_prefix(MODELS_DIR)?
        .strip_prefix('/')?
        .strip_suffix(".nllm")?;
    let model = Pubkey::from_str(address)
        .ok()
        .filter(|m| m.to_string() == address)?;
    ModelRecord::of(&rollup.get_account(&model)?).map(|_| model)
}

/// A block adds a model whose file this node doesn't have: it can't be run until it does, which
/// says nothing about whether it is right.
#[derive(Debug, Clone, thiserror::Error)]
#[error(
    "block {slot} adds the model {} ({:.1} MB), and {why}. Its file (sha256 {}) goes at {}",
    file.model, file.length as f64 / 1e6, hex::encode(file.sha256), path.display()
)]
pub struct ModelNeeded {
    pub slot: Slot,
    pub file: ModelFile,
    pub path: PathBuf,
    pub why: NotReady,
}

/// Why a model's file isn't ready here.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NotReady {
    /// There is no file, or it couldn't be read just then: the same file may do later.
    NotNow(String),
    /// What is there isn't the model, or isn't one this neuron-node can run.
    NotThis(String),
}

impl std::fmt::Display for NotReady {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let (NotReady::NotNow(why) | NotReady::NotThis(why)) = self;
        f.write_str(why)
    }
}

/// Reads `file` from the data dir and gets it ready for the block that adds it, and keeps its
/// outline beside it. The file is read through the system's file cache, not into this node's
/// memory.
pub fn prepare(data_dir: &Path, file: &ModelFile) -> Result<Prepared, NotReady> {
    let path = path(data_dir, &file.model);
    let unread = |e: std::io::Error| {
        NotReady::NotNow(match e.kind() {
            std::io::ErrorKind::NotFound => "its file isn't here".into(),
            _ => format!("its file can't be read: {e}"),
        })
    };
    let len = std::fs::metadata(&path).map_err(unread)?.len();
    if len != file.length {
        return Err(NotReady::NotThis(format!(
            "the file here is {len} bytes, and the model's is {}",
            file.length
        )));
    }
    let opened = std::fs::File::open(&path).map_err(unread)?;
    // Safety: the file is only read, and a node's model files are written whole and moved into
    // place (`place`, `crate::upload`), never changed where they are.
    let blob = unsafe { memmap2::Mmap::map(&opened) }.map_err(unread)?;
    if blob.len() as u64 != file.length {
        return Err(NotReady::NotNow(
            "its file changed while it was read".into(),
        ));
    }
    // The hash first: a file that isn't the announced one is that, whatever else is wrong with it.
    let sha256: [u8; 32] = Sha256::digest(&blob[..]).into();
    if sha256 != file.sha256 {
        return Err(NotReady::NotThis(format!(
            "the file here has sha256 {}",
            hex::encode(sha256)
        )));
    }
    let prepared = Prepared::from_hashed_blob(&blob, sha256).map_err(NotReady::NotThis)?;
    write_outline(data_dir, &prepared.outline());
    Ok(prepared)
}

/// Copies the model file at `from` to its place in `data_dir`, whole or not at all, after checking
/// that it is a model. A node running there finds it.
pub fn place(data_dir: &Path, from: &Path) -> Result<(ModelFile, Inspected, PathBuf)> {
    if !crate::genesis::Genesis::path(data_dir).exists() {
        bail!(
            "{} isn't a chain's data dir: it has no genesis.json",
            data_dir.display()
        );
    }
    let (file, seen, blob) = read(from)?;
    let dest = path(data_dir, &file.model);
    let dir = dest.parent().expect("a file in a folder");
    std::fs::create_dir_all(dir)?;
    let tmp = dest.with_extension("nllm.part");
    {
        use std::io::Write;
        let mut out =
            std::fs::File::create(&tmp).with_context(|| format!("creating {}", tmp.display()))?;
        out.write_all(&blob)
            .with_context(|| format!("writing {}", tmp.display()))?;
        out.sync_all()?;
    }
    std::fs::rename(&tmp, &dest).with_context(|| format!("moving {} into place", tmp.display()))?;
    sync_dir(dir)?;
    Ok((file, seen, dest))
}

pub fn read(from: &Path) -> Result<(ModelFile, Inspected, memmap2::Mmap)> {
    let reading = || format!("reading {}", from.display());
    let opened = std::fs::File::open(from).with_context(reading)?;
    let blob = unsafe { memmap2::Mmap::map(&opened) }.with_context(reading)?;
    let seen = inspect(&blob).map_err(|e| anyhow::anyhow!("{}: {e}", from.display()))?;
    Ok((
        ModelFile {
            model: model_address(&seen.sha256),
            sha256: seen.sha256,
            length: seen.length,
        },
        seen,
        blob,
    ))
}

// ----- the models on their way -----

/// Whether this node runs a model (`Chain::runs`): for a model it doesn't, the outline does.
pub type Runs = Arc<dyn Fn(&Pubkey) -> bool + Send + Sync>;

/// Where an announced model is on this node.
enum Status {
    /// Its file isn't ready. With what came of the last try, if there was one.
    Waiting(Option<Miss>),
    Preparing,
    Ready(Box<Prepared>),
    /// The rollup holds it: it goes into the first block from its slot on.
    Held,
}

/// A file that was there and didn't do.
struct Miss {
    why: String,
    again: Tried,
}

enum Tried {
    /// It isn't the model: tried again once it has been written again (this is when it was).
    Written(SystemTime),
    /// It couldn't be read: tried again from then on.
    Until(Instant),
}

struct Entry {
    file: ModelFile,
    from_slot: Slot,
    status: Status,
    late: bool,
    ahead_of_rules: bool,
}

/// An announced model, as `getLaneModels` shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpcomingModel {
    pub file: ModelFile,
    pub from_slot: Slot,
    /// "no file", "preparing" or "ready", on this node.
    pub status: &'static str,
    /// What was wrong with the file that was here.
    pub why: Option<String>,
}

struct Inner {
    models: BTreeMap<Pubkey, Entry>,
    stop: bool,
}

/// The models announced on the chain and not live yet, and their files on this node.
pub struct Upcoming {
    data_dir: PathBuf,
    runs: Runs,
    inner: Mutex<Inner>,
    changed: Condvar,
}

impl Upcoming {
    /// The models announced in `rollup`'s state, and a thread that gets their files ready (the
    /// outlines of those `runs` says no to).
    pub fn start(data_dir: &Path, rollup: &Rollup, runs: Runs) -> Result<Arc<Upcoming>> {
        let upcoming = Arc::new(Upcoming {
            data_dir: data_dir.to_path_buf(),
            runs,
            inner: Mutex::new(Inner {
                models: BTreeMap::new(),
                stop: false,
            }),
            changed: Condvar::new(),
        });
        rollup.scan_accounts(|key, account| {
            if *account.owner() == lane::PROGRAM_ID {
                upcoming.note(*key, ModelRecord::of(account));
            }
        });
        crate::upload::tidy(data_dir, |model| {
            upcoming.inner().models.get(model).map(|e| e.file.length)
        });
        let runs = upcoming.clone();
        std::thread::Builder::new()
            .name("models".into())
            .spawn(move || runs.run())
            .context("starting the models thread")?;
        Ok(upcoming)
    }

    fn inner(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// What the chain says at `key` now, an account a block wrote. A model announced there joins
    /// the list; one that is live or was taken back leaves it. Says whether the rollup should
    /// forget its file.
    pub fn note(&self, key: Pubkey, record: Option<ModelRecord>) -> bool {
        let mut inner = self.inner();
        match record.filter(|r| !r.live && r.address() == key) {
            Some(r) => {
                let same = inner
                    .models
                    .get(&key)
                    .is_some_and(|e| e.from_slot == r.from_slot && e.file == ModelFile::of(&r));
                if !same {
                    let file = ModelFile::of(&r);
                    let path = path(&self.data_dir, &key);
                    info!(
                        "model {key} is announced for slot {}: {:.1} MB, sha256 {}. Its file goes at {}",
                        r.from_slot,
                        r.length as f64 / 1e6,
                        hex::encode(r.sha256),
                        path.display()
                    );
                    inner.models.insert(
                        key,
                        Entry {
                            file,
                            from_slot: r.from_slot,
                            status: Status::Waiting(None),
                            late: false,
                            ahead_of_rules: false,
                        },
                    );
                    self.changed.notify_all();
                }
                false
            }
            None => inner.models.remove(&key).is_some_and(|e| {
                if record.is_none() {
                    info!("the announcement of model {key} was taken back");
                }
                // What was sent of its file has no more use (it goes by another name when whole).
                let _ = std::fs::remove_file(crate::upload::partial(&self.data_dir, &key));
                matches!(e.status, Status::Held)
            }),
        }
    }

    /// The files that became ready: the rollup holds them from here on.
    pub fn take_ready(&self) -> Vec<Prepared> {
        let mut inner = self.inner();
        let ready = inner
            .models
            .values_mut()
            .filter(|e| matches!(e.status, Status::Ready(_)));
        ready
            .filter_map(|e| match std::mem::replace(&mut e.status, Status::Held) {
                Status::Ready(p) => Some(*p),
                _ => None,
            })
            .collect()
    }

    pub fn due(&self, slot: Slot, takes: impl Fn(&Pubkey) -> bool) -> Vec<Pubkey> {
        let mut inner = self.inner();
        let mut due = Vec::new();
        for (model, e) in inner.models.iter_mut().filter(|(_, e)| e.from_slot <= slot) {
            let held = matches!(e.status, Status::Held);
            if held && takes(model) {
                due.push(*model);
            } else if held && !e.ahead_of_rules {
                e.ahead_of_rules = true;
                warn!("model {model} is ready and its slot has come, but its file needs the rules for bigger models, which this chain doesn't have yet: it goes live in the first block that does ([upgrades] bigger_models)");
            } else if !held && !e.late {
                e.late = true;
                warn!("model {model} was announced for slot {} and isn't ready here: it goes live once its file is at {} and prepared", e.from_slot, path(&self.data_dir, model).display());
            }
        }
        due
    }

    /// Forget a model no block will take (the rollup refused it).
    pub fn refused(&self, model: &Pubkey) {
        self.inner().models.remove(model);
    }

    /// `model`'s file, ready: waits while it is being prepared, and prepares it here if nothing
    /// has begun to. For a node that runs another's block.
    pub fn get(&self, file: &ModelFile) -> Result<Prepared, NotReady> {
        let mut inner = self.inner();
        loop {
            match inner.models.get_mut(&file.model) {
                Some(e) if matches!(e.status, Status::Preparing) => {
                    inner = self.changed.wait(inner).unwrap_or_else(|e| e.into_inner())
                }
                Some(e) if matches!(e.status, Status::Ready(_)) => {
                    let Status::Ready(p) = std::mem::replace(&mut e.status, Status::Held) else {
                        unreachable!()
                    };
                    return Ok(*p);
                }
                _ => break,
            }
        }
        drop(inner);
        ready(&self.data_dir, file, (self.runs)(&file.model))
    }

    /// Whether this node runs `model` (else the outline does).
    pub fn runs(&self, model: &Pubkey) -> bool {
        (self.runs)(model)
    }

    /// A file was put in `model`'s place: look at it now, whatever was there before.
    pub fn arrived(&self, model: &Pubkey) {
        if let Some(e) = self
            .inner()
            .models
            .get_mut(model)
            .filter(|e| matches!(e.status, Status::Waiting(_)))
        {
            e.status = Status::Waiting(None);
        }
        self.changed.notify_all();
    }

    /// The models whose files aren't here, with the slot each was announced for.
    pub fn missing(&self) -> Vec<(ModelFile, Slot)> {
        self.inner()
            .models
            .values()
            .filter(|e| matches!(e.status, Status::Waiting(_)))
            .map(|e| (e.file, e.from_slot))
            .collect()
    }

    pub fn list(&self) -> Vec<UpcomingModel> {
        let inner = self.inner();
        let status = |s: &Status| match s {
            Status::Waiting(_) => "no file",
            Status::Preparing => "preparing",
            Status::Ready(_) | Status::Held => "ready",
        };
        let why = |s: &Status| match s {
            Status::Waiting(Some(miss)) => Some(miss.why.clone()),
            _ => None,
        };
        inner
            .models
            .values()
            .map(|e| UpcomingModel {
                file: e.file,
                from_slot: e.from_slot,
                status: status(&e.status),
                why: why(&e.status),
            })
            .collect()
    }

    /// Stop the thread (after the file it is preparing).
    pub fn stop(&self) {
        self.inner().stop = true;
        self.changed.notify_all();
    }

    fn run(&self) {
        let mut inner = self.inner();
        loop {
            if inner.stop {
                return;
            }
            let next = inner.models.values_mut().find_map(|e| {
                let Status::Waiting(miss) = &e.status else {
                    return None;
                };
                let there = |at: PathBuf| std::fs::metadata(at).ok()?.modified().ok();
                let written = there(path(&self.data_dir, &e.file.model)).or_else(|| {
                    let outline = outline_path(&self.data_dir, &e.file.model);
                    (!(self.runs)(&e.file.model)).then_some(())?;
                    there(outline)
                })?;
                let again = match miss.as_ref().map(|m| &m.again) {
                    None => true,
                    Some(Tried::Written(then)) => *then != written,
                    Some(Tried::Until(then)) => *then <= Instant::now(),
                };
                again.then(|| {
                    e.status = Status::Preparing;
                    (e.file, written)
                })
            });
            let Some((file, written)) = next else {
                inner = self
                    .changed
                    .wait_timeout(inner, LOOK_EVERY)
                    .unwrap_or_else(|e| e.into_inner())
                    .0;
                continue;
            };
            drop(inner);
            let started = Instant::now();
            // A panic here would leave whoever waits for the file waiting for good.
            let runs = (self.runs)(&file.model);
            let data_dir = self.data_dir.as_path();
            let prepared = std::panic::catch_unwind(|| ready(data_dir, &file, runs))
                .unwrap_or_else(|_| Err(NotReady::NotThis("preparing it panicked".into())));
            inner = self.inner();
            let status = match prepared {
                Ok(p) => {
                    info!(
                        "model {} is ready: {:.1} MB in {} accounts, prepared in {:.1?}",
                        file.model,
                        file.length as f64 / 1e6,
                        p.accounts(),
                        started.elapsed()
                    );
                    Status::Ready(Box::new(p))
                }
                Err(e) => {
                    warn!(
                        "model {}: {e}. It stays announced until its file is at {}",
                        file.model,
                        path(&self.data_dir, &file.model).display()
                    );
                    let again = match e {
                        NotReady::NotThis(_) => Tried::Written(written),
                        NotReady::NotNow(_) => Tried::Until(Instant::now() + RETRY_AFTER),
                    };
                    Status::Waiting(Some(Miss {
                        why: e.to_string(),
                        again,
                    }))
                }
            };
            // It may have been taken back meanwhile.
            if let Some(e) = inner
                .models
                .get_mut(&file.model)
                .filter(|e| matches!(e.status, Status::Preparing))
            {
                e.status = status;
            }
            self.changed.notify_all();
        }
    }
}
