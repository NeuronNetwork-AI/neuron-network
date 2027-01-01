//! A running chain changes without starting again (docs/model-lane.md, "Adding a model"): a chain
//! made without the model lane takes it on from a set slot, models are announced and added to it
//! and answer, and everything that holds a copy of the chain (a restart, replay, a snapshot, a
//! node that follows) gets through both. Uses stories260K (packages/model/scripts/fetch.sh); skipped without it.

mod common;

use {
    axum::{
        extract::{Request, State},
        http::HeaderName,
        response::{IntoResponse, Response},
        Router,
    },
    common::*,
    neuron_llm_core::{host::generate_int, layout::Sampling as CoreSampling, matmul::Reference},
    neuron_node::{
        chain::{replay_data_dir_from_checking, NoModelFile},
        config::{GenesisConfig, GenesisLane, StorageConfig, UpgradesConfig},
        follow::{AnswersChecked, AnswersMode, Ended, FollowError, FollowOptions, Follower},
        genesis::Genesis,
        models,
        node::RpcOptions,
        replay_data_dir,
        server::Listeners,
        snapshot::{self, Snapshot},
        store::BlockRecord,
        sync::TIP_HEADER,
        upload, Node, NodeOptions,
    },
    neuron_sequencer::{
        added::{Announcement, ModelRecord},
        lane::{conversation_address, instruction, Conversation, Sampling},
        Block,
    },
    serde_json::json,
    sha2::{Digest, Sha256},
    solana_instruction::Instruction,
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_system_interface::instruction::transfer,
    solana_transaction::Transaction,
    std::{
        net::SocketAddr,
        path::{Path, PathBuf},
        sync::{Arc, Mutex},
        time::{Duration, Instant},
    },
};

const CAPACITY: u32 = 64;

/// The key that adds models: alice's, which has the SOL for it.
fn authority() -> Keypair {
    alice()
}

/// Another model of stories260K's shape: its weights changed here and there, so it has other
/// answers and another hash.
fn second_model(blob: &[u8]) -> Vec<u8> {
    let mut other = blob.to_vec();
    let (from, to) = (blob.len() / 4, blob.len() * 3 / 4);
    for i in (from..to).step_by(97) {
        other[i] ^= 4;
    }
    other
}

/// A chain as the live one was made: a model at genesis, and no lane.
fn plain_config(dir: &PathBuf, blob: &[u8]) -> GenesisConfig {
    let mut config = lane_genesis_config(dir, blob, GenesisLane::default());
    config.lane = None;
    for m in &mut config.models {
        (m.read_price, m.write_price) = (None, None);
    }
    config
}

/// The same config with the lane switched on from `slot`, as an operator adds it.
fn lane_later(dir: &PathBuf, blob: &[u8], slot: Option<u64>) -> (GenesisConfig, UpgradesConfig) {
    let rules = GenesisLane {
        authority: Some(authority().pubkey().to_string()),
        ..GenesisLane::default()
    };
    (
        lane_genesis_config(dir, blob, rules),
        UpgradesConfig {
            model_lane_from: slot,
            ..LANE
        },
    )
}

struct Chain {
    node: Arc<Node>,
}

impl Chain {
    fn slot(&self) -> u64 {
        self.node.chain().slot()
    }

    fn block(&self) -> Block {
        self.node.produce_block(GENESIS + self.slot() as i64 + 1)
    }

    fn to(&self, slot: u64) {
        while self.slot() < slot {
            self.block();
        }
    }

    fn sign(&self, ixs: &[Instruction]) -> Transaction {
        let bh = self.node.chain().rollup.latest_blockhash();
        Transaction::new_signed_with_payer(ixs, Some(&alice().pubkey()), &[alice()], bh)
    }

    #[track_caller]
    fn send(&self, ixs: &[Instruction]) -> Block {
        self.node.submit(self.sign(ixs)).unwrap();
        let block = self.block();
        assert!(
            block.transactions[0].status.is_ok(),
            "{:?}",
            block.transactions[0].logs
        );
        block
    }

    /// A conversation with `model`, and the block that records its answer, which has to be
    /// what `blob` says after the beginning-of-text word.
    #[track_caller]
    fn ask(&self, id: u64, model: &Pubkey, blob: &[u8]) -> Block {
        let alice = alice();
        let (conv, _) = conversation_address(&alice.pubkey(), id);
        self.send(&[
            instruction::open(&alice.pubkey(), model, id, CAPACITY, Sampling::default(), 0),
            instruction::add(&alice.pubkey(), &conv, &[1]),
            instruction::ask(&alice.pubkey(), &conv, model, 20, u64::MAX),
        ]);
        let block = until("an answer", || {
            Some(self.block()).filter(|b| !b.lane.answers.is_empty())
        });
        let reference = generate_int(
            blob,
            &[1],
            CAPACITY as usize,
            CoreSampling::GREEDY,
            &mut Reference,
        )
        .tokens;
        let answer = &block.lane.answers[0];
        assert_eq!(
            (answer.conversation, &answer.tokens[..]),
            (conv, &reference[..answer.tokens.len()])
        );
        assert!(answer.tokens.len() > 5, "{answer:?}");
        block
    }

    fn announce(&self, blob: &[u8], from_slot: u64) -> Pubkey {
        let seen = neuron_sequencer::added::inspect(blob).unwrap();
        let a = Announcement {
            sha256: seen.sha256,
            length: seen.length,
            read_price: READ_PRICE,
            write_price: WRITE_PRICE,
            from_slot,
        };
        self.send(&[instruction::announce(&authority().pubkey(), &a)]);
        neuron_sequencer::added::model_address(&seen.sha256)
    }

    /// Blocks until one adds `model`.
    #[track_caller]
    fn until_live(&self, model: &Pubkey) -> Block {
        until("the model live", || {
            Some(self.block()).filter(|b| b.lane.added.contains(model))
        })
    }

    fn tip(&self) -> (u64, String, String) {
        tip(&self.node)
    }
}

#[track_caller]
fn until<T>(what: &str, mut f: impl FnMut() -> Option<T>) -> T {
    let started = Instant::now();
    loop {
        if let Some(t) = f() {
            return t;
        }
        assert!(
            started.elapsed() < Duration::from_secs(60),
            "no {what} after a minute"
        );
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn tip(node: &Node) -> (u64, String, String) {
    let chain = node.chain();
    let tip = chain.tip();
    (
        tip.slot,
        tip.blockhash.to_string(),
        hex::encode(tip.state_root),
    )
}

fn open(options: &NodeOptions, config: Option<&GenesisConfig>) -> Chain {
    Chain {
        node: Arc::new(Node::open(options.clone(), config, Some(faucet())).unwrap()),
    }
}

fn open_err(options: &NodeOptions, config: Option<&GenesisConfig>) -> anyhow::Error {
    Node::open(options.clone(), config, Some(faucet()))
        .err()
        .expect("refused")
}

fn place(dir: &Path, data_dir: &Path, name: &str, blob: &[u8]) -> PathBuf {
    let file = dir.join(name);
    std::fs::write(&file, blob).unwrap();
    models::place(data_dir, &file).unwrap().2
}

#[test]
fn a_running_chain_takes_on_the_lane_and_then_a_new_model() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade");
    let data_dir = dir.join("data");
    let storage = StorageConfig {
        snapshot_every_slots: 1_000_000,
        snapshots_keep: 3,
        archive_max_bytes: 0,
    };
    let before = NodeOptions {
        storage: Some(storage),
        ..options(&dir)
    };

    // The chain runs without the lane for a while.
    let chain = open(&before, Some(&plain_config(&dir, &blob)));
    let genesis = chain.node.chain().genesis_hash();
    let to = keypair(2).pubkey();
    chain.send(&[transfer(&alice().pubkey(), &to, SOL)]);
    chain.to(4);
    let old = (1..=4)
        .map(|s| chain.node.chain().header(s).unwrap().blockhash)
        .collect::<Vec<_>>();
    let no_lane = call(&chain.node, "getLaneModels", json!([]));
    assert!(no_lane["error"]["message"].as_str().is_some(), "{no_lane}");
    drop(chain);

    // Switched on from slot 8. The genesis and the blocks so far are what they were.
    let (config, upgrades) = lane_later(&dir, &blob, Some(8));
    let after = NodeOptions {
        upgrades,
        ..before.clone()
    };
    let chain = open(&after, Some(&config));
    assert_eq!(chain.node.chain().genesis_hash(), genesis);
    assert_eq!(
        (1..=4)
            .map(|s| chain.node.chain().header(s).unwrap().blockhash)
            .collect::<Vec<_>>(),
        old
    );
    assert_eq!(
        Genesis::load(&data_dir)
            .unwrap()
            .unwrap()
            .upgrades
            .model_lane,
        Some(8)
    );
    assert!(chain.node.chain().expects_lane() && !chain.node.chain().has_lane());
    chain.to(6);
    let b = result(
        &chain.node,
        "getBlock",
        json!([6, {"transactionDetails": "none"}]),
    );
    assert!(
        b["neuron"].get("laneRoot").is_none_or(|r| r.is_null()),
        "{b}"
    );
    drop(chain);

    // A restart before that slot, with the config or without it, still has it.
    let chain = open(&after, Some(&config));
    chain.to(7);
    drop(chain);
    let chain = open(&before, None);
    assert!(!chain.node.chain().has_lane());
    chain.block();
    assert!(chain.node.chain().has_lane() && chain.slot() == 8);
    let b = result(
        &chain.node,
        "getBlock",
        json!([8, {"transactionDetails": "none"}]),
    );
    assert!(b["neuron"]["laneRoot"].is_string(), "{b}");

    // The model the chain has had since genesis answers on the lane.
    chain.ask(1, &lane_model(), &blob);
    let listed = result(&chain.node, "getLaneModels", json!([]));
    assert_eq!(listed["value"]["live"].as_array().unwrap().len(), 1);
    assert_eq!(
        listed["value"]["live"][0]["model"],
        lane_model().to_string()
    );
    assert_eq!(
        (&listed["value"]["fromSlot"], &listed["value"]["authority"]),
        (&json!(8), &json!(authority().pubkey().to_string()))
    );

    // A new one is announced. Its slot comes and goes: it isn't live until its file is here.
    let second = second_model(&blob);
    let from_slot = chain.slot() + 3;
    let model = chain.announce(&second, from_slot);
    let listed = result(&chain.node, "getLaneModels", json!([]));
    assert_eq!(
        (
            &listed["value"]["announced"][0]["model"],
            &listed["value"]["announced"][0]["here"]
        ),
        (&json!(model.to_string()), &json!("no file"))
    );
    chain.to(from_slot + 2);
    // Another file in its place is left alone, and said so.
    let at = models::path(&data_dir, &model);
    std::fs::write(&at, &blob).unwrap();
    std::thread::sleep(Duration::from_millis(1_500));
    chain.to(from_slot + 4);
    assert!(chain.node.chain().rollup.added_models().is_empty());
    assert_eq!(place(&dir, &data_dir, "second.nllm", &second), at);
    let live = chain.until_live(&model);
    assert_eq!(live.lane.added, [model]);
    let record = ModelRecord::of(&chain.node.chain().rollup.get_account(&model).unwrap()).unwrap();
    assert!(record.live && record.live_slot == live.slot);
    let listed = result(&chain.node, "getLaneModels", json!([]));
    assert_eq!(listed["value"]["announced"], json!([]));
    let of = |v: &serde_json::Value| {
        v["model"] == model.to_string()
            && v["liveSlot"] == live.slot
            && v["length"] == second.len() as u64
    };
    assert!(
        listed["value"]["live"].as_array().unwrap().iter().any(of),
        "{listed}"
    );
    let b = result(
        &chain.node,
        "getBlock",
        json!([live.slot, {"transactionDetails": "none"}]),
    );
    assert_eq!(b["neuron"]["added"], json!([model.to_string()]));

    // Both answer, each as its own weights say.
    let new = chain.ask(2, &model, &second);
    let old = chain.ask(3, &lane_model(), &blob);
    assert_ne!(
        new.lane.answers[0].tokens, old.lane.answers[0].tokens,
        "the second model is another model"
    );
    chain.to(chain.slot() + 2);
    let tip = chain.tip();
    chain.node.wait_for_upkeep();
    drop(chain);

    // Replay goes through the lane's start, the new model and every answer.
    let replayed = replay_data_dir(&data_dir, |_| {}).unwrap();
    assert_eq!(
        (
            replayed.chain.slot(),
            replayed.chain.tip().blockhash.to_string(),
            hex::encode(replayed.chain.rollup.state_root())
        ),
        tip
    );
    assert_eq!(replayed.chain.answers_run().answers, 3);
    drop(replayed);

    // A snapshot names the model and leaves its weights to the file.
    let chain = open(&before, None);
    assert_eq!(chain.node.save_snapshot().unwrap(), Some(tip.0));
    drop(chain);
    let (slot, path) = snapshot::list(&data_dir).unwrap().pop().unwrap();
    let snapshot = Snapshot::read(&path).unwrap();
    assert_eq!(
        (slot, snapshot.models.len(), snapshot.models[0].model),
        (tip.0, 1, model)
    );
    let largest = snapshot
        .changed
        .iter()
        .map(|(_, a)| solana_account::ReadableAccount::data(a).len())
        .max()
        .unwrap();
    assert!(
        largest < second.len() / 2,
        "an account of {largest} bytes in the snapshot"
    );
    let replayed = replay_data_dir_from_checking(&data_dir, snapshot, None, |_| {}).unwrap();
    assert_eq!(hex::encode(replayed.chain.rollup.state_root()), tip.2);
    drop(replayed);

    // Without the file nothing restores, and the error says which file goes where.
    std::fs::rename(&at, dir.join("away.nllm")).unwrap();
    let err = open_err(&before, None);
    assert!(err.downcast_ref::<NoModelFile>().is_some(), "{err:#}");
    let text = format!("{err:#}");
    assert!(
        text.contains(&at.display().to_string()) && text.contains("its file isn't here"),
        "{text}"
    );
    // A block that adds it can't be replayed without it either, and that isn't a mismatch.
    let err = replay_data_dir(&data_dir, |_| {})
        .err()
        .expect("no file")
        .to_string();
    assert!(
        err.contains(&format!("block {} adds the model {model}", live.slot)),
        "{err}"
    );
    std::fs::rename(dir.join("away.nllm"), &at).unwrap();

    // With it, the restarted chain goes on and the new model answers.
    let chain = open(&before, None);
    assert_eq!(chain.tip(), tip);
    chain.ask(4, &model, &second);
}

#[test]
fn an_upgrade_that_cannot_be_is_refused() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-refused");
    let (config, upgrades) = lane_later(&dir, &blob, Some(8));
    // A new chain has it from genesis.
    let err = open_err(
        &NodeOptions {
            upgrades,
            ..options(&dir)
        },
        Some(&config),
    )
    .to_string();
    assert!(
        err.contains("a new one has the model lane from genesis"),
        "{err}"
    );

    let chain = open(&options(&dir), Some(&plain_config(&dir, &blob)));
    chain.to(9);
    drop(chain);
    let untouched = std::fs::read(Genesis::path(&dir.join("data"))).unwrap();
    // A slot that has been.
    let err = open_err(
        &NodeOptions {
            upgrades,
            ..options(&dir)
        },
        Some(&config),
    )
    .to_string();
    assert!(err.contains("the chain is at slot 9 already"), "{err}");
    // A block too small for the model's longest request.
    let (mut small, upgrades) = lane_later(&dir, &blob, None);
    small.lane.as_mut().unwrap().max_positions = 16;
    let err = open_err(
        &NodeOptions {
            upgrades,
            ..options(&dir)
        },
        Some(&small),
    )
    .to_string();
    assert!(err.contains("genesis.lane.max_positions"), "{err}");
    assert_eq!(
        std::fs::read(Genesis::path(&dir.join("data"))).unwrap(),
        untouched,
        "a refused upgrade leaves the genesis file as it was"
    );

    // With no slot given it is the next block's.
    let chain = open(
        &NodeOptions {
            upgrades,
            ..options(&dir)
        },
        Some(&config),
    );
    assert!(!chain.node.chain().has_lane());
    chain.block();
    assert!(chain.node.chain().has_lane());
    drop(chain);
    // Asked for again, with another slot, it changes nothing.
    let (config, upgrades) = lane_later(&dir, &blob, Some(50));
    let chain = open(
        &NodeOptions {
            upgrades,
            ..options(&dir)
        },
        Some(&config),
    );
    assert_eq!(chain.node.chain().genesis.upgrades.model_lane, Some(10));
}

#[test]
fn an_announcement_is_taken_back_and_its_file_let_go() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-retract");
    let (config, upgrades) = lane_later(&dir, &blob, None);
    let chain = open(
        &NodeOptions {
            upgrades: UpgradesConfig {
                model_lane_from: None,
                answer_levels: false,
                answer_levels_from: None,
                ..upgrades
            },
            ..options(&dir)
        },
        Some(&config),
    );
    chain.block();
    let second = second_model(&blob);
    let from_slot = chain.slot() + 400;
    let model = chain.announce(&second, from_slot);
    place(&dir, &dir.join("data"), "second.nllm", &second);
    until("the file ready", || {
        chain
            .node
            .upcoming()
            .unwrap()
            .list()
            .iter()
            .any(|m| m.status == "ready")
            .then_some(())
    });
    chain.block();
    assert!(chain.node.chain().rollup.holds_model(&model));
    chain.send(&[instruction::retract(&authority().pubkey(), &model)]);
    assert!(!chain.node.chain().rollup.holds_model(&model));
    assert!(chain.node.upcoming().unwrap().list().is_empty());
    // Announced again, it goes live as if for the first time.
    let soon = chain.slot() + 3;
    assert_eq!(chain.announce(&second, soon), model);
    assert!(chain.until_live(&model).slot >= soon);
    chain.ask(1, &model, &second);
    drop(chain);
    replay_data_dir(&dir.join("data"), |_| {}).unwrap();
}

// ----- nodes that follow -----

/// Passes every request on to the address it is given, whichever that is at the time.
async fn front(behind: Arc<Mutex<SocketAddr>>) -> SocketAddr {
    async fn pass(State(behind): State<Arc<Mutex<SocketAddr>>>, request: Request) -> Response {
        let to = *behind.lock().unwrap();
        let path = request
            .uri()
            .path_and_query()
            .map(|p| p.as_str().to_string())
            .unwrap_or_default();
        let response = reqwest::get(format!("http://{to}{path}")).await.unwrap();
        let (status, headers) = (response.status(), response.headers().clone());
        let mut out = response.bytes().await.unwrap().to_vec().into_response();
        *out.status_mut() = status;
        if let Some(tip) = headers.get(TIP_HEADER) {
            out.headers_mut()
                .insert(HeaderName::from_static(TIP_HEADER), tip.clone());
        }
        out
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let app = Router::new().fallback(pass).with_state(behind);
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    addr
}

fn follow_options(addr: SocketAddr, data_dir: PathBuf) -> FollowOptions {
    FollowOptions {
        lane: Default::default(),
        from: format!("http://{addr}"),
        token: None,
        data_dir,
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
        tx_history_slots: Some(500),
        rpc: RpcOptions::default(),
    }
}

async fn follow_to(follower: &mut Follower, slot: u64) -> Result<(), FollowError> {
    let started = Instant::now();
    while follower.node.chain().slot() < slot {
        assert!(
            started.elapsed() < Duration::from_secs(60),
            "the follower is stuck at slot {}",
            follower.node.chain().slot()
        );
        follower.step(Duration::from_millis(100)).await?;
    }
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn followers_go_through_the_upgrade_and_get_the_new_model() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-follow");
    let before = options(&dir);
    let chain = open(&before, Some(&plain_config(&dir, &blob)));
    chain.to(5);
    let addr = serve(chain.node.clone()).await;
    // Two copies from before the upgrade.
    let copies = [dir.join("copy-1"), dir.join("copy-2")];
    for copy in &copies {
        let mut follower = Follower::open(&follow_options(addr, copy.clone()))
            .await
            .unwrap();
        follow_to(&mut follower, 5).await.unwrap();
    }
    // The old chain object keeps its server: from here on the data dir's other copy makes blocks.
    let moved = dir.join("moved");
    std::fs::create_dir_all(&moved).unwrap();
    copy_dir(&before.data_dir, &moved.join("data"));

    let (config, upgrades) = lane_later(&dir, &blob, Some(9));
    let after = NodeOptions {
        upgrades,
        data_dir: moved.join("data"),
        ..before.clone()
    };
    let chain = open(&after, Some(&config));
    let addr = serve(chain.node.clone()).await;
    chain.to(10);
    let asked = chain.ask(1, &lane_model(), &blob);
    let second = second_model(&blob);
    let model = chain.announce(&second, chain.slot() + 3);
    place(&dir, &after.data_dir, "second.nllm", &second);
    let live = chain.until_live(&model);
    chain.ask(2, &model, &second);
    chain.node.wait_for_upkeep();

    // A copy that hasn't agreed to the change checks every block before it and stops there,
    // without calling the next one wrong.
    let plain = FollowOptions {
        lane: neuron_node::config::LaneConfig {
            check_answers: neuron_node::lane::Share::All,
            ..Default::default()
        },
        ..follow_options(addr, copies[0].clone())
    };
    let mut follower = Follower::open(&plain).await.unwrap();
    let stopped = follow_to(&mut follower, chain.slot()).await.unwrap_err();
    assert!(
        matches!(&stopped, FollowError::NewRules(c) if c.slot == 9),
        "{stopped}"
    );
    assert!(
        stopped.to_string().contains("--accept-upgrades"),
        "{stopped}"
    );
    assert_eq!(tip(&follower.node).0, 8);
    drop(follower);

    // Told to, it takes the change on and carries on from where it was, through the new model:
    // it gets the file when the block that needs it comes.
    let accepting = FollowOptions {
        accept_upgrades: true,
        ..plain.clone()
    };
    let mut follower = Follower::open(&accepting).await.unwrap();
    assert_eq!(tip(&follower.node).0, 8);
    follow_to(&mut follower, chain.slot()).await.unwrap();
    assert_eq!(tip(&follower.node), chain.tip());
    assert_eq!(follower.node.chain().answers_run().answers, 2);
    let file = models::path(&accepting.data_dir, &model);
    assert_eq!(std::fs::read(&file).unwrap(), second);
    assert_eq!(
        follower.answers(),
        Some(AnswersChecked {
            mode: AnswersMode::All,
            from: Some(8),
            seen: 2,
            run: 2,
            taken: None,
            recorded: vec![]
        })
    );
    drop(follower);
    // And as any data dir: it replays by itself.
    replay_data_dir(&accepting.data_dir, |_| {}).unwrap();
    assert!(asked.slot < live.slot);

    // Too late for a copy that went past the slot without it.
    let mut theirs = Genesis::load(&after.data_dir).unwrap().unwrap();
    let mine = Genesis::load(&copies[1]).unwrap().unwrap();
    assert!(mine.taking_on(&theirs, 8).unwrap().is_some());
    let late = mine.taking_on(&theirs, 9).unwrap_err().to_string();
    assert!(late.contains("can't be taken on any more"), "{late}");
    theirs.genesis_time += 1;
    let other = mine.taking_on(&theirs, 8).unwrap_err().to_string();
    assert!(other.contains("how the chain started"), "{other}");

    // A new copy gets the newest snapshot and the file of the model that came since genesis.
    let storing = NodeOptions {
        storage: Some(StorageConfig {
            snapshot_every_slots: 1_000_000,
            snapshots_keep: 2,
            archive_max_bytes: 0,
        }),
        ..after.clone()
    };
    let third = dir.join("third");
    copy_dir(&after.data_dir, &third);
    let chain = open(
        &NodeOptions {
            data_dir: third,
            ..storing
        },
        None,
    );
    chain.node.save_snapshot().unwrap().expect("a snapshot");
    chain.block();
    let addr = serve(chain.node.clone()).await;
    let fresh = follow_options(addr, dir.join("fresh"));
    let mut follower = Follower::open(&fresh).await.unwrap();
    assert_eq!(follower.state.from, chain.slot() - 1);
    assert_eq!(
        std::fs::read(models::path(&fresh.data_dir, &model)).unwrap(),
        second
    );
    follow_to(&mut follower, chain.slot()).await.unwrap();
    assert_eq!(tip(&follower.node), chain.tip());
    // Not if that is more than it may download.
    let tight = FollowOptions {
        max_download_bytes: 2 * blob.len() as u64,
        data_dir: dir.join("tight"),
        ..fresh
    };
    let refused = format!(
        "{:#}",
        Follower::open(&tight).await.err().expect("over the limit")
    );
    assert!(
        refused.contains("download limit") || refused.contains("--max-download-mb"),
        "{refused}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_running_follower_hears_of_the_change_and_fetches_models_ahead() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-follow-live");
    let chain = open(&options(&dir), Some(&plain_config(&dir, &blob)));
    chain.to(3);
    // The node it follows is at one address throughout, as behind a site, while the chain is
    // restarted with the lane behind it.
    let behind = Arc::new(Mutex::new(serve(chain.node.clone()).await));
    let addr = front(behind.clone()).await;
    let copy = dir.join("copy");
    let accepting = FollowOptions {
        accept_upgrades: true,
        ..follow_options(addr, copy.clone())
    };
    let follower = Follower::open(&accepting).await.unwrap();
    assert!(!follower.node.chain().expects_lane());
    let node = follower.node.clone();
    let running = tokio::spawn(follower.run(std::future::pending()));
    let reached = |node: Arc<Node>, slot: u64| async move {
        let started = Instant::now();
        while node.chain().slot() < slot {
            assert!(
                started.elapsed() < Duration::from_secs(30),
                "stuck at slot {}",
                node.chain().slot()
            );
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    reached(node.clone(), 3).await;
    let moved = dir.join("moved");
    copy_dir(&dir.join("data"), &moved);
    let (config, upgrades) = lane_later(&dir, &blob, None);
    let chain = open(
        &NodeOptions {
            upgrades,
            data_dir: moved.clone(),
            ..options(&dir)
        },
        Some(&config),
    );
    chain.to(6);
    *behind.lock().unwrap() = serve(chain.node.clone()).await;
    // The very next block is under the new rule, sooner than it could have heard: it doesn't
    // call the block wrong, and hands the change back for the copy to be opened again.
    let ended = tokio::time::timeout(Duration::from_secs(60), running)
        .await
        .expect("it ends")
        .unwrap()
        .unwrap();
    assert!(
        matches!(&ended, Ended::TakeOn(c) if c.slot == 4 && c.what == "the model lane"),
        "{ended:?}"
    );
    drop(node);
    let follower = Follower::open(&accepting).await.unwrap();
    assert!(follower.node.chain().expects_lane());
    let node = follower.node.clone();
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let running = tokio::spawn(follower.run(async move {
        let _ = stopped.await;
    }));
    reached(node.clone(), 6).await;
    assert_eq!(tip(&node), chain.tip());
    // Announced for much later: the follower has the file, ready, long before.
    let second = second_model(&blob);
    let model = chain.announce(&second, chain.slot() + 5_000);
    place(&dir, &moved, "second.nllm", &second);
    let started = Instant::now();
    while !node
        .upcoming()
        .unwrap()
        .list()
        .iter()
        .any(|m| m.file.model == model && m.status == "ready")
    {
        assert!(
            started.elapsed() < Duration::from_secs(90),
            "{:?}",
            node.upcoming().unwrap().list()
        );
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(std::fs::read(models::path(&copy, &model)).unwrap(), second);
    assert!(
        node.chain().rollup.added_models().is_empty(),
        "ready isn't live"
    );
    // It takes files from the node it follows, and from nobody else.
    let genesis = node.chain().genesis.genesis_blockhash.clone();
    let (status, said) = piece(
        serve(node.clone()).await,
        &genesis,
        &model,
        &authority(),
        0,
        &hex::encode(Sha256::digest(b"x")),
        b"x",
    )
    .await;
    assert_eq!((status, said["error"].as_str().unwrap()), (403, "follows"));
    stop.send(()).unwrap();
    assert_eq!(running.await.unwrap().unwrap(), Ended::Stopped);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_block_that_adds_what_was_not_announced_is_wrong() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-unannounced");
    let (config, upgrades) = lane_later(&dir, &blob, None);
    let chain = open(
        &NodeOptions {
            upgrades,
            ..options(&dir)
        },
        Some(&config),
    );
    chain.to(3);
    let addr = serve(chain.node.clone()).await;
    let mut follower = Follower::open(&follow_options(addr, dir.join("copy")))
        .await
        .unwrap();
    follow_to(&mut follower, 3).await.unwrap();
    chain.block();
    let lines = reqwest::get(format!("http://{addr}/sync/blocks?after=3"))
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    let mut record: BlockRecord = serde_json::from_str(lines.lines().next().unwrap()).unwrap();
    let nobody = keypair(44).pubkey();
    record.added = vec![nobody.to_string()];
    follower.node.hold_models(&record).unwrap();
    let wrong = follower
        .node
        .apply(&record)
        .err()
        .expect("wrong")
        .to_string();
    assert!(wrong.contains(&nobody.to_string()), "{wrong}");
    // It ran the block its own way, which isn't the chain: a node that follows this one gets
    // nothing of it, and no snapshot keeps it.
    let wrongly = serve(follower.node.clone()).await;
    for path in ["/sync", "/sync/blocks?after=0", "/sync/blocks?after=3"] {
        assert_eq!(
            reqwest::get(format!("http://{wrongly}{path}"))
                .await
                .unwrap()
                .status(),
            503,
            "{path}"
        );
    }
    assert_eq!(follower.node.save_snapshot().unwrap(), None);
    // No file of it is given out, nor anything else a path could name.
    for path in [
        format!("models/{nobody}.nllm"),
        "models/../genesis.json".into(),
        "models/x.nllm".into(),
    ] {
        assert_eq!(
            reqwest::get(format!("http://{addr}/sync/file/{path}"))
                .await
                .unwrap()
                .status(),
            404,
            "{path}"
        );
    }
}

fn copy_dir(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for entry in std::fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let dest = to.join(entry.file_name());
        match entry.file_type().unwrap().is_dir() {
            true => copy_dir(&entry.path(), &dest),
            false => {
                std::fs::copy(entry.path(), dest).unwrap();
            }
        }
    }
}

// ----- what an independent review of the above found -----

/// `getLaneModels` read accounts while it held the accounts locked for its scan, and a snapshot
/// being saved wants that lock to write: each then waited for the other, and no block was made
/// again.
#[test]
fn listing_the_models_does_not_stop_the_chain() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-list");
    let (config, upgrades) = lane_later(&dir, &blob, None);
    let storage = StorageConfig {
        snapshot_every_slots: 2,
        snapshots_keep: 2,
        archive_max_bytes: 0,
    };
    let chain = open(
        &NodeOptions {
            upgrades,
            storage: Some(storage),
            ..options(&dir)
        },
        Some(&config),
    );
    chain.block();
    let second = second_model(&blob);
    let model = chain.announce(&second, chain.slot() + 3);
    place(&dir, &dir.join("data"), "second.nllm", &second);
    chain.until_live(&model);

    let done = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let askers: Vec<_> = (0..6)
        .map(|_| {
            let (node, done) = (chain.node.clone(), done.clone());
            std::thread::spawn(move || {
                let mut asked = 0;
                while !done.load(std::sync::atomic::Ordering::Relaxed) {
                    let listed = result(&node, "getLaneModels", json!([]));
                    assert_eq!(listed["value"]["live"].as_array().unwrap().len(), 2);
                    asked += 1;
                }
                asked
            })
        })
        .collect();
    let (made, blocks) = std::sync::mpsc::channel();
    let node = chain.node.clone();
    std::thread::spawn(move || {
        for _ in 0..400 {
            let slot = node.chain().slot();
            made.send(node.produce_block(GENESIS + slot as i64 + 1).slot)
                .unwrap();
        }
    });
    let mut last = 0;
    for _ in 0..400 {
        last = blocks
            .recv_timeout(Duration::from_secs(20))
            .unwrap_or_else(|_| panic!("no block after slot {last}: the chain is stuck"));
    }
    done.store(true, std::sync::atomic::Ordering::Relaxed);
    assert!(askers.into_iter().map(|a| a.join().unwrap()).sum::<u32>() > 0);
}

/// A chain with the lane and a model added to it, with a snapshot after that.
fn with_an_added_model(dir: &PathBuf, blob: &[u8]) -> (Chain, Pubkey, Vec<u8>) {
    let (config, upgrades) = lane_later(dir, blob, None);
    let storage = StorageConfig {
        snapshot_every_slots: 1_000_000,
        snapshots_keep: 2,
        archive_max_bytes: 0,
    };
    let chain = open(
        &NodeOptions {
            upgrades,
            storage: Some(storage),
            ..options(dir)
        },
        Some(&config),
    );
    chain.block();
    let second = second_model(blob);
    let model = chain.announce(&second, chain.slot() + 3);
    place(dir, &dir.join("data"), "second.nllm", &second);
    chain.until_live(&model);
    chain.node.save_snapshot().unwrap().expect("a snapshot");
    chain.block();
    (chain, model, second)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_first_start_that_did_not_get_everything_can_be_tried_again() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-first-start");
    let (chain, model, second) = with_an_added_model(&dir, &blob);
    let addr = serve(chain.node.clone()).await;
    // Enough for the genesis files and the snapshot, not for the model added since.
    let snapshot = snapshot::list(&dir.join("data")).unwrap().pop().unwrap().1;
    let genesis: u64 = ["programs", "models"]
        .iter()
        .flat_map(|d| {
            std::fs::read_dir(dir.join("data").join(d))
                .into_iter()
                .flatten()
                .flatten()
        })
        .filter(|f| !f.path().ends_with(format!("{model}.nllm")))
        .map(|f| f.metadata().unwrap().len())
        .sum();
    let enough = genesis + std::fs::metadata(snapshot).unwrap().len() + second.len() as u64 / 2;
    let copy = dir.join("copy");
    let tight = FollowOptions {
        max_download_bytes: enough,
        ..follow_options(addr, copy.clone())
    };
    let refused = format!(
        "{:#}",
        Follower::open(&tight).await.err().expect("over the limit")
    );
    assert!(
        refused.contains("--max-download-mb") && refused.contains(&model.to_string()),
        "{refused}"
    );
    // As the error says: again with more, in the same data dir.
    let mut follower = Follower::open(&follow_options(addr, copy.clone()))
        .await
        .unwrap();
    assert_eq!(follower.state.from, chain.slot() - 1);
    follow_to(&mut follower, chain.slot()).await.unwrap();
    assert_eq!(tip(&follower.node), chain.tip());
    assert!(!snapshot::incoming(&copy).exists());
}

/// Passes requests on to `behind`, with the genesis file and the blocks as `change` leaves them.
async fn altered(
    behind: SocketAddr,
    change: impl Fn(&str, Vec<u8>) -> Vec<u8> + Clone + Send + Sync + 'static,
) -> SocketAddr {
    let app = Router::new().fallback(move |request: Request| {
        let change = change.clone();
        async move {
            let path = request
                .uri()
                .path_and_query()
                .map(|p| p.as_str().to_string())
                .unwrap_or_default();
            let response = reqwest::get(format!("http://{behind}{path}"))
                .await
                .unwrap();
            let (status, headers) = (response.status(), response.headers().clone());
            let mut out = change(&path, response.bytes().await.unwrap().to_vec()).into_response();
            *out.status_mut() = status;
            if let Some(tip) = headers.get(TIP_HEADER) {
                out.headers_mut()
                    .insert(HeaderName::from_static(TIP_HEADER), tip.clone());
            }
            out
        }
    });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    addr
}

#[tokio::test(flavor = "multi_thread")]
async fn a_genesis_that_does_not_hold_together_is_not_taken_on() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-bad-genesis");
    let chain = open(&options(&dir), Some(&plain_config(&dir, &blob)));
    chain.to(3);
    let addr = serve(chain.node.clone()).await;
    let copy = dir.join("copy");
    let mut follower = Follower::open(&follow_options(addr, copy.clone()))
        .await
        .unwrap();
    follow_to(&mut follower, 3).await.unwrap();
    drop(follower);
    let good = std::fs::read_to_string(Genesis::path(&copy)).unwrap();

    let (config, _) = lane_later(&dir, &blob, None);
    let upgraded = Genesis::load(&dir.join("data"))
        .unwrap()
        .unwrap()
        .with_model_lane_from(&dir.join("data"), 9, &config)
        .unwrap();
    type Break = fn(&mut Genesis);
    let breaks: [(&str, Break); 4] = [
        ("no rules", |g| g.lane = None),
        ("no prices", |g| g.models[0].read_price = None),
        ("an authority that isn't a key", |g| {
            g.lane.as_mut().unwrap().authority = Some("nobody".into())
        }),
        ("the wrong version", |g| g.version = 2),
    ];
    for (what, spoil) in breaks {
        let mut bad = upgraded.clone();
        spoil(&mut bad);
        let bad = serde_json::to_vec(&bad).unwrap();
        let from = altered(addr, move |path, body| {
            if path == "/sync/genesis.json" {
                bad.clone()
            } else {
                body
            }
        })
        .await;
        let accepting = FollowOptions {
            accept_upgrades: true,
            ..follow_options(from, copy.clone())
        };
        assert!(Follower::open(&accepting).await.is_err(), "{what}");
        assert_eq!(
            std::fs::read_to_string(Genesis::path(&copy)).unwrap(),
            good,
            "{what}: the copy's own genesis file stays"
        );
        // A new copy doesn't keep it either.
        let new = dir.join(format!("new {what}"));
        assert!(
            Follower::open(&FollowOptions {
                data_dir: new.clone(),
                ..accepting
            })
            .await
            .is_err(),
            "{what}"
        );
        assert!(!Genesis::path(&new).exists(), "{what}");
    }
    // The copy still opens.
    Follower::open(&follow_options(addr, copy)).await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_model_this_build_cannot_run_ends_the_copy_instead_of_spinning() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-cannot-run");
    let (config, upgrades) = lane_later(&dir, &blob, None);
    let chain = open(
        &NodeOptions {
            upgrades,
            ..options(&dir)
        },
        Some(&config),
    );
    chain.block();
    // A file of a kind no build of today knows, as a later one might add.
    let mut later = second_model(&blob);
    later[..4].copy_from_slice(b"NEXT");
    let sha256: [u8; 32] = Sha256::digest(&later).into();
    let announced = Announcement {
        sha256,
        length: later.len() as u64,
        read_price: 1,
        write_price: 1,
        from_slot: chain.slot() + 3,
    };
    chain.send(&[instruction::announce(&authority().pubkey(), &announced)]);
    let model = neuron_sequencer::added::model_address(&sha256);
    let at = models::path(&dir.join("data"), &model);
    std::fs::create_dir_all(at.parent().unwrap()).unwrap();
    std::fs::write(&at, &later).unwrap();
    chain.to(announced.from_slot + 1);
    // The followed node's build knows it: its block at the slot adds it.
    let (slot, name) = (announced.from_slot, model.to_string());
    let addr = serve(chain.node.clone()).await;
    let from = altered(addr, move |path, body| {
        if !path.starts_with("/sync/blocks") {
            return body;
        }
        let mut out = Vec::new();
        for line in String::from_utf8(body).unwrap().lines() {
            let mut record: BlockRecord = serde_json::from_str(line).unwrap();
            if record.slot == slot {
                record.added = vec![name.clone()];
            }
            serde_json::to_writer(&mut out, &record).unwrap();
            out.push(b'\n');
        }
        out
    })
    .await;
    let follower = Follower::open(&follow_options(from, dir.join("copy")))
        .await
        .unwrap();
    let node = follower.node.clone();
    let ended = tokio::time::timeout(
        Duration::from_secs(30),
        follower.run(std::future::pending()),
    )
    .await
    .expect("it ends by itself");
    let why = format!("{:#}", ended.unwrap_err());
    assert!(
        why.contains(&model.to_string()) && why.contains("update neuron-node"),
        "{why}"
    );
    assert_eq!(tip(&node).0, announced.from_slot - 1);
}

/// A file that couldn't be read just then is read again, though nobody has touched it since.
#[cfg(unix)]
#[test]
fn a_file_that_could_not_be_read_is_tried_again() {
    use std::os::unix::fs::PermissionsExt;
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-unreadable");
    let (config, upgrades) = lane_later(&dir, &blob, None);
    let chain = open(
        &NodeOptions {
            upgrades,
            ..options(&dir)
        },
        Some(&config),
    );
    chain.block();
    let second = second_model(&blob);
    let at = place(&dir, &dir.join("data"), "second.nllm", &second);
    let readable =
        |mode: u32| std::fs::set_permissions(&at, std::fs::Permissions::from_mode(mode)).unwrap();
    readable(0o000);
    if std::fs::read(&at).is_ok() {
        return; // This user reads everything.
    }
    let model = chain.announce(&second, chain.slot() + 3);
    chain.to(chain.slot() + 5);
    std::thread::sleep(Duration::from_secs(2));
    chain.block();
    assert!(!chain.node.chain().rollup.holds_model(&model));
    readable(0o644);
    chain.until_live(&model);
}

/// A record that names a model twice is refused like any wrong one, without the file being read
/// for each.
#[test]
fn a_model_named_twice_is_needed_once() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-twice");
    let (config, upgrades) = lane_later(&dir, &blob, None);
    let chain = open(
        &NodeOptions {
            upgrades,
            ..options(&dir)
        },
        Some(&config),
    );
    chain.block();
    let model = chain.announce(&second_model(&blob), chain.slot() + 100);
    let slot = chain.block().slot;
    let path = neuron_node::store::blocks_path(&dir.join("data"));
    let last = std::fs::read_to_string(path)
        .unwrap()
        .lines()
        .last()
        .unwrap()
        .to_string();
    let mut record: BlockRecord = serde_json::from_str(&last).unwrap();
    assert_eq!(record.slot, slot);
    record.added = vec![model.to_string(); 5];
    assert_eq!(chain.node.chain().models_needed(&record).len(), 1);
}

// ----- the program itself -----

/// A `neuron-node` started here, killed if the test ends before it does.
struct Program(std::process::Child);

impl Program {
    fn follow(from: SocketAddr, data_dir: &Path, more: &[&str]) -> Program {
        let mut c = std::process::Command::new(env!("CARGO_BIN_EXE_neuron-node"));
        c.args(["follow", "--from", &format!("http://{from}"), "--data-dir"])
            .arg(data_dir)
            .args(["--no-solana", "--no-report"])
            .args(more);
        Program(
            c.stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .spawn()
                .unwrap(),
        )
    }

    fn terminate(&self) {
        assert!(std::process::Command::new("kill")
            .args(["-TERM", &self.0.id().to_string()])
            .status()
            .unwrap()
            .success());
    }

    async fn ended(&mut self, within: Duration) -> Option<std::process::ExitStatus> {
        let started = Instant::now();
        while started.elapsed() < within {
            if let Some(status) = self.0.try_wait().unwrap() {
                return Some(status);
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        None
    }
}

impl Drop for Program {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_copy_that_is_still_starting_stops_when_told_to() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-stop");
    let chain = open(&options(&dir), Some(&plain_config(&dir, &blob)));
    chain.to(2);
    let behind = serve(chain.node.clone()).await;
    // A followed node whose files take for ever.
    let asked = Arc::new(tokio::sync::Notify::new());
    let app = Router::new().fallback({
        let asked = asked.clone();
        move |request: Request| async move {
            let path = request.uri().path().to_string();
            if path.starts_with("/sync/file/") {
                asked.notify_one();
                std::future::pending::<()>().await;
            }
            reqwest::get(format!("http://{behind}{path}"))
                .await
                .unwrap()
                .bytes()
                .await
                .unwrap()
                .to_vec()
                .into_response()
        }
    });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let mut program = Program::follow(addr, &dir.join("copy"), &[]);
    tokio::time::timeout(Duration::from_secs(30), asked.notified())
        .await
        .expect("it asks for the files");
    program.terminate();
    let status = program
        .ended(Duration::from_secs(10))
        .await
        .expect("it stops");
    assert!(status.success(), "{status}");
}

/// One connection, kept open, as a client that asks again and again keeps it.
struct Kept(tokio::net::TcpStream);

impl Kept {
    /// The body of the answer, or `None` once the other side has closed the connection.
    async fn get(&mut self, path: &str) -> Option<String> {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        self.0
            .write_all(format!("GET {path} HTTP/1.1\r\nHost: x\r\n\r\n").as_bytes())
            .await
            .ok()?;
        let mut got = Vec::new();
        loop {
            let text = String::from_utf8_lossy(&got).into_owned();
            if let Some((head, body)) = text.split_once("\r\n\r\n") {
                let len = head
                    .lines()
                    .find_map(|l| {
                        l.to_ascii_lowercase()
                            .strip_prefix("content-length:")
                            .and_then(|v| v.trim().parse::<usize>().ok())
                    })
                    .expect("a length");
                if body.len() >= len {
                    return Some(body.to_string());
                }
            }
            match self.0.read_buf(&mut got).await {
                Ok(n) if n > 0 => {}
                _ => return None,
            }
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_copy_that_takes_the_change_on_lets_go_of_what_it_was() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-lets-go");
    let chain = open(&options(&dir), Some(&plain_config(&dir, &blob)));
    chain.to(3);
    let behind = Arc::new(Mutex::new(serve(chain.node.clone()).await));
    let addr = front(behind.clone()).await;
    // Its own RPC, at a port that is free (and the next one, for its WebSocket), below those the
    // system hands out: another test could be given one of those before the program has it.
    let rpc = {
        let mut port = 20_000 + (std::process::id() % 5_000) as u16 * 2;
        loop {
            let addr = SocketAddr::from(([127, 0, 0, 1], port));
            if Listeners::bind(addr).await.is_ok() {
                break addr;
            }
            port += 2;
        }
    };
    let mut program = Program::follow(
        addr,
        &dir.join("copy"),
        &["--accept-upgrades", "--rpc-addr", &rpc.to_string()],
    );
    let tip_of = |info: &str| {
        serde_json::from_str::<serde_json::Value>(info)
            .ok()
            .and_then(|v| v["tip"]["slot"].as_u64())
    };
    let started = Instant::now();
    let mut kept = loop {
        assert!(
            started.elapsed() < Duration::from_secs(30),
            "its RPC doesn't answer"
        );
        if let Ok(s) = tokio::net::TcpStream::connect(rpc).await {
            let mut kept = Kept(s);
            if kept.get("/sync").await.as_deref().and_then(tip_of) == Some(3) {
                break kept;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    };

    // The chain takes the lane on with the very next block, so the copy first runs that block by
    // the old rules.
    let moved = dir.join("moved");
    copy_dir(&dir.join("data"), &moved);
    let (config, upgrades) = lane_later(&dir, &blob, None);
    let chain = open(
        &NodeOptions {
            upgrades,
            data_dir: moved,
            ..options(&dir)
        },
        Some(&config),
    );
    chain.to(6);
    let blockhash = chain.node.chain().header(4).unwrap().blockhash.to_string();
    *behind.lock().unwrap() = serve(chain.node.clone()).await;

    // On the connection from before: never that block, and once the copy is open again, nothing.
    let started = Instant::now();
    loop {
        assert!(
            started.elapsed() < Duration::from_secs(60),
            "the connection to the chain as it was is still open"
        );
        let Some(blocks) = kept.get("/sync/blocks?after=3").await else {
            break;
        };
        assert!(
            blocks
                .lines()
                .filter(|l| l.contains("\"slot\":4"))
                .all(|l| l.contains(&blockhash)),
            "a block run by the old rules: {blocks}"
        );
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    let started = Instant::now();
    loop {
        assert!(
            started.elapsed() < Duration::from_secs(30),
            "the copy isn't at the tip"
        );
        if let Ok(info) = reqwest::get(format!("http://{rpc}/sync")).await {
            let info: serde_json::Value = info.json().await.unwrap();
            if info["tip"]["slot"] == 6 {
                assert_eq!(info["tip"]["blockhash"], chain.tip().1);
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    program.terminate();
    assert!(program
        .ended(Duration::from_secs(20))
        .await
        .expect("it stops")
        .success());
}

// ----- a model's file, sent to the node -----

/// A chain with the lane and a model announced on it, whose file isn't there.
fn with_an_announced_model(
    dir: &PathBuf,
    blob: &[u8],
    storage: bool,
) -> (Chain, NodeOptions, models::ModelFile, Vec<u8>) {
    let (config, upgrades) = lane_later(dir, blob, None);
    let storage = storage.then_some(StorageConfig {
        snapshot_every_slots: 1_000_000,
        snapshots_keep: 3,
        archive_max_bytes: 0,
    });
    let options = NodeOptions {
        upgrades,
        storage,
        ..options(dir)
    };
    let chain = open(&options, Some(&config));
    chain.to(2);
    let second = second_model(blob);
    let model = chain.announce(&second, chain.slot() + 3);
    let file = models::ModelFile {
        model,
        sha256: Sha256::digest(&second).into(),
        length: second.len() as u64,
    };
    (chain, options, file, second)
}

/// One piece, signed by `key` as if it had `sha256`. The answer's status and body.
async fn piece(
    addr: SocketAddr,
    genesis: &str,
    model: &Pubkey,
    key: &Keypair,
    at: u64,
    sha256: &str,
    bytes: &[u8],
) -> (u16, serde_json::Value) {
    let signature = base64::Engine::encode(
        &base64::engine::general_purpose::STANDARD,
        key.sign_message(upload::message(genesis, model, at, sha256).as_bytes())
            .as_ref(),
    );
    let sent = reqwest::Client::new()
        .post(format!("http://{addr}/sync/upload/{model}?at={at}"))
        .header(upload::SHA_HEADER, sha256)
        .header(upload::SIGNATURE_HEADER, signature)
        .body(bytes.to_vec())
        .send()
        .await
        .unwrap();
    (sent.status().as_u16(), sent.json().await.unwrap())
}

#[tokio::test(flavor = "multi_thread")]
async fn a_models_file_is_sent_to_the_node_by_the_key_that_adds_models() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upload");
    let (chain, _, file, second) = with_an_announced_model(&dir, &blob, false);
    let addr = serve(chain.node.clone()).await;
    let to = format!("http://{addr}");
    let mut said = Vec::new();
    let there = upload::send(&to, None, Some(&authority()), &file, &second, 50_000, |l| {
        said.push(l.to_string())
    })
    .await
    .unwrap();
    assert_eq!(
        (there.status.as_str(), there.have, there.from_slot),
        ("ready", file.length, chain.slot() + 2),
        "{said:?}"
    );
    assert_eq!(
        std::fs::read(models::path(chain.node.data_dir(), &file.model)).unwrap(),
        second
    );
    assert!(!upload::partial(chain.node.data_dir(), &file.model).exists());
    // It goes live from there and answers as its own weights do.
    let chain = tokio::task::spawn_blocking(move || {
        chain.until_live(&file.model);
        chain.ask(1, &file.model, &second);
        // Sent again, there is nothing to send.
        (chain, second)
    });
    let (chain, second) = chain.await.unwrap();
    let there = upload::send(&to, None, Some(&authority()), &file, &second, 50_000, |l| {
        panic!("{l}")
    })
    .await
    .unwrap();
    assert_eq!(there.status, "live");
    drop(chain);
}

#[tokio::test(flavor = "multi_thread")]
async fn nobody_else_can_send_a_models_file_and_pieces_go_in_order() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upload-refused");
    let (chain, _, file, second) = with_an_announced_model(&dir, &blob, false);
    let addr = serve(chain.node.clone()).await;
    let genesis = chain.node.chain().genesis.genesis_blockhash.clone();
    let part = upload::partial(chain.node.data_dir(), &file.model);
    let first = &second[..1000];
    let sha = |b: &[u8]| hex::encode(Sha256::digest(b));
    let (key, stranger) = (authority(), keypair(9));
    let no = |got: (u16, serde_json::Value), status: u16, error: &str| {
        assert_eq!(
            (got.0, got.1["error"].as_str()),
            (status, Some(error)),
            "{}",
            got.1
        )
    };

    // Another key's signature; this key's for another place, another piece and another chain.
    no(
        piece(
            addr,
            &genesis,
            &file.model,
            &stranger,
            0,
            &sha(first),
            first,
        )
        .await,
        403,
        "signature",
    );
    no(
        piece(
            addr,
            &Pubkey::new_unique().to_string(),
            &file.model,
            &key,
            0,
            &sha(first),
            first,
        )
        .await,
        403,
        "signature",
    );
    let moved = base64::Engine::encode(
        &base64::engine::general_purpose::STANDARD,
        key.sign_message(upload::message(&genesis, &file.model, 1000, &sha(first)).as_bytes())
            .as_ref(),
    );
    let sent = reqwest::Client::new()
        .post(format!("http://{addr}/sync/upload/{}?at=0", file.model))
        .header(upload::SHA_HEADER, sha(first))
        .header(upload::SIGNATURE_HEADER, moved)
        .body(first.to_vec());
    assert_eq!(sent.send().await.unwrap().status(), 403);
    assert_eq!(
        reqwest::Client::new()
            .post(format!("http://{addr}/sync/upload/{}?at=0", file.model))
            .body(first.to_vec())
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    // Bytes that aren't the ones signed for, and more than the file has.
    no(
        piece(
            addr,
            &genesis,
            &file.model,
            &key,
            0,
            &sha(first),
            &second[1..1001],
        )
        .await,
        400,
        "piece",
    );
    let long = [&second[..], b"more"].concat();
    no(
        piece(addr, &genesis, &file.model, &key, 0, &sha(&long), &long).await,
        413,
        "size",
    );
    // A model nobody announced, and one from genesis.
    no(
        piece(
            addr,
            &genesis,
            &Pubkey::new_unique(),
            &key,
            0,
            &sha(first),
            first,
        )
        .await,
        404,
        "none",
    );
    no(
        piece(addr, &genesis, &lane_model(), &key, 0, &sha(first), first).await,
        404,
        "none",
    );
    // None of that stored a byte.
    assert!(!part.exists());

    // In order, and told where the next one goes.
    no(
        piece(addr, &genesis, &file.model, &key, 1000, &sha(first), first).await,
        409,
        "at",
    );
    let (status, got) = piece(addr, &genesis, &file.model, &key, 0, &sha(first), first).await;
    assert_eq!(
        (status, got["have"].as_u64(), got["status"].as_str()),
        (200, Some(1000), Some("no file")),
        "{got}"
    );
    let again = piece(addr, &genesis, &file.model, &key, 0, &sha(first), first).await;
    assert_eq!((again.0, again.1["have"].as_u64()), (409, Some(1000)));
    assert_eq!(std::fs::read(&part).unwrap(), first);

    // Taken back: what had arrived goes too.
    chain.send(&[instruction::retract(&key.pubkey(), &file.model)]);
    assert!(!part.exists());
    no(
        piece(addr, &genesis, &file.model, &key, 1000, &sha(first), first).await,
        404,
        "none",
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn sending_a_models_file_carries_on_after_a_restart_and_a_wrong_one_can_be_sent_over() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upload-again");
    let (chain, options, file, second) = with_an_announced_model(&dir, &blob, true);
    let genesis = chain.node.chain().genesis.genesis_blockhash.clone();
    let (data_dir, part) = (
        chain.node.data_dir().to_path_buf(),
        upload::partial(chain.node.data_dir(), &file.model),
    );
    let sha = |b: &[u8]| hex::encode(Sha256::digest(b));
    let restart = |chain: Chain| {
        chain.node.save_snapshot().unwrap();
        drop(chain);
        open(
            &NodeOptions {
                upgrades: UpgradesConfig::default(),
                ..options.clone()
            },
            None,
        )
    };

    // Cut off part of the way: the node still has it after a restart, and the rest is sent.
    let addr = serve(chain.node.clone()).await;
    assert_eq!(
        piece(
            addr,
            &genesis,
            &file.model,
            &authority(),
            0,
            &sha(&second[..70_000]),
            &second[..70_000]
        )
        .await
        .0,
        200
    );
    std::fs::write(
        data_dir
            .join("models")
            .join(format!("{}.nllm.upload", Pubkey::new_unique())),
        b"of a model nobody announced",
    )
    .unwrap();
    let chain = restart(chain);
    assert_eq!(
        std::fs::read_dir(data_dir.join("models"))
            .unwrap()
            .flatten()
            .filter(|e| e.path().extension().is_some_and(|e| e == "upload"))
            .count(),
        1
    );
    let addr = serve(chain.node.clone()).await;
    let mut said = Vec::new();

    // The bytes sent turn out wrong (here: the sender's file changed on its disk): the node says so,
    // and takes the file from the start.
    let mut wrong = second.clone();
    wrong[200_000] ^= 1;
    let e = upload::send(
        &format!("http://{addr}"),
        None,
        Some(&authority()),
        &file,
        &wrong,
        50_000,
        |l| said.push(l.to_string()),
    )
    .await
    .unwrap_err();
    assert!(
        format!("{e}").contains("can't use the file: the file here has sha256"),
        "{e}"
    );
    assert_eq!(said[0], "0.1 MB of it are there already");
    assert!(!part.exists());
    let there = upload::send(
        &format!("http://{addr}"),
        None,
        Some(&authority()),
        &file,
        &second,
        50_000,
        |_| (),
    )
    .await
    .unwrap();
    assert_eq!(there.status, "ready");

    // Whole, and stopped before it was put in its place: the next start does that.
    std::fs::rename(models::path(&data_dir, &file.model), &part).unwrap();
    let chain = restart(chain);
    assert!(!part.exists());
    let chain = tokio::task::spawn_blocking(move || {
        chain.until_live(&file.model);
        chain
    });
    drop(chain.await.unwrap());
}

/// One piece sent without the key, under the sender's name `name`. The answer's status and body.
async fn unsigned(
    addr: SocketAddr,
    model: &Pubkey,
    name: &str,
    at: u64,
    bytes: &[u8],
) -> (u16, serde_json::Value) {
    let sent = reqwest::Client::new()
        .post(format!("http://{addr}/sync/upload/{model}?at={at}"))
        .header(upload::SHA_HEADER, hex::encode(Sha256::digest(bytes)))
        .header(upload::SENDER_HEADER, name)
        .body(bytes.to_vec())
        .send()
        .await
        .unwrap();
    (sent.status().as_u16(), sent.json().await.unwrap())
}

const ONE: &str = "one-sender-0123456789abcdef0123456789";
const OTHER: &str = "another-sender-0123456789abcdef012345";

#[track_caller]
fn refused_with(got: (u16, serde_json::Value), status: u16, error: &str) {
    assert_eq!(
        (got.0, got.1["error"].as_str()),
        (status, Some(error)),
        "{}",
        got.1
    );
}

/// Makes what has arrived of `model`'s file look as if nothing had come for `ago`.
fn quiet_for(data_dir: &Path, model: &Pubkey, ago: Duration) {
    let then = std::time::SystemTime::now() - ago;
    for file in [
        upload::partial(data_dir, model),
        upload::sender_path(data_dir, model),
    ] {
        if let Ok(f) = std::fs::File::options().write(true).open(file) {
            f.set_modified(then).unwrap();
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn an_announced_models_file_is_taken_without_the_key_and_carries_on_after_a_restart() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upload-unsigned");
    let (chain, options, file, second) = with_an_announced_model(&dir, &blob, true);
    let data_dir = chain.node.data_dir().to_path_buf();
    let addr = serve(chain.node.clone()).await;
    let half = second.len() / 2;
    let genesis = chain.node.chain().genesis.genesis_blockhash.clone();
    let name = upload::sender_name(&genesis, &file.model, &second);

    let first = unsigned(addr, &file.model, &name, 0, &second[..half]).await;
    chain.node.save_snapshot().unwrap();
    drop(chain);
    let chain = open(
        &NodeOptions {
            upgrades: UpgradesConfig::default(),
            ..options.clone()
        },
        None,
    );
    let addr = serve(chain.node.clone()).await;
    let mut said = Vec::new();
    let there = upload::send(
        &format!("http://{addr}"),
        None,
        None,
        &file,
        &second,
        50_000,
        |l| said.push(l.to_string()),
    )
    .await
    .unwrap();

    assert_eq!(
        (first.0, first.1["have"].as_u64()),
        (200, Some(half as u64))
    );
    assert_eq!(
        said[0],
        format!("{:.1} MB of it are there already", half as f64 / 1e6),
        "{said:?}"
    );
    assert_eq!((there.status.as_str(), there.have), ("ready", file.length));
    assert_eq!(
        std::fs::read(models::path(&data_dir, &file.model)).unwrap(),
        second
    );
    assert!(!upload::partial(&data_dir, &file.model).exists());
    assert!(!upload::sender_path(&data_dir, &file.model).exists());
    let chain = tokio::task::spawn_blocking(move || {
        chain.until_live(&file.model);
        chain
    });
    let chain = chain.await.unwrap();
    // Live, it takes nothing more from anyone.
    let live = unsigned(addr, &file.model, ONE, 0, &second[..1000]).await;
    assert_eq!((live.0, live.1["status"].as_str()), (200, Some("live")));
    assert!(!upload::partial(&data_dir, &file.model).exists());
    drop(chain);
}

#[tokio::test(flavor = "multi_thread")]
async fn without_the_key_nothing_is_taken_for_a_model_not_announced_nor_past_the_files_length() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upload-unsigned-refused");
    let (chain, _, file, second) = with_an_announced_model(&dir, &blob, false);
    let data_dir = chain.node.data_dir().to_path_buf();
    let addr = serve(chain.node.clone()).await;
    let part = upload::partial(&data_dir, &file.model);
    let first = &second[..1000];

    refused_with(
        unsigned(addr, &Pubkey::new_unique(), ONE, 0, first).await,
        404,
        "none",
    );
    refused_with(
        unsigned(addr, &lane_model(), ONE, 0, first).await,
        404,
        "none",
    );
    refused_with(
        unsigned(addr, &file.model, "short", 0, first).await,
        403,
        "signature",
    );
    refused_with(
        unsigned(addr, &file.model, &"a".repeat(129), 0, first).await,
        403,
        "signature",
    );
    refused_with(
        unsigned(addr, &file.model, &format!("{ONE}."), 0, first).await,
        403,
        "signature",
    );
    let long = [&second[..], b"more"].concat();
    refused_with(
        unsigned(addr, &file.model, ONE, 0, &long).await,
        413,
        "size",
    );
    let length = file.length as usize;
    let most = unsigned(addr, &file.model, ONE, 0, &second[..length - 1]).await;
    let past = unsigned(
        addr,
        &file.model,
        ONE,
        file.length - 1,
        &[second[length - 1], 0],
    )
    .await;

    assert_eq!(most.1["have"].as_u64(), Some(file.length - 1), "{}", most.1);
    refused_with(past, 413, "size");
    assert_eq!(std::fs::metadata(&part).unwrap().len(), file.length - 1);
    // Taken back: what had arrived goes, and who sent it.
    chain.send(&[instruction::retract(&authority().pubkey(), &file.model)]);
    assert!(!part.exists());
    assert!(!upload::sender_path(&data_dir, &file.model).exists());
    refused_with(
        unsigned(addr, &file.model, ONE, 0, first).await,
        404,
        "none",
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_sent_without_the_key_that_isnt_the_announced_one_is_thrown_away() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upload-unsigned-wrong");
    let (chain, _, file, second) = with_an_announced_model(&dir, &blob, false);
    let data_dir = chain.node.data_dir().to_path_buf();
    let addr = serve(chain.node.clone()).await;
    let mut wrong = second.clone();
    wrong[200_000] ^= 1;
    let half = wrong.len() / 2;

    let first = unsigned(addr, &file.model, ONE, 0, &wrong[..half]).await;
    let last = unsigned(addr, &file.model, ONE, half as u64, &wrong[half..]).await;

    assert_eq!(first.0, 200, "{}", first.1);
    refused_with(last, 400, "file");
    assert!(!upload::partial(&data_dir, &file.model).exists());
    assert!(!upload::sender_path(&data_dir, &file.model).exists());
    assert!(!models::path(&data_dir, &file.model).exists());
    // Anyone may send it again, and the right one is taken.
    let there = upload::send(
        &format!("http://{addr}"),
        None,
        None,
        &file,
        &second,
        50_000,
        |_| (),
    )
    .await
    .unwrap();
    assert_eq!(there.status, "ready");
    drop(chain);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_sent_without_the_key_is_its_senders_until_it_stops_and_the_key_takes_it_over() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upload-unsigned-held");
    let (chain, _, file, second) = with_an_announced_model(&dir, &blob, false);
    let data_dir = chain.node.data_dir().to_path_buf();
    let addr = serve(chain.node.clone()).await;
    let genesis = chain.node.chain().genesis.genesis_blockhash.clone();
    let part = upload::partial(&data_dir, &file.model);
    let sha = |b: &[u8]| hex::encode(Sha256::digest(b));

    assert_eq!(
        unsigned(addr, &file.model, ONE, 0, &second[..1000]).await.0,
        200
    );
    refused_with(
        unsigned(addr, &file.model, OTHER, 1000, &second[1000..2000]).await,
        409,
        "taken",
    );
    assert_eq!(std::fs::metadata(&part).unwrap().len(), 1000);
    quiet_for(
        &data_dir,
        &file.model,
        upload::HELD_FOR - Duration::from_secs(30),
    );
    refused_with(
        unsigned(addr, &file.model, OTHER, 1000, &second[1000..2000]).await,
        409,
        "taken",
    );
    quiet_for(
        &data_dir,
        &file.model,
        upload::HELD_FOR + Duration::from_secs(30),
    );
    let moved = unsigned(addr, &file.model, OTHER, 1000, &second[1000..2000]).await;
    let other = unsigned(addr, &file.model, OTHER, 0, &second[..3000]).await;
    let stopped = unsigned(addr, &file.model, ONE, 1000, &second[1000..2000]).await;

    assert_eq!(
        (moved.0, moved.1["have"].as_u64()),
        (409, Some(0)),
        "{}",
        moved.1
    );
    assert_eq!(
        (other.0, other.1["have"].as_u64()),
        (200, Some(3000)),
        "{}",
        other.1
    );
    refused_with(stopped, 409, "taken");

    // The key's piece starts the file again, and no one else's goes in after it.
    let key = piece(
        addr,
        &genesis,
        &file.model,
        &authority(),
        0,
        &sha(&second[..500]),
        &second[..500],
    )
    .await;
    assert_eq!(
        (key.0, key.1["have"].as_u64()),
        (200, Some(500)),
        "{}",
        key.1
    );
    assert!(!upload::sender_path(&data_dir, &file.model).exists());
    quiet_for(&data_dir, &file.model, upload::HELD_FOR * 10);
    refused_with(
        unsigned(addr, &file.model, OTHER, 500, &second[500..1000]).await,
        409,
        "taken",
    );
    let there = upload::send(
        &format!("http://{addr}"),
        None,
        Some(&authority()),
        &file,
        &second,
        50_000,
        |_| (),
    )
    .await
    .unwrap();
    assert_eq!(there.status, "ready");
    drop(chain);
}

#[test]
fn answer_levels_start_at_their_slot_and_a_chain_replays_as_it_was_before_it() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("levels");
    let data_dir = dir.join("data");
    let config = lane_genesis_config(&dir, &blob, GenesisLane::default());
    let before = NodeOptions {
        upgrades: LANE,
        ..options(&dir)
    };
    let chain = open(&before, Some(&config));
    let model = chain.node.chain().genesis.models[0]
        .address
        .parse()
        .unwrap();
    chain.send(&[transfer(&alice().pubkey(), &keypair(2).pubkey(), SOL)]);
    chain.to(4);
    let old = (1..=4)
        .map(|s| chain.node.chain().header(s).unwrap().blockhash)
        .collect::<Vec<_>>();
    drop(chain);

    let after = NodeOptions {
        upgrades: UpgradesConfig {
            answer_levels: true,
            answer_levels_from: Some(8),
            ..LANE
        },
        ..options(&dir)
    };
    let chain = open(&after, Some(&config));
    assert_eq!(
        Genesis::load(&data_dir)
            .unwrap()
            .unwrap()
            .upgrades
            .answer_levels,
        Some(8)
    );
    assert_eq!(
        (1..=4)
            .map(|s| chain.node.chain().header(s).unwrap().blockhash)
            .collect::<Vec<_>>(),
        old
    );
    let me = alice().pubkey();
    let opened = |id: u64, level: Option<u8>| {
        let ix = match level {
            Some(level) => {
                instruction::open_at_level(&me, &model, id, CAPACITY, Sampling::default(), 0, level)
            }
            None => instruction::open(&me, &model, id, CAPACITY, Sampling::default(), 0),
        };
        vec![ix]
    };
    chain.node.submit(chain.sign(&opened(1, Some(0)))).unwrap();
    let early = chain.block();
    assert!(early.slot < 8);
    assert_eq!(
        format!("{:?}", early.transactions[0].status),
        "Err(InstructionError(0, Custom(0)))",
        "before the slot a level makes an Open malformed, as a wrong length always did"
    );
    chain.to(7);
    chain.send(&opened(2, Some(0)));
    chain.send(&opened(3, Some(1)));
    chain.send(&opened(4, None));
    let level = |id: u64| {
        let (key, _) = conversation_address(&me, id);
        let account = chain.node.chain().rollup.get_account(&key).unwrap();
        Conversation::of(&account).unwrap().level
    };
    assert_eq!((level(2), level(3), level(4)), (Some(0), Some(1), None));
    let tip = chain.tip();
    drop(chain);

    let replayed = replay_data_dir(&data_dir, |_| {}).unwrap();
    assert_eq!(
        (
            replayed.chain.slot(),
            replayed.chain.tip().blockhash.to_string(),
            hex::encode(replayed.chain.rollup.state_root())
        ),
        tip
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_follower_goes_through_the_start_of_answer_levels() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("levels-follow");
    let config = lane_genesis_config(&dir, &blob, GenesisLane::default());
    let before = NodeOptions {
        upgrades: LANE,
        ..options(&dir)
    };
    let chain = open(&before, Some(&config));
    chain.to(3);
    let addr = serve(chain.node.clone()).await;
    let copy = dir.join("copy");
    let mut follower = Follower::open(&follow_options(addr, copy.clone()))
        .await
        .unwrap();
    follow_to(&mut follower, 3).await.unwrap();
    drop(follower);

    let moved = dir.join("moved");
    copy_dir(&before.data_dir, &moved.join("data"));
    let after = NodeOptions {
        upgrades: UpgradesConfig {
            answer_levels: true,
            answer_levels_from: Some(6),
            ..LANE
        },
        data_dir: moved.join("data"),
        ..before.clone()
    };
    let chain = open(&after, Some(&config));
    let addr = serve(chain.node.clone()).await;
    chain.to(9);

    let plain = follow_options(addr, copy.clone());
    let mut follower = Follower::open(&plain).await.unwrap();
    let stopped = follow_to(&mut follower, chain.slot()).await.unwrap_err();
    assert!(
        matches!(&stopped, FollowError::NewRules(c) if c.slot == 6 && c.what == "answer levels"),
        "{stopped}"
    );
    assert_eq!(tip(&follower.node).0, 5);
    drop(follower);

    let accepting = FollowOptions {
        accept_upgrades: true,
        ..plain
    };
    let mut follower = Follower::open(&accepting).await.unwrap();
    follow_to(&mut follower, chain.slot()).await.unwrap();
    assert_eq!(tip(&follower.node), chain.tip());
    assert_eq!(
        Genesis::load(&copy)
            .unwrap()
            .unwrap()
            .upgrades
            .answer_levels,
        Some(6)
    );
}
