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

use {
    crate::genesis::{sync_dir, MODELS_DIR},
    anyhow::{bail, Context, Result},
    log::{info, warn},
    neuron_sequencer::{
        added::{inspect, model_address, Inspected, ModelRecord, Prepared},
        lane, Rollup,
    },
    sha2::{Digest, Sha256},
    solana_account::ReadableAccount,
    solana_clock::Slot,
    solana_pubkey::Pubkey,
    std::{
        collections::BTreeMap,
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

/// Reads `file` from the data dir and gets it ready for the block that adds it.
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
    let blob = std::fs::read(&path).map_err(unread)?;
    // The hash first: a file that isn't the announced one is that, whatever else is wrong with it.
    let sha256: [u8; 32] = Sha256::digest(&blob).into();
    if sha256 != file.sha256 {
        return Err(NotReady::NotThis(format!(
            "the file here has sha256 {}",
            hex::encode(sha256)
        )));
    }
    Prepared::from_blob(&blob).map_err(NotReady::NotThis)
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

/// A model file, checked: what an announcement says of it, and its bytes.
pub fn read(from: &Path) -> Result<(ModelFile, Inspected, Vec<u8>)> {
    let blob = std::fs::read(from).with_context(|| format!("reading {}", from.display()))?;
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
    /// Its slot has come without its file, and the log said so.
    late: bool,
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
    inner: Mutex<Inner>,
    changed: Condvar,
}

impl Upcoming {
    /// The models announced in `rollup`'s state, and a thread that gets their files ready.
    pub fn start(data_dir: &Path, rollup: &Rollup) -> Result<Arc<Upcoming>> {
        let upcoming = Arc::new(Upcoming {
            data_dir: data_dir.to_path_buf(),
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

    /// The models the block at `slot` can add: the rollup holds them and their slot has come.
    pub fn due(&self, slot: Slot) -> Vec<Pubkey> {
        let mut inner = self.inner();
        let mut due = Vec::new();
        for (model, e) in inner.models.iter_mut().filter(|(_, e)| e.from_slot <= slot) {
            if matches!(e.status, Status::Held) {
                due.push(*model);
            } else if !e.late {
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
        prepare(&self.data_dir, file)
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
                let written = std::fs::metadata(path(&self.data_dir, &e.file.model))
                    .ok()?
                    .modified()
                    .ok()?;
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
            let prepared = std::panic::catch_unwind(|| prepare(&self.data_dir, &file))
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
