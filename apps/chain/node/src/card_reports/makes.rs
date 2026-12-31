use {
    super::report::CardReport,
    solana_pubkey::Pubkey,
    std::collections::{BTreeMap, BTreeSet},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Make {
    Nvidia,
    Amd,
    Apple,
    Intel,
}

pub type Makes = BTreeSet<Make>;

const KNOWN_BY: [(&str, Make); 6] = [
    ("nvidia", Make::Nvidia),
    ("geforce", Make::Nvidia),
    ("amd", Make::Amd),
    ("radeon", Make::Amd),
    ("apple", Make::Apple),
    ("intel", Make::Intel),
];

fn make_of(card: &str) -> Option<Make> {
    let name = card.to_lowercase();
    let mut words = name.split(|letter: char| !letter.is_alphanumeric());
    words.find_map(|word| {
        let known = KNOWN_BY.iter().find(|(known, _)| *known == word)?;
        Some(known.1)
    })
}

pub fn makes_in(report: &CardReport) -> Option<Makes> {
    let cards = report.checks.iter().flat_map(|row| &row.cards);
    let makes: Option<Makes> = cards.map(|card| make_of(&card.name)).collect();
    makes.filter(|makes| !makes.is_empty())
}

#[derive(Debug, Default)]
pub struct Readers(BTreeMap<Pubkey, BTreeSet<Makes>>);

impl Readers {
    pub fn add(&mut self, models: &[Pubkey], makes: &Makes) {
        for model in models {
            self.0.entry(*model).or_default().insert(makes.clone());
        }
    }

    pub fn has_another_make(&self, model: &Pubkey, writers: &Makes) -> bool {
        let here = self.0.get(model);
        here.is_some_and(|all| all.iter().any(|makes| makes.is_disjoint(writers)))
    }
}
