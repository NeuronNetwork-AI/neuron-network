use {
    crate::date::{day, is_day},
    anyhow::{Context, Error, Result},
    serde::{Deserialize, Serialize},
    std::{fmt, str::FromStr},
};

pub const PROGRAM: &str = "neuron-node";
pub const RELEASES: &str = "https://github.com/NeuronNetwork-AI/neuron-network/releases/latest";

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Version([u32; 3]);

impl Version {
    pub fn running() -> Version {
        env!("CARGO_PKG_VERSION")
            .parse()
            .expect("the crate's own version")
    }

    pub fn of_software(said: &str) -> Option<Version> {
        said.strip_prefix(PROGRAM)?.strip_prefix(' ')?.parse().ok()
    }
}

impl FromStr for Version {
    type Err = Error;

    fn from_str(text: &str) -> Result<Version> {
        let number = |part: &str| {
            let is_digits = part.bytes().all(|b| b.is_ascii_digit());
            is_digits.then(|| part.parse::<u32>().ok()).flatten()
        };
        let numbers: Option<Vec<u32>> = text.split('.').map(number).collect();
        numbers
            .and_then(|numbers| numbers.try_into().ok())
            .map(Version)
            .with_context(|| format!("{text:?} isn't a version such as 0.2.0"))
    }
}

impl TryFrom<String> for Version {
    type Error = Error;

    fn try_from(text: String) -> Result<Version> {
        text.parse()
    }
}

impl From<Version> for String {
    fn from(version: Version) -> String {
        version.to_string()
    }
}

impl fmt::Display for Version {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        let [major, minor, patch] = self.0;
        write!(f, "{major}.{minor}.{patch}")
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Oldest {
    pub version: Version,
    pub from: String,
}

impl Oldest {
    pub fn is_in_force(&self, now: i64) -> bool {
        day(now) >= self.from
    }

    pub fn turns_away(&self, version: Option<Version>, now: i64) -> bool {
        self.is_in_force(now) && version.is_none_or(|version| version < self.version)
    }
}

impl FromStr for Oldest {
    type Err = Error;

    fn from_str(text: &str) -> Result<Oldest> {
        text.split_once(" from ")
            .filter(|(_, from)| is_day(from))
            .and_then(|(version, from)| {
                Some(Oldest {
                    version: version.parse().ok()?,
                    from: from.to_string(),
                })
            })
            .with_context(|| {
                format!("{text:?} isn't a version and a day, such as \"0.2.0 from 2027-01-15\"")
            })
    }
}

impl TryFrom<String> for Oldest {
    type Error = Error;

    fn try_from(text: String) -> Result<Oldest> {
        text.parse()
    }
}

impl From<Oldest> for String {
    fn from(oldest: Oldest) -> String {
        format!("{} from {}", oldest.version, oldest.from)
    }
}
