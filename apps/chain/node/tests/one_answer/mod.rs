#![allow(dead_code)]

use {
    super::{common::*, scratch::Scratch},
    neuron_node::{
        config::{GenesisLane, LaneConfig, StorageConfig},
        follow::{FollowOptions, Follower},
        lane::Share,
        node::RpcOptions,
        Node, NodeOptions,
    },
    neuron_sequencer::lane::{conversation_address, instruction, Sampling},
    solana_instruction::Instruction,
    solana_signer::Signer,
    solana_transaction::Transaction,
    std::{
        net::SocketAddr,
        sync::Arc,
        time::{Duration, Instant},
    },
};

pub struct OneAnswer {
    dir: Scratch,
    node: Arc<Node>,
    addr: SocketAddr,
    time: i64,
}

fn question() -> Vec<Instruction> {
    let me = alice().pubkey();
    let conversation = conversation_address(&me, 1).0;
    vec![
        instruction::add(&me, &conversation, &[1]),
        instruction::ask(&me, &conversation, &lane_model(), 2, u64::MAX),
    ]
}

impl OneAnswer {
    pub async fn open() -> Option<OneAnswer> {
        let blob = stories260k()?;
        let dir = Scratch::new();
        let path = dir.path().to_path_buf();
        let config = lane_genesis_config(&path, &blob, GenesisLane::default());
        let options = NodeOptions {
            upgrades: LANE,
            ..options(&path)
        };
        let node = Arc::new(Node::open(options, Some(&config), Some(faucet())).unwrap());
        let addr = serve(node.clone()).await;
        let mut chain = OneAnswer {
            dir,
            node,
            addr,
            time: GENESIS,
        };
        chain.block();
        chain.ask();
        Some(chain)
    }

    fn block(&mut self) -> neuron_sequencer::Block {
        self.time += 1;
        let block = self.node.produce_block(self.time);
        self.node.wait_for_upkeep();
        block
    }

    pub fn later(&mut self, seconds: i64) {
        self.time += seconds;
        self.block();
    }

    fn ask(&mut self) {
        let me = alice().pubkey();
        let open = instruction::open(&me, &lane_model(), 1, 256, Sampling::default(), 0);
        self.send(&[vec![open], question()].concat());
    }

    pub fn ask_again(&mut self) {
        self.send(&question());
    }

    fn send(&mut self, ixs: &[Instruction]) {
        let alice = alice();
        let me = alice.pubkey();
        let bh = self.node.chain().rollup.latest_blockhash();
        let tx = Transaction::new_signed_with_payer(ixs, Some(&me), &[&alice], bh);
        self.node.submit(tx).unwrap();
        let started = Instant::now();
        while self.block().lane.answers.is_empty() {
            assert!(started.elapsed() < Duration::from_secs(60), "no answer");
            std::thread::yield_now();
        }
    }

    pub fn follower(&self, share: Share) -> FollowOptions {
        FollowOptions {
            lane: LaneConfig {
                check_answers: share,
                ..Default::default()
            },
            from: format!("http://{}", self.addr),
            token: None,
            data_dir: self.dir.path().join("follower"),
            key: None,
            solana: None,
            report: None,
            max_download_bytes: 64 << 20,
            accept_upgrades: false,
            storage: StorageConfig {
                snapshot_every_slots: 1_000_000,
                snapshots_keep: 2,
                archive_max_bytes: 0,
            },
            tx_history_slots: Some(50),
            rpc: RpcOptions::default(),
        }
    }

    pub async fn catch_up(&self, follower: &mut Follower) {
        let slot = self.node.chain().slot();
        let started = Instant::now();
        while follower.node.chain().slot() < slot {
            assert!(started.elapsed() < Duration::from_secs(60), "stuck");
            follower.step(Duration::from_millis(100)).await.unwrap();
        }
    }
}
