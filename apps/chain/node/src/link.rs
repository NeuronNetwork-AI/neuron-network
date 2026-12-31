use {
    crate::{
        follow::Source,
        outside::{Link, Linked, LINK},
        wallet_words::WalletWords,
        write::{CallError, Client},
    },
    anyhow::{anyhow, bail, Context, Result},
    solana_keypair::Keypair,
    url::Url,
};

pub async fn send(
    to: &str,
    token: Option<String>,
    key: Keypair,
    link: Link,
) -> Result<Linked, CallError> {
    check_site(to, &link.words)?;
    let source = Source::new(to, token)?;
    let info = source.info().await?;
    let client = Client::new(source, key, &info.genesis.blockhash);
    let said: Option<Linked> = client.call("/sync/work/link", LINK, link).await?;
    said.ok_or_else(|| anyhow!("{to} answered nothing").into())
}

fn check_site(to: &str, words: &str) -> Result<()> {
    let words = WalletWords::read(words)
        .context("those aren't words the Operators page made: copy the whole command")?;
    let to = Url::parse(to)
        .with_context(|| format!("--to: {to:?} isn't an address"))?
        .origin()
        .ascii_serialization();
    if words.site != to {
        bail!(
            "the wallet signed this on {}, and --to is {to}: nothing was sent",
            words.site
        );
    }
    Ok(())
}
