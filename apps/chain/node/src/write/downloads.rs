use {
    super::{ChainModel, WriteOptions},
    crate::{
        disk,
        follow::{ModelFiles, WantedFile},
    },
    anyhow::{bail, Context, Result},
};

pub(super) struct Got<'a> {
    pub models: Vec<&'a ChainModel>,
    pub left: Vec<String>,
}

fn check_disk(options: &WriteOptions, length: u64) -> Result<()> {
    let free = options.free_disk();
    if disk::has_room(free, length) {
        return Ok(());
    }
    let gb = |bytes: u64| bytes as f64 / 1e9;
    bail!(
        "its file is {:.1} GB, and the disk has {:.1} GB free, of which {:.1} GB stay free",
        gb(length),
        gb(free.unwrap_or_default()),
        gb(disk::RESERVE)
    )
}

async fn get(
    options: &WriteOptions,
    files: &ModelFiles,
    m: &ChainModel,
    allowance: &mut u64,
) -> Result<()> {
    let length = m
        .bytes
        .context("the node doesn't say how big its file is")?;
    check_disk(options, length)?;
    let wanted = WantedFile {
        model: m.model,
        path: m.path.clone(),
        sha256: m.sha256.clone(),
        length,
    };
    files.fetch(&wanted, allowance).await
}

pub(super) async fn get_chosen<'a>(
    options: &WriteOptions,
    files: &ModelFiles,
    chosen: Vec<&'a ChainModel>,
) -> Result<Got<'a>> {
    let (mut here, mut missing) = (Vec::new(), Vec::new());
    for m in chosen {
        match files.has(&m.path, &m.sha256).await? {
            true => here.push(m),
            false => missing.push(m),
        }
    }
    for m in &missing {
        files.forget_unfinished(&m.path).await;
    }
    let used: u64 = here.iter().filter_map(|m| m.bytes).sum();
    let mut allowance = options.max_download_bytes.saturating_sub(used);
    let mut got = Got {
        models: here,
        left: Vec::new(),
    };
    for m in missing {
        match get(options, files, m, &mut allowance).await {
            Ok(()) => got.models.push(m),
            Err(e) => {
                files.forget_unfinished(&m.path).await;
                got.left
                    .push(format!("model {} isn't offered: {e:#}", m.model));
            }
        }
    }
    Ok(got)
}
