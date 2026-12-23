//! The card check's right answers for a model (`neuron_llm_engine::reference`): worked out once,
//! on a processor, and kept in the data dir as `checks/<model>.check-v<version>.json`.
//!
//! A node works them out for a model the first time a writer asks for them (`/sync/check/<model>`)
//! and serves the file from then on. A writer keeps the copy it was given, or worked out itself
//! when its node doesn't serve one, so that its next start reads them from its own disk.

use {
    crate::lane::lock::lock,
    log::{info, warn},
    neuron_llm_core::layout::Model,
    neuron_llm_engine::{
        check::{specs, Spec},
        reference::{self, Progress, Reference, VERSION},
    },
    serde::{Deserialize, Serialize},
    solana_pubkey::Pubkey,
    std::{
        collections::HashMap,
        path::{Path, PathBuf},
        sync::{mpsc::channel, Arc, Mutex},
        time::{Duration, Instant},
    },
};

pub const CHECKS_DIR: &str = "checks";
/// How long working out a model's right answers may take on the processor.
pub const WORK_OUT_LIMIT: Duration = Duration::from_secs(30 * 60);
/// How long past its limit a step that runs on is waited for before it is given up.
const GRACE: Duration = Duration::from_secs(30);
/// How long a model whose answers couldn't be worked out is left before they are tried again.
const RETRY_AFTER: Duration = Duration::from_secs(10 * 60);

/// Where a model's right answers are kept in `data_dir`.
pub fn path(data_dir: &Path, model: &Pubkey) -> PathBuf {
    data_dir
        .join(CHECKS_DIR)
        .join(format!("{model}.check-v{VERSION}.json"))
}

/// The file: the right answers, and the model and version of the check they are for.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Kept {
    pub model: String,
    pub version: u32,
    pub reference: Reference,
}

/// The check this neuron-node runs with `model`.
pub fn specs_of(model: &Model) -> Vec<Spec> {
    specs(model, 1)
}

/// `bytes` as the right answers for model `address`'s check with `specs`, or why they aren't.
pub fn accept(bytes: &[u8], address: &Pubkey, specs: &[Spec]) -> Result<Reference, String> {
    let kept: Kept = serde_json::from_slice(bytes)
        .map_err(|e| format!("they aren't the check's answers: {e}"))?;
    if kept.model != address.to_string() {
        return Err(format!("they are for model {}", kept.model));
    }
    if kept.version != VERSION || kept.reference.version != VERSION {
        return Err(format!(
            "they are for version {} of the check, and this neuron-node runs version {VERSION}",
            kept.version
        ));
    }
    if !kept.reference.is_for(specs) {
        return Err("they are for other sessions than the ones this check runs".into());
    }
    Ok(kept.reference)
}

/// The right answers kept in `data_dir` for model `address`: `None` if there are none, and why
/// they can't be used if they can't.
pub fn read(
    data_dir: &Path,
    address: &Pubkey,
    specs: &[Spec],
) -> Option<Result<Reference, String>> {
    let bytes = std::fs::read(path(data_dir, address)).ok()?;
    Some(accept(&bytes, address, specs))
}

/// Keeps `reference` in `data_dir` as model `address`'s, whole or not at all.
pub fn keep(data_dir: &Path, address: &Pubkey, reference: &Reference) -> std::io::Result<()> {
    let path = path(data_dir, address);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let kept = Kept {
        model: address.to_string(),
        version: VERSION,
        reference: reference.clone(),
    };
    let part = PathBuf::from(format!("{}.part", path.display()));
    std::fs::write(&part, serde_json::to_vec(&kept)?)?;
    std::fs::rename(&part, &path)
}

/// Works out model `address`'s right answers on this machine's processor, saying how far it got
/// every half minute. A step still running at `limit` fails it, naming the step.
pub fn work_out(
    address: &Pubkey,
    model: &'static Model<'static>,
    limit: Duration,
) -> Result<Reference, String> {
    info!("model {address}: working out the card check's answers on the processor; for a big model this takes minutes");
    let started = Instant::now();
    let step: Arc<Mutex<&'static str>> = Arc::new(Mutex::new(reference::STEPS[0]));
    let (tell, worked) = channel();
    let (heard, address_) = (step.clone(), *address);
    std::thread::spawn(move || {
        let progress = |p: Progress| {
            *lock(&heard) = p.step;
            info!(
                "model {address_}: {} ({} positions, {} of {} sessions done, {:.0?} in)",
                p.step,
                p.positions,
                p.sessions_done,
                p.sessions,
                started.elapsed()
            );
        };
        let _ = tell.send(reference::work_out(
            model,
            &specs_of(model),
            limit,
            &progress,
        ));
    });
    let worked = match worked.recv_timeout(limit + GRACE) {
        Ok(worked) => worked.map_err(|e| e.to_string()),
        Err(_) => Err(format!("{} took longer than {limit:?}", lock(&step))),
    };
    match &worked {
        Ok(_) => info!(
            "model {address}: worked out the card check's answers in {:.1?}",
            started.elapsed()
        ),
        Err(why) => {
            warn!("model {address}: the card check's answers couldn't be worked out: {why}")
        }
    }
    worked
}

/// What a node can say when asked for a model's right answers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Asked {
    /// They are kept here.
    Ready(PathBuf),
    /// They are being worked out.
    Working,
    /// They couldn't be worked out, and why. They are tried again after a while.
    Failed(String),
}

enum Building {
    Working,
    Failed(String, Instant),
}

/// A node's right answers: the ones kept, and the ones being worked out, each once.
#[derive(Default)]
pub struct Served {
    building: Arc<Mutex<HashMap<Pubkey, Building>>>,
}

impl Served {
    /// Model `address`'s right answers in `data_dir`, or where working them out has got to. The
    /// first ask starts it, on a thread of its own: `model` reads the model.
    pub fn ask(
        &self,
        data_dir: &Path,
        address: &Pubkey,
        model: impl FnOnce() -> Result<&'static Model<'static>, String> + Send + 'static,
    ) -> Asked {
        let kept = path(data_dir, address);
        let mut building = lock(&self.building);
        match building.get(address) {
            Some(Building::Working) => return Asked::Working,
            Some(Building::Failed(why, at)) if at.elapsed() < RETRY_AFTER => {
                return Asked::Failed(why.clone())
            }
            _ if kept.exists() => return Asked::Ready(kept),
            _ => {}
        }
        building.insert(*address, Building::Working);
        let (all, data_dir, address) = (self.building.clone(), data_dir.to_path_buf(), *address);
        std::thread::spawn(move || {
            let worked = model().and_then(|model| work_out(&address, model, WORK_OUT_LIMIT));
            let kept = worked.and_then(|reference| {
                keep(&data_dir, &address, &reference).map_err(|e| format!("keeping them: {e}"))
            });
            let mut all = lock(&all);
            match kept {
                Ok(()) => all.remove(&address),
                Err(why) => all.insert(address, Building::Failed(why, Instant::now())),
            };
        });
        Asked::Working
    }
}

#[cfg(test)]
mod tests {
    use {super::*, neuron_llm_engine::reference::Digest};

    fn kept(model: &str, version: u32) -> Vec<u8> {
        let reference = Reference {
            version,
            specs: reference::specs_digest(&[]),
            turns: vec![],
            written: Default::default(),
            altered: vec![],
        };
        let kept = Kept {
            model: model.into(),
            version,
            reference,
        };
        serde_json::to_vec(&kept).unwrap()
    }

    #[test]
    fn answers_for_another_model_version_or_check_are_refused() {
        let (ours, theirs) = (Pubkey::new_unique(), Pubkey::new_unique());
        assert!(accept(&kept(&ours.to_string(), VERSION), &ours, &[]).is_ok());
        assert_eq!(
            accept(&kept(&theirs.to_string(), VERSION), &ours, &[]),
            Err(format!("they are for model {theirs}"))
        );
        assert_eq!(
            accept(&kept(&ours.to_string(), VERSION + 1), &ours, &[]),
            Err(format!(
                "they are for version {} of the check, and this neuron-node runs version {VERSION}",
                VERSION + 1
            ))
        );
        let mut other_check: Kept =
            serde_json::from_slice(&kept(&ours.to_string(), VERSION)).unwrap();
        other_check.reference.specs = Digest([7; 32]);
        assert_eq!(
            accept(&serde_json::to_vec(&other_check).unwrap(), &ours, &[]),
            Err("they are for other sessions than the ones this check runs".into())
        );
        assert!(accept(b"{}", &ours, &[])
            .unwrap_err()
            .starts_with("they aren't the check's answers"));
    }

    #[test]
    fn kept_answers_are_read_back_as_they_were() {
        let dir = std::env::temp_dir().join(format!("card-reference-{}", std::process::id()));
        let model = Pubkey::new_unique();
        let reference = accept(&kept(&model.to_string(), VERSION), &model, &[]).unwrap();
        assert_eq!(read(&dir, &model, &[]), None);
        keep(&dir, &model, &reference).unwrap();
        assert_eq!(read(&dir, &model, &[]), Some(Ok(reference)));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
