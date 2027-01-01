//! A node keeps only the models it runs (docs/model-lane.md, "Adding a model"): the chain's state
//! holds the hash of each piece of an added model, not its bytes. A node that runs the model keeps
//! its file and runs its answers again; one that doesn't keeps only its outline, takes its answers
//! as recorded and says so. Both keep the same chain, block for block, and replay it by themselves.
//! Uses stories260K (packages/model/scripts/fetch.sh); skipped without it.

mod common;

use {
    common::*,
    neuron_llm_core::{host::generate_int, layout::Sampling as CoreSampling, matmul::Reference},
    neuron_node::{
        chain::replay_data_dir_checking,
        config::{GenesisLane, LaneConfig, StorageConfig},
        follow::{AnswersChecked, AnswersMode, FollowOptions, Follower},
        genesis::Genesis,
        lane::{Answers, Runner, Share},
        models,
        node::RpcOptions,
        replay_data_dir, Node, NodeOptions,
    },
    neuron_sequencer::{
        added::{model_address, weights_address, Announcement},
        lane::{conversation_address, instruction, Sampling},
        Block,
    },
    serde_json::json,
    solana_instruction::{AccountMeta, Instruction},
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_system_interface::instruction::transfer,
    solana_transaction::Transaction,
    std::{
        net::SocketAddr,
        path::{Path, PathBuf},
        sync::Arc,
        time::{Duration, Instant},
    },
};

const CAPACITY: u32 = 64;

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

fn block(node: &Node) -> Block {
    let slot = node.chain().slot();
    node.produce_block(GENESIS + slot as i64 + 1)
}

#[track_caller]
fn send(node: &Node, ixs: &[Instruction]) -> Block {
    let bh = node.chain().rollup.latest_blockhash();
    let tx = Transaction::new_signed_with_payer(ixs, Some(&alice().pubkey()), &[alice()], bh);
    node.submit(tx).unwrap();
    let block = block(node);
    assert!(
        block.transactions[0].status.is_ok(),
        "{:?}",
        block.transactions[0].logs
    );
    block
}

/// A request to `model`, in a conversation of its own.
fn ask(node: &Node, id: u64, model: &Pubkey) -> Pubkey {
    let me = alice().pubkey();
    let (conv, _) = conversation_address(&me, id);
    send(
        node,
        &[
            instruction::open(&me, model, id, CAPACITY, Sampling::default(), 0),
            instruction::add(&me, &conv, &[1]),
            instruction::ask(&me, &conv, model, 20, u64::MAX),
        ],
    );
    conv
}

/// `ask`, and the block that answers it, which has to be what `blob` says.
#[track_caller]
fn answered(node: &Node, id: u64, model: &Pubkey, blob: &[u8]) -> Block {
    let conv = ask(node, id, model);
    let block = until("an answer", || {
        Some(block(node)).filter(|b| b.lane.answers.iter().any(|a| a.conversation == conv))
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
    assert_eq!(&answer.tokens[..], &reference[..answer.tokens.len()]);
    block
}

/// Another model of stories260K's shape, with other weights and so another address.
fn second_model(blob: &[u8]) -> Vec<u8> {
    let mut other = blob.to_vec();
    for i in (blob.len() / 4..blob.len() * 3 / 4).step_by(97) {
        other[i] ^= 4;
    }
    other
}

fn storage() -> StorageConfig {
    StorageConfig {
        snapshot_every_slots: 1_000_000,
        snapshots_keep: 2,
        archive_max_bytes: 0,
    }
}

/// A node that runs every model but those of `models` it isn't given: `Some(vec![])` runs only
/// the genesis model.
fn lane(models: Option<Vec<Pubkey>>) -> LaneConfig {
    LaneConfig {
        check_answers: Share::All,
        models: models.map(|m| m.iter().map(Pubkey::to_string).collect()),
        ..LaneConfig::default()
    }
}

fn follow_options(
    addr: SocketAddr,
    data_dir: PathBuf,
    models: Option<Vec<Pubkey>>,
) -> FollowOptions {
    FollowOptions {
        lane: lane(models),
        from: format!("http://{addr}"),
        token: None,
        data_dir,
        key: None,
        solana: None,
        report: None,
        max_download_bytes: 64 << 20,
        accept_upgrades: false,
        storage: storage(),
        tx_history_slots: Some(500),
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

/// Every block hash from slot 1 to the tip.
fn hashes(node: &Node) -> Vec<String> {
    let chain = node.chain();
    (1..=chain.slot())
        .map(|s| chain.header(s).unwrap().blockhash.to_string())
        .collect()
}

fn tip_of(chain: &neuron_node::chain::Chain) -> (u64, String, String) {
    let tip = chain.tip();
    (
        tip.slot,
        tip.blockhash.to_string(),
        hex::encode(tip.state_root),
    )
}

fn runs_only_genesis(data_dir: &Path) -> Answers {
    let genesis = Genesis::load(data_dir).unwrap().unwrap();
    Answers::Run(Arc::new(
        Runner::new(&genesis, data_dir, lane(Some(vec![]))).unwrap(),
    ))
}

#[tokio::test(flavor = "multi_thread")]
async fn a_node_keeps_only_the_models_it_runs_and_the_same_chain() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("own-models");
    let rules = GenesisLane {
        authority: Some(alice().pubkey().to_string()),
        ..GenesisLane::default()
    };
    let config = lane_genesis_config(&dir, &blob, rules);
    let producing = NodeOptions {
        upgrades: LANE,
        storage: Some(storage()),
        ..options(&dir)
    };
    let node = Arc::new(Node::open(producing.clone(), Some(&config), Some(faucet())).unwrap());

    // A model is added while the chain runs, and answers.
    answered(&node, 1, &lane_model(), &blob);
    let second = second_model(&blob);
    let seen = neuron_sequencer::added::inspect(&second).unwrap();
    let model = model_address(&seen.sha256);
    let from_slot = node.chain().slot() + 3;
    let announcement = Announcement {
        sha256: seen.sha256,
        length: seen.length,
        read_price: READ_PRICE,
        write_price: WRITE_PRICE,
        from_slot,
    };
    send(
        &node,
        &[instruction::announce(&alice().pubkey(), &announcement)],
    );
    std::fs::write(dir.join("second.nllm"), &second).unwrap();
    models::place(&producing.data_dir, &dir.join("second.nllm")).unwrap();
    until("the model live", || {
        Some(block(&node)).filter(|b| b.lane.added.contains(&model))
    });
    answered(&node, 2, &model, &second);

    // The chain's state has the hash of its weights, not the bytes, and a transaction still
    // reads them: the node that makes blocks reads them from the file.
    let weights = weights_address(&model, 0);
    assert!(node.chain().rollup.get_account(&weights).is_none());
    let mut pay = transfer(&alice().pubkey(), &keypair(2).pubkey(), SOL);
    pay.accounts.push(AccountMeta::new_readonly(weights, false));
    send(&node, &[pay]);
    let read = result(
        &node,
        "getAccountInfo",
        json!([weights.to_string(), {"encoding": "base64"}]),
    );
    let data = read["value"]["data"][0].as_str().unwrap();
    use base64::Engine;
    let data = base64::engine::general_purpose::STANDARD
        .decode(data)
        .unwrap();
    assert_eq!(data, second);
    for _ in 0..3 {
        block(&node);
    }
    node.wait_for_upkeep();
    let addr = serve(node.clone()).await;

    // One node runs the new model, another only the genesis one. Both follow the whole chain.
    let (holds, skips) = (dir.join("holds"), dir.join("skips"));
    let mut holder = Follower::open(&follow_options(addr, holds.clone(), None))
        .await
        .unwrap();
    let mut other = Follower::open(&follow_options(addr, skips.clone(), Some(vec![])))
        .await
        .unwrap();
    let tip = node.chain().slot();
    follow_to(&mut holder, tip).await;
    follow_to(&mut other, tip).await;
    assert_eq!(hashes(&holder.node), hashes(&node));
    assert_eq!(hashes(&other.node), hashes(&node));
    assert_eq!(tip_of(&other.node.chain()), tip_of(&node.chain()));

    // The holder ran both answers again; the other ran the genesis model's and took the new
    // model's as recorded, and says which.
    assert_eq!(
        holder.answers(),
        Some(AnswersChecked {
            mode: AnswersMode::All,
            from: Some(0),
            seen: 2,
            run: 2,
            taken: None,
            recorded: vec![]
        })
    );
    assert_eq!(
        other.answers(),
        Some(AnswersChecked {
            mode: AnswersMode::All,
            from: Some(0),
            seen: 1,
            run: 1,
            taken: Some(1),
            recorded: vec![model.to_string()]
        })
    );

    // The holder has the file; the other has the outline and the one piece a transaction read.
    assert_eq!(std::fs::read(models::path(&holds, &model)).unwrap(), second);
    assert!(!models::path(&skips, &model).exists());
    assert!(models::outline_path(&skips, &model).exists());
    assert_eq!(
        std::fs::read(models::piece_path(&skips, &model, 0)).unwrap(),
        second
    );
    let holder_tip = tip_of(&holder.node.chain());
    drop(holder);
    drop(other);

    // Every data dir replays by itself to the same blocks: the one that makes them, the holder's,
    // and the other's with only the outline and that piece.
    let replayed = replay_data_dir(&producing.data_dir, |_| {}).unwrap();
    assert_eq!(
        tip_of(&replayed.chain).1,
        hashes(&node)[replayed.chain.slot() as usize - 1]
    );
    drop(replayed);
    let replayed = replay_data_dir(&holds, |_| {}).unwrap();
    assert_eq!(tip_of(&replayed.chain), holder_tip);
    assert_eq!(replayed.chain.answers_run().answers, 2);
    drop(replayed);
    let replayed =
        replay_data_dir_checking(&skips, None, None, Some(runs_only_genesis(&skips)), |_| {})
            .unwrap();
    assert_eq!(tip_of(&replayed.chain), holder_tip);
    let run = replayed.chain.answers_run();
    assert_eq!((run.answers, run.taken), (1, 1));
    assert_eq!(replayed.chain.taken_as_recorded(), vec![model]);
    drop(replayed);

    // A new node that doesn't run the model starts from a snapshot with its outline alone.
    node.save_snapshot().unwrap().expect("a snapshot");
    block(&node);
    let fresh = dir.join("fresh");
    let mut late = Follower::open(&follow_options(addr, fresh.clone(), Some(vec![])))
        .await
        .unwrap();
    assert!(late.state.from > 0);
    assert!(!models::path(&fresh, &model).exists());
    assert!(models::outline_path(&fresh, &model).exists());
    assert_eq!(late.answers().unwrap().recorded, vec![model.to_string()]);
    follow_to(&mut late, node.chain().slot()).await;
    assert_eq!(tip_of(&late.node.chain()), tip_of(&node.chain()));
    // It can't give the bytes it doesn't have, and says so.
    let asked = call(
        &late.node,
        "getAccountInfo",
        json!([weights_address(&model, 0).to_string()]),
    );
    assert!(
        asked["error"]["message"]
            .as_str()
            .is_some_and(|m| m.contains("is a piece of a model's weights")),
        "{asked}"
    );
}

#[test]
fn a_node_that_makes_blocks_never_writes_a_model_it_does_not_run() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("own-models-maker");
    let rules = GenesisLane {
        authority: Some(alice().pubkey().to_string()),
        ..GenesisLane::default()
    };
    let config = lane_genesis_config(&dir, &blob, rules);
    let producing = NodeOptions {
        upgrades: LANE,
        ..options(&dir)
    };
    let node = Node::open(producing.clone(), Some(&config), Some(faucet())).unwrap();
    let second = second_model(&blob);
    let seen = neuron_sequencer::added::inspect(&second).unwrap();
    let model = model_address(&seen.sha256);
    let announcement = Announcement {
        sha256: seen.sha256,
        length: seen.length,
        read_price: READ_PRICE,
        write_price: WRITE_PRICE,
        from_slot: node.chain().slot() + 3,
    };
    send(
        &node,
        &[instruction::announce(&alice().pubkey(), &announcement)],
    );
    std::fs::write(dir.join("second.nllm"), &second).unwrap();
    models::place(&producing.data_dir, &dir.join("second.nllm")).unwrap();
    until("the model live", || {
        Some(block(&node)).filter(|b| b.lane.added.contains(&model))
    });
    drop(node);

    // Started again to run only the genesis model: it adds nothing to its memory for the new one,
    // and its cards leave its requests to operators' machines.
    let only_genesis = NodeOptions {
        lane: lane(Some(vec![])),
        ..producing
    };
    let node = Node::open(only_genesis, None, Some(faucet())).unwrap();
    let waiting = ask(&node, 1, &model);
    answered(&node, 2, &lane_model(), &blob);
    for _ in 0..20 {
        let b = block(&node);
        assert!(b.lane.answers.iter().all(|a| a.conversation != waiting));
    }
    let queue = result(&node, "getLaneQueue", json!([]));
    let entry = queue["value"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["conversation"] == waiting.to_string())
        .cloned()
        .unwrap_or_default();
    assert_eq!(entry["status"], "queued", "{queue}");
    let runner = node.lane_runner().unwrap();
    assert!(runner.runs(&lane_model()) && !runner.runs(&model));
}
