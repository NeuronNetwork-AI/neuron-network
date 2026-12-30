use {
    crate::{
        follow::Source,
        sync::Info,
        version::{Oldest, Version, PROGRAM, RELEASES},
    },
    log::warn,
    std::time::Duration,
};

const ASKED_AGAIN: Duration = Duration::from_secs(24 * 60 * 60);
const RETRIED_AFTER: Duration = Duration::from_secs(60 * 60);

pub fn newer_version(mine: Version, info: &Info) -> Option<String> {
    let theirs = Version::of_software(&info.software).filter(|theirs| *theirs > mine)?;
    Some(format!(
        "the network runs {PROGRAM} {theirs}, and this machine runs {mine}. The newest release is at {RELEASES}"
    ))
}

pub fn last_day_or_newer_version(mine: Version, info: &Info) -> Option<String> {
    let oldest: Option<Oldest> = info.oldest.as_ref().and_then(|said| said.parse().ok());
    oldest
        .filter(|oldest| mine < oldest.version)
        .map(|oldest| too_old_for_work(Some(mine), &oldest))
        .or_else(|| newer_version(mine, info))
}

pub fn too_old_for_work(version: Option<Version>, oldest: &Oldest) -> String {
    let runs = version.map_or("an older one".to_string(), |version| version.to_string());
    format!(
        "from {} on, the network gives work only to {PROGRAM} {} or newer, and this machine runs {runs}. Stop it, get the newest release at {RELEASES} and start it again with the same data dir",
        oldest.from, oldest.version
    )
}

pub async fn tell(source: Source, news: fn(Version, &Info) -> Option<String>) {
    loop {
        let wait = match source.info().await {
            Ok(info) => {
                if let Some(line) = news(Version::running(), &info) {
                    warn!("{line}");
                }
                ASKED_AGAIN
            }
            Err(_) => RETRIED_AFTER,
        };
        tokio::time::sleep(wait).await;
    }
}
