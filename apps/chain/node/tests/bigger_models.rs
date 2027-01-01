mod common;

use {
    common::*,
    neuron_llm_core::{
        host::{
            convert::convert,
            generate_int,
            llama2c::{Checkpoint, Shape},
            tokenizer::TextTokenizer,
        },
        layout::{Model, Rules, Sampling as CoreSampling, OWN_CLASSIFIER},
        matmul::Reference,
    },
    neuron_node::{
        config::{GenesisConfig, GenesisLane, LaneConfig, StorageConfig, UpgradesConfig},
        follow::{FollowError, FollowOptions, Follower},
        genesis::Genesis,
        lane::Share,
        models,
        node::RpcOptions,
        replay_data_dir, Node, NodeOptions,
    },
    neuron_sequencer::{
        added::{inspect, model_address, Announcement},
        lane::{conversation_address, instruction, Sampling},
        Block,
    },
    solana_instruction::Instruction,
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
const BIGGER_FROM: u64 = 12;

struct Numbered;

impl TextTokenizer for Numbered {
    fn encode(&self, _: &str, _: bool) -> Vec<u32> {
        unimplemented!("tokens are given as ids")
    }
    fn decoded_piece(&self, tok: u32) -> Vec<u8> {
        format!("<{tok}>").into_bytes()
    }
}

fn with_its_own_classifier() -> Vec<u8> {
    let shape = Shape {
        dim: 64,
        hidden: 128,
        n_layers: 2,
        n_heads: 4,
        n_kv_heads: 2,
        vocab: 300,
        seq_len: 64,
        head_dim: 0,
    };
    let mut x = 0x0B16_6E55u64;
    let mut rnd = |n: usize, scale: f32, base: f32| -> Vec<f32> {
        (0..n)
            .map(|_| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                base + ((x >> 40) as f32 / (1u64 << 24) as f32 - 0.5) * scale
            })
            .collect()
    };
    let (d, h, l, v, q, kv) = (
        shape.dim,
        shape.hidden,
        shape.n_layers,
        shape.vocab,
        shape.q_dim(),
        shape.n_kv_heads * shape.head_size(),
    );
    let ck = Checkpoint {
        shape,
        token_embedding: rnd(v * d, 0.4, 0.0),
        rms_att: rnd(l * d, 0.2, 1.0),
        wq: rnd(l * d * q, 0.4, 0.0),
        wk: rnd(l * d * kv, 0.4, 0.0),
        wv: rnd(l * d * kv, 0.4, 0.0),
        wo: rnd(l * q * d, 0.4, 0.0),
        rms_ffn: rnd(l * d, 0.2, 1.0),
        w1: rnd(l * d * h, 0.4, 0.0),
        w2: rnd(l * h * d, 0.4, 0.0),
        w3: rnd(l * d * h, 0.4, 0.0),
        rms_final: rnd(d, 0.2, 1.0),
        wcls: rnd(v * d, 0.4, 0.0),
        rope_theta: 10_000.0,
        bos: 1,
        eos: 2,
        q_norm: vec![],
        k_norm: vec![],
        eps: 1e-5,
    };
    convert(&ck, &Numbered)
}

fn lane_without_models(dir: &PathBuf) -> GenesisConfig {
    GenesisConfig {
        lane: Some(GenesisLane {
            authority: Some(alice().pubkey().to_string()),
            ..GenesisLane::default()
        }),
        ..genesis_config(dir)
    }
}

fn storage() -> StorageConfig {
    StorageConfig {
        snapshot_every_slots: 1_000_000,
        snapshots_keep: 2,
        archive_max_bytes: 0,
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

fn hashes(node: &Node) -> Vec<String> {
    let chain = node.chain();
    (1..=chain.slot())
        .map(|s| chain.header(s).unwrap().blockhash.to_string())
        .collect()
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

fn follow_options(addr: SocketAddr, data_dir: PathBuf) -> FollowOptions {
    FollowOptions {
        lane: LaneConfig {
            check_answers: Share::All,
            ..LaneConfig::default()
        },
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

fn ready_here(node: &Node, model: &Pubkey) -> bool {
    node.upcoming()
        .unwrap()
        .list()
        .iter()
        .any(|m| m.file.model == *model && m.status == "ready")
}

#[tokio::test(flavor = "multi_thread")]
async fn a_model_with_its_own_output_layer_goes_live_at_the_slot_and_followers_agree() {
    let blob = with_its_own_classifier();
    assert!(Model::parse(&blob).is_err());
    let own = Model::parse_final_for(&blob, Rules::Bigger).unwrap();
    assert_ne!(own.cfg.features & OWN_CLASSIFIER, 0);
    let dir = temp_dir("bigger-models");
    let config = lane_without_models(&dir);
    let before = NodeOptions {
        upgrades: LANE,
        storage: Some(storage()),
        ..options(&dir)
    };
    let node = Arc::new(Node::open(before.clone(), Some(&config), Some(faucet())).unwrap());
    for n in 1..=3 {
        send(
            &node,
            &[transfer(&alice().pubkey(), &keypair(2).pubkey(), n * SOL)],
        );
    }
    let old = hashes(&node);
    let addr = serve(node.clone()).await;
    let early = dir.join("early");
    let mut follower = Follower::open(&follow_options(addr, early.clone()))
        .await
        .unwrap();
    follow_to(&mut follower, 3).await.unwrap();
    drop(follower);

    let moved = dir.join("moved");
    copy_dir(&before.data_dir, &moved.join("data"));
    let after = NodeOptions {
        upgrades: UpgradesConfig {
            bigger_models: true,
            bigger_models_from: Some(BIGGER_FROM),
            ..LANE
        },
        data_dir: moved.join("data"),
        ..before.clone()
    };
    let node = Arc::new(Node::open(after.clone(), Some(&config), Some(faucet())).unwrap());
    assert_eq!(
        Genesis::load(&after.data_dir)
            .unwrap()
            .unwrap()
            .upgrades
            .bigger_models,
        Some(BIGGER_FROM)
    );
    assert_eq!(hashes(&node), old);

    let seen = inspect(&blob).unwrap();
    let model = model_address(&seen.sha256);
    let announcement = Announcement {
        sha256: seen.sha256,
        length: seen.length,
        read_price: READ_PRICE,
        write_price: WRITE_PRICE,
        from_slot: node.chain().slot() + 2,
    };
    send(
        &node,
        &[instruction::announce(&alice().pubkey(), &announcement)],
    );
    std::fs::write(dir.join("own.nllm"), &blob).unwrap();
    models::place(&after.data_dir, &dir.join("own.nllm")).unwrap();
    until("the file ready", || ready_here(&node, &model).then_some(()));
    while node.chain().slot() + 1 < BIGGER_FROM {
        let b = block(&node);
        assert!(b.lane.added.is_empty(), "slot {}", b.slot);
    }
    let live = block(&node);
    assert_eq!(
        (live.slot, live.lane.added.clone()),
        (BIGGER_FROM, vec![model])
    );

    let me = alice().pubkey();
    let (conv, _) = conversation_address(&me, 1);
    send(
        &node,
        &[
            instruction::open(&me, &model, 1, CAPACITY, Sampling::default(), 0),
            instruction::add(&me, &conv, &[1]),
            instruction::ask(&me, &conv, &model, 20, u64::MAX),
        ],
    );
    let answered = until("an answer", || {
        Some(block(&node)).filter(|b| b.lane.answers.iter().any(|a| a.conversation == conv))
    });
    let reference = generate_int(
        &blob,
        &[1],
        CAPACITY as usize,
        CoreSampling::GREEDY,
        &mut Reference,
    )
    .tokens;
    let answer = &answered.lane.answers[0];
    assert!(!answer.tokens.is_empty());
    assert_eq!(&answer.tokens[..], &reference[..answer.tokens.len()]);
    for _ in 0..2 {
        block(&node);
    }
    node.wait_for_upkeep();
    let addr = serve(node.clone()).await;

    let taking_on = FollowOptions {
        accept_upgrades: true,
        ..follow_options(addr, early.clone())
    };
    let mut early = Follower::open(&taking_on).await.unwrap();
    let mut fresh = Follower::open(&follow_options(addr, dir.join("fresh")))
        .await
        .unwrap();
    let tip_slot = node.chain().slot();
    follow_to(&mut early, tip_slot).await.unwrap();
    follow_to(&mut fresh, tip_slot).await.unwrap();
    assert_eq!(hashes(&early.node), hashes(&node));
    assert_eq!(hashes(&fresh.node), hashes(&node));
    assert_eq!(tip(&early.node), tip(&node));
    assert_eq!(tip(&fresh.node), tip(&node));
    assert_eq!(early.node.chain().answers_run().answers, 1);
    assert_eq!(fresh.node.chain().answers_run().answers, 1);
    drop(early);
    drop(fresh);

    let replayed = replay_data_dir(&after.data_dir, |_| {}).unwrap();
    let again = replayed.chain.tip();
    assert_eq!(
        (
            again.slot,
            again.blockhash.to_string(),
            hex::encode(again.state_root)
        ),
        tip(&node)
    );
    assert_eq!(replayed.chain.answers_run().answers, 1);
}
