//! The model lane on a running node (docs/model-lane.md, milestone 3): an Ask lands, the node's
//! engine writes the answer away from the block loop, a later block records it, and replay runs
//! it again. Uses stories260K (packages/model/scripts/fetch.sh) and the rollup build of the LLM program, which owns
//! the genesis model's accounts; skipped without the weights.

mod common;

use {
    common::*,
    neuron_llm_core::{host::generate_int, layout::Sampling as CoreSampling, matmul::Reference},
    neuron_node::{
        chain::replay_data_dir_checking,
        config::{GenesisConfig, GenesisLane, LaneConfig, StorageConfig},
        lane::{Answers, LaneEvent, Picker, Runner, Share},
        replay_data_dir, Node, NodeOptions,
    },
    neuron_sequencer::lane::{
        self, conversation_address, instruction, Conversation, Sampling, ENDED_LIMIT, ENDED_TURN,
    },
    serde_json::json,
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_transaction::Transaction,
    std::{
        path::PathBuf,
        time::{Duration, Instant},
    },
};

const READ: u64 = READ_PRICE;
const WRITE: u64 = WRITE_PRICE;
const CAPACITY: u32 = 96;

fn blob() -> Option<Vec<u8>> {
    stories260k()
}

fn model() -> Pubkey {
    lane_model()
}

fn lane_config(dir: &PathBuf, blob: &[u8], lane: GenesisLane) -> GenesisConfig {
    lane_genesis_config(dir, blob, lane)
}

fn lane_options(dir: &PathBuf) -> NodeOptions {
    NodeOptions {
        upgrades: LANE,
        ..options(dir)
    }
}

struct Chain {
    node: Node,
    t: i64,
}

impl Chain {
    fn block(&mut self) -> neuron_sequencer::Block {
        self.t += 1;
        self.node.produce_block(self.t)
    }

    #[track_caller]
    fn send(
        &mut self,
        signer: &Keypair,
        ixs: &[solana_instruction::Instruction],
    ) -> neuron_sequencer::Block {
        let bh = self.node.chain().rollup.latest_blockhash();
        self.node
            .submit(Transaction::new_signed_with_payer(
                ixs,
                Some(&signer.pubkey()),
                &[signer],
                bh,
            ))
            .unwrap();
        let block = self.block();
        assert!(
            block.transactions[0].status.is_ok(),
            "{:?}",
            block.transactions[0].logs
        );
        block
    }

    fn conversation(&self, key: &Pubkey) -> Conversation {
        Conversation::of(
            &self
                .node
                .chain()
                .rollup
                .get_account(key)
                .expect("the conversation"),
        )
        .expect("a conversation")
    }

    fn lamports(&self, key: &Pubkey) -> u64 {
        use solana_account::ReadableAccount;
        self.node
            .chain()
            .rollup
            .get_account(key)
            .map_or(0, |a| a.lamports())
    }

    /// Blocks until one records an answer (the engine runs beside the block loop).
    #[track_caller]
    fn until_answered(&mut self) -> neuron_sequencer::Block {
        let started = Instant::now();
        loop {
            let ready = self.node.lane().expect("a lane").has_ready();
            let block = self.block();
            if !block.lane.answers.is_empty() {
                return block;
            }
            assert!(
                !ready || !block.lane.answers.is_empty(),
                "a ready answer wasn't put in the block"
            );
            assert!(
                started.elapsed() < Duration::from_secs(60),
                "no answer after a minute"
            );
            std::thread::sleep(Duration::from_millis(5));
        }
    }
}

fn greedy() -> Sampling {
    Sampling::default()
}

#[test]
fn answers_are_written_recorded_charged_and_replayed() {
    let Some(blob) = blob() else { return };
    let dir = temp_dir("lane");
    let config = lane_config(
        &dir,
        &blob,
        GenesisLane {
            expiry_slots: 1_000,
            max_positions: 4_096,
            authority: None,
        },
    );
    let storage = StorageConfig {
        snapshot_every_slots: 1_000_000,
        snapshots_keep: 3,
        archive_max_bytes: 0,
    };
    let options = NodeOptions {
        storage: Some(storage),
        ..lane_options(&dir)
    };
    let node = Node::open(options.clone(), Some(&config), Some(faucet())).unwrap();
    let mut chain = Chain {
        node,
        t: GENESIS + 1,
    };
    chain.block();

    // The model's terms and the rules are genesis accounts.
    {
        let c = chain.node.chain();
        let terms = c
            .rollup
            .get_account(&lane::model_terms_address(&model()))
            .expect("terms");
        use solana_account::ReadableAccount;
        let terms = lane::ModelTerms::at(
            &lane::model_terms_address(&model()),
            terms.owner(),
            terms.data(),
        )
        .unwrap();
        assert_eq!(
            (terms.read_price, terms.write_price, terms.vocab, terms.bos),
            (READ, WRITE, 512, 1)
        );
        assert!(c.genesis.upgrades.model_lane == Some(0) && c.genesis.version == 3);
    }

    // Turn 1: open, add the BOS and ask, in one transaction.
    let alice = alice();
    let (conv, _) = conversation_address(&alice.pubkey(), 1);
    let ask = chain.send(
        &alice,
        &[
            instruction::open(&alice.pubkey(), &model(), 1, CAPACITY, greedy(), 0),
            instruction::add(&alice.pubkey(), &conv, &[1]),
            instruction::ask(&alice.pubkey(), &conv, &model(), 24, u64::MAX),
        ],
    );
    let c = chain.conversation(&conv);
    assert!(c.waiting && c.request_slot == ask.slot && c.held == READ + 24 * WRITE);
    let before = chain.lamports(&conv);

    let block = chain.until_answered();
    let a = block.lane.answers[0].clone();
    let reference = generate_int(
        &blob,
        &[1],
        CAPACITY as usize,
        CoreSampling::GREEDY,
        &mut Reference,
    )
    .tokens;
    assert_eq!(
        a.tokens[..],
        reference[..a.tokens.len()],
        "the lane's answer is the Step path's"
    );
    assert_eq!(a.tokens.len(), 24.min(reference.len()));
    assert_eq!(
        a.ended,
        if reference.len() > 24 {
            ENDED_LIMIT
        } else {
            ENDED_TURN
        }
    );
    assert_eq!(
        (a.positions_read, a.positions_written),
        (1, a.tokens.len() as u32)
    );
    let c = chain.conversation(&conv);
    assert!(!c.waiting);
    assert_eq!(c.tokens[1..], a.tokens[..]);
    assert_eq!(
        (c.answered, c.last_answer_slot, c.last_fingerprint),
        (c.tokens.len() as u32, block.slot, a.fingerprint)
    );
    // Charged for what it used, and the rest of the fee held is its balance.
    let charge = READ + a.tokens.len() as u64 * WRITE;
    assert_eq!(chain.lamports(&conv), before - charge);
    assert_eq!(
        c.balance(chain.lamports(&conv), lane::conversation_len(CAPACITY)),
        24 * WRITE + READ - charge
    );
    assert_ne!(block.lane_root, [0; 32]);

    // The RPC: the conversation, the block's lane work, the answer's trace.
    let got = result(&chain.node, "getConversation", json!([conv.to_string()]));
    assert_eq!(got["value"]["status"], "idle");
    assert_eq!(
        got["value"]["tokens"].as_array().unwrap().len(),
        c.tokens.len()
    );
    assert!(
        got["value"]["text"].as_str().is_some_and(|t| !t.is_empty()),
        "{got}"
    );
    let b = result(
        &chain.node,
        "getBlock",
        json!([block.slot, {"transactionDetails": "none"}]),
    );
    assert_eq!(b["neuron"]["laneRoot"], hex::encode(block.lane_root));
    assert_eq!(
        b["neuron"]["answers"][0]["fingerprint"],
        hex::encode(a.fingerprint)
    );
    assert_eq!(
        b["neuron"]["answers"][0]["tokens"]
            .as_array()
            .unwrap()
            .len(),
        a.tokens.len()
    );
    let trace = result(
        &chain.node,
        "getAnswerTrace",
        json!([conv.to_string(), ask.slot]),
    );
    let steps = trace["steps"].as_array().unwrap();
    assert_eq!(
        steps.last().unwrap()["fingerprint"],
        hex::encode(a.fingerprint)
    );
    assert_eq!(
        steps.iter().filter(|s| s["written"] == true).count(),
        a.tokens.len()
    );
    assert_eq!(
        result(&chain.node, "getLaneQueue", json!([]))["value"],
        json!([])
    );

    // Turn 2: more words after the answer, read from the engine's kept session. A greedy
    // continuation is the Step path's from all the words so far.
    let more = [reference[0], reference[1]];
    let ask2 = chain.send(
        &alice,
        &[
            instruction::add(&alice.pubkey(), &conv, &more),
            instruction::ask(&alice.pubkey(), &conv, &model(), 10, u64::MAX),
        ],
    );
    let c2 = chain.conversation(&conv);
    assert_eq!(
        c2.read,
        more.len() as u32,
        "an Ask pays to read only the words since the last answer"
    );
    // The balance pays first: the held fee came out of it.
    assert_eq!(c2.held, 2 * READ + 10 * WRITE);
    let a2 = chain.until_answered().lane.answers[0].clone();
    assert_eq!(a2.request_slot, ask2.slot);
    assert_eq!(
        chain.node.lane_runner().unwrap().sessions(),
        (1, 1),
        "turn 2 carried on turn 1's session"
    );
    let prompt = c2.tokens.clone();
    let reference2 = generate_int(
        &blob,
        &prompt,
        CAPACITY as usize,
        CoreSampling::GREEDY,
        &mut Reference,
    )
    .tokens;
    assert_eq!(a2.tokens[..], reference2[..a2.tokens.len()]);

    // A sampled conversation: the same draws as a session seeded the same way.
    let (conv3, _) = conversation_address(&alice.pubkey(), 2);
    let warm = Sampling {
        temp_q16: 52_429,
        min_p_q16: 3_277,
        repeat_q16: 0,
        repeat_window: 0,
    };
    chain.send(
        &alice,
        &[
            instruction::open(&alice.pubkey(), &model(), 2, CAPACITY, warm, 42),
            instruction::add(&alice.pubkey(), &conv3, &[1]),
            instruction::ask(&alice.pubkey(), &conv3, &model(), 30, u64::MAX),
        ],
    );
    let a3 = chain.until_answered().lane.answers[0].clone();
    let sampled = generate_int(
        &blob,
        &[1],
        CAPACITY as usize,
        CoreSampling {
            temp_q16: 52_429,
            min_p_q16: 3_277,
            seed: 42,
        },
        &mut Reference,
    )
    .tokens;
    assert_eq!(a3.tokens[..], sampled[..a3.tokens.len()]);
    let tip = {
        let c = chain.node.chain();
        (
            c.slot(),
            c.tip().blockhash,
            c.rollup.state_root(),
            c.tip().lane_root,
        )
    };
    assert_ne!(tip.3, [0; 32], "the tip is the block with the last answer");
    drop(chain);

    // Replay runs every answer again, on an engine of its own.
    let replayed = replay_data_dir(&dir.join("data"), |_| {}).unwrap();
    assert!(replayed.chain.checks_answers());
    assert_eq!(
        (
            replayed.chain.slot(),
            replayed.chain.tip().blockhash,
            replayed.chain.rollup.state_root(),
            replayed.chain.tip().lane_root
        ),
        tip
    );

    // A wrong answer in the log: replay catches it by running the answer again...
    let log = dir.join("data/blocks.jsonl");
    let original = std::fs::read_to_string(&log).unwrap();
    let token = a.tokens[3];
    let tampered = original.replacen(
        &format!(
            "\"tokens\":[{}",
            a.tokens
                .iter()
                .map(|t| t.to_string())
                .collect::<Vec<_>>()
                .join(",")
        ),
        &format!("\"tokens\":[{}", {
            let mut t = a.tokens.clone();
            t[3] = (token + 1) % 512;
            t.iter()
                .map(|t| t.to_string())
                .collect::<Vec<_>>()
                .join(",")
        }),
        1,
    );
    assert_ne!(tampered, original);
    std::fs::write(&log, &tampered).unwrap();
    let err = replay_data_dir(&dir.join("data"), |_| {})
        .err()
        .expect("a wrong answer");
    let text = format!("{err:#}");
    assert!(
        text.contains("answer 0") && text.contains("first different token at 3"),
        "{text}"
    );
    // ...and a node that trusts answers only by the block hash, which commits to the answer.
    let err = replay_data_dir_checking(&dir.join("data"), None, None, Some(Answers::Trust), |_| {})
        .err()
        .expect("a wrong answer");
    let text = format!("{err:#}");
    assert!(
        text.contains("blockhash") && !text.contains("answer 0"),
        "{text}"
    );

    // A wrong fingerprint, with the block hash out of the way: only running the answer sees it.
    let fp = hex::encode(a.fingerprint);
    std::fs::write(&log, original.replacen(&fp, &hex::encode([7u8; 32]), 1)).unwrap();
    let err = replay_data_dir(&dir.join("data"), |_| {})
        .err()
        .expect("a wrong fingerprint");
    assert!(format!("{err:#}").contains("answer 0"), "{err:#}");
    std::fs::write(&log, &original).unwrap();

    // A snapshot whose tip has lane work keeps its lane root, and a restart restores from it.
    let node = Node::open(options.clone(), None, Some(faucet())).unwrap();
    assert_eq!(node.save_snapshot().unwrap(), Some(tip.0));
    drop(node);
    let node = Node::open(options, None, Some(faucet())).unwrap();
    let c = node.chain();
    assert_eq!(
        (
            c.slot(),
            c.tip().blockhash,
            c.rollup.state_root(),
            c.tip().lane_root
        ),
        tip
    );
}

#[test]
fn a_restart_finds_waiting_requests_and_a_stalled_one_expires_refunded() {
    let Some(blob) = blob() else { return };
    let dir = temp_dir("lane-restart");
    let config = lane_config(
        &dir,
        &blob,
        GenesisLane {
            expiry_slots: 4,
            max_positions: 4_096,
            authority: None,
        },
    );
    let node = Node::open(lane_options(&dir), Some(&config), Some(faucet())).unwrap();
    // Its engine stopped, so the Ask waits.
    node.lane().unwrap().stop();
    let mut chain = Chain {
        node,
        t: GENESIS + 1,
    };
    chain.block();
    let alice = alice();
    let (conv, _) = conversation_address(&alice.pubkey(), 7);
    let ask = chain.send(
        &alice,
        &[
            instruction::open(&alice.pubkey(), &model(), 7, CAPACITY, greedy(), 0),
            instruction::add(&alice.pubkey(), &conv, &[1]),
            instruction::ask(&alice.pubkey(), &conv, &model(), 12, u64::MAX),
        ],
    );
    let queue = result(&chain.node, "getLaneQueue", json!([]));
    assert_eq!(queue["value"][0]["conversation"], conv.to_string());
    assert_eq!(queue["value"][0]["status"], "queued");
    drop(chain);

    // A restart scans the chain for waiting requests and answers them.
    let node = Node::open(lane_options(&dir), None, Some(faucet())).unwrap();
    let mut chain = Chain {
        node,
        t: GENESIS + 100,
    };
    // No block is made until the answer is ready, or a slow machine lets the request expire.
    let started = Instant::now();
    while !chain.node.lane().unwrap().has_ready() {
        assert!(started.elapsed() < Duration::from_secs(60), "no answer");
        std::thread::sleep(Duration::from_millis(5));
    }
    let a = chain.until_answered().lane.answers[0].clone();
    assert_eq!((a.conversation, a.request_slot), (conv, ask.slot));

    // Another Ask, with the engine stopped again: after the rules' 4 slots it is expired and
    // its whole fee held goes back to the balance.
    chain.node.lane().unwrap().stop();
    let balance = |chain: &Chain| {
        chain
            .conversation(&conv)
            .balance(chain.lamports(&conv), lane::conversation_len(CAPACITY))
    };
    let before = balance(&chain);
    let ask = chain.send(
        &alice,
        &[
            instruction::add(&alice.pubkey(), &conv, &[2]),
            instruction::ask(&alice.pubkey(), &conv, &model(), 5, u64::MAX),
        ],
    );
    let held = chain.conversation(&conv).held;
    assert_eq!(held, READ + 5 * WRITE);
    let lamports = chain.lamports(&conv);
    let mut expired_at = None;
    for _ in 0..6 {
        let block = chain.block();
        if let Some(e) = block.lane.expired.first() {
            assert_eq!((e.conversation, e.request_slot), (conv, ask.slot));
            expired_at = Some(block.slot);
            break;
        }
    }
    assert_eq!(expired_at, Some(ask.slot + 4));
    let c = chain.conversation(&conv);
    assert!(!c.waiting && c.held == 0);
    assert_eq!(chain.lamports(&conv), lamports, "nothing charged");
    // The balance paid what it could of the fee, the owner the rest; all of it is the balance now.
    assert_eq!(
        balance(&chain),
        before.max(held),
        "the fee it held is the balance again"
    );
    assert_eq!(
        result(&chain.node, "getLaneQueue", json!([]))["value"],
        json!([])
    );
    drop(chain);
    // Replay agrees, expiry included.
    replay_data_dir(&dir.join("data"), |_| {}).unwrap();
}

#[test]
fn prices_and_rules_need_the_lane() {
    let Some(blob) = blob() else { return };
    let other = temp_dir("lane-prices");
    let config = lane_config(&other, &blob, GenesisLane::default());
    let err = Node::open(options(&other), Some(&config), Some(faucet()))
        .err()
        .expect("refused")
        .to_string();
    assert!(err.contains("model_lane"), "{err}");
}

#[tokio::test(flavor = "multi_thread")]
async fn lane_subscribe_streams_the_tokens_then_the_answer() {
    use {
        futures_util::{SinkExt, StreamExt},
        neuron_node::server::{self, Listeners},
        tokio_tungstenite::tungstenite::Message as WsMessage,
    };
    let Some(blob) = blob() else { return };
    let dir = temp_dir("lane-ws");
    let config = lane_config(&dir, &blob, GenesisLane::default());
    let node =
        std::sync::Arc::new(Node::open(lane_options(&dir), Some(&config), Some(faucet())).unwrap());
    node.produce_block(GENESIS + 1);
    let listeners = Listeners::bind("127.0.0.1:0".parse().unwrap())
        .await
        .unwrap();
    let port = listeners.http.local_addr().unwrap().port();
    tokio::spawn(server::serve(
        node.clone(),
        listeners,
        std::future::pending(),
    ));
    let (mut ws, _) = tokio_tungstenite::connect_async(format!("ws://127.0.0.1:{}", port + 1))
        .await
        .unwrap();
    async fn next(
        ws: &mut (impl StreamExt<Item = Result<WsMessage, tokio_tungstenite::tungstenite::Error>>
                  + Unpin),
    ) -> serde_json::Value {
        loop {
            let msg = tokio::time::timeout(Duration::from_secs(30), ws.next())
                .await
                .expect("ws message")
                .unwrap()
                .unwrap();
            if let WsMessage::Text(t) = msg {
                return serde_json::from_str(&t).unwrap();
            }
        }
    }

    // Subscribe to the conversation before it exists: its address follows from the owner and id.
    let alice = alice();
    let (conv, _) = conversation_address(&alice.pubkey(), 3);
    ws.send(WsMessage::text(
        json!({"jsonrpc": "2.0", "id": 1, "method": "laneSubscribe", "params": [conv.to_string()]})
            .to_string(),
    ))
    .await
    .unwrap();
    let sub = next(&mut ws).await["result"]
        .as_u64()
        .expect("a subscription id");

    let ixs = [
        instruction::open(&alice.pubkey(), &model(), 3, CAPACITY, greedy(), 0),
        instruction::add(&alice.pubkey(), &conv, &[1]),
        instruction::ask(&alice.pubkey(), &conv, &model(), 16, u64::MAX),
    ];
    let bh = node.chain().rollup.latest_blockhash();
    node.submit(Transaction::new_signed_with_payer(
        &ixs,
        Some(&alice.pubkey()),
        &[&alice],
        bh,
    ))
    .unwrap();
    let ask = node.produce_block(GENESIS + 2);
    assert!(ask.transactions[0].status.is_ok());

    // The tokens arrive as the engine writes them, not on chain yet.
    let mut streamed = Vec::new();
    while streamed.len() < 16 {
        let note = next(&mut ws).await;
        assert_eq!(
            (
                note["method"].as_str(),
                note["params"]["subscription"].as_u64()
            ),
            (Some("laneNotification"), Some(sub))
        );
        let v = &note["params"]["result"]["value"];
        assert_eq!(
            (
                v["kind"].as_str(),
                v["onChain"].as_bool(),
                v["index"].as_u64()
            ),
            (Some("token"), Some(false), Some(streamed.len() as u64)),
            "{note}"
        );
        streamed.push(v["token"].as_u64().unwrap() as u32);
    }
    // Then the answer, once a block holds it.
    let mut t = GENESIS + 3;
    let block = loop {
        let b = node.produce_block(t);
        t += 1;
        if !b.lane.answers.is_empty() {
            break b;
        }
        tokio::time::sleep(Duration::from_millis(5)).await;
    };
    let note = next(&mut ws).await;
    let v = &note["params"]["result"]["value"];
    assert_eq!(
        (
            v["kind"].as_str(),
            v["onChain"].as_bool(),
            v["slot"].as_u64(),
            v["requestSlot"].as_u64()
        ),
        (Some("answer"), Some(true), Some(block.slot), Some(ask.slot))
    );
    assert_eq!(v["tokens"], json!(streamed));
    assert_eq!(block.lane.answers[0].tokens, streamed);
}

/// Opens `node` on a new chain where the lane keeps the copies `cards` names, asks `n` questions
/// in one block, and waits for every answer.
fn ask_many(name: &str, blob: &[u8], cards: &str, n: u64) -> (PathBuf, Vec<u64>) {
    let lane = LaneConfig {
        cards: Some(cards.into()),
        ..Default::default()
    };
    let (dir, ran, _) = ask_many_looked(name, blob, lane, n);
    (dir, ran)
}

/// [`ask_many`] with the lane's settings given, and what the node says of the answers read again
/// on a second card.
fn ask_many_looked(
    name: &str,
    blob: &[u8],
    lane: LaneConfig,
    n: u64,
) -> (PathBuf, Vec<u64>, neuron_node::lane::LookStatus) {
    let (dir, chain, _) = ask_many_on(name, blob, lane, None, n);
    let ran = chain.node.lane_runner().unwrap().ran(&model()).unwrap();
    let look = chain.node.lane().unwrap().look_status();
    (dir, ran, look)
}

const WARM: Sampling = Sampling {
    temp_q16: 60_000,
    min_p_q16: 2_000,
    repeat_q16: 0,
    repeat_window: 0,
};

/// A node on a new chain whose lane has `lane`'s settings and keeps `models` beside the genesis
/// model, each a copy of it.
fn chain_on(dir: &PathBuf, blob: &[u8], lane: LaneConfig, models: &[Pubkey]) -> Chain {
    let mut config = lane_config(
        dir,
        blob,
        GenesisLane {
            expiry_slots: 100_000,
            max_positions: 4_096,
            authority: None,
        },
    );
    for address in models {
        let mut copy = config.models[0].clone();
        copy.address = address.to_string();
        config.models.push(copy);
    }
    let options = NodeOptions {
        lane,
        ..lane_options(dir)
    };
    let node = Node::open(options, Some(&config), Some(faucet())).unwrap();
    let mut chain = Chain {
        node,
        t: GENESIS + 1,
    };
    chain.block();
    chain
}

/// Questions `ids` in one block, each in a conversation of its own.
fn ask_each(chain: &mut Chain, ids: std::ops::Range<u64>) -> Vec<Pubkey> {
    let alice = alice();
    let bh = chain.node.chain().rollup.latest_blockhash();
    let mut keys = vec![];
    for i in ids {
        let (conv, _) = conversation_address(&alice.pubkey(), i);
        let ixs = [
            instruction::open(&alice.pubkey(), &model(), i, CAPACITY, WARM, 1_000 + i),
            instruction::add(&alice.pubkey(), &conv, &[1, 300 + i as u32]),
            instruction::ask(
                &alice.pubkey(),
                &conv,
                &model(),
                20 + (i as u32 * 7) % 40,
                u64::MAX,
            ),
        ];
        chain
            .node
            .submit(Transaction::new_signed_with_payer(
                &ixs,
                Some(&alice.pubkey()),
                &[&alice],
                bh,
            ))
            .unwrap();
        keys.push(conv);
    }
    let block = chain.block();
    assert!(
        block.transactions.len() == keys.len()
            && block.transactions.iter().all(|t| t.status.is_ok())
    );
    keys
}

/// Makes blocks until `n` answers are recorded, and gives them by conversation.
fn until_n_answered(
    chain: &mut Chain,
    n: usize,
) -> std::collections::HashMap<Pubkey, lane::Answer> {
    let mut answers = std::collections::HashMap::new();
    while answers.len() < n {
        for a in chain.until_answered().lane.answers {
            answers.insert(a.conversation, a);
        }
    }
    answers
}

/// [`ask_many_looked`] where `faulty` is a card and how many answers it writes wrong, and the
/// chain kept running.
fn ask_many_on(
    name: &str,
    blob: &[u8],
    lane: LaneConfig,
    faulty: Option<(usize, u32)>,
    n: u64,
) -> (PathBuf, Chain, Vec<Pubkey>) {
    let dir = temp_dir(name);
    let mut chain = chain_on(&dir, blob, lane, &[]);
    if let Some((card, answers)) = faulty {
        chain
            .node
            .lane_runner()
            .unwrap()
            .fake_wrong_writes_on(card, answers);
    }
    let mut events = chain.node.lane().unwrap().subscribe();
    let keys = ask_each(&mut chain, 0..n);
    let answers = until_n_answered(&mut chain, n as usize);
    let mut streamed = std::collections::HashMap::<Pubkey, Vec<u32>>::new();
    while let Ok(e) = events.try_recv() {
        if let LaneEvent::Token {
            conversation,
            index,
            token,
            ..
        } = &*e
        {
            let words = streamed.entry(*conversation).or_default();
            assert_eq!(
                *index as usize,
                words.len(),
                "a word of {conversation} out of turn"
            );
            words.push(*token);
        }
    }
    // Whichever copy wrote it, an answer is the Step path's, and its words were streamed to its
    // own conversation.
    for (i, key) in keys.iter().enumerate() {
        let sampling = CoreSampling {
            temp_q16: WARM.temp_q16,
            min_p_q16: WARM.min_p_q16,
            seed: 1_000 + i as u64,
        };
        let want = generate_int(
            blob,
            &[1, 300 + i as u32],
            CAPACITY as usize,
            sampling,
            &mut Reference,
        )
        .tokens;
        let got = &answers[key].tokens;
        assert!(
            got[..] == want[..got.len()] && !got.is_empty(),
            "answer {i}"
        );
        assert_eq!(&streamed[key], got, "answer {i} as it was streamed");
    }
    (dir, chain, keys)
}

fn looking(cards: &str, idle: Share, busy: Share) -> LaneConfig {
    LaneConfig {
        cards: Some(cards.into()),
        second_look_idle: idle,
        second_look_busy: busy,
        ..Default::default()
    }
}

/// With both shares at every answer, each answer two cards wrote is read again on a card other
/// than the writer's before its block, and none is wrong.
#[test]
fn every_answer_is_read_again_on_a_second_card_when_the_shares_are_all() {
    let Some(blob) = blob() else { return };
    let lane = looking("processor,processor", Share::All, Share::All);
    let (_, ran, look) = ask_many_looked("lane-look-all", &blob, lane, 30);
    assert_eq!(ran.iter().sum::<u64>(), 30);
    assert!(look.has_second_card);
    assert_eq!((look.numbers.read, look.numbers.wrong), (30, 0));
    assert!(look.numbers.out.is_empty());
}

/// One card writes a wrong word. The second look on the other card finds it: the answer isn't
/// recorded (every answer the blocks hold is the Step path's), its request is written again, and
/// the card that wrote it is taken out of use.
#[test]
fn a_card_that_writes_a_wrong_answer_is_caught_by_the_second_look_and_taken_out() {
    let Some(blob) = blob() else { return };
    let lane = looking("processor,processor", Share::All, Share::All);
    let (_, chain, _) = ask_many_on("lane-look-wrong", &blob, lane, Some((0, 1)), 12);
    let look = chain.node.lane().unwrap().look_status();
    assert_eq!(look.numbers.wrong, 1);
    assert_eq!(look.numbers.out, [0]);
    assert!(!look.has_second_card, "only card 1 is left");
    assert!(look.note.unwrap().contains("no longer read again"));
}

/// The request a card got wrong is written again from the start, and the next turn of every
/// conversation that card wrote starts anew too: nothing carries on from a session it kept.
#[test]
fn nothing_carries_on_from_a_session_the_card_taken_out_wrote() {
    let Some(blob) = blob() else { return };
    let lane = looking("processor,processor", Share::All, Share::All);
    let (_, mut chain, keys) = ask_many_on("lane-look-sessions", &blob, lane, Some((0, 1)), 12);
    let runner = chain.node.lane_runner().unwrap().clone();
    assert_eq!(chain.node.lane().unwrap().look_status().numbers.out, [0]);
    assert_eq!(
        runner.sessions(),
        (0, 13),
        "the request written wrong was written again from the start"
    );
    let by_the_other_card = runner.ran(&model()).unwrap()[1];
    let alice = alice();
    let bh = chain.node.chain().rollup.latest_blockhash();
    for conv in &keys {
        let ixs = [
            instruction::add(&alice.pubkey(), conv, &[2]),
            instruction::ask(&alice.pubkey(), conv, &model(), 5, u64::MAX),
        ];
        let tx = Transaction::new_signed_with_payer(&ixs, Some(&alice.pubkey()), &[&alice], bh);
        chain.node.submit(tx).unwrap();
    }
    assert!(chain.block().transactions.iter().all(|t| t.status.is_ok()));
    until_n_answered(&mut chain, keys.len());
    assert_eq!(
        runner.sessions(),
        (by_the_other_card, 13 + 12 - by_the_other_card),
        "only the conversations the card still in use wrote carried on"
    );
}

/// A card found wrong is taken out while another model is still being read from disk. Taking it
/// out waits for that model, and the blocks keep coming meanwhile.
#[test]
fn blocks_keep_coming_while_a_card_is_taken_out_during_a_model_load() {
    let Some(blob) = blob() else { return };
    const LOAD: Duration = Duration::from_secs(5);
    let loading = keypair(60).pubkey();
    let dir = temp_dir("lane-look-loading");
    let lane = looking("processor,processor", Share::All, Share::All);
    let mut chain = chain_on(&dir, &blob, lane, &[loading]);
    let runner = chain.node.lane_runner().unwrap().clone();
    runner.fake_wrong_writes_on(0, 1);
    runner.fake_slow_load(loading, LOAD);
    let load = {
        let runner = runner.clone();
        std::thread::spawn(move || runner.warm(&loading))
    };
    std::thread::sleep(Duration::from_millis(200));
    ask_each(&mut chain, 0..12);
    let (mut slowest, mut out_while_loading) = (Duration::ZERO, false);
    while !load.is_finished() {
        out_while_loading |= runner.is_taken_out(0);
        let started = Instant::now();
        chain.block();
        slowest = slowest.max(started.elapsed());
        std::thread::sleep(Duration::from_millis(5));
    }
    load.join().unwrap().unwrap();
    assert!(
        out_while_loading,
        "card 0 was found wrong while the other model was read"
    );
    assert!(
        slowest < Duration::from_secs(2),
        "a block took {slowest:?} while a model of {LOAD:?} was read"
    );
}

/// A share of none reads nothing again, and the answers still come.
#[test]
fn no_answer_is_read_again_when_the_shares_are_none() {
    let Some(blob) = blob() else { return };
    let lane = looking("processor,processor", Share::None, Share::None);
    let (_, ran, look) = ask_many_looked("lane-look-none", &blob, lane, 20);
    assert_eq!(ran.iter().sum::<u64>(), 20);
    assert!(look.has_second_card);
    assert_eq!(look.numbers.read, 0);
}

/// A node with one card works as it did, and says it has no second card to read on.
#[test]
fn a_node_with_one_card_has_no_second_card_to_read_on() {
    let Some(blob) = blob() else { return };
    let lane = looking("processor", Share::All, Share::All);
    let (_, ran, look) = ask_many_looked("lane-look-one", &blob, lane, 20);
    assert_eq!(ran.iter().sum::<u64>(), 20);
    assert!(!look.has_second_card);
    assert!(look.note.unwrap().contains("one card works"));
    assert_eq!((look.numbers.read, look.numbers.wrong), (0, 0));
}

/// A copy of the model on each of three places. They share the questions, and a node that
/// replays the chain checks the same answers with one copy or with several.
#[test]
fn several_copies_answer_at_once_and_replay_the_same() {
    let Some(blob) = blob() else { return };
    let (dir, ran) = ask_many("lane-copies", &blob, "processor,processor,processor", 60);
    assert_eq!((ran.len(), ran.iter().sum::<u64>()), (3, 60), "{ran:?}");
    assert!(
        ran.iter().filter(|&&n| n > 0).count() >= 2,
        "one copy ran everything: {ran:?}"
    );
    let one = replay_data_dir(&dir.join("data"), |_| {}).unwrap();
    assert_eq!(one.chain.answers_run().answers, 60);
    let genesis = neuron_node::genesis::Genesis::load(&dir.join("data"))
        .unwrap()
        .unwrap();
    let config = LaneConfig {
        cards: Some("processor,processor".into()),
        ..Default::default()
    };
    let runner = std::sync::Arc::new(Runner::new(&genesis, &dir.join("data"), config).unwrap());
    let two = replay_data_dir_checking(
        &dir.join("data"),
        None,
        None,
        Some(Answers::Run(runner.clone())),
        |_| {},
    )
    .unwrap();
    assert_eq!(two.chain.tip().blockhash, one.chain.tip().blockhash);
    assert_eq!(runner.ran(&model()).unwrap().iter().sum::<u64>(), 60);
}

fn pick(runner: &std::sync::Arc<Runner>, secret: u8, share: Share) -> Option<Answers> {
    Some(Answers::Pick {
        runner: runner.clone(),
        picker: Picker::new([secret; 32]),
        share,
    })
}

/// Every conversation but one in four billion: kept short of all so that picked answers are held.
const NEARLY_ALL: Share = Share::Of(u32::MAX - 1, u32::MAX);

fn runner_of(data: &std::path::Path) -> std::sync::Arc<Runner> {
    let genesis = neuron_node::genesis::Genesis::load(data).unwrap().unwrap();
    std::sync::Arc::new(Runner::new(&genesis, data, Default::default()).unwrap())
}

struct Checked {
    seen: u64,
    pending: usize,
    run_before: u64,
    picked: u64,
    run_after: u64,
    pending_after: usize,
}

fn check_a_share(data: &std::path::Path, answers: Option<Answers>) -> Checked {
    let mut replayed = replay_data_dir_checking(data, None, None, answers, |_| {}).unwrap();
    let before = replayed.chain.answers_run();
    let pending = replayed.chain.pending_answers();
    replayed.chain.check_pending().unwrap();
    Checked {
        seen: before.seen,
        pending,
        run_before: before.answers,
        picked: pending as u64 + before.answers,
        run_after: replayed.chain.answers_run().answers,
        pending_after: replayed.chain.pending_answers(),
    }
}

/// A node that checks a share sees every answer, holds the conversations its secret picks, and
/// runs them once they are due; every block still matches.
#[test]
fn a_node_that_checks_a_share_holds_the_conversations_it_picks_and_runs_them_later() {
    let Some(blob) = blob() else { return };
    let (dir, _) = ask_many("lane-picked", &blob, "processor", 60);
    let data = dir.join("data");
    let runner = runner_of(&data);
    let all = check_a_share(&data, pick(&runner, 1, NEARLY_ALL));
    assert_eq!(
        (all.seen, all.picked, all.run_after, all.pending_after),
        (60, 60, 60, 0)
    );
    assert!(all.pending > 0, "none were held: {} run", all.run_before);
    let few = check_a_share(&data, pick(&runner, 1, Share::Of(1, 1_000_000)));
    assert_eq!((few.seen, few.run_after), (60, few.picked));
    assert!(few.picked <= 2, "{}", few.picked);
    let half = check_a_share(&data, pick(&runner, 1, Share::Of(1, 2)));
    assert_eq!(
        (half.seen, half.run_after, half.pending_after),
        (60, half.picked, 0)
    );
    assert!((10..=50).contains(&half.picked), "{}", half.picked);
    let other = check_a_share(&data, pick(&runner, 2, Share::Of(1, 2)));
    assert_ne!(other.picked, 0);
    assert_eq!(
        check_a_share(&data, pick(&runner, 1, Share::Of(1, 2))).picked,
        half.picked
    );
}

/// A picked conversation waits until it has been quiet for ten minutes.
#[test]
fn a_picked_conversation_is_run_once_it_has_been_quiet_for_ten_minutes() {
    let Some(blob) = blob() else { return };
    let (dir, _) = ask_many("lane-quiet", &blob, "processor", 20);
    let data = dir.join("data");
    let runner = runner_of(&data);
    let mut replayed =
        replay_data_dir_checking(&data, None, None, pick(&runner, 1, NEARLY_ALL), |_| {}).unwrap();
    let last = replayed.chain.tip().unix_timestamp;
    let run = |chain: &neuron_node::Chain| chain.answers_run().answers;
    let held = replayed.chain.pending_answers() as u64;
    assert!(
        held > 0,
        "every answer was run before its conversation was quiet"
    );
    assert_eq!(run(&replayed.chain), 20 - held);
    replayed.chain.check_due(last + 598).unwrap();
    let waiting = replayed.chain.pending_answers() as u64;
    assert!(waiting > 0, "all were run before ten minutes");
    assert_eq!(run(&replayed.chain), 20 - waiting);
    replayed.chain.check_due(last + 1_200).unwrap();
    assert_eq!(
        (replayed.chain.pending_answers(), run(&replayed.chain)),
        (0, 20)
    );
}

/// Under `auto`, a node that is far behind picks fewer conversations than one that keeps up.
#[test]
fn auto_picks_fewer_conversations_the_further_behind_the_node_is() {
    let Some(blob) = blob() else { return };
    let (dir, _) = ask_many("lane-auto", &blob, "processor", 60);
    let data = dir.join("data");
    let runner = runner_of(&data);
    let held_at = |lag: u64| {
        let genesis = neuron_node::genesis::Genesis::load(&data).unwrap().unwrap();
        let mut chain = neuron_node::Chain::new(genesis, &data).unwrap();
        chain.set_answers(pick(&runner, 1, Share::Auto).unwrap());
        chain.set_lag(lag);
        let replayed = neuron_node::chain::replay_chain(chain, &data).unwrap();
        replayed.chain.pending_answers() as u64 + replayed.chain.answers_run().answers
    };
    assert_eq!(held_at(0), 60);
    let behind = held_at(400);
    assert!(behind < 15, "{behind}");
}

/// The pass over held conversations finds a changed word and names it.
#[test]
fn the_pass_over_a_held_conversation_names_the_first_word_that_differs() {
    let Some(blob) = blob() else { return };
    let (dir, _) = ask_many("lane-pass", &blob, "processor", 20);
    let data = dir.join("data");
    let runner = runner_of(&data);
    let replayed =
        replay_data_dir_checking(&data, None, None, pick(&runner, 1, NEARLY_ALL), |_| {}).unwrap();
    let held = replayed.chain.pending_held();
    let (runs, unread) = neuron_node::lane::runs(held.clone());
    assert!(unread.is_empty());
    let readings = runner.read_runs(&runs);
    assert!(readings
        .iter()
        .flatten()
        .all(|r| r.as_ref().unwrap().differs.is_none()));
    assert_eq!(readings.iter().map(Vec::len).sum::<usize>(), 20);

    let mut changed = held[held.iter().position(|h| h.answer.tokens.len() > 5).unwrap()].clone();
    changed.answer.tokens[3] = (changed.answer.tokens[3] + 1) % 512;
    let (runs, _) = neuron_node::lane::runs(vec![changed]);
    let reading = runner.read_runs(&runs).remove(0).remove(0).unwrap();
    let text = reading.differs.expect("a changed word").to_string();
    assert!(text.starts_with("word 4 is token"), "{text}");
}

/// Every answer is run as its block is replayed when the share is all of them (a node that keeps
/// up under `auto`), so nothing is held.
#[test]
fn a_node_that_checks_everything_runs_each_answer_as_its_block_comes() {
    let Some(blob) = blob() else { return };
    let (dir, _) = ask_many("lane-all-now", &blob, "processor", 20);
    let data = dir.join("data");
    let runner = runner_of(&data);
    let all = check_a_share(&data, pick(&runner, 1, Share::All));
    assert_eq!((all.seen, all.pending, all.run_before), (20, 0, 20));
}

/// What a node holds is bounded: past the cap the oldest conversations are run early.
#[test]
fn what_a_node_holds_is_capped_and_the_oldest_conversations_are_run_early() {
    let Some(blob) = blob() else { return };
    let (dir, _) = ask_many("lane-cap", &blob, "processor", 60);
    let data = dir.join("data");
    let runner = runner_of(&data);
    let genesis = neuron_node::genesis::Genesis::load(&data).unwrap().unwrap();
    let mut chain = neuron_node::Chain::new(genesis, &data).unwrap();
    chain.set_answers(pick(&runner, 1, NEARLY_ALL).unwrap());
    chain.set_held_cap(1_500);
    let mut replayed = neuron_node::chain::replay_chain(chain, &data).unwrap();
    let held = replayed.chain.pending_answers();
    assert!((1..=10).contains(&held), "{held}");
    assert!(replayed.chain.pending_bytes() <= 1_500);
    assert_eq!(replayed.chain.answers_run().answers, 60 - held as u64);
    replayed.chain.check_pending().unwrap();
    assert_eq!(replayed.chain.answers_run().answers, 60);
}

/// A node whose model is not the chain's catches the wrong answers, however late: the mismatch
/// is the block that held the answer, and it names the answer and the first word that differs.
#[test]
fn a_held_answer_the_model_does_not_write_stops_the_node_at_the_block_that_held_it() {
    let Some(blob) = blob() else { return };
    let (dir, _) = ask_many("lane-wrong-model", &blob, "processor", 30);
    let data = dir.join("data");
    let genesis = neuron_node::genesis::Genesis::load(&data).unwrap().unwrap();
    let other = dir.join("other-model");
    std::fs::create_dir_all(&other).unwrap();
    let mut changed = blob.clone();
    let (from, to) = (changed.len() / 2, changed.len() * 3 / 4);
    for byte in &mut changed[from..to] {
        *byte ^= 0x01;
    }
    let file = other.join(&genesis.models[0].file);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, changed).unwrap();
    let runner = std::sync::Arc::new(Runner::new(&genesis, &other, Default::default()).unwrap());
    let result = replay_data_dir_checking(&data, None, None, pick(&runner, 1, NEARLY_ALL), |_| {});
    let mismatch = match result {
        Err(e) => e
            .downcast_ref::<neuron_node::chain::Mismatch>()
            .cloned()
            .expect("a mismatch"),
        Ok(mut replayed) => replayed.chain.check_pending().expect_err("a wrong model"),
    };
    let text = mismatch.details.join("\n");
    assert!(text.contains("held in block"), "{text}");
    assert!(text.contains("; word "), "{text}");
    let held_in: u64 = text
        .split("held in block ")
        .nth(1)
        .and_then(|rest| rest.split(|c: char| !c.is_ascii_digit()).next())
        .and_then(|n| n.parse().ok())
        .unwrap();
    assert_eq!(mismatch.slot, held_in);
    let conversation = text
        .split("answer (")
        .nth(1)
        .and_then(|rest| rest.split(' ').next())
        .unwrap();
    let log = std::fs::read_to_string(data.join("blocks.jsonl")).unwrap();
    let block = log
        .lines()
        .map(|line| serde_json::from_str::<serde_json::Value>(line).unwrap())
        .find(|b| b["slot"] == mismatch.slot)
        .expect("the block that held it");
    let answered: Vec<&str> = block["answers"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["conversation"].as_str().unwrap())
        .collect();
    assert!(
        answered.contains(&conversation),
        "{conversation} in {answered:?}"
    );
}

/// Cards that aren't there stop the node when it starts, not when someone asks.
#[test]
fn a_list_of_cards_that_are_not_there_is_refused() {
    let Some(blob) = blob() else { return };
    for cards in ["99", "gpu", "processor,"] {
        let dir = temp_dir("lane-cards");
        let config = lane_config(&dir, &blob, GenesisLane::default());
        let options = NodeOptions {
            lane: LaneConfig {
                cards: Some(cards.into()),
                ..Default::default()
            },
            ..lane_options(&dir)
        };
        let err = Node::open(options, Some(&config), Some(faucet()))
            .err()
            .expect("refused")
            .to_string();
        assert!(err.contains(&format!("cards = {cards:?}")), "{err}");
    }
}

/// The machine's card twice beside the processor: two kinds of hardware writing one chain's
/// answers. Skipped without a card.
#[cfg(feature = "gpu")]
#[test]
fn cards_and_the_processor_write_one_chain() {
    let Some(blob) = blob() else { return };
    if neuron_llm_engine::pool::places_here("all").is_err() {
        return eprintln!("no graphics card; skipped");
    }
    let (dir, ran) = ask_many("lane-gpus", &blob, "0,0,processor", 60);
    assert_eq!((ran.len(), ran.iter().sum::<u64>()), (3, 60), "{ran:?}");
    assert_eq!(
        replay_data_dir(&dir.join("data"), |_| {})
            .unwrap()
            .chain
            .answers_run()
            .answers,
        60
    );
}
