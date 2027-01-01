use {
    super::{ChainModel, WriteOptions},
    crate::{follow::ModelFiles, kept_json},
    anyhow::{bail, Context, Result},
    log::info,
    serde::{Deserialize, Serialize},
    solana_pubkey::Pubkey,
    std::{path::Path, str::FromStr},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Job {
    Write,
    Check,
}

impl Job {
    fn file(self) -> &'static str {
        match self {
            Job::Write => "chosen-models.json",
            Job::Check => "checked-models.json",
        }
    }
}

#[derive(Debug, thiserror::Error)]
#[error("no models are chosen for this machine, so it downloads none. Choose with --models and their addresses, separated by commas")]
pub struct NoneChosen;

#[derive(Serialize, Deserialize)]
struct Kept {
    models: Vec<String>,
}

pub fn kept(data_dir: &Path, job: Job) -> Result<Option<Vec<Pubkey>>> {
    let file = job.file();
    let kept: Option<Kept> = kept_json::read(data_dir, file)?;
    let read = |m: &String| {
        Pubkey::from_str(m).with_context(|| format!("{file} names {m:?}, which isn't a model"))
    };
    kept.map(|kept| kept.models.iter().map(read).collect())
        .transpose()
}

fn keep(data_dir: &Path, job: Job, models: &[Pubkey]) -> Result<()> {
    let models = models.iter().map(Pubkey::to_string).collect();
    kept_json::write(data_dir, job.file(), &Kept { models })
}

fn addresses(models: impl Iterator<Item = Pubkey>) -> String {
    models
        .map(|model| model.to_string())
        .collect::<Vec<_>>()
        .join(", ")
}

fn check_all_live(live: &[Pubkey], named: &[Pubkey], before: &[Pubkey]) -> Result<()> {
    let is_new = |model: &Pubkey| !live.contains(model) && !before.contains(model);
    let missing = addresses(named.iter().copied().filter(is_new));
    if !missing.is_empty() {
        let all = addresses(live.iter().copied());
        bail!("not models of this chain: {missing} (the chain has {all})");
    }
    Ok(())
}

pub fn choose(data_dir: &Path, job: Job, live: &[Pubkey], named: &[Pubkey]) -> Result<()> {
    let before = kept(data_dir, job).ok().flatten().unwrap_or_default();
    check_all_live(live, named, &before)?;
    keep(data_dir, job, named)
}

pub(super) fn addresses_of(live: &[ChainModel]) -> Vec<Pubkey> {
    live.iter().map(|m| m.model).collect()
}

async fn held(files: &ModelFiles, live: &[ChainModel]) -> Result<Vec<Pubkey>> {
    let mut held = Vec::new();
    for m in live {
        if files.has(&m.path, &m.sha256).await? {
            held.push(m.model);
        }
    }
    Ok(held)
}

pub(super) async fn settle(
    options: &WriteOptions,
    files: &ModelFiles,
    live: &[ChainModel],
) -> Result<Vec<Pubkey>> {
    let data_dir = &options.data_dir;
    if let Some(named) = &options.models {
        choose(data_dir, Job::Write, &addresses_of(live), named)?;
    }
    if let Some(models) = kept(data_dir, Job::Write)? {
        return Ok(models);
    }
    let models = held(files, live).await?;
    if let Some(chosen_meanwhile) = kept(data_dir, Job::Write)? {
        return Ok(chosen_meanwhile);
    }
    if models.is_empty() {
        return Err(NoneChosen.into());
    }
    keep(data_dir, Job::Write, &models)?;
    info!("this machine goes on with the {} models it already held, kept as its choice: change it with `neuron-node models`", models.len());
    Ok(models)
}
