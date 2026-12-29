use {
    crate::{outside::Link, util::unb64, wallet_words::WalletWords},
    axum::http::StatusCode,
    jiff::{SignedDuration, Timestamp},
    solana_pubkey::Pubkey,
    solana_signature::Signature,
};

pub const SINCE_VERSION: &str = "0.2.0";
const LONGEST: SignedDuration = SignedDuration::from_mins(5);
const AHEAD: SignedDuration = SignedDuration::from_mins(1);

pub struct Asked<'a> {
    pub site: Option<&'a str>,
    pub chain: &'a str,
    pub machine: &'a Pubkey,
}

#[derive(Debug, PartialEq, Eq)]
pub struct WalletLink {
    pub wallet: Pubkey,
    pub at: i64,
}

#[derive(Debug, PartialEq, Eq, thiserror::Error)]
pub enum Refused {
    #[error("Linking a machine needs neuron-node {SINCE_VERSION} or newer. Update it on this machine and sign again.")]
    OldProgram,
    #[error("This node wasn't told which site links are signed on (`site` under [lane.outside]), so it takes none.")]
    NoSite,
    #[error("Those aren't words the Operators page made. Copy the whole command and try again.")]
    Unreadable,
    #[error("The wallet signed this on {signed_on}, and this node takes links signed on {site}.")]
    OtherSite { signed_on: String, site: String },
    #[error("The wallet signed this for chain {signed_for}, and this is chain {chain}.")]
    OtherChain { signed_for: String, chain: String },
    #[error("The wallet hasn't signed that this machine is its own.")]
    OtherAction,
    #[error(
        "The time to use this signature has run out, or this node's clock is wrong. Sign it again."
    )]
    RanOut,
    #[error("The wallet hasn't signed these words.")]
    Unsigned,
}

impl Refused {
    pub fn code(&self) -> &'static str {
        match self {
            Self::OldProgram => "upgrade",
            Self::NoSite => "no site",
            Self::Unreadable => "words",
            Self::OtherSite { .. } => "site",
            Self::OtherChain { .. } => "chain",
            Self::OtherAction | Self::Unsigned => "wallet",
            Self::RanOut => "clock",
        }
    }

    pub fn status(&self) -> StatusCode {
        match self {
            Self::OldProgram | Self::Unreadable => StatusCode::BAD_REQUEST,
            Self::NoSite => StatusCode::SERVICE_UNAVAILABLE,
            Self::OtherChain { .. } | Self::RanOut => StatusCode::CONFLICT,
            Self::OtherSite { .. } | Self::OtherAction | Self::Unsigned => StatusCode::FORBIDDEN,
        }
    }
}

pub fn statement(machine: &Pubkey) -> String {
    format!("Link machine {machine} to my wallet. This says the wallet owns that machine. Signing costs nothing and moves no funds.")
}

pub fn check(link: &Link, asked: &Asked, now: Timestamp) -> Result<WalletLink, Refused> {
    let site = asked.site.ok_or(Refused::NoSite)?;
    let words = WalletWords::read(&link.words).ok_or(Refused::Unreadable)?;
    if words.site != site {
        return Err(Refused::OtherSite {
            signed_on: words.site,
            site: site.to_string(),
        });
    }
    if words.chain != asked.chain {
        return Err(Refused::OtherChain {
            signed_for: words.chain,
            chain: asked.chain.to_string(),
        });
    }
    if words.statement != statement(asked.machine) {
        return Err(Refused::OtherAction);
    }
    if !is_in_time(&words, now) {
        return Err(Refused::RanOut);
    }
    if !is_signed(link, &words.wallet) {
        return Err(Refused::Unsigned);
    }
    Ok(WalletLink {
        wallet: words.wallet,
        at: words.issued_at.as_second(),
    })
}

fn is_in_time(words: &WalletWords, now: Timestamp) -> bool {
    let has_begun = words.issued_at.duration_since(now) <= AHEAD;
    let lasts = words.expires_at.duration_since(words.issued_at);
    has_begun && lasts <= LONGEST && now <= words.expires_at
}

fn is_signed(link: &Link, wallet: &Pubkey) -> bool {
    unb64(&link.signature)
        .ok()
        .and_then(|bytes| Signature::try_from(bytes.as_slice()).ok())
        .is_some_and(|signature| signature.verify(wallet.as_ref(), link.words.as_bytes()))
}
