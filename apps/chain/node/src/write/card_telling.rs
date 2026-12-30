use {
    super::{CallError, Client},
    crate::{
        card_reports::{route, CardReport, CheckedCards, Kind, NamedCard, Refused},
        lane::{Runner, Verdict},
    },
    log::{error, info, warn},
    std::{sync::Arc, time::Duration},
    tokio::sync::Semaphore,
};

const TOLD_AGAIN: Duration = Duration::from_secs(60 * 60);

pub(super) struct CardTelling {
    pub client: Arc<Client>,
    pub runner: Arc<Runner>,
    pub report: CardReport,
    pub free_cards: Arc<Semaphore>,
    pub asked_again: Duration,
    pub was_heard: bool,
}

pub(super) fn report_of(
    verdicts: &[Verdict],
    named_cards: impl Fn(usize) -> Vec<NamedCard>,
) -> CardReport {
    let mut checks: Vec<CheckedCards> = Vec::new();
    for verdict in verdicts {
        let row = CheckedCards {
            model: verdict.model.to_string(),
            cards: named_cards(verdict.place),
            copies: 1,
            found: verdict.found,
        };
        if row.cards.is_empty() {
            continue;
        }
        let same = checks.iter_mut().find(|known| {
            (&known.model, &known.cards, known.found) == (&row.model, &row.cards, row.found)
        });
        match same {
            Some(known) => known.copies += 1,
            None => checks.push(row),
        }
    }
    CardReport {
        system: std::env::consts::OS.into(),
        software: env!("CARGO_PKG_VERSION").into(),
        checks,
    }
}

pub(super) async fn tell(client: &Client, report: &CardReport) -> Result<Refused, CallError> {
    let said = client.call(route::PATH, route::CARDS, report).await?;
    client.answered(route::PATH, said)
}

pub(super) async fn tell_once(client: &Client, report: &CardReport) {
    if report.checks.is_empty() {
        return;
    }
    if let Err(e) = tell(client, report).await {
        warn!("couldn't tell the node what this machine's card check found: {e}");
    }
}

impl CardTelling {
    pub async fn tell_now(&mut self) -> Duration {
        if self.report.checks.is_empty() {
            return TOLD_AGAIN;
        }
        match tell(&self.client, &self.report).await {
            Ok(refused) => {
                self.was_heard = true;
                self.stop_using(&refused.refused).await;
                TOLD_AGAIN
            }
            Err(e) => {
                if std::mem::take(&mut self.was_heard) {
                    info!("the node hasn't taken what this machine's card check found ({e}): it is told again every {:?}", self.asked_again);
                }
                self.asked_again
            }
        }
    }

    pub async fn keep_telling(mut self, mut wait: Duration) {
        loop {
            tokio::time::sleep(wait).await;
            wait = self.tell_now().await;
        }
    }

    async fn stop_using(&self, refused: &[Kind]) {
        let mut stopped = 0;
        for place in 0..self.runner.places() {
            let kind = Kind {
                system: self.report.system.clone(),
                cards: self.runner.named_cards(place),
            };
            if !refused.contains(&kind) || !self.runner.is_offered(place) {
                continue;
            }
            let names: Vec<&str> = kind.cards.iter().map(|card| card.name.as_str()).collect();
            let why = format!("machines of several owners with {} and this driver failed the card check the same way, so the network doesn't use it. A newer driver may pass", names.join(" and "));
            error!("copy {place} isn't used: {why}");
            self.runner.take_out(place, &why);
            stopped += 1;
        }
        if self.runner.copies() == 0 {
            self.free_cards.close();
        } else if let Ok(permits) = self.free_cards.acquire_many(stopped).await {
            permits.forget();
        }
    }
}
