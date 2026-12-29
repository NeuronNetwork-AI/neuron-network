#![allow(dead_code)]

use {
    crate::settlement_program::{Program, Solana},
    neuron_node::{
        config::SettlementConfig,
        node::Tip,
        settlement::{run_poster, LocalBlock},
    },
    solana_hash::Hash,
    solana_keypair::Keypair,
    std::{
        sync::Arc,
        time::{Duration, Instant},
    },
    tokio::{sync::watch, task::JoinHandle},
};

pub struct Poster {
    pub solana: Solana,
    pub tips: watch::Sender<Tip>,
    pub task: JoinHandle<()>,
}

pub fn blockhash(slot: u64) -> [u8; 32] {
    marked(slot, 1)
}

pub fn state_root(slot: u64) -> [u8; 32] {
    marked(slot, 2)
}

pub fn genesis() -> (u64, [u8; 32]) {
    (0, blockhash(0))
}

fn marked(slot: u64, mark: u8) -> [u8; 32] {
    let mut bytes = [mark; 32];
    bytes[..8].copy_from_slice(&slot.to_le_bytes());
    bytes
}

fn block(slot: u64) -> Tip {
    Tip {
        slot,
        blockhash: Hash::new_from_array(blockhash(slot)),
        state_root: state_root(slot),
    }
}

pub async fn posting(
    latest: (u64, [u8; 32]),
    tip: u64,
    prepare: impl FnOnce(&mut Program),
) -> Poster {
    posting_with_blocks_from(0, latest, tip, prepare).await
}

pub async fn posting_with_blocks_from(
    oldest: u64,
    latest: (u64, [u8; 32]),
    tip: u64,
    prepare: impl FnOnce(&mut Program),
) -> Poster {
    let sequencer = Keypair::new();
    let (solana, url) = Solana::start(&sequencer, latest).await;
    prepare(&mut solana.program());
    let mut config = SettlementConfig::reading(&url, 7);
    config.every_blocks = 10;
    let (tips, heard) = watch::channel(block(tip));
    let held = heard.clone();
    let local_block: LocalBlock = Arc::new(move |slot| {
        let is_held = slot >= oldest && slot <= held.borrow().slot;
        is_held.then(|| (block(slot).blockhash, block(slot).state_root))
    });
    let task = tokio::spawn(run_poster(config, sequencer, heard, local_block));
    Poster { solana, tips, task }
}

impl Poster {
    pub fn reaches(&self, slot: u64) {
        self.tips.send(block(slot)).unwrap();
    }

    pub async fn until(&self, what: &str, is_so: impl Fn(&Program) -> bool) {
        let start = Instant::now();
        while !is_so(&self.solana.program()) {
            assert!(start.elapsed() < Duration::from_secs(20), "never: {what}");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }

    pub async fn landed(&self, count: usize) -> Vec<u64> {
        self.until("enough checkpoints landed", |p| p.landed.len() >= count)
            .await;
        self.landed_slots()
    }

    pub fn landed_slots(&self) -> Vec<u64> {
        let program = self.solana.program();
        program.landed.iter().map(|c| c.slot).collect()
    }

    pub fn sent_slots(&self) -> Vec<u64> {
        let program = self.solana.program();
        program.sent.iter().map(|(_, c)| c.slot).collect()
    }
}
