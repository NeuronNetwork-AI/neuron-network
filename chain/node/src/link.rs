use {
    crate::{
        follow::Source,
        outside::{Link, Linked, LINK},
        write::{CallError, Client},
    },
    anyhow::anyhow,
    solana_keypair::Keypair,
};

pub async fn send(
    from: &str,
    token: Option<String>,
    key: Keypair,
    link: Link,
) -> Result<Linked, CallError> {
    let source = Source::new(from, token)?;
    let info = source.info().await?;
    let client = Client::new(source, key, &info.genesis.blockhash);
    let said: Option<Linked> = client.call("/sync/work/link", LINK, link).await?;
    said.ok_or_else(|| anyhow!("{from} answered nothing").into())
}
