use {
    super::{
        beside_answers::{AnswerCards, BesideAnswers},
        makes::{makes_in, Makes},
        refusing::{refused, Seen},
        report::{CardReport, Kind, Refused},
    },
    crate::{
        kept_json,
        lane::{Fate, RequestKey},
    },
    anyhow::Result,
    log::warn,
    serde::{Deserialize, Serialize},
    solana_pubkey::Pubkey,
    std::{
        collections::BTreeMap,
        path::{Path, PathBuf},
        str::FromStr,
        sync::{Mutex, PoisonError},
    },
};

pub const REPORTS_FILE: &str = "lane-card-reports.json";
pub const REPORT_KEPT_SECS: i64 = 30 * 24 * 60 * 60;
const SAID_AGAIN_SECS: i64 = 24 * 60 * 60;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct KeptReport {
    at: i64,
    #[serde(flatten)]
    report: CardReport,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Kept {
    machines: BTreeMap<String, KeptReport>,
    refused: Vec<Kind>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Sender {
    pub owner: Pubkey,
    pub is_proven: bool,
}

pub struct CardReports {
    data_dir: PathBuf,
    kept: Mutex<Kept>,
    beside_answers: BesideAnswers,
}

impl Kept {
    fn is_news(&self, key: &str, report: &CardReport, at: i64) -> bool {
        self.machines
            .get(key)
            .is_none_or(|last| last.report != *report || at - last.at >= SAID_AGAIN_SECS)
    }

    fn forget_old(&mut self, now: i64) {
        self.machines
            .retain(|_, kept| now - kept.at <= REPORT_KEPT_SECS);
    }

    fn refused_by(&self, sender_of: impl Fn(&Pubkey) -> Option<Sender>) -> Vec<Kind> {
        refused(self.machines.iter().filter_map(|(key, kept)| {
            let sender = sender_of(&Pubkey::from_str(key).ok()?)?;
            Some(Seen {
                owner: sender.owner,
                is_proven: sender.is_proven,
                report: &kept.report,
            })
        }))
    }
}

impl CardReports {
    pub fn open(data_dir: &Path) -> CardReports {
        let kept = kept_json::read(data_dir, REPORTS_FILE).unwrap_or_else(|e| {
            warn!("lane: {e:#}: what each machine's card check found shows again once it says so");
            None
        });
        CardReports {
            data_dir: data_dir.to_path_buf(),
            kept: Mutex::new(kept.unwrap_or_default()),
            beside_answers: BesideAnswers::open(data_dir),
        }
    }

    pub fn makes_of(&self, key: &Pubkey) -> Option<Makes> {
        let kept = self.kept.lock().unwrap_or_else(PoisonError::into_inner);
        makes_in(&kept.machines.get(&key.to_string())?.report)
    }

    pub fn note_answer(&self, key: &Pubkey, request: &RequestKey, answer: Fate, now: i64) {
        let kept = self.kept.lock().unwrap_or_else(PoisonError::into_inner);
        let said = kept.machines.get(&key.to_string()).map(|last| &last.report);
        let row = AnswerCards::new(key, request, answer, said, now);
        drop(kept);
        self.beside_answers.add(row);
    }

    pub fn save_answers(&self) {
        self.beside_answers.save();
    }

    pub fn hear(
        &self,
        key: &Pubkey,
        report: CardReport,
        now: i64,
        sender_of: impl Fn(&Pubkey) -> Option<Sender>,
    ) -> Result<Refused> {
        let mut kept = self.kept.lock().unwrap_or_else(PoisonError::into_inner);
        let key = key.to_string();
        let is_news = kept.is_news(&key, &report, now);
        let its_kinds: Vec<Kind> = report
            .checks
            .iter()
            .map(|row| report.kind_of(row))
            .collect();
        if is_news {
            kept.machines.insert(key, KeptReport { at: now, report });
        }
        kept.forget_old(now);
        let refused = kept.refused_by(sender_of);
        if is_news || refused != kept.refused {
            kept.refused = refused;
            kept_json::write(&self.data_dir, REPORTS_FILE, &*kept)?;
        }
        let for_it = kept.refused.iter().filter(|kind| its_kinds.contains(kind));
        Ok(Refused {
            refused: for_it.cloned().collect(),
        })
    }
}
