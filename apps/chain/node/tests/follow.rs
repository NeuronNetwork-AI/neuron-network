//! A node that follows another: it starts from that node's genesis files and newest snapshot,
//! re-executes every block after it, ends at the same blockhash and state root, carries on
//! across a restart, and stops at the first block that doesn't re-execute to its record.

mod common;

use {
    axum::{
        body::Bytes,
        extract::{Request, State},
        http::{header, HeaderMap, HeaderName, HeaderValue, StatusCode},
        response::{IntoResponse, Response},
        routing::post,
        Json, Router,
    },
    common::*,
    neuron_node::{
        config::{LaneConfig, StorageConfig},
        follow::{
            compare_checkpoint, AnswersChecked, AnswersMode, Checkpoint, FollowError,
            FollowOptions, Follower, NobodyCollects, ReportOptions, SignedReport, SolanaOptions,
            Step, KEY_FILE,
        },
        lane::Share,
        node::{RpcOptions, SubmitError},
        restore_data_dir,
        settlement::{account_discriminator, RollupState},
        store::BlockRecord,
        sync::{Info, TIP_HEADER},
        Node, NodeOptions,
    },
    serde_json::{json, Value},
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

const EVERY: u64 = 5;

fn storage() -> StorageConfig {
    StorageConfig {
        snapshot_every_slots: EVERY,
        snapshots_keep: 2,
        archive_max_bytes: 0,
    }
}

/// A node that makes blocks, served over HTTP.
async fn producer(
    name: &str,
    f: impl FnOnce(&mut NodeOptions),
) -> (PathBuf, Arc<Node>, SocketAddr) {
    let dir = temp_dir(name);
    let mut options = options(&dir);
    f(&mut options);
    let node = Arc::new(Node::open(options, Some(&genesis_config(&dir)), Some(faucet())).unwrap());
    let addr = serve(node.clone()).await;
    (dir, node, addr)
}

/// `n` more blocks, each with a transfer from alice.
fn grow(node: &Node, n: u64) {
    let alice = alice();
    for _ in 0..n {
        let slot = node.chain().slot() + 1;
        let bh = node.chain().rollup.latest_blockhash();
        let to = keypair(2).pubkey();
        let pay = Transaction::new_signed_with_payer(
            &[transfer(&alice.pubkey(), &to, SOL / 10 + slot)],
            Some(&alice.pubkey()),
            &[&alice],
            bh,
        );
        node.submit(pay).unwrap();
        node.produce_block(GENESIS + slot as i64);
    }
    node.wait_for_upkeep();
}

fn follow_options(from: String, dir: &Path) -> FollowOptions {
    FollowOptions {
        lane: Default::default(),
        from,
        token: None,
        data_dir: dir.join("follower"),
        key: None,
        solana: None,
        report: None,
        max_download_bytes: 64 << 20,
        accept_upgrades: false,
        storage: storage(),
        tx_history_slots: Some(50),
        rpc: RpcOptions::default(),
    }
}

/// Step until the follower is at `slot`.
async fn follow_to(follower: &mut Follower, slot: u64) {
    let started = Instant::now();
    while follower.node.chain().slot() < slot {
        assert!(
            started.elapsed() < Duration::from_secs(30),
            "the follower is stuck at slot {}",
            follower.node.chain().slot()
        );
        follower.step(Duration::from_millis(100)).await.unwrap();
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

async fn get(addr: SocketAddr, path: &str) -> reqwest::Response {
    reqwest::Client::new()
        .get(format!("http://{addr}{path}"))
        .send()
        .await
        .unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_follower_starts_from_a_snapshot_and_ends_at_the_same_block() {
    // The producer keeps only its last 3 blocks in memory: older ones come from its log.
    let (dir, node, addr) = producer("follow-snapshot", |o| {
        o.storage = Some(storage());
        o.tx_history_slots = Some(3);
    })
    .await;
    grow(&node, 12);

    let options = follow_options(format!("http://{addr}"), &dir);
    let mut follower = Follower::open(&options).await.unwrap();
    // It was given the newest snapshot (slot 10) and has re-executed nothing yet.
    assert_eq!(follower.state.from, 10);
    assert_eq!(follower.node.chain().slot(), 10);
    assert!(options.data_dir.join(KEY_FILE).exists());
    for file in ["genesis.json", "programs", "snapshots", "operator.json"] {
        assert!(options.data_dir.join(file).exists(), "{file}");
    }

    assert_eq!(
        follower.step(Duration::ZERO).await.unwrap(),
        Step::Applied {
            blocks: 2,
            tip: 12,
            source_tip: 12
        }
    );
    assert_eq!(tip(&follower.node), tip(&node));
    assert_eq!(follower.step(Duration::ZERO).await.unwrap(), Step::AtTip);
    assert_eq!(follower.applied, 2);

    // The producer goes on past two more snapshots. Blocks 13..17 are no longer in its
    // memory: the follower gets them from its archives, and the last ones from memory.
    grow(&node, 8);
    assert_eq!(node.chain().first_available_slot(), 17);
    follow_to(&mut follower, 20).await;
    assert_eq!(tip(&follower.node), tip(&node));
    assert_eq!(follower.applied, 10);

    // What it reports: its tip, and that it re-executed every block after slot 10.
    let report = follower.report(None).verify().unwrap();
    assert_eq!((report.slot, report.from, report.checked), (20, 10, 10));
    assert_eq!(
        (report.blockhash.clone(), report.state_root.clone()),
        (tip(&node).1, tip(&node).2)
    );
    assert_eq!(report.key, follower.key().to_string());
    assert_eq!(report.genesis, node.chain().genesis_hash().to_string());
    assert!(report.solana.is_none() && report.disagrees.is_none());
    // A chain without the model lane: a version 1 report, with nothing about answers.
    assert_eq!((report.v, report.answers), (1, None));

    // It takes no transactions of its own.
    let alice = alice();
    let bh = follower.node.chain().rollup.latest_blockhash();
    let tx = Transaction::new_signed_with_payer(
        &[transfer(&alice.pubkey(), &keypair(3).pubkey(), SOL)],
        Some(&alice.pubkey()),
        &[&alice],
        bh,
    );
    assert!(matches!(
        follower.node.submit(tx),
        Err(SubmitError::Follower)
    ));

    // Its data dir is a chain's data dir: it restores to the same tip by itself, and a
    // restarted follower carries on from there with the same key and the same start.
    let key = follower.key();
    let state = follower.state;
    follower.node.save_snapshot().unwrap();
    follower.node.wait_for_upkeep();
    drop(follower);
    let restored = restore_data_dir(&options.data_dir, None, None, |_| {}).unwrap();
    assert_eq!(
        (
            restored.chain.slot(),
            restored.chain.tip().blockhash.to_string()
        ),
        (20, tip(&node).1)
    );
    drop(restored);

    grow(&node, 3);
    let mut follower = Follower::open(&options).await.unwrap();
    assert_eq!((follower.key(), follower.state), (key, state));
    assert_eq!(follower.node.chain().slot(), 20);
    follow_to(&mut follower, 23).await;
    assert_eq!(tip(&follower.node), tip(&node));
    assert_eq!(follower.report(None).verify().unwrap().checked, 13);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_follower_of_a_chain_without_snapshots_starts_from_genesis() {
    let (dir, node, addr) = producer("follow-genesis", |_| {}).await;
    grow(&node, 6);
    let options = follow_options(format!("http://{addr}/"), &dir);
    let mut follower = Follower::open(&options).await.unwrap();
    assert_eq!((follower.state.from, follower.node.chain().slot()), (0, 0));
    follow_to(&mut follower, 6).await;
    assert_eq!(tip(&follower.node), tip(&node));

    // Run it as the command does: it keeps up with new blocks and stops when told to.
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let follower_node = follower.node.clone();
    let running = tokio::spawn(follower.run(async move {
        let _ = stopped.await;
    }));
    grow(&node, 3);
    let started = Instant::now();
    while follower_node.chain().slot() < 9 {
        assert!(
            started.elapsed() < Duration::from_secs(30),
            "the running follower is stuck at slot {}",
            follower_node.chain().slot()
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(tip(&follower_node), tip(&node));
    // Told to stop while it waits for the next block, it stops at once, not when the wait ends.
    let asked = Instant::now();
    stop.send(()).unwrap();
    tokio::time::timeout(Duration::from_secs(30), running)
        .await
        .expect("the follower stops")
        .unwrap()
        .unwrap();
    assert!(
        asked.elapsed() < Duration::from_secs(3),
        "stopping took {:?}",
        asked.elapsed()
    );
    // It saved a snapshot on the way out (slot 9 isn't one of the regular ones).
    assert_eq!(
        neuron_node::snapshot::list(&options.data_dir)
            .unwrap()
            .last()
            .map(|(slot, _)| *slot),
        Some(9)
    );

    // A data dir that holds another chain is refused. (The same genesis config gives the
    // same chain: this one differs by its genesis time.)
    let dir2 = temp_dir("follow-other-chain");
    let mut config = genesis_config(&dir2);
    config.genesis_time = Some(GENESIS + 1);
    let other =
        Arc::new(Node::open(common::options(&dir2), Some(&config), Some(faucet())).unwrap());
    let other_addr = serve(other).await;
    let wrong = FollowOptions {
        from: format!("http://{other_addr}"),
        ..options.clone()
    };
    let refused = Follower::open(&wrong)
        .await
        .err()
        .expect("another chain is refused")
        .to_string();
    assert!(
        refused.contains("follow that one from another data dir"),
        "{refused}"
    );
}

/// What the tampering proxy does to the blocks passing through it.
type Tamper = Arc<dyn Fn(&mut BlockRecord) + Send + Sync>;

/// A node between the follower and the producer that changes blocks on their way.
async fn tampering(upstream: SocketAddr, tamper: Tamper) -> SocketAddr {
    async fn pass(
        State((upstream, tamper)): State<(SocketAddr, Tamper)>,
        request: Request,
    ) -> Response {
        let path = request
            .uri()
            .path_and_query()
            .map(|p| p.as_str().to_string())
            .unwrap_or_default();
        let response = reqwest::Client::new()
            .get(format!("http://{upstream}{path}"))
            .send()
            .await
            .unwrap();
        let status = StatusCode::from_u16(response.status().as_u16()).unwrap();
        let tip = response.headers().get(TIP_HEADER).cloned();
        let mut body = response.bytes().await.unwrap().to_vec();
        if path.starts_with("/sync/blocks") && status.is_success() {
            let mut out = Vec::new();
            for line in body.split(|&b| b == b'\n').filter(|l| !l.is_empty()) {
                let mut record: BlockRecord = serde_json::from_slice(line).unwrap();
                tamper(&mut record);
                serde_json::to_writer(&mut out, &record).unwrap();
                out.push(b'\n');
            }
            body = out;
        }
        let mut response = (status, body).into_response();
        if let Some(tip) = tip {
            response
                .headers_mut()
                .insert(TIP_HEADER, tip.as_bytes().try_into().unwrap());
        }
        response
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let app = Router::new().fallback(pass).with_state((upstream, tamper));
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    addr
}

#[tokio::test(flavor = "multi_thread")]
async fn a_block_that_differs_stops_the_follower() {
    let (dir, node, addr) = producer("follow-tamper", |_| {}).await;
    grow(&node, 6);

    // Block 4 arrives with another state root than the producer computed.
    let lying = tampering(
        addr,
        Arc::new(|record| {
            if record.slot == 4 {
                record.state_root = "11".repeat(32);
            }
        }),
    )
    .await;
    let options = follow_options(format!("http://{lying}"), &dir);
    let mut follower = Follower::open(&options).await.unwrap();
    let disagreement = match follower.step(Duration::ZERO).await {
        Err(FollowError::Disagrees(d)) => d,
        other => panic!("expected a disagreement, got {other:?}"),
    };
    assert_eq!(disagreement.slot, 4);
    assert!(
        disagreement
            .details
            .iter()
            .any(|d| d.said.starts_with("state_root: recorded 1111")),
        "{:?}",
        disagreement.details
    );
    // Its report says what it last agreed with, and which block differed.
    let report = follower.report(Some(&disagreement)).verify().unwrap();
    assert_eq!((report.slot, report.checked), (3, 3));
    assert_eq!(
        report.blockhash,
        node.chain().header(3).unwrap().blockhash.to_string()
    );
    assert_eq!(report.disagrees.as_ref().map(|d| d.slot), Some(4));
    // Nothing of block 4 was kept: a restart is back at block 3.
    drop(follower);
    let honest = FollowOptions {
        from: format!("http://{addr}"),
        ..options.clone()
    };
    let mut follower = Follower::open(&honest).await.unwrap();
    assert_eq!(follower.node.chain().slot(), 3);
    // From the producer itself the same blocks agree.
    follow_to(&mut follower, 6).await;
    assert_eq!(tip(&follower.node), tip(&node));
    drop(follower);

    // A block with one of its transactions left out, or with a transaction's outcome changed.
    for (name, tamper) in [
        (
            "dropped",
            Arc::new(|record: &mut BlockRecord| {
                if record.slot == 2 {
                    record.transactions.clear();
                }
            }) as Tamper,
        ),
        (
            "fee",
            Arc::new(|record: &mut BlockRecord| {
                if record.slot == 2 {
                    record.transactions[0].fee += 1;
                }
            }) as Tamper,
        ),
    ] {
        let lying = tampering(addr, tamper).await;
        let options = FollowOptions {
            data_dir: dir.join(format!("follower-{name}")),
            ..follow_options(format!("http://{lying}"), &dir)
        };
        let mut follower = Follower::open(&options).await.unwrap();
        match follower.step(Duration::ZERO).await {
            Err(FollowError::Disagrees(d)) => assert_eq!(d.slot, 2, "{name}"),
            other => panic!("{name}: expected a disagreement, got {other:?}"),
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_follower_that_was_away_too_long_is_told_so() {
    // The producer keeps 2 blocks in memory and so few archives that old blocks are gone.
    let (dir, node, addr) = producer("follow-pruned", |o| {
        o.storage = Some(StorageConfig {
            snapshot_every_slots: EVERY,
            snapshots_keep: 1,
            archive_max_bytes: 1,
        });
        o.tx_history_slots = Some(2);
    })
    .await;
    grow(&node, 6);
    let options = follow_options(format!("http://{addr}"), &dir);
    let mut follower = Follower::open(&options).await.unwrap();
    follow_to(&mut follower, 6).await;
    drop(follower);

    grow(&node, 20);
    let mut follower = Follower::open(&options).await.unwrap();
    assert_eq!(follower.node.chain().slot(), 6);
    match follower.step(Duration::ZERO).await {
        Err(e @ FollowError::TooFarBehind { tip: 6, .. }) => assert!(
            e.to_string().contains("Start again in a new data dir"),
            "{e}"
        ),
        other => panic!("expected to be told it is too far behind, got {other:?}"),
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_sync_routes_give_only_what_the_chain_is_made_of() {
    let (_dir, node, addr) = producer("follow-routes", |o| {
        o.storage = Some(storage());
        o.rpc.auth_token = Some("sync-test-token".into());
    })
    .await;
    grow(&node, 7);
    let client = reqwest::Client::new();
    let ask = |path: &str| {
        client
            .get(format!("http://{addr}{path}"))
            .bearer_auth("sync-test-token")
            .send()
    };

    // Behind the RPC's token, like the RPC.
    for path in [
        "/sync",
        "/sync/genesis.json",
        "/sync/snapshot/5",
        "/sync/blocks?after=0",
    ] {
        assert_eq!(get(addr, path).await.status(), 401, "{path}");
    }

    let info: Info = ask("/sync").await.unwrap().json().await.unwrap();
    assert_eq!(info.version, 1);
    assert_eq!(
        info.genesis.blockhash,
        node.chain().genesis_hash().to_string()
    );
    assert_eq!(info.tip.slot, 7);
    assert_eq!(
        info.snapshots.iter().map(|s| s.slot).collect::<Vec<_>>(),
        vec![5]
    );
    assert!(info.snapshots[0].bytes > 0);
    assert!(info.settlement.is_none() && !info.follows);

    // A file the genesis names, by the name it gives; nothing else of the disk.
    let genesis: Value = ask("/sync/genesis.json")
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let file = genesis["programs"][0]["file"].as_str().unwrap().to_string();
    let program = ask(&format!("/sync/file/{file}")).await.unwrap();
    assert_eq!(program.status(), 200);
    assert_eq!(
        program.bytes().await.unwrap().len() as u64,
        std::fs::metadata(node.data_dir().join(&file))
            .unwrap()
            .len()
    );
    for path in [
        "/sync/file/genesis.json",
        "/sync/file/blocks.jsonl",
        "/sync/file/programs/nope.so",
        "/sync/file/programs/%2e%2e/genesis.json",
        "/sync/file/..%2ffaucet.json",
        "/sync/snapshot/6",
        "/sync/snapshot/x",
    ] {
        let status = ask(path).await.unwrap().status().as_u16();
        assert!(status == 404 || status == 400, "{path}: {status}");
    }
    assert_eq!(
        ask("/sync/snapshot/5")
            .await
            .unwrap()
            .bytes()
            .await
            .unwrap()
            .len() as u64,
        info.snapshots[0].bytes
    );

    // Blocks: in order, as the log has them; a limit; nothing past the tip.
    let blocks = ask("/sync/blocks?after=2&limit=3").await.unwrap();
    assert_eq!(blocks.headers().get(TIP_HEADER).unwrap(), "7");
    let text = blocks.text().await.unwrap();
    let records: Vec<BlockRecord> = text
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    assert_eq!(
        records.iter().map(|r| r.slot).collect::<Vec<_>>(),
        vec![3, 4, 5]
    );
    assert_eq!(
        records[1].blockhash,
        node.chain().header(4).unwrap().blockhash.to_string()
    );
    assert_eq!(records[1].transactions.len(), 1);
    let at_tip = ask("/sync/blocks?after=7").await.unwrap();
    assert_eq!(at_tip.status(), 200);
    assert!(at_tip.bytes().await.unwrap().is_empty());
    assert_eq!(ask("/sync/blocks").await.unwrap().status(), 400);
    assert_eq!(ask("/sync/blocks?after=x").await.unwrap().status(), 400);

    // A request at the tip that waits is answered by the next block, not by the clock.
    let waiting = {
        let client = client.clone();
        tokio::spawn(async move {
            client
                .get(format!("http://{addr}/sync/blocks?after=7&wait=20000"))
                .bearer_auth("sync-test-token")
                .send()
                .await
        })
    };
    tokio::time::sleep(Duration::from_millis(200)).await;
    let started = Instant::now();
    grow(&node, 1);
    let answered = tokio::time::timeout(Duration::from_secs(10), waiting)
        .await
        .expect("answered by the block")
        .unwrap()
        .unwrap();
    assert!(started.elapsed() < Duration::from_secs(5));
    let text = answered.text().await.unwrap();
    assert_eq!(text.lines().count(), 1);
    assert_eq!(
        serde_json::from_str::<BlockRecord>(text.lines().next().unwrap())
            .unwrap()
            .slot,
        8
    );

    // A follower of it needs the token too.
    let dir = temp_dir("follow-routes-follower");
    let without = Follower::open(&follow_options(format!("http://{addr}"), &dir))
        .await
        .err()
        .expect("no token, no following")
        .to_string();
    assert!(without.contains("401"), "{without}");
    let options = FollowOptions {
        token: Some("sync-test-token".into()),
        ..follow_options(format!("http://{addr}"), &dir)
    };
    let mut follower = Follower::open(&options).await.unwrap();
    follow_to(&mut follower, 8).await;
    assert_eq!(tip(&follower.node), tip(&node));
}

#[tokio::test(flavor = "multi_thread")]
async fn reports_go_to_whoever_collects_them() {
    let (dir, node, addr) = producer("follow-report", |_| {}).await;
    grow(&node, 3);

    // Something that takes reports, and something that doesn't.
    let got: Arc<Mutex<Vec<SignedReport>>> = Arc::default();
    async fn take(
        State(got): State<Arc<Mutex<Vec<SignedReport>>>>,
        _headers: HeaderMap,
        body: Bytes,
    ) -> Response {
        got.lock()
            .unwrap()
            .push(serde_json::from_slice(&body).unwrap());
        Json(json!({"ok": true})).into_response()
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let collector = listener.local_addr().unwrap();
    let app = Router::new()
        .route("/feed/operators", post(take))
        .with_state(got.clone());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });

    let report = |to: String| {
        Some(ReportOptions {
            to,
            every: Duration::from_secs(600),
        })
    };
    let options = FollowOptions {
        report: report(format!("http://{collector}/feed/operators")),
        ..follow_options(format!("http://{addr}"), &dir)
    };
    let mut follower = Follower::open(&options).await.unwrap();
    follow_to(&mut follower, 3).await;
    follower.send_report(&follower.report(None)).await.unwrap();
    let sent = got.lock().unwrap().pop().expect("a report arrived");
    let report_in = sent.verify().unwrap();
    assert_eq!(
        (report_in.slot, report_in.key),
        (3, follower.key().to_string())
    );
    drop(follower);

    // The node's own RPC address collects nothing: the follower says so and can carry on.
    let options = FollowOptions {
        report: report(format!("http://{addr}/feed/operators")),
        data_dir: dir.join("follower-2"),
        ..follow_options(format!("http://{addr}"), &dir)
    };
    let follower = Follower::open(&options).await.unwrap();
    let refused = follower
        .send_report(&follower.report(None))
        .await
        .err()
        .expect("nobody collects there");
    assert!(
        refused.downcast_ref::<NobodyCollects>().is_some(),
        "{refused:#}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_checkpoint_on_solana_is_compared_with_the_block_here() {
    let (_dir, node, _addr) = producer("follow-checkpoint", |o| o.tx_history_slots = Some(4)).await;
    grow(&node, 10);
    let chain = node.chain();
    let genesis = chain.genesis_hash().to_bytes();
    // The account as the settlement program lays it out.
    let state = |genesis: [u8; 32], slot: u64, blockhash: [u8; 32], root: [u8; 32]| {
        let mut data = vec![0u8; RollupState::MIN_LEN];
        data[..8].copy_from_slice(&account_discriminator("RollupState"));
        data[72..80].copy_from_slice(&1u64.to_le_bytes());
        data[80..112].copy_from_slice(&genesis);
        data[112..120].copy_from_slice(&slot.to_le_bytes());
        data[120..152].copy_from_slice(&blockhash);
        data[152..184].copy_from_slice(&root);
        RollupState::parse(&data).unwrap()
    };
    let at = |slot: u64| {
        let header = chain.header(slot).unwrap();
        (header.blockhash.to_bytes(), header.state_root)
    };

    let (hash, root) = at(8);
    assert_eq!(
        compare_checkpoint(&state(genesis, 8, hash, root), &chain).unwrap(),
        Checkpoint::Matches { slot: 8 }
    );
    // Another state root, or another blockhash, at a block this node has.
    assert!(matches!(
        compare_checkpoint(&state(genesis, 8, hash, [9; 32]), &chain).unwrap(),
        Checkpoint::Differs { slot: 8, .. }
    ));
    assert!(matches!(
        compare_checkpoint(&state(genesis, 8, at(7).0, root), &chain).unwrap(),
        Checkpoint::Differs { slot: 8, .. }
    ));
    // A block this node hasn't reached, and one whose header it no longer holds.
    assert_eq!(
        compare_checkpoint(&state(genesis, 11, hash, root), &chain).unwrap(),
        Checkpoint::OutOfReach { slot: 11 }
    );
    assert_eq!(
        compare_checkpoint(&state(genesis, 2, hash, root), &chain).unwrap(),
        Checkpoint::OutOfReach { slot: 2 }
    );
    // Registered for another chain.
    let other = compare_checkpoint(&state([3; 32], 8, hash, root), &chain)
        .unwrap_err()
        .to_string();
    assert!(
        other.contains("is registered for the chain with genesis"),
        "{other}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_follower_runs_each_answer_again_and_stops_at_a_wrong_one() {
    use neuron_sequencer::lane::{conversation_address, instruction, Sampling};
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("follow-lane");
    let config = lane_genesis_config(&dir, &blob, neuron_node::config::GenesisLane::default());
    // No snapshots: the follower starts from genesis, so it replays the block with the answer.
    let options = NodeOptions {
        upgrades: LANE,
        ..options(&dir)
    };
    let node = Arc::new(Node::open(options, Some(&config), Some(faucet())).unwrap());
    let addr = serve(node.clone()).await;
    node.produce_block(GENESIS + 1);

    // A question, and blocks until its answer is in one.
    let alice = alice();
    let (conv, _) = conversation_address(&alice.pubkey(), 1);
    let ixs = [
        instruction::open(
            &alice.pubkey(),
            &lane_model(),
            1,
            64,
            Sampling::default(),
            0,
        ),
        instruction::add(&alice.pubkey(), &conv, &[1]),
        instruction::ask(&alice.pubkey(), &conv, &lane_model(), 20, u64::MAX),
    ];
    let bh = node.chain().rollup.latest_blockhash();
    node.submit(Transaction::new_signed_with_payer(
        &ixs,
        Some(&alice.pubkey()),
        &[&alice],
        bh,
    ))
    .unwrap();
    let mut t = GENESIS + 2;
    let (answered, answer) = loop {
        let b = node.produce_block(t);
        t += 1;
        if let Some(answer) = b.lane.answers.first() {
            break (b.slot, answer.clone());
        }
        assert!(t < GENESIS + 2_000, "no answer");
        tokio::time::sleep(Duration::from_millis(5)).await;
    };
    node.produce_block(t);
    node.wait_for_upkeep();

    // Followed directly, the follower runs the answer itself and ends at the same block.
    let all = |options: FollowOptions| FollowOptions {
        lane: LaneConfig {
            check_answers: Share::All,
            ..Default::default()
        },
        ..options
    };
    let mut follower = Follower::open(&all(follow_options(format!("http://{addr}"), &dir)))
        .await
        .unwrap();
    assert!(follower.node.chain().checks_answers());
    follow_to(&mut follower, t as u64 - GENESIS as u64).await;
    assert_eq!(tip(&follower.node), tip(&node));
    let run = follower.node.chain().answers_run();
    assert_eq!(run.answers, 1);
    assert!(run.positions > 1, "{run:?}");
    // Its report is version 3 and says it saw one answer from genesis on, and ran it.
    let report = follower.report(None).verify().unwrap();
    assert_eq!(
        (report.v, report.answers),
        (
            3,
            Some(AnswersChecked::Counted {
                mode: AnswersMode::All,
                from: Some(0),
                seen: 1,
                run: 1,
                taken: None,
                recorded: vec![],
            })
        )
    );
    drop(follower);

    // A follower whose machine has no room for the model takes its answers as recorded, reaches
    // the same block, and its report is version 4: it names the model and counts its answer
    // apart, so the answers it counts as seen are the ones it runs, every one of them.
    let mut follower = Follower::open(&FollowOptions {
        data_dir: dir.join("follower-no-room"),
        ..all(follow_options(format!("http://{addr}"), &dir))
    })
    .await
    .unwrap();
    follower.node.chain().fake_free_memory(1);
    follow_to(&mut follower, t as u64 - GENESIS as u64).await;
    assert_eq!(tip(&follower.node), tip(&node));
    assert_eq!(follower.node.chain().answers_run().answers, 0);
    assert_eq!(follower.node.chain().taken_as_recorded(), [lane_model()]);
    let report = follower.report(None).verify().unwrap();
    assert_eq!(
        (report.v, report.answers),
        (
            4,
            Some(AnswersChecked::Counted {
                mode: AnswersMode::All,
                from: Some(0),
                seen: 0,
                run: 0,
                taken: Some(1),
                recorded: vec![lane_model().to_string()],
            })
        )
    );
    drop(follower);

    // A follower that takes the answers as recorded reaches the same block, runs none, and its
    // reports say so.
    let trusting = |name: &str| FollowOptions {
        lane: LaneConfig {
            trust_answers: true,
            ..Default::default()
        },
        data_dir: dir.join(name),
        ..follow_options(format!("http://{addr}"), &dir)
    };
    let mut follower = Follower::open(&trusting("follower-trusting"))
        .await
        .unwrap();
    assert!(!follower.node.chain().checks_answers());
    follow_to(&mut follower, t as u64 - GENESIS as u64).await;
    assert_eq!(tip(&follower.node), tip(&node));
    assert_eq!(follower.node.chain().answers_run().answers, 0);
    let report = follower.report(None).verify().unwrap();
    assert_eq!(
        (report.v, report.answers),
        (
            3,
            Some(AnswersChecked::Counted {
                mode: AnswersMode::None,
                from: None,
                seen: 1,
                run: 0,
                taken: None,
                recorded: vec![],
            })
        )
    );
    drop(follower);

    // Started again in the same data dir, running the answers: it can only speak for the
    // answers after where it is now, and says so even after a restart.
    let at = tip(&node).0;
    let again = FollowOptions {
        lane: Default::default(),
        ..trusting("follower-trusting")
    };
    let follower = Follower::open(&again).await.unwrap();
    assert_eq!(
        follower.report(None).verify().unwrap().answers,
        Some(AnswersChecked::Counted {
            mode: AnswersMode::Picked,
            from: Some(at),
            seen: 0,
            run: 0,
            taken: None,
            recorded: vec![],
        })
    );
    drop(follower);
    let follower = Follower::open(&again).await.unwrap();
    assert_eq!(
        follower.report(None).verify().unwrap().answers,
        Some(AnswersChecked::Counted {
            mode: AnswersMode::Picked,
            from: Some(at),
            seen: 0,
            run: 0,
            taken: None,
            recorded: vec![],
        })
    );
    drop(follower);

    // A node that checks a share holds the answer it picked until its conversation is quiet: a
    // block twenty minutes later runs it, and its report says how many it ran only in coarse steps.
    let nearly = |name: &str| FollowOptions {
        lane: LaneConfig {
            check_answers: Share::Of(u32::MAX - 1, u32::MAX),
            ..Default::default()
        },
        data_dir: dir.join(name),
        ..follow_options(format!("http://{addr}"), &dir)
    };
    let mut follower = Follower::open(&nearly("follower-held")).await.unwrap();
    follow_to(&mut follower, t as u64 - GENESIS as u64).await;
    assert_eq!(
        (
            follower.node.chain().pending_answers(),
            follower.node.chain().answers_run().answers
        ),
        (1, 0)
    );
    node.produce_block(t + 1_200);
    node.wait_for_upkeep();
    let late = t as u64 - GENESIS as u64 + 1;
    follow_to(&mut follower, late).await;
    assert_eq!(
        (
            follower.node.chain().pending_answers(),
            follower.node.chain().answers_run().answers
        ),
        (0, 1)
    );
    let report = follower.report(None).verify().unwrap();
    assert_eq!(
        report.answers,
        Some(AnswersChecked::Counted {
            mode: AnswersMode::Picked,
            from: Some(0),
            seen: 1,
            run: 0,
            taken: None,
            recorded: vec![],
        })
    );
    drop(follower);

    // The same, on a machine whose model isn't the chain's: the stop names the answer, the first
    // word that differs and the block that held it, and the report says so.
    let mut follower = Follower::open(&nearly("follower-wrong-model"))
        .await
        .unwrap();
    let genesis = neuron_node::genesis::Genesis::load(&dir.join("follower-wrong-model"))
        .unwrap()
        .unwrap();
    let file = dir
        .join("follower-wrong-model")
        .join(&genesis.models[0].file);
    let mut bytes = std::fs::read(&file).unwrap();
    let (from, to) = (bytes.len() / 2, bytes.len() * 3 / 4);
    for byte in &mut bytes[from..to] {
        *byte ^= 0x01;
    }
    std::fs::write(&file, bytes).unwrap();
    let d = loop {
        match follower.step(Duration::ZERO).await {
            Err(FollowError::Disagrees(d)) => break d,
            Ok(_) => assert!(
                follower.node.chain().slot() < late,
                "a model that isn't the chain's wasn't caught"
            ),
            Err(e) => panic!("{e}"),
        }
    };
    assert_eq!(d.slot, answered);
    assert!(
        d.details.iter().any(|d| d.said.contains("; word ")),
        "{:?}",
        d.details
    );
    let report = follower.report(Some(&d)).verify().unwrap();
    assert_eq!(report.disagrees.unwrap().slot, answered);
    drop(follower);

    // Through a node that changes one token of the answer: the follower stops at that block,
    // having run the answer and found another one.
    let lying = tampering(
        addr,
        Arc::new(move |record: &mut BlockRecord| {
            if record.slot == answered {
                record.answers[0].tokens[2] ^= 1;
            }
        }),
    )
    .await;
    let options = all(FollowOptions {
        data_dir: dir.join("follower-lied-to"),
        ..follow_options(format!("http://{lying}"), &dir)
    });
    let mut follower = Follower::open(&options).await.unwrap();
    let disagreement = loop {
        match follower.step(Duration::ZERO).await {
            Err(FollowError::Disagrees(d)) => break d,
            Ok(_) => assert!(
                follower.node.chain().slot() < answered,
                "went past the wrong answer"
            ),
            Err(e) => panic!("{e}"),
        }
    };
    assert_eq!(disagreement.slot, answered);
    assert!(
        disagreement
            .details
            .iter()
            .any(|d| d.said.contains("answer 0") && d.said.contains("first different token at 2")),
        "{:?}",
        disagreement.details
    );
    // The report of it: the block before agreed, with every answer run again, and this one didn't.
    let report = follower.report(Some(&disagreement)).verify().unwrap();
    assert_eq!((report.v, report.slot), (5, answered - 1));
    assert_eq!(
        report.answers,
        Some(AnswersChecked::Counted {
            mode: AnswersMode::All,
            from: Some(0),
            seen: 0,
            run: 0,
            taken: None,
            recorded: vec![],
        })
    );
    let told = serde_json::to_value(report.disagrees.unwrap()).unwrap();
    let conversation = answer.conversation.to_string();
    let request_slot = answer.request_slot;
    let word = answer.tokens[2];
    assert_eq!(
        told,
        json!({"slot": answered, "parts": [{"what": "answer", "index": 0, "conversation": conversation, "requestSlot": request_slot, "at": 2, "recorded": word ^ 1, "ran": word}]})
    );
    drop(follower);

    // The same words with another fingerprint: the work under them differs, and that stops
    // the follower too.
    let lying = tampering(
        addr,
        Arc::new(move |record: &mut BlockRecord| {
            if record.slot == answered {
                let f = &mut record.answers[0].fingerprint;
                let flipped = if f.starts_with('0') { "1" } else { "0" };
                f.replace_range(0..1, flipped);
            }
        }),
    )
    .await;
    let options = all(FollowOptions {
        data_dir: dir.join("follower-fingerprint"),
        ..follow_options(format!("http://{lying}"), &dir)
    });
    let mut follower = Follower::open(&options).await.unwrap();
    let disagreement = loop {
        match follower.step(Duration::ZERO).await {
            Err(FollowError::Disagrees(d)) => break d,
            Ok(_) => assert!(
                follower.node.chain().slot() < answered,
                "went past the wrong fingerprint"
            ),
            Err(e) => panic!("{e}"),
        }
    };
    assert_eq!(disagreement.slot, answered);
    assert!(
        disagreement
            .details
            .iter()
            .any(|d| d.said.contains("the same tokens, another fingerprint")),
        "{:?}",
        disagreement.details
    );
}

/// The settlement program's `RollupState` account, as Solana holds it, for chain id 1.
fn rollup_state(genesis: [u8; 32], slot: u64, blockhash: [u8; 32], root: [u8; 32]) -> Vec<u8> {
    let mut data = vec![0u8; RollupState::MIN_LEN];
    data[..8].copy_from_slice(&account_discriminator("RollupState"));
    data[72..80].copy_from_slice(&1u64.to_le_bytes());
    data[80..112].copy_from_slice(&genesis);
    data[112..120].copy_from_slice(&slot.to_le_bytes());
    data[120..152].copy_from_slice(&blockhash);
    data[152..184].copy_from_slice(&root);
    data
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chain_id_registered_for_another_chain_stops_the_follower() {
    let (dir, node, addr) = producer("follow-other-chain", |_| {}).await;
    grow(&node, 10);
    let (slot, blockhash, root) = {
        let chain = node.chain();
        let header = chain.header(chain.slot()).unwrap();
        (header.slot, header.blockhash.to_bytes(), header.state_root)
    };
    let genesis = node.chain().genesis_hash().to_bytes();
    let account = Arc::new(Mutex::new(rollup_state(genesis, slot, blockhash, root)));
    let solana = fake_solana(account.clone()).await;
    let options = FollowOptions {
        solana: Some(SolanaOptions {
            rpc_url: format!("http://{solana}"),
            chain_id: Some(1),
        }),
        ..follow_options(format!("http://{addr}"), &dir)
    };
    let mut follower = Follower::open(&options).await.unwrap();
    follow_to(&mut follower, slot).await;
    // Registered for this chain, the checkpoint matches: the stand-in answers as Solana does.
    assert_eq!(
        follower.check_solana().await.unwrap(),
        Some(Checkpoint::Matches { slot })
    );

    // The same chain id registered for another chain: the follower stops at its first look,
    // where it used to warn and carry on.
    *account.lock().unwrap() = rollup_state([3; 32], slot, blockhash, root);
    let outcome = tokio::time::timeout(
        Duration::from_secs(30),
        follower.run(std::future::pending()),
    )
    .await
    .expect("the follower stops");
    let stopped = format!("{:#}", outcome.expect_err("another chain stops it"));
    assert!(
        stopped.contains("is registered for the chain with genesis")
            && stopped.contains("--chain-id"),
        "{stopped}"
    );
}

/// A node between the follower and the producer that passes everything on, except that a
/// request for blocks gets about 100 KB of gzip that unzips to 100 MiB.
async fn zip_bomb(upstream: SocketAddr) -> SocketAddr {
    async fn pass(State(upstream): State<SocketAddr>, request: Request) -> Response {
        use std::io::Write;
        let path = request
            .uri()
            .path_and_query()
            .map(|p| p.as_str().to_string())
            .unwrap_or_default();
        if path.starts_with("/sync/blocks") {
            let mut zipped = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
            let lines = vec![b'\n'; 1 << 20];
            for _ in 0..100 {
                zipped.write_all(&lines).unwrap();
            }
            let headers = [
                (header::CONTENT_ENCODING, HeaderValue::from_static("gzip")),
                (
                    HeaderName::from_static(TIP_HEADER),
                    HeaderValue::from_static("1000"),
                ),
            ];
            return (headers, zipped.finish().unwrap()).into_response();
        }
        let response = reqwest::Client::new()
            .get(format!("http://{upstream}{path}"))
            .send()
            .await
            .unwrap();
        (
            StatusCode::from_u16(response.status().as_u16()).unwrap(),
            response.bytes().await.unwrap().to_vec(),
        )
            .into_response()
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let app = Router::new().fallback(pass).with_state(upstream);
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    addr
}

#[tokio::test(flavor = "multi_thread")]
async fn answers_bigger_than_a_neuron_node_sends_are_refused() {
    // A node whose /sync is 2 MiB: refused before anything is written.
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let big = listener.local_addr().unwrap();
    let app = Router::new().route(
        "/sync",
        axum::routing::get(|| async { vec![b' '; 2 << 20] }),
    );
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let dir = temp_dir("follow-big-info");
    let refused = format!(
        "{:#}",
        Follower::open(&follow_options(format!("http://{big}"), &dir))
            .await
            .err()
            .expect("refused")
    );
    assert!(refused.contains("larger than 1024 KB"), "{refused}");
    assert!(!dir.join("follower").join("genesis.json").exists());

    // Blocks that unzip to 100 MiB: refused once past 64 MiB, and nothing is applied.
    let (dir, node, addr) = producer("follow-zip-bomb", |_| {}).await;
    grow(&node, 6);
    let bomb = zip_bomb(addr).await;
    let mut follower = Follower::open(&follow_options(format!("http://{bomb}"), &dir))
        .await
        .unwrap();
    let before = follower.node.chain().slot();
    match follower.step(Duration::ZERO).await {
        Err(FollowError::Source(e)) => {
            assert!(format!("{e:#}").contains("larger than 65536 KB"), "{e:#}")
        }
        other => panic!("a zip bomb should be refused, got {other:?}"),
    }
    assert_eq!(follower.node.chain().slot(), before);
}
