//! `neuron-node invite`: the call that adds machines to a node's list of invited keys, or takes
//! them off it (`crate::outside`, `/sync/work/invite`), signed with the key the node's settings
//! name for that.

use {
    crate::{
        follow::Source,
        outside::{
            Invite, Invited, Requested, Requests, Unblock, Unblocked, INVITE, REQUESTS, UNBLOCK,
        },
        write::{CallError, Client},
    },
    anyhow::anyhow,
    solana_keypair::Keypair,
};

/// Sends `change` to the node at `from`, signed by `key`, and returns the list as the node now
/// has it.
pub async fn send(
    from: &str,
    token: Option<String>,
    key: Keypair,
    change: Invite,
) -> Result<Vec<String>, CallError> {
    let source = Source::new(from, token)?;
    let info = source.info().await?;
    let client = Client::new(source, key, &info.genesis.blockhash);
    let said: Option<Invited> = client.call("/sync/work/invite", INVITE, change).await?;
    said.map(|invited| invited.keys)
        .ok_or_else(|| anyhow!("{from} answered nothing").into())
}

pub async fn unblock(
    from: &str,
    token: Option<String>,
    key: Keypair,
    wallets: Vec<String>,
) -> Result<usize, CallError> {
    let source = Source::new(from, token)?;
    let info = source.info().await?;
    let client = Client::new(source, key, &info.genesis.blockhash);
    let said: Option<Unblocked> = client
        .call("/sync/work/unblock", UNBLOCK, Unblock { wallets })
        .await?;
    said.map(|done| done.machines)
        .ok_or_else(|| anyhow!("{from} answered nothing").into())
}

/// The machines that asked to join, oldest first, as `key` and the unix second of the request.
pub async fn requests(
    from: &str,
    token: Option<String>,
    key: Keypair,
) -> Result<Vec<(String, i64)>, CallError> {
    let source = Source::new(from, token)?;
    let info = source.info().await?;
    let client = Client::new(source, key, &info.genesis.blockhash);
    let said: Option<Requested> = client
        .call("/sync/work/requests", REQUESTS, Requests::default())
        .await?;
    said.map(|asked| asked.requests.into_iter().map(|r| (r.key, r.at)).collect())
        .ok_or_else(|| anyhow!("{from} answered nothing").into())
}

/// A unix second as a UTC date and time, `2026-12-21 09:30:00Z`.
pub fn utc(at: i64) -> String {
    let (days, secs) = (at.div_euclid(86_400), at.rem_euclid(86_400));
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02} {:02}:{:02}:{:02}Z",
        secs / 3_600,
        secs % 3_600 / 60,
        secs % 60
    )
}
