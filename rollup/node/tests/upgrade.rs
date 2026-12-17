//! A running chain changes without starting again (docs/model-lane.md, "Adding a model"): a chain
//! made without the model lane takes it on from a set slot, models are announced and added to it
//! and answer, and everything that holds a copy of the chain (a restart, replay, a snapshot, a
//! node that follows) gets through both. Uses stories260K (llm/fetch.sh); skipped without it.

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
        follow::{Ended, FollowError, FollowOptions, Follower},
        genesis::Genesis,
        models,
        node::RpcOptions,
        replay_data_dir,
        server::{self, Listeners},
        snapshot::{self, Snapshot},
        store::BlockRecord,
        sync::TIP_HEADER,
        Node, NodeOptions,
    },
    neuron_sequencer::{
        added::{Announcement, ModelRecord},
        lane::{conversation_address, instruction, Sampling},
        Block,
    },
    serde_json::json,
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
    let rules = GenesisLane { authority: Some(authority().pubkey().to_string()), ..GenesisLane::default() };
    (lane_genesis_config(dir, blob, rules), UpgradesConfig { model_lane_from: slot, ..LANE })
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
        assert!(block.transactions[0].status.is_ok(), "{:?}", block.transactions[0].logs);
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
        let block = until("an answer", || Some(self.block()).filter(|b| !b.lane.answers.is_empty()));
        let reference = generate_int(blob, &[1], CAPACITY as usize, CoreSampling::GREEDY, &mut Reference).tokens;
        let answer = &block.lane.answers[0];
        assert_eq!((answer.conversation, &answer.tokens[..]), (conv, &reference[..answer.tokens.len()]));
        assert!(answer.tokens.len() > 5, "{answer:?}");
        block
    }

    fn announce(&self, blob: &[u8], from_slot: u64) -> Pubkey {
        let seen = neuron_sequencer::added::inspect(blob).unwrap();
        let a = Announcement { sha256: seen.sha256, length: seen.length, read_price: READ_PRICE, write_price: WRITE_PRICE, from_slot };
        self.send(&[instruction::announce(&authority().pubkey(), &a)]);
        neuron_sequencer::added::model_address(&seen.sha256)
    }

    /// Blocks until one adds `model`.
    #[track_caller]
    fn until_live(&self, model: &Pubkey) -> Block {
        until("the model live", || Some(self.block()).filter(|b| b.lane.added.contains(model)))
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
        assert!(started.elapsed() < Duration::from_secs(60), "no {what} after a minute");
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn tip(node: &Node) -> (u64, String, String) {
    let chain = node.chain();
    let tip = chain.tip();
    (tip.slot, tip.blockhash.to_string(), hex::encode(tip.state_root))
}

fn open(options: &NodeOptions, config: Option<&GenesisConfig>) -> Chain {
    Chain { node: Arc::new(Node::open(options.clone(), config, Some(faucet())).unwrap()) }
}

fn open_err(options: &NodeOptions, config: Option<&GenesisConfig>) -> anyhow::Error {
    Node::open(options.clone(), config, Some(faucet())).err().expect("refused")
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
    let storage = StorageConfig { snapshot_every_slots: 1_000_000, snapshots_keep: 3, archive_max_bytes: 0 };
    let before = NodeOptions { storage: Some(storage), ..options(&dir) };

    // The chain runs without the lane for a while.
    let chain = open(&before, Some(&plain_config(&dir, &blob)));
    let genesis = chain.node.chain().genesis_hash();
    let to = keypair(2).pubkey();
    chain.send(&[transfer(&alice().pubkey(), &to, SOL)]);
    chain.to(4);
    let old = (1..=4).map(|s| chain.node.chain().header(s).unwrap().blockhash).collect::<Vec<_>>();
    let no_lane = call(&chain.node, "getLaneModels", json!([]));
    assert!(no_lane["error"]["message"].as_str().is_some(), "{no_lane}");
    drop(chain);

    // Switched on from slot 8. The genesis and the blocks so far are what they were.
    let (config, upgrades) = lane_later(&dir, &blob, Some(8));
    let after = NodeOptions { upgrades, ..before.clone() };
    let chain = open(&after, Some(&config));
    assert_eq!(chain.node.chain().genesis_hash(), genesis);
    assert_eq!((1..=4).map(|s| chain.node.chain().header(s).unwrap().blockhash).collect::<Vec<_>>(), old);
    assert_eq!(Genesis::load(&data_dir).unwrap().unwrap().upgrades.model_lane, Some(8));
    assert!(chain.node.chain().expects_lane() && !chain.node.chain().has_lane());
    chain.to(6);
    let b = result(&chain.node, "getBlock", json!([6, {"transactionDetails": "none"}]));
    assert!(b["neuron"].get("laneRoot").is_none_or(|r| r.is_null()), "{b}");
    drop(chain);

    // A restart before that slot, with the config or without it, still has it.
    let chain = open(&after, Some(&config));
    chain.to(7);
    drop(chain);
    let chain = open(&before, None);
    assert!(!chain.node.chain().has_lane());
    chain.block();
    assert!(chain.node.chain().has_lane() && chain.slot() == 8);
    let b = result(&chain.node, "getBlock", json!([8, {"transactionDetails": "none"}]));
    assert!(b["neuron"]["laneRoot"].is_string(), "{b}");

    // The model the chain has had since genesis answers on the lane.
    chain.ask(1, &lane_model(), &blob);
    let listed = result(&chain.node, "getLaneModels", json!([]));
    assert_eq!(listed["value"]["live"].as_array().unwrap().len(), 1);
    assert_eq!(listed["value"]["live"][0]["model"], lane_model().to_string());
    assert_eq!((&listed["value"]["fromSlot"], &listed["value"]["authority"]), (&json!(8), &json!(authority().pubkey().to_string())));

    // A new one is announced. Its slot comes and goes: it isn't live until its file is here.
    let second = second_model(&blob);
    let from_slot = chain.slot() + 3;
    let model = chain.announce(&second, from_slot);
    let listed = result(&chain.node, "getLaneModels", json!([]));
    assert_eq!((&listed["value"]["announced"][0]["model"], &listed["value"]["announced"][0]["here"]), (&json!(model.to_string()), &json!("no file")));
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
    let of = |v: &serde_json::Value| v["model"] == model.to_string() && v["liveSlot"] == live.slot && v["length"] == second.len() as u64;
    assert!(listed["value"]["live"].as_array().unwrap().iter().any(of), "{listed}");
    let b = result(&chain.node, "getBlock", json!([live.slot, {"transactionDetails": "none"}]));
    assert_eq!(b["neuron"]["added"], json!([model.to_string()]));

    // Both answer, each as its own weights say.
    let new = chain.ask(2, &model, &second);
    let old = chain.ask(3, &lane_model(), &blob);
    assert_ne!(new.lane.answers[0].tokens, old.lane.answers[0].tokens, "the second model is another model");
    chain.to(chain.slot() + 2);
    let tip = chain.tip();
    chain.node.wait_for_upkeep();
    drop(chain);

    // Replay goes through the lane's start, the new model and every answer.
    let replayed = replay_data_dir(&data_dir, |_| {}).unwrap();
    assert_eq!((replayed.chain.slot(), replayed.chain.tip().blockhash.to_string(), hex::encode(replayed.chain.rollup.state_root())), tip);
    assert_eq!(replayed.chain.answers_run().answers, 3);
    drop(replayed);

    // A snapshot names the model and leaves its weights to the file.
    let chain = open(&before, None);
    assert_eq!(chain.node.save_snapshot().unwrap(), Some(tip.0));
    drop(chain);
    let (slot, path) = snapshot::list(&data_dir).unwrap().pop().unwrap();
    let snapshot = Snapshot::read(&path).unwrap();
    assert_eq!((slot, snapshot.models.len(), snapshot.models[0].model), (tip.0, 1, model));
    let largest = snapshot.changed.iter().map(|(_, a)| solana_account::ReadableAccount::data(a).len()).max().unwrap();
    assert!(largest < second.len() / 2, "an account of {largest} bytes in the snapshot");
    let replayed = replay_data_dir_from_checking(&data_dir, snapshot, None, |_| {}).unwrap();
    assert_eq!(hex::encode(replayed.chain.rollup.state_root()), tip.2);
    drop(replayed);

    // Without the file nothing restores, and the error says which file goes where.
    std::fs::rename(&at, dir.join("away.nllm")).unwrap();
    let err = open_err(&before, None);
    assert!(err.downcast_ref::<NoModelFile>().is_some(), "{err:#}");
    let text = format!("{err:#}");
    assert!(text.contains(&at.display().to_string()) && text.contains("its file isn't here"), "{text}");
    // A block that adds it can't be replayed without it either, and that isn't a mismatch.
    let err = replay_data_dir(&data_dir, |_| {}).err().expect("no file").to_string();
    assert!(err.contains(&format!("block {} adds the model {model}", live.slot)), "{err}");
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
    let err = open_err(&NodeOptions { upgrades, ..options(&dir) }, Some(&config)).to_string();
    assert!(err.contains("a new one has the model lane from genesis"), "{err}");

    let chain = open(&options(&dir), Some(&plain_config(&dir, &blob)));
    chain.to(9);
    drop(chain);
    let untouched = std::fs::read(Genesis::path(&dir.join("data"))).unwrap();
    // A slot that has been.
    let err = open_err(&NodeOptions { upgrades, ..options(&dir) }, Some(&config)).to_string();
    assert!(err.contains("the chain is at slot 9 already"), "{err}");
    // A block too small for the model's longest request.
    let (mut small, upgrades) = lane_later(&dir, &blob, None);
    small.lane.as_mut().unwrap().max_positions = 16;
    let err = open_err(&NodeOptions { upgrades, ..options(&dir) }, Some(&small)).to_string();
    assert!(err.contains("genesis.lane.max_positions"), "{err}");
    assert_eq!(std::fs::read(Genesis::path(&dir.join("data"))).unwrap(), untouched, "a refused upgrade leaves the genesis file as it was");

    // With no slot given it is the next block's.
    let chain = open(&NodeOptions { upgrades, ..options(&dir) }, Some(&config));
    assert!(!chain.node.chain().has_lane());
    chain.block();
    assert!(chain.node.chain().has_lane());
    drop(chain);
    // Asked for again, with another slot, it changes nothing.
    let (config, upgrades) = lane_later(&dir, &blob, Some(50));
    let chain = open(&NodeOptions { upgrades, ..options(&dir) }, Some(&config));
    assert_eq!(chain.node.chain().genesis.upgrades.model_lane, Some(10));
}

#[test]
fn an_announcement_is_taken_back_and_its_file_let_go() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-retract");
    let (config, upgrades) = lane_later(&dir, &blob, None);
    let chain = open(&NodeOptions { upgrades: UpgradesConfig { model_lane_from: None, ..upgrades }, ..options(&dir) }, Some(&config));
    chain.block();
    let second = second_model(&blob);
    let from_slot = chain.slot() + 400;
    let model = chain.announce(&second, from_slot);
    place(&dir, &dir.join("data"), "second.nllm", &second);
    until("the file ready", || chain.node.upcoming().unwrap().list().iter().any(|m| m.status == "ready").then_some(()));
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

async fn serve(node: Arc<Node>) -> SocketAddr {
    let mut listeners = None;
    for _ in 0..20 {
        if let Ok(l) = Listeners::bind("127.0.0.1:0".parse().unwrap()).await {
            listeners = Some(l);
            break;
        }
    }
    let listeners = listeners.expect("bind RPC ports");
    let addr = listeners.http.local_addr().unwrap();
    tokio::spawn(server::serve(node, listeners, std::future::pending()));
    addr
}

/// Passes every request on to the address it is given, whichever that is at the time.
async fn front(behind: Arc<Mutex<SocketAddr>>) -> SocketAddr {
    async fn pass(State(behind): State<Arc<Mutex<SocketAddr>>>, request: Request) -> Response {
        let to = *behind.lock().unwrap();
        let path = request.uri().path_and_query().map(|p| p.as_str().to_string()).unwrap_or_default();
        let response = reqwest::get(format!("http://{to}{path}")).await.unwrap();
        let (status, headers) = (response.status(), response.headers().clone());
        let mut out = response.bytes().await.unwrap().to_vec().into_response();
        *out.status_mut() = status;
        if let Some(tip) = headers.get(TIP_HEADER) {
            out.headers_mut().insert(HeaderName::from_static(TIP_HEADER), tip.clone());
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
        storage: StorageConfig { snapshot_every_slots: 1_000_000, snapshots_keep: 2, archive_max_bytes: 0 },
        tx_history_slots: Some(500),
        rpc: RpcOptions::default(),
    }
}

async fn follow_to(follower: &mut Follower, slot: u64) -> Result<(), FollowError> {
    let started = Instant::now();
    while follower.node.chain().slot() < slot {
        assert!(started.elapsed() < Duration::from_secs(60), "the follower is stuck at slot {}", follower.node.chain().slot());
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
        let mut follower = Follower::open(&follow_options(addr, copy.clone())).await.unwrap();
        follow_to(&mut follower, 5).await.unwrap();
    }
    // The old chain object keeps its server: from here on the data dir's other copy makes blocks.
    let moved = dir.join("moved");
    std::fs::create_dir_all(&moved).unwrap();
    copy_dir(&before.data_dir, &moved.join("data"));

    let (config, upgrades) = lane_later(&dir, &blob, Some(9));
    let after = NodeOptions { upgrades, data_dir: moved.join("data"), ..before.clone() };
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
    let plain = follow_options(addr, copies[0].clone());
    let mut follower = Follower::open(&plain).await.unwrap();
    let stopped = follow_to(&mut follower, chain.slot()).await.unwrap_err();
    assert!(matches!(&stopped, FollowError::NewRules(c) if c.slot == 9), "{stopped}");
    assert!(stopped.to_string().contains("--accept-upgrades"), "{stopped}");
    assert_eq!(tip(&follower.node).0, 8);
    drop(follower);

    // Told to, it takes the change on and carries on from where it was, through the new model:
    // it gets the file when the block that needs it comes.
    let accepting = FollowOptions { accept_upgrades: true, ..plain.clone() };
    let mut follower = Follower::open(&accepting).await.unwrap();
    assert_eq!(tip(&follower.node).0, 8);
    follow_to(&mut follower, chain.slot()).await.unwrap();
    assert_eq!(tip(&follower.node), chain.tip());
    assert_eq!(follower.node.chain().answers_run().answers, 2);
    let file = models::path(&accepting.data_dir, &model);
    assert_eq!(std::fs::read(&file).unwrap(), second);
    let report = follower.report(None).verify().unwrap();
    assert_eq!((report.v, report.answers.unwrap().checked), (2, true));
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
    let storing = NodeOptions { storage: Some(StorageConfig { snapshot_every_slots: 1_000_000, snapshots_keep: 2, archive_max_bytes: 0 }), ..after.clone() };
    let third = dir.join("third");
    copy_dir(&after.data_dir, &third);
    let chain = open(&NodeOptions { data_dir: third, ..storing }, None);
    chain.node.save_snapshot().unwrap().expect("a snapshot");
    chain.block();
    let addr = serve(chain.node.clone()).await;
    let fresh = follow_options(addr, dir.join("fresh"));
    let mut follower = Follower::open(&fresh).await.unwrap();
    assert_eq!(follower.state.from, chain.slot() - 1);
    assert_eq!(std::fs::read(models::path(&fresh.data_dir, &model)).unwrap(), second);
    follow_to(&mut follower, chain.slot()).await.unwrap();
    assert_eq!(tip(&follower.node), chain.tip());
    // Not if that is more than it may download.
    let tight = FollowOptions { max_download_bytes: 2 * blob.len() as u64, data_dir: dir.join("tight"), ..fresh };
    let refused = format!("{:#}", Follower::open(&tight).await.err().expect("over the limit"));
    assert!(refused.contains("download limit") || refused.contains("--max-download-mb"), "{refused}");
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
    let accepting = FollowOptions { accept_upgrades: true, ..follow_options(addr, copy.clone()) };
    let follower = Follower::open(&accepting).await.unwrap();
    assert!(!follower.node.chain().expects_lane());
    let node = follower.node.clone();
    let running = tokio::spawn(follower.run(std::future::pending()));
    let reached = |node: Arc<Node>, slot: u64| async move {
        let started = Instant::now();
        while node.chain().slot() < slot {
            assert!(started.elapsed() < Duration::from_secs(30), "stuck at slot {}", node.chain().slot());
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    reached(node.clone(), 3).await;
    let moved = dir.join("moved");
    copy_dir(&dir.join("data"), &moved);
    let (config, upgrades) = lane_later(&dir, &blob, None);
    let chain = open(&NodeOptions { upgrades, data_dir: moved.clone(), ..options(&dir) }, Some(&config));
    chain.to(6);
    *behind.lock().unwrap() = serve(chain.node.clone()).await;
    // The very next block is under the new rule, sooner than it could have heard: it doesn't
    // call the block wrong, and hands the change back for the copy to be opened again.
    let ended = tokio::time::timeout(Duration::from_secs(60), running).await.expect("it ends").unwrap().unwrap();
    assert!(matches!(&ended, Ended::TakeOn(c) if c.slot == 4 && c.what == "the model lane"), "{ended:?}");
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
    while !node.upcoming().unwrap().list().iter().any(|m| m.file.model == model && m.status == "ready") {
        assert!(started.elapsed() < Duration::from_secs(90), "{:?}", node.upcoming().unwrap().list());
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(std::fs::read(models::path(&copy, &model)).unwrap(), second);
    assert!(node.chain().rollup.added_models().is_empty(), "ready isn't live");
    stop.send(()).unwrap();
    assert_eq!(running.await.unwrap().unwrap(), Ended::Stopped);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_block_that_adds_what_was_not_announced_is_wrong() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("upgrade-unannounced");
    let (config, upgrades) = lane_later(&dir, &blob, None);
    let chain = open(&NodeOptions { upgrades, ..options(&dir) }, Some(&config));
    chain.to(3);
    let addr = serve(chain.node.clone()).await;
    let mut follower = Follower::open(&follow_options(addr, dir.join("copy"))).await.unwrap();
    follow_to(&mut follower, 3).await.unwrap();
    chain.block();
    let lines = reqwest::get(format!("http://{addr}/sync/blocks?after=3")).await.unwrap().text().await.unwrap();
    let mut record: BlockRecord = serde_json::from_str(lines.lines().next().unwrap()).unwrap();
    let nobody = keypair(44).pubkey();
    record.added = vec![nobody.to_string()];
    follower.node.hold_models(&record).unwrap();
    let wrong = follower.node.apply(&record).err().expect("wrong").to_string();
    assert!(wrong.contains(&nobody.to_string()), "{wrong}");
    // No file of it is given out, nor anything else a path could name.
    for path in [format!("models/{nobody}.nllm"), "models/../genesis.json".into(), "models/x.nllm".into()] {
        assert_eq!(reqwest::get(format!("http://{addr}/sync/file/{path}")).await.unwrap().status(), 404, "{path}");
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
