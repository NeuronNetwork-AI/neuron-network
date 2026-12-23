use {
    neuron_node::{
        config::{LaneConfig, OutsideConfig},
        genesis::Genesis,
        lane::{Call, Landed, Lane, Runner},
        outside::Outside,
    },
    neuron_sequencer::{
        lane::{Conversation, LaneWork, Rules},
        Block,
    },
    serde_json::json,
    solana_pubkey::Pubkey,
    std::{
        sync::Arc,
        time::{Duration, Instant, SystemTime, UNIX_EPOCH},
    },
};

pub const LONG_ENOUGH: Duration = Duration::from_secs(10);

pub fn model() -> Pubkey {
    Pubkey::new_from_array([7; 32])
}

pub fn conversation() -> Pubkey {
    Pubkey::new_from_array([1; 32])
}

pub fn machine() -> Pubkey {
    Pubkey::new_from_array([101; 32])
}

pub struct Desk {
    pub lane: Arc<Lane>,
    pub outside: Arc<Outside>,
    _dir: super::scratch::Scratch,
}

impl Desk {
    pub fn open(settings: &str) -> Desk {
        let dir = super::scratch::Scratch::new();
        let config: OutsideConfig = toml::from_str(settings).unwrap();
        let outside = Arc::new(Outside::open(&config, dir.path(), "").unwrap());
        let genesis: Genesis = serde_json::from_value(json!({
            "version": 1, "genesis_time": 0, "accounts": [], "programs": [], "faucet": null,
            "genesis_blockhash": "", "genesis_state_root": "",
        }))
        .unwrap();
        let runner = Runner::new(&genesis, dir.path(), LaneConfig::default()).unwrap();
        let rules = Rules {
            expiry_slots: 4,
            max_positions: 100,
            authority: None,
        };
        let lane = Lane::new(Arc::new(runner), rules, Some(outside.clone() as _));
        Desk {
            lane,
            outside,
            _dir: dir,
        }
    }

    pub fn machine_asks(&self) {
        let since = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
        self.outside
            .note_take(&machine(), &[model()], since.as_secs() as i64);
    }

    pub fn ask(&self, question: Conversation) {
        let block = Block {
            slot: 50,
            unix_timestamp: 0,
            parent_blockhash: Default::default(),
            blockhash: Default::default(),
            state_root: [0; 32],
            transactions_root: [0; 32],
            transactions: vec![],
            lane: LaneWork::default(),
            lane_root: [0; 32],
        };
        let landed = Landed {
            block: &block,
            refused: &[],
            written: vec![conversation()],
        };
        self.lane.after_block(landed, |_| Some(question.clone()));
    }

    pub fn jobs_taken(&self, holding_nothing: bool, room: usize) -> usize {
        let call = Call {
            models: &[model()],
            room,
            holding: holding_nothing.then_some(&[]),
        };
        self.lane.hand_out(&machine(), &call).len()
    }

    pub fn statuses(&self) -> Vec<&'static str> {
        self.lane.entries().iter().map(|e| e.status).collect()
    }

    pub fn wait_until_the_node_tried_to_write_it(&self) {
        let started = Instant::now();
        while self.statuses() != ["failed"] {
            assert!(started.elapsed() < LONG_ENOUGH, "{:?}", self.statuses());
            std::thread::yield_now();
        }
    }
}
