use {
    super::{ChainModel, WriteOptions, RETRY_AFTER},
    crate::{
        disk,
        follow::{may_pass, ModelFiles, WantedFile},
    },
    anyhow::{bail, Context, Result},
    log::warn,
};

const DOWNLOAD_TRIES: u32 = 3;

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

async fn get_in_a_few_tries(
    options: &WriteOptions,
    files: &ModelFiles,
    m: &ChainModel,
    allowance: &mut u64,
) -> Result<()> {
    let mut tried = 1;
    loop {
        let Err(e) = get(options, files, m, allowance).await else {
            return Ok(());
        };
        files.forget_unfinished(&m.path).await;
        let is_over = tried == DOWNLOAD_TRIES || !may_pass(&e);
        if is_over {
            return Err(e);
        }
        let pause = RETRY_AFTER * tried;
        warn!(
            "couldn't get model {}: {e:#}; trying again in {pause:?}",
            m.model
        );
        tokio::time::sleep(pause).await;
        tried += 1;
    }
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
        match get_in_a_few_tries(options, files, m, &mut allowance).await {
            Ok(()) => got.models.push(m),
            Err(e) => got
                .left
                .push(format!("model {} isn't offered: {e:#}", m.model)),
        }
    }
    Ok(got)
}
