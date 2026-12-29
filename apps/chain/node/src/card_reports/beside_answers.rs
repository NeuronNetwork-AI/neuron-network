use {
    super::report::{CardReport, Found, Kind},
    crate::lane::{Fate, RequestKey},
    log::warn,
    serde::{Deserialize, Serialize},
    solana_pubkey::Pubkey,
    std::{
        collections::VecDeque,
        fs::{metadata, rename, OpenOptions},
        io::{Result, Write},
        path::{Path, PathBuf},
        sync::{Mutex, PoisonError},
    },
};

pub const ANSWER_CARDS_FILE: &str = "lane-answer-cards.jsonl";
pub const OLDER_ANSWER_CARDS_FILE: &str = "lane-answer-cards.older.jsonl";
pub const MOST_WAITING: usize = 10_000;
const LARGEST_FILE: u64 = 16 << 20;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerCards {
    pub at: i64,
    pub conversation: String,
    pub request_slot: u64,
    pub machine: String,
    pub answer: Fate,
    pub software: Option<String>,
    pub kinds: Vec<Kind>,
}

pub struct BesideAnswers {
    file: PathBuf,
    older: PathBuf,
    largest_file: u64,
    waiting: Mutex<VecDeque<AnswerCards>>,
}

impl AnswerCards {
    pub fn new(
        machine: &Pubkey,
        (conversation, request_slot): &RequestKey,
        answer: Fate,
        report: Option<&CardReport>,
        at: i64,
    ) -> AnswerCards {
        AnswerCards {
            at,
            conversation: conversation.to_string(),
            request_slot: *request_slot,
            machine: machine.to_string(),
            answer,
            software: report.map(|report| report.software.clone()),
            kinds: report.map(kinds_in_use).unwrap_or_default(),
        }
    }
}

impl BesideAnswers {
    pub fn open(data_dir: &Path) -> BesideAnswers {
        BesideAnswers::open_with(data_dir, LARGEST_FILE)
    }

    pub fn open_with(data_dir: &Path, largest_file: u64) -> BesideAnswers {
        BesideAnswers {
            file: data_dir.join(ANSWER_CARDS_FILE),
            older: data_dir.join(OLDER_ANSWER_CARDS_FILE),
            largest_file,
            waiting: Mutex::default(),
        }
    }

    pub fn add(&self, row: AnswerCards) {
        let mut waiting = self.waiting.lock().unwrap_or_else(PoisonError::into_inner);
        if waiting.len() == MOST_WAITING {
            waiting.pop_front();
        }
        waiting.push_back(row);
    }

    pub fn save(&self) {
        let mut waiting = self.waiting.lock().unwrap_or_else(PoisonError::into_inner);
        let rows = std::mem::take(&mut *waiting);
        drop(waiting);
        if rows.is_empty() {
            return;
        }
        if let Err(e) = self.append(&lines(&rows)) {
            let (rows, file) = (rows.len(), self.file.display());
            warn!("lane: couldn't write which cards wrote {rows} answers to {file}: {e}");
        }
    }

    fn append(&self, lines: &[u8]) -> Result<()> {
        let size = metadata(&self.file).map_or(0, |file| file.len());
        if size >= self.largest_file {
            rename(&self.file, &self.older)?;
        }
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.file)?;
        file.write_all(lines)
    }
}

fn kinds_in_use(report: &CardReport) -> Vec<Kind> {
    let passed = report
        .checks
        .iter()
        .filter(|row| row.found == Found::Passed);
    let mut kinds: Vec<Kind> = passed.map(|row| report.kind_of(row)).collect();
    kinds.sort();
    kinds.dedup();
    kinds
}

fn lines(rows: &VecDeque<AnswerCards>) -> Vec<u8> {
    let mut lines = Vec::new();
    for row in rows {
        serde_json::to_writer(&mut lines, row).expect("a row of names and numbers serializes");
        lines.push(b'\n');
    }
    lines
}
