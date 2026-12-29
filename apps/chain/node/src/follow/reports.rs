use {
    super::{
        AnswersChecked, Disagreement, Follower, NobodyCollects, Report, SignedReport, Through,
    },
    crate::{chain::Header, date, fault::Fault, sync, util::now_unix},
    log::{info, warn},
    solana_clock::Slot,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    std::time::{Duration, Instant},
};

const REPORT_VERSION: u32 = 5;
const SPREAD_SECS: u64 = 30 * 60;

impl Follower {
    pub fn answers(&self) -> Option<AnswersChecked> {
        let chain = self.node.chain();
        let recorded = chain.taken_as_recorded();
        chain
            .has_lane()
            .then(|| AnswersChecked::of(&self.state, &recorded))
    }

    pub fn difference_report(&self, disagreement: &Disagreement) -> SignedReport {
        let agreed = self.last_agreed(disagreement);
        let through = self.through(&agreed, now_unix());
        let report = Report {
            disagrees: Some(disagreement.told()),
            ..self.report_through(through, date::day(now_unix()))
        };
        report.sign(&self.key)
    }

    fn last_agreed(&self, disagreement: &Disagreement) -> Header {
        let chain = self.node.chain();
        let before = disagreement.slot.saturating_sub(1);
        chain.header(before).unwrap_or_else(|| chain.tip()).clone()
    }

    pub fn daily_report(&self, today: &str) -> Option<SignedReport> {
        if self.daily.sent.as_deref() == Some(today) {
            return None;
        }
        let through = self.daily.through.clone()?;
        let fault = self.node.chain().fault().map(Fault::told);
        let has_run_nothing = through.slot == self.state.from;
        let speaks_for_today = through.day == today || has_run_nothing || fault.is_some();
        let report = Report {
            fault,
            ..self.report_through(through, today.to_string())
        };
        speaks_for_today.then(|| report.sign(&self.key))
    }

    fn report_through(&self, through: Through, day: String) -> Report {
        Report {
            v: REPORT_VERSION,
            genesis: self.node.chain().genesis_hash().to_string(),
            key: self.key.pubkey().to_string(),
            day,
            slot: through.slot,
            blockhash: through.blockhash,
            state_root: through.state_root,
            since: date::day(self.state.since),
            from: self.state.from,
            checked: through.slot.saturating_sub(self.state.from),
            solana: matched_through(self.anchored, through.slot),
            disagrees: None,
            fault: None,
            answers: through.answers,
            software: sync::software(),
        }
    }

    pub(super) async fn report_if_due(&mut self, tried: &mut Option<Instant>) {
        let Some(again_after) = self.report.as_ref().map(|r| r.every) else {
            return;
        };
        let just_tried = is_within(tried.map(|at| at.elapsed()), again_after);
        let wait = wait_after_midnight(&self.key.pubkey());
        let day_just_began = is_within(self.turned.map(|at| at.elapsed()), wait);
        if just_tried || day_just_began {
            return;
        }
        let today = date::day(now_unix());
        let Some(report) = self.daily_report(&today) else {
            return;
        };
        *tried = Some(Instant::now());
        match self.send_report(&report).await {
            Ok(()) => self.has_sent(today),
            Err(e) if e.downcast_ref::<NobodyCollects>().is_some() => {
                info!("{e}: carrying on without reports");
                self.report = None;
            }
            Err(e) => warn!("couldn't report: {e:#}"),
        }
    }

    fn has_sent(&mut self, today: String) {
        info!("sent the report for {today}");
        self.daily.sent = Some(today);
        if let Err(e) = self.keep_daily() {
            warn!("couldn't note that today's report was sent: {e:#}");
        }
    }
}

fn matched_through(newest_matched: Option<Slot>, slot: Slot) -> Option<Slot> {
    (newest_matched >= Some(slot)).then_some(slot)
}

fn is_within(since: Option<Duration>, wait: Duration) -> bool {
    since.is_some_and(|since| since < wait)
}

fn wait_after_midnight(key: &Pubkey) -> Duration {
    let spread = key
        .to_bytes()
        .iter()
        .fold(0, |sum, &b| (sum * 256 + u64::from(b)) % SPREAD_SECS);
    Duration::from_secs(spread)
}

#[cfg(test)]
mod tests;
