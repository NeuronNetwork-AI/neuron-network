use {jiff::Timestamp, solana_pubkey::Pubkey, std::fmt};

const OPENING: &str = " wants you to sign in with your Solana account:";
const CHAIN: &str = "urn:neuron:chain:";
const MOST_BYTES: usize = 1_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WalletWords {
    pub site: String,
    pub wallet: Pubkey,
    pub statement: String,
    pub nonce: String,
    pub issued_at: Timestamp,
    pub expires_at: Timestamp,
    pub chain: String,
}

impl WalletWords {
    pub fn read(text: &str) -> Option<Self> {
        if text.len() > MOST_BYTES {
            return None;
        }
        let mut lines = text.split('\n');
        lines.next()?;
        let wallet = lines.next()?.parse().ok()?;
        lines.next()?;
        let statement = filled(lines.next()?)?;
        lines.next()?;
        let site = after(lines.next()?, "URI: ")?;
        lines.next()?;
        let words = Self {
            site,
            wallet,
            statement,
            nonce: after(lines.next()?, "Nonce: ")?,
            issued_at: after(lines.next()?, "Issued At: ")?.parse().ok()?,
            expires_at: after(lines.next()?, "Expiration Time: ")?.parse().ok()?,
            chain: after(lines.nth(1)?, &format!("- {CHAIN}"))?,
        };
        (words.to_string() == text).then_some(words)
    }

    fn domain(&self) -> &str {
        self.site
            .split_once("://")
            .map_or(self.site.as_str(), |(_, domain)| domain)
    }
}

impl fmt::Display for WalletWords {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        writeln!(f, "{}{OPENING}\n{}\n", self.domain(), self.wallet)?;
        writeln!(f, "{}\n", self.statement)?;
        writeln!(f, "URI: {}\nVersion: 1\nNonce: {}", self.site, self.nonce)?;
        writeln!(f, "Issued At: {:.3}", self.issued_at)?;
        writeln!(f, "Expiration Time: {:.3}", self.expires_at)?;
        write!(f, "Resources:\n- {CHAIN}{}", self.chain)
    }
}

fn after(line: &str, name: &str) -> Option<String> {
    filled(line.strip_prefix(name)?)
}

fn filled(value: &str) -> Option<String> {
    (!value.is_empty()).then(|| value.to_string())
}
