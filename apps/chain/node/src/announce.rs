use {
    anyhow::{Context, Result},
    serde_json::{json, Value},
    solana_clock::Slot,
    solana_rpc_client::nonblocking::rpc_client::RpcClient,
    solana_rpc_client_api::request::RpcRequest,
    std::time::Duration,
};

pub const LEAD_AT_LEAST: Duration = Duration::from_secs(60 * 60);
pub const SLOW_DOWNLOAD_BYTES_A_SECOND: u64 = 10_000_000;
pub const DOWNLOAD_ALLOWANCE: u32 = 2;
pub const PACE_SLOTS: u64 = 1_000;
pub const PACE_STRETCHES: u64 = 10;
pub const STRETCH_SECONDS_AT_LEAST: i64 = 10;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Pace {
    pub tip: Slot,
    pub tip_time: i64,
    pub slots_a_second: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Picked {
    pub slot: Slot,
    pub at: i64,
    pub lead: Duration,
}

pub fn lead_for(length: u64) -> Duration {
    let slow_download =
        Duration::from_secs_f64(length as f64 / SLOW_DOWNLOAD_BYTES_A_SECOND as f64);
    (slow_download * DOWNLOAD_ALLOWANCE).max(LEAD_AT_LEAST)
}

pub fn pace_points(oldest: Slot, tip: Slot) -> Vec<Slot> {
    let from = tip.saturating_sub(PACE_SLOTS).max(oldest).max(1).min(tip);
    let span = tip - from;
    let mut points: Vec<Slot> = (0..=PACE_STRETCHES)
        .map(|i| from + span * i / PACE_STRETCHES)
        .collect();
    points.dedup();
    points
}

impl Pace {
    pub fn fastest_of(blocks: &[(Slot, i64)]) -> Result<Pace, String> {
        let (Some(&first), Some(&tip)) = (blocks.first(), blocks.last()) else {
            return Err("it gave no blocks to time".into());
        };
        let mut start = first;
        let mut fastest: Option<f64> = None;
        for &(slot, time) in &blocks[1..] {
            let seconds = time - start.1;
            if seconds >= STRETCH_SECONDS_AT_LEAST {
                let pace = slot.saturating_sub(start.0) as f64 / seconds as f64;
                fastest = Some(fastest.map_or(pace, |f| f.max(pace)));
                start = (slot, time);
            }
        }
        match fastest {
            Some(slots_a_second) if slots_a_second > 0.0 => Ok(Pace {
                tip: tip.0,
                tip_time: tip.1,
                slots_a_second,
            }),
            _ => Err(format!(
                "its blocks from slot {} to slot {} were made {} seconds apart, too short a time to tell",
                first.0,
                tip.0,
                tip.1 - first.1
            )),
        }
    }

    pub fn pick(&self, length: u64) -> Picked {
        let lead = lead_for(length);
        let ahead = (lead.as_secs_f64() * self.slots_a_second).ceil() as u64;
        Picked {
            slot: self.tip + ahead.max(1),
            at: self.tip_time + lead.as_secs_f64().ceil() as i64,
            lead,
        }
    }
}

pub async fn read_pace(client: &RpcClient) -> Result<Pace> {
    let tip = client.get_slot().await.context("asking for its slot")?;
    let oldest = client
        .get_first_available_block()
        .await
        .context("asking for its oldest block")?;
    let mut blocks = Vec::new();
    for slot in pace_points(oldest, tip) {
        let time = client
            .get_block_time(slot)
            .await
            .with_context(|| format!("asking when its block at slot {slot} was made"))?;
        blocks.push((slot, time));
    }
    Pace::fastest_of(&blocks).map_err(anyhow::Error::msg)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BiggerModels {
    Unsaid,
    Off,
    From(Slot),
}

impl BiggerModels {
    pub fn of(lane_models: &Value) -> BiggerModels {
        match lane_models["value"].get("biggerModelsFrom") {
            None => BiggerModels::Unsaid,
            Some(Value::Null) => BiggerModels::Off,
            Some(slot) => slot
                .as_u64()
                .map_or(BiggerModels::Unsaid, BiggerModels::From),
        }
    }
}

pub async fn read_bigger_models(client: &RpcClient) -> Result<BiggerModels> {
    let lane_models: Value = client
        .send(
            RpcRequest::Custom {
                method: "getLaneModels",
            },
            json!([]),
        )
        .await
        .context("asking that chain when it takes bigger models")?;
    Ok(BiggerModels::of(&lane_models))
}

pub fn refused_at(bigger: BiggerModels, slot: Slot) -> Option<String> {
    let needs_them = "this file needs the rules for bigger models";
    match bigger {
        BiggerModels::From(from) if from <= slot => None,
        BiggerModels::From(from) => Some(format!(
            "{needs_them}, and that chain takes them on at slot {from}: it refuses the file at slot {slot}, so the model goes live from slot {from} at the earliest"
        )),
        BiggerModels::Off => Some(format!(
            "{needs_them}, and that chain doesn't have them: it refuses the file at slot {slot}, and the model waits until the chain takes them on ([upgrades] bigger_models)"
        )),
        BiggerModels::Unsaid => Some(format!(
            "{needs_them}, and that chain's node doesn't say whether it has them: if it doesn't, it refuses the file at slot {slot}, and the model waits until it does"
        )),
    }
}

pub fn lead_in_words(lead: Duration) -> String {
    let minutes = lead.as_secs().div_ceil(60);
    format!("{} h {:02} min", minutes / 60, minutes % 60)
}
