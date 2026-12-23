//! A node that checks a share of the answers: what it holds for a later check, what it does with
//! it at a stop, a crash and a restart, and what its reports let a writer learn. Uses stories260K
//! (packages/model/scripts/fetch.sh); skipped without it.

mod common;

use {
    common::*,
    neuron_node::{
        chain::replay_data_dir_checking,
        config::{GenesisLane, LaneConfig, StorageConfig},
        follow::{AnswersChecked, AnswersMode, FollowOptions, Follower},
        lane::{Answers, Picker, Runner, Share},
        node::RpcOptions,
        Node, NodeOptions,
    },
    neuron_sequencer::lane::{conversation_address, instruction, Sampling},
    solana_instruction::Instruction,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_transaction::Transaction,
    std::{
        net::SocketAddr,
        path::{Path, PathBuf},
        sync::Arc,
        time::{Duration, Instant},
    },
};

const NEARLY_ALL: Share = Share::Of(u32::MAX - 1, u32::MAX);
const QUIET_AND_LONGEST_DELAY: i64 = 1_200;

struct Producer {
    dir: PathBuf,
    node: Arc<Node>,
    addr: SocketAddr,
    time: i64,
}

impl Producer {
    async fn open(name: &str, blob: &[u8]) -> Producer {
        let dir = temp_dir(name);
        let config = lane_genesis_config(&dir, blob, GenesisLane::default());
        let options = NodeOptions {
            upgrades: LANE,
            ..options(&dir)
        };
        let node = Arc::new(Node::open(options, Some(&config), Some(faucet())).unwrap());
        let addr = serve(node.clone()).await;
        let producer = Producer {
            dir,
            node,
            addr,
            time: GENESIS,
        };
        producer.block_at(GENESIS + 1);
        producer
    }

    fn slot(&self) -> u64 {
        self.node.chain().slot()
    }

    fn block_at(&self, time: i64) -> neuron_sequencer::Block {
        let block = self.node.produce_block(time);
        self.node.wait_for_upkeep();
        block
    }

    fn block(&mut self) -> neuron_sequencer::Block {
        self.time += 1;
        self.block_at(self.time)
    }

    fn later(&mut self, seconds: i64) {
        self.time += seconds;
        self.block_at(self.time);
    }

    #[track_caller]
    fn send(&mut self, ixs: &[Instruction]) {
        let alice = alice();
        let bh = self.node.chain().rollup.latest_blockhash();
        let tx = Transaction::new_signed_with_payer(ixs, Some(&alice.pubkey()), &[&alice], bh);
        self.node.submit(tx).unwrap();
        let block = self.block();
        assert!(
            block.transactions[0].status.is_ok(),
            "{:?}",
            block.transactions[0].logs
        );
    }

    fn open_conversation(&mut self, id: u64) -> Pubkey {
        let me = alice().pubkey();
        self.send(&[instruction::open(
            &me,
            &lane_model(),
            id,
            256,
            Sampling::default(),
            0,
        )]);
        conversation_address(&me, id).0
    }

    #[track_caller]
    fn ask(&mut self, conversation: &Pubkey) -> u64 {
        let me = alice().pubkey();
        self.send(&[
            instruction::add(&me, conversation, &[1]),
            instruction::ask(&me, conversation, &lane_model(), 2, u64::MAX),
        ]);
        let started = Instant::now();
        loop {
            let block = self.block();
            if !block.lane.answers.is_empty() {
                return block.slot;
            }
            assert!(started.elapsed() < Duration::from_secs(60), "no answer");
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    fn close(&mut self, conversation: &Pubkey) {
        self.send(&[instruction::close(&alice().pubkey(), conversation)]);
    }
}

fn follow_options(producer: &Producer, name: &str, share: Share, every: u64) -> FollowOptions {
    FollowOptions {
        lane: LaneConfig {
            check_answers: share,
            ..Default::default()
        },
        from: format!("http://{}", producer.addr),
        token: None,
        data_dir: producer.dir.join(name),
        key: None,
        solana: None,
        report: None,
        max_download_bytes: 64 << 20,
        accept_upgrades: false,
        storage: StorageConfig {
            snapshot_every_slots: every,
            snapshots_keep: 2,
            archive_max_bytes: 0,
        },
        tx_history_slots: Some(50),
        rpc: RpcOptions::default(),
    }
}

async fn follow_to(follower: &mut Follower, slot: u64) {
    let started = Instant::now();
    while follower.node.chain().slot() < slot {
        assert!(
            started.elapsed() < Duration::from_secs(60),
            "the follower is stuck at slot {}",
            follower.node.chain().slot()
        );
        follower.step(Duration::from_millis(100)).await.unwrap();
    }
}

fn counted(follower: &Follower) -> (u64, u64) {
    (follower.state.answers_seen, follower.state.answers_run)
}

fn held_and_run(node: &Node) -> (usize, u64) {
    let chain = node.chain();
    (chain.pending_answers(), chain.answers_run().answers)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_restarted_follower_counts_each_answer_once() {
    let Some(blob) = stories260k() else { return };
    let mut producer = Producer::open("picked-restart", &blob).await;
    let conversation = producer.open_conversation(1);
    producer.ask(&conversation);
    producer.block();
    let options = follow_options(&producer, "follower", Share::All, 1_000_000);

    let mut follower = Follower::open(&options).await.unwrap();
    follow_to(&mut follower, producer.slot()).await;
    assert_eq!(counted(&follower), (1, 1));
    drop(follower);

    producer.block();
    let mut follower = Follower::open(&options).await.unwrap();
    assert_eq!(follower.node.chain().answers_run().answers, 1);
    follow_to(&mut follower, producer.slot()).await;
    assert_eq!(counted(&follower), (1, 1));
    assert_eq!(
        follower.report(None).verify().unwrap().answers,
        Some(AnswersChecked::Counted {
            mode: AnswersMode::All,
            from: Some(0),
            seen: 1,
            run: 1,
            taken: None,
            recorded: vec![],
        })
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_picked_answer_of_a_model_without_room_is_counted_apart_and_never_held() {
    let Some(blob) = stories260k() else { return };
    let mut producer = Producer::open("picked-no-room", &blob).await;
    let conversation = producer.open_conversation(1);
    producer.ask(&conversation);
    producer.block();
    let options = follow_options(&producer, "follower", NEARLY_ALL, 1_000_000);

    let mut follower = Follower::open(&options).await.unwrap();
    follower.node.chain().fake_free_memory(1);
    follow_to(&mut follower, producer.slot()).await;
    assert_eq!(held_and_run(&follower.node), (0, 0));
    assert_eq!(counted(&follower), (0, 0));
    assert_eq!(follower.state.answers_taken, 1);
    let report = follower.report(None).verify().unwrap();
    assert_eq!(report.v, 4);
    assert!(
        matches!(
            report.answers,
            Some(AnswersChecked::Counted {
                mode: AnswersMode::Picked,
                seen: 0,
                taken: Some(1),
                ref recorded,
                ..
            }) if recorded.len() == 1
        ),
        "{:?}",
        report.answers
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_clean_stop_saves_what_is_held_and_a_restart_checks_it_without_counting_it_again() {
    let Some(blob) = stories260k() else { return };
    let mut producer = Producer::open("picked-stop", &blob).await;
    let conversation = producer.open_conversation(1);
    producer.ask(&conversation);
    producer.block();
    let options = follow_options(&producer, "follower", NEARLY_ALL, 1_000_000);

    let mut follower = Follower::open(&options).await.unwrap();
    follow_to(&mut follower, producer.slot()).await;
    assert_eq!(held_and_run(&follower.node), (1, 0));
    let node = follower.node.clone();
    follower.run(async {}).await.unwrap();
    assert_eq!(held_and_run(&node), (1, 0));
    node.wait_for_upkeep();
    drop(node);

    let mut follower = Follower::open(&options).await.unwrap();
    assert_eq!(held_and_run(&follower.node), (1, 0));
    producer.later(QUIET_AND_LONGEST_DELAY);
    follow_to(&mut follower, producer.slot()).await;
    assert_eq!(held_and_run(&follower.node), (0, 1));
    assert_eq!(counted(&follower), (1, 0));
}

#[tokio::test(flavor = "multi_thread")]
async fn what_is_held_comes_back_after_a_crash_from_the_snapshot_saved_with_it() {
    let Some(blob) = stories260k() else { return };
    let mut producer = Producer::open("picked-crash", &blob).await;
    let conversation = producer.open_conversation(1);
    producer.ask(&conversation);
    producer.block();
    let options = follow_options(&producer, "follower", NEARLY_ALL, 1);

    let mut follower = Follower::open(&options).await.unwrap();
    follow_to(&mut follower, producer.slot()).await;
    assert_eq!(held_and_run(&follower.node), (1, 0));
    follower.node.wait_for_upkeep();
    drop(follower);

    let mut follower = Follower::open(&options).await.unwrap();
    assert_eq!(held_and_run(&follower.node), (1, 0));
    producer.later(QUIET_AND_LONGEST_DELAY);
    follow_to(&mut follower, producer.slot()).await;
    assert_eq!(held_and_run(&follower.node), (0, 1));
}

fn replayed_held_and_run(data: &Path) -> (usize, u64) {
    let genesis = neuron_node::genesis::Genesis::load(data).unwrap().unwrap();
    let runner = Arc::new(Runner::new(&genesis, data, Default::default()).unwrap());
    let picking = Answers::Pick {
        runner,
        picker: Picker::new([1; 32]),
        share: NEARLY_ALL,
    };
    let replayed = replay_data_dir_checking(data, None, None, Some(picking), |_| {}).unwrap();
    let chain = &replayed.chain;
    (chain.pending_answers(), chain.answers_run().answers)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_closed_conversation_waits_like_any_other_and_is_checked_in_replay() {
    let Some(blob) = stories260k() else { return };
    let mut producer = Producer::open("picked-closed", &blob).await;
    let conversation = producer.open_conversation(1);
    producer.ask(&conversation);
    producer.close(&conversation);
    producer.block();
    let data = producer.dir.join("data");
    assert_eq!(replayed_held_and_run(&data), (1, 0));
    producer.later(QUIET_AND_LONGEST_DELAY);
    assert_eq!(replayed_held_and_run(&data), (0, 1));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_long_conversation_checked_does_not_move_the_reported_count_on_its_own() {
    let Some(blob) = stories260k() else { return };
    let mut producer = Producer::open("picked-long", &blob).await;
    let conversation = producer.open_conversation(1);
    for _ in 0..12 {
        producer.ask(&conversation);
    }
    producer.block();
    let options = follow_options(&producer, "follower", NEARLY_ALL, 1_000_000);

    let mut follower = Follower::open(&options).await.unwrap();
    follow_to(&mut follower, producer.slot()).await;
    assert_eq!(held_and_run(&follower.node), (12, 0));
    producer.later(QUIET_AND_LONGEST_DELAY);
    let other = producer.open_conversation(2);
    producer.ask(&other);
    follow_to(&mut follower, producer.slot()).await;
    assert_eq!(held_and_run(&follower.node), (1, 12));
    assert_eq!(counted(&follower), (13, 1));
    assert_eq!(
        follower.report(None).verify().unwrap().answers,
        Some(AnswersChecked::Counted {
            mode: AnswersMode::Picked,
            from: Some(0),
            seen: 13,
            run: 0,
            taken: None,
            recorded: vec![],
        })
    );
}
