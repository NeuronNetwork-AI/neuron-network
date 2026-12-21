//! `neuron-node invite`: the call that adds machines to a node's list of invited keys, or takes
//! them off it (`crate::outside`, `/sync/work/invite`), signed with the key the node's settings
//! name for that.

use {
    crate::{
        follow::Source,
        outside::{Invite, Invited, INVITE},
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
