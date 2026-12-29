use {
    super::{ChainModel, WriteOptions},
    crate::{follow::ModelFiles, kept_json},
    anyhow::{bail, Context, Result},
    serde::{Deserialize, Serialize},
    solana_pubkey::Pubkey,
    std::{path::Path, str::FromStr},
};

const CHOICE_FILE: &str = "chosen-models.json";

#[derive(Debug, thiserror::Error)]
#[error("no models are chosen for this machine, so it downloads none. Choose with --models and their addresses, separated by commas")]
pub struct NoneChosen;

#[derive(Serialize, Deserialize)]
struct Kept {
    models: Vec<String>,
}

pub(super) struct Choice {
    pub models: Vec<Pubkey>,
    pub is_kept: bool,
}

pub(super) fn kept(data_dir: &Path) -> Result<Option<Vec<Pubkey>>> {
    let kept: Option<Kept> = kept_json::read(data_dir, CHOICE_FILE)?;
    let read = |m: &String| {
        Pubkey::from_str(m)
            .with_context(|| format!("{CHOICE_FILE} names {m:?}, which isn't a model"))
    };
    kept.map(|kept| kept.models.iter().map(read).collect())
        .transpose()
}

pub(super) fn keep(data_dir: &Path, models: &[Pubkey]) -> Result<()> {
    let models = models.iter().map(Pubkey::to_string).collect();
    kept_json::write(data_dir, CHOICE_FILE, &Kept { models })
}

fn addresses(models: impl Iterator<Item = Pubkey>) -> String {
    models
        .map(|model| model.to_string())
        .collect::<Vec<_>>()
        .join(", ")
}

fn check_all_live(live: &[ChainModel], named: &[Pubkey]) -> Result<()> {
    let is_live = |model: &Pubkey| live.iter().any(|m| m.model == *model);
    let missing = addresses(named.iter().copied().filter(|model| !is_live(model)));
    if !missing.is_empty() {
        let all = addresses(live.iter().map(|m| m.model));
        bail!("not models of this chain: {missing} (the chain has {all})");
    }
    Ok(())
}

pub(super) fn choose(data_dir: &Path, live: &[ChainModel], named: &[Pubkey]) -> Result<()> {
    check_all_live(live, named)?;
    keep(data_dir, named)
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
) -> Result<Choice> {
    if let Some(named) = &options.models {
        choose(&options.data_dir, live, named)?;
    }
    if let Some(models) = kept(&options.data_dir)? {
        return Ok(Choice {
            models,
            is_kept: true,
        });
    }
    let models = held(files, live).await?;
    if models.is_empty() {
        return Err(NoneChosen.into());
    }
    Ok(Choice {
        models,
        is_kept: false,
    })
}
