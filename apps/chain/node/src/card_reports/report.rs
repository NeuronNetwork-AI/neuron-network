use {
    serde::{Deserialize, Serialize},
    solana_pubkey::Pubkey,
    std::str::FromStr,
};

pub const MOST_ROWS: usize = 64;
const MOST_CARDS_IN_A_COPY: usize = 16;
const LONGEST_NAME: usize = 120;

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct NamedCard {
    pub name: String,
    pub driver: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(tag = "found", rename_all = "camelCase")]
pub enum Found {
    Passed,
    Differs { session: usize, turn: usize },
    Stopped,
    TooSlow,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CheckedCards {
    pub model: String,
    pub cards: Vec<NamedCard>,
    pub copies: usize,
    #[serde(flatten)]
    pub found: Found,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CardReport {
    pub system: String,
    pub software: String,
    pub checks: Vec<CheckedCards>,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct Kind {
    pub system: String,
    pub cards: Vec<NamedCard>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Refused {
    pub refused: Vec<Kind>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum BadReport {
    #[error("A report has {MOST_ROWS} rows at most.")]
    TooManyRows,
    #[error("Each row names a model by its address, how many copies were checked, and 1 to {MOST_CARDS_IN_A_COPY} cards.")]
    Row,
    #[error(
        "A card, driver or system is named in {LONGEST_NAME} characters at most, on one line."
    )]
    Name,
}

impl CheckedCards {
    fn is_whole(&self) -> bool {
        let names_a_model = Pubkey::from_str(&self.model).is_ok();
        let names_its_cards = (1..=MOST_CARDS_IN_A_COPY).contains(&self.cards.len());
        names_a_model && names_its_cards && self.copies > 0
    }
}

impl CardReport {
    pub fn check(&self) -> Result<(), BadReport> {
        if self.checks.len() > MOST_ROWS {
            return Err(BadReport::TooManyRows);
        }
        if !self.checks.iter().all(CheckedCards::is_whole) {
            return Err(BadReport::Row);
        }
        let cards = self.checks.iter().flat_map(|row| &row.cards);
        let named = cards.flat_map(|card| [&card.name, &card.driver]);
        let mut texts = named.chain([&self.system, &self.software]);
        if !texts.all(|text| fits_on_a_line(text)) {
            return Err(BadReport::Name);
        }
        Ok(())
    }

    pub fn kind_of(&self, row: &CheckedCards) -> Kind {
        Kind {
            system: self.system.clone(),
            cards: row.cards.clone(),
        }
    }
}

fn fits_on_a_line(text: &str) -> bool {
    text.chars().count() <= LONGEST_NAME && !text.chars().any(char::is_control)
}
