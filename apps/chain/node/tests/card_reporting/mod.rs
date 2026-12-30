#![allow(dead_code)]

use neuron_node::card_reports::{CardReport, CheckedCards, Found, Kind, NamedCard};

pub const MODEL: &str = "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi";

pub fn card(name: &str, driver: &str) -> NamedCard {
    NamedCard {
        name: name.into(),
        driver: driver.into(),
    }
}

pub fn row(card: NamedCard, found: Found) -> CheckedCards {
    CheckedCards {
        model: MODEL.into(),
        cards: vec![card],
        copies: 1,
        found,
    }
}

pub fn report(checks: Vec<CheckedCards>) -> CardReport {
    CardReport {
        system: "linux".into(),
        software: "0.2.0".into(),
        checks,
    }
}

pub fn kind(card: NamedCard) -> Kind {
    Kind {
        system: "linux".into(),
        cards: vec![card],
    }
}
