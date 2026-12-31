use {
    super::{AnswersChecked, Follower},
    crate::{chain::Header, date, kept_json},
    anyhow::Result,
    serde::{Deserialize, Serialize},
    solana_clock::Slot,
    std::time::Instant,
};

pub const DAILY_FILE: &str = "operator-day.json";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Daily {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub through: Option<Through>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sent: Option<String>,
    #[serde(default)]
    pub counts_anew: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Through {
    pub day: String,
    pub slot: Slot,
    pub blockhash: String,
    pub state_root: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answers: Option<AnswersChecked>,
}

impl Follower {
    pub(super) fn through(&self, header: &Header, next_at: i64) -> Through {
        Through {
            day: date::day(next_at),
            slot: header.slot,
            blockhash: header.blockhash.to_string(),
            state_root: hex::encode(header.state_root),
            answers: self.answers(),
        }
    }

    pub(super) fn begin_daily(&mut self, counts_anew: bool) -> Result<()> {
        let kept: Option<Daily> = kept_json::read(&self.data_dir, DAILY_FILE)?;
        let is_older_copy = kept.is_none() && self.node.chain().slot() > self.state.from;
        self.daily = kept.unwrap_or_default();
        self.daily.counts_anew |= counts_anew || is_older_copy;
        if self.daily.through.is_none() && !is_older_copy {
            let tip = self.node.chain().tip().clone();
            self.daily.through = Some(self.through(&tip, tip.unix_timestamp));
        }
        self.keep_daily()
    }

    pub(super) fn end_day_before(&mut self, next_at: i64) -> Result<()> {
        let tip = self.node.chain().tip().clone();
        if date::is_same_day(tip.unix_timestamp, next_at) {
            return Ok(());
        }
        if std::mem::take(&mut self.daily.counts_anew) {
            self.count_answers_anew(tip.slot)?;
        }
        self.daily.through = Some(self.through(&tip, next_at));
        self.turned = Some(Instant::now());
        self.keep_daily()
    }

    pub(super) fn keep_daily(&self) -> Result<()> {
        kept_json::write(&self.data_dir, DAILY_FILE, &self.daily)
    }
}
