use {
    super::report::{CardReport, Found, Kind},
    solana_pubkey::Pubkey,
    std::collections::{BTreeMap, BTreeSet},
};

pub const FEWEST_OWNERS: usize = 2;

pub struct Seen<'a> {
    pub owner: Pubkey,
    pub is_proven: bool,
    pub report: &'a CardReport,
}

type SameFailure<'a> = (&'a str, usize, usize);

#[derive(Default)]
struct Tally<'a> {
    passed: BTreeSet<Pubkey>,
    is_proven: bool,
    failed: BTreeMap<SameFailure<'a>, BTreeSet<Pubkey>>,
}

impl Tally<'_> {
    fn is_refused(&self) -> bool {
        let most_failed = self.failed.values().map(BTreeSet::len).max().unwrap_or(0);
        let fails_for_enough = most_failed >= FEWEST_OWNERS && most_failed > self.passed.len();
        fails_for_enough && !self.is_proven
    }
}

pub fn refused<'a>(seen: impl Iterator<Item = Seen<'a>>) -> Vec<Kind> {
    let mut tallies: BTreeMap<Kind, Tally> = BTreeMap::new();
    for machine in seen {
        for (kind, has_failed) in kinds_of(machine.report) {
            let tally = tallies.entry(kind).or_default();
            if !has_failed {
                tally.passed.insert(machine.owner);
                tally.is_proven |= machine.is_proven;
            }
        }
        for row in &machine.report.checks {
            if let Found::Differs { session, turn } = row.found {
                let tally = tallies.entry(machine.report.kind_of(row)).or_default();
                let failure = (row.model.as_str(), session, turn);
                tally
                    .failed
                    .entry(failure)
                    .or_default()
                    .insert(machine.owner);
            }
        }
    }
    let refused = tallies.into_iter().filter(|(_, tally)| tally.is_refused());
    refused.map(|(kind, _)| kind).collect()
}

fn kinds_of(report: &CardReport) -> BTreeMap<Kind, bool> {
    let mut kinds = BTreeMap::new();
    for row in &report.checks {
        *kinds.entry(report.kind_of(row)).or_insert(false) |= row.found != Found::Passed;
    }
    kinds
}
