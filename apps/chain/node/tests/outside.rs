//! Operators' machines writing answers for a node (docs/outside-cards.md): `neuron-node write`
//! against a local chain, with every answer read again on the node's own cards before a
//! block holds it. A machine that stops in the middle of a request, one that is late, and one
//! built to change a word. Uses stories260K (packages/model/scripts/fetch.sh); skipped without the weights.

mod card_reporting;
mod common;

use {
    axum::{
        extract::{Request as HttpRequest, State},
        http::StatusCode,
        response::{IntoResponse, Response},
        Router,
    },
    common::*,
    jiff::{SignedDuration, Timestamp},
    neuron_llm_core::{
        host::generate_int,
        layout::{Model, Sampling as CoreSampling},
        matmul::Reference,
    },
    neuron_llm_engine::{
        card_check::{OnClaimPick, OnPick, RunsModel},
        EngineError, Options, Pick, Reread, Stats, Text, Wrong,
    },
    neuron_node::{
        card_reports::{route, AnswerCards, Found, ANSWER_CARDS_FILE},
        config::{
            GenesisConfig, GenesisLane, GenesisModel, LaneConfig, OutsideConfig, UpgradesConfig,
        },
        follow::Source,
        genesis::Genesis,
        lane::{
            card_reference, Call, Differs, LaneEvent, ModelCopy, Operators, QueueEntry, Request,
            RunError, Runner, Taken,
        },
        link_words,
        memory::CardsMemory,
        outside::{
            CheckedRecord, Gate, Invite, Join, Link, Named, NotGated, Outside, Requests, SaidCards,
            Signed, Standing, Take, Unblock, ANSWERS, CARDS_FILE, GATE, GATE_FRESH_SECS, INVITE,
            INVITED_FILE, JOIN, KEY_HEADER, LINK, MAX_CARDS, MAX_CARD_BYTES, MAX_REQUESTS,
            REQUESTS, SIGNATURE_HEADER, STANDING_FILE, TAKE, TRIAL_ANSWERS, UNBLOCK,
        },
        replay_data_dir,
        server::{self, Listeners},
        wallet_words::WalletWords,
        write::{chain_models, AnswersFrom, CallError, Client, Pace, WriteOptions, Writer},
        Node, NodeOptions,
    },
    neuron_sequencer::lane::{
        conversation_address, instruction, Answer, Conversation, Sampling, ENDED_LIMIT, ENDED_TURN,
    },
    serde::Serialize,
    serde_json::{json, Value},
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_transaction::Transaction,
    std::{
        collections::HashMap,
        path::PathBuf,
        sync::{
            atomic::{AtomicUsize, Ordering::SeqCst},
            Arc,
        },
        time::{Duration, Instant},
    },
    tokio::sync::watch,
};

const CAPACITY: u32 = 96;
const SITE: &str = "https://neuronnetwork.dev";
const WARM: Sampling = Sampling {
    temp_q16: 60_000,
    min_p_q16: 2_000,
    repeat_q16: 0,
    repeat_window: 0,
};

/// Who may write for the node, with the settings' defaults but for `write_here`: the node's own
/// cards only read again, so every answer in these tests is an operator's unless a test says so.
fn outside(keys: &[&Keypair]) -> OutsideConfig {
    OutsideConfig {
        keys: keys.iter().map(|k| k.pubkey().to_string()).collect(),
        chances: 3,
        write_here: false,
        keep_owners: Vec::new(),
        job_ms: 30_000,
        word_ms: 500,
        follow_ms: 0,
        late_cut_pct: 25,
        late_floor_pct: 10,
        late_recover: 2,
        invite_key: None,
        gate_key: None,
        site: None,
        open: false,
    }
}

/// A chain with the model lane whose node is served over HTTP, and its blocks made by hand.
struct Net {
    dir: PathBuf,
    node: Arc<Node>,
    url: String,
    genesis: String,
    blob: Vec<u8>,
    t: i64,
    /// Each question's conversation.
    asked: HashMap<Pubkey, u64>,
}

impl Net {
    async fn open(name: &str, outside: Option<OutsideConfig>) -> Option<Net> {
        Net::open_with_models(name, outside, 0).await
    }

    async fn open_with_models(
        name: &str,
        outside: Option<OutsideConfig>,
        more: usize,
    ) -> Option<Net> {
        Net::open_as(name, outside, more, false, LaneConfig::default()).await
    }

    async fn open_levels(
        name: &str,
        outside: Option<OutsideConfig>,
        lane: LaneConfig,
    ) -> Option<Net> {
        Net::open_as(name, outside, 0, true, lane).await
    }

    async fn open_as(
        name: &str,
        outside: Option<OutsideConfig>,
        more: usize,
        levels: bool,
        lane: LaneConfig,
    ) -> Option<Net> {
        Net::open_edited(name, outside, levels, lane, |_, config| {
            for i in 0..more {
                let mut model = config.models[0].clone();
                model.address = other_model(i).to_string();
                config.models.push(model);
            }
        })
        .await
    }

    /// A chain whose genesis `edit` changes, given the chain's directory, before it starts.
    async fn open_edited(
        name: &str,
        outside: Option<OutsideConfig>,
        levels: bool,
        lane: LaneConfig,
        edit: impl FnOnce(&PathBuf, &mut GenesisConfig),
    ) -> Option<Net> {
        let blob = stories260k()?;
        let dir = temp_dir(name);
        let mut config = lane_genesis_config(
            &dir,
            &blob,
            GenesisLane {
                expiry_slots: 100_000,
                max_positions: 4_096,
                authority: None,
            },
        );
        edit(&dir, &mut config);
        let options = NodeOptions {
            upgrades: UpgradesConfig {
                answer_levels: levels,
                ..LANE
            },
            lane: LaneConfig { outside, ..lane },
            ..options(&dir)
        };
        let node = Arc::new(Node::open(options, Some(&config), Some(faucet())).unwrap());
        let addr = serve(node.clone()).await;
        let genesis = node.chain().genesis.genesis_blockhash.clone();
        let mut net = Net {
            dir,
            node,
            url: format!("http://{addr}"),
            genesis,
            blob,
            t: GENESIS + 1,
            asked: HashMap::new(),
        };
        net.block();
        Some(net)
    }

    fn block(&mut self) -> neuron_sequencer::Block {
        self.t += 1;
        self.node.produce_block(self.t)
    }

    /// What question `i` holds, how many words it asks for, and the seed it is sampled with.
    fn question(i: u64) -> ([u32; 2], u32, u64) {
        ([1, 300 + i as u32], 20 + (i as u32 * 7) % 40, 1_000 + i)
    }

    /// Questions `ids`, each in a conversation of its own, all in one block.
    fn ask(&mut self, ids: std::ops::Range<u64>) -> Vec<Pubkey> {
        self.ask_at(ids, None)
    }

    /// `ask`, with each conversation opened at `level` when there is one.
    fn ask_at(&mut self, ids: std::ops::Range<u64>, level: Option<u8>) -> Vec<Pubkey> {
        let alice = alice();
        let bh = self.node.chain().rollup.latest_blockhash();
        let mut conversations = Vec::new();
        for i in ids {
            let (conv, _) = conversation_address(&alice.pubkey(), i);
            let (words, max_new, seed) = Net::question(i);
            let open = match level {
                Some(level) => instruction::open_at_level(
                    &alice.pubkey(),
                    &lane_model(),
                    i,
                    CAPACITY,
                    WARM,
                    seed,
                    level,
                ),
                None => instruction::open(&alice.pubkey(), &lane_model(), i, CAPACITY, WARM, seed),
            };
            let ixs = [
                open,
                instruction::add(&alice.pubkey(), &conv, &words),
                instruction::ask(&alice.pubkey(), &conv, &lane_model(), max_new, u64::MAX),
            ];
            let tx = Transaction::new_signed_with_payer(&ixs, Some(&alice.pubkey()), &[&alice], bh);
            self.node.submit(tx).unwrap();
            self.asked.insert(conv, i);
            conversations.push(conv);
        }
        let block = self.block();
        assert!(
            block.transactions.len() == conversations.len()
                && block.transactions.iter().all(|t| t.status.is_ok())
        );
        conversations
    }

    /// The answer the Step path writes to question `i`.
    fn want(&self, i: u64) -> Vec<u32> {
        let (words, max_new, seed) = Net::question(i);
        let sampling = CoreSampling {
            temp_q16: WARM.temp_q16,
            min_p_q16: WARM.min_p_q16,
            seed,
        };
        let mut all = generate_int(
            &self.blob,
            &words,
            CAPACITY as usize,
            sampling,
            &mut Reference,
        )
        .tokens;
        all.truncate(max_new as usize);
        all
    }

    /// Makes blocks until `n` answers have been recorded, and holds each to the Step path's.
    async fn answered(&mut self, n: usize) -> HashMap<Pubkey, Answer> {
        let started = Instant::now();
        let mut answers = HashMap::new();
        while answers.len() < n {
            for a in self.block().lane.answers {
                assert_eq!(
                    a.tokens,
                    self.want(self.asked[&a.conversation]),
                    "the answer a block records is the model's"
                );
                answers.insert(a.conversation, a);
            }
            assert!(
                started.elapsed() < Duration::from_secs(120),
                "{} of {n} answers after two minutes; the queue: {}",
                answers.len(),
                result(&self.node, "getLaneQueue", json!([]))["value"]
            );
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        answers
    }

    /// The node's `/sync/work` routes, called with `key`.
    fn client(&self, key: &Keypair) -> Client {
        Client::new(
            Source::new(&self.url, None).unwrap(),
            key.insecure_clone(),
            &self.genesis,
        )
    }

    fn write_options(&self, name: &str, key: &Keypair, cards: &str) -> WriteOptions {
        let data_dir = self.dir.join(name);
        std::fs::create_dir_all(&data_dir).unwrap();
        let key_file = self.dir.join(format!("{name}-key.json"));
        solana_keypair::write_keypair_file(key, &key_file).unwrap();
        WriteOptions {
            from: self.url.clone(),
            token: None,
            data_dir,
            key: Some(key_file),
            max_download_bytes: 1 << 30,
            lane: LaneConfig {
                cards: Some(cards.into()),
                ..Default::default()
            },
            models: Some(vec![lane_model()]),
            fake_free_memory: None,
            fake_cards_memory: None,
            fake_disk: None,
            fake_card: None,
        }
    }

    async fn writer(&self, name: &str, key: &Keypair, cards: &str) -> Writer {
        let options = self.write_options(name, key, cards);
        let writer = Writer::open(&options).await.unwrap();
        assert_eq!(
            (writer.key(), writer.models()),
            (key.pubkey(), &[lane_model()][..])
        );
        writer
    }

    fn standing(&self, key: &Keypair) -> Standing {
        self.node.outside().unwrap().standing(&key.pubkey())
    }

    /// Waits until the node has `want` for `key`: its cards read answers again on their own time.
    async fn until_standing(&self, key: &Keypair, want: Standing) {
        let started = Instant::now();
        while self.standing(key) != want {
            assert!(
                started.elapsed() < Duration::from_secs(60),
                "{:?} after a minute, and not {want:?}",
                self.standing(key)
            );
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    }

    fn queue(&self) -> Vec<(String, String)> {
        result(&self.node, "getLaneQueue", json!([]))["value"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| {
                (
                    e["conversation"].as_str().unwrap().to_string(),
                    e["status"].as_str().unwrap().to_string(),
                )
            })
            .collect()
    }
}

/// Runs `writer` until told otherwise. Send `Pace::Finish` and wait for the task to end it.
fn start(
    writer: Writer,
) -> (
    watch::Sender<Pace>,
    tokio::task::JoinHandle<anyhow::Result<()>>,
) {
    let (pace, paced) = watch::channel(Pace::Write);
    (pace, tokio::spawn(async move { writer.run(paced).await }))
}

/// An engine of the test's own, for a machine built to misbehave: what an honest one would send.
struct Honest(Runner);

impl Honest {
    fn new(net: &Net) -> Honest {
        let data = net.dir.join("data");
        let genesis = Genesis::load(&data).unwrap().unwrap();
        Honest(Runner::new(&genesis, &data, LaneConfig::default()).unwrap())
    }

    fn answer(&self, conversation: Pubkey, state: &Conversation) -> Answer {
        let request = Request {
            conversation,
            state: state.clone(),
        };
        self.0.run(&[request], |_, _| {}).remove(0).unwrap().answer
    }
}

struct MaybeFaulty {
    faulty: bool,
    copy: ModelCopy,
}

impl RunsModel for MaybeFaulty {
    fn model(&self) -> &Model<'_> {
        self.copy.model()
    }

    fn options(&self) -> Options {
        self.copy.options()
    }

    fn can_freeze(&self) -> bool {
        self.copy.can_freeze()
    }

    fn run_picks(&self, sessions: &mut [&mut [u8]], on_pick: OnPick) -> Result<Stats, EngineError> {
        self.copy.run_picks(sessions, &mut |p| {
            let token = p.token ^ self.faulty as u32;
            on_pick(Pick { token, ..p })
        })
    }

    fn reread(&self, texts: &[Text], on_pick: OnClaimPick) -> Result<Reread, EngineError> {
        self.copy.reread(texts, on_pick)
    }

    fn reread_on_processor(&self, _: &[Text], _: OnClaimPick) -> Result<Reread, EngineError> {
        panic!("a card's check reads nothing again on the processor")
    }
}

/// A writer's card check holds its cards to the answers its node serves, worked out on the node
/// once: the writer runs nothing on its processor for them, and keeps them for its next start.
#[tokio::test(flavor = "multi_thread")]
async fn a_writer_checks_its_cards_against_the_answers_its_node_serves_and_keeps_them() {
    let key = keypair(40);
    let Some(net) = Net::open("answers-served", Some(outside(&[&key]))).await else {
        return;
    };
    let options = net.write_options("writer", &key, "processor,processor");
    let honest = |copy| MaybeFaulty {
        faulty: false,
        copy,
    };

    let writer = Writer::open_with(&options, honest).await.unwrap();

    let model = lane_model();
    assert_eq!(writer.models(), &[model][..]);
    assert_eq!(writer.answers_from(&model), Some(AnswersFrom::Node));
    let on_node = std::fs::read(card_reference::path(&net.dir.join("data"), &model)).unwrap();
    let kept = std::fs::read(card_reference::path(&options.data_dir, &model)).unwrap();
    assert_eq!(on_node, kept);
    drop(writer);
    let restarted = Writer::open_with(&options, honest).await.unwrap();
    assert_eq!(restarted.answers_from(&model), Some(AnswersFrom::Kept));
}

/// Answers a node serves for one model under another's address are refused, and the writer
/// works out that model's own on its processor and still offers it.
#[tokio::test(flavor = "multi_thread")]
async fn answers_served_for_another_model_are_refused_and_worked_out_here() {
    let key = keypair(40);
    let Some(net) = Net::open_with_models("answers-wrong-model", Some(outside(&[&key])), 1).await
    else {
        return;
    };
    let (model, other) = (lane_model(), other_model(0));
    let data = net.dir.join("data");
    let runner = net.node.lane_runner().unwrap();
    let right = runner
        .work_out_answers(&model, Duration::from_secs(600))
        .unwrap();
    card_reference::keep(&data, &model, &right).unwrap();
    std::fs::create_dir_all(card_reference::path(&data, &other).parent().unwrap()).unwrap();
    std::fs::copy(
        card_reference::path(&data, &model),
        card_reference::path(&data, &other),
    )
    .unwrap();
    let mut options = net.write_options("writer", &key, "processor");
    options.models = Some(vec![model, other]);

    let writer = Writer::open(&options).await.unwrap();

    assert_eq!(writer.models(), &[model, other][..]);
    assert_eq!(writer.answers_from(&model), Some(AnswersFrom::Node));
    assert_eq!(writer.answers_from(&other), Some(AnswersFrom::Here));
    let kept = std::fs::read(card_reference::path(&options.data_dir, &other)).unwrap();
    let kept: card_reference::Kept = serde_json::from_slice(&kept).unwrap();
    assert_eq!(kept.model, other.to_string());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_writer_leaves_out_a_model_that_does_not_fit_in_its_memory_and_offers_the_rest() {
    let key = keypair(40);
    let Some(big) = stories15m() else {
        return;
    };
    let big_model = other_model(0);
    let (big_len, edit_big) = (big.len() as u64, big.clone());
    let Some(net) = Net::open_edited(
        "memory-too-small",
        Some(outside(&[&key])),
        false,
        LaneConfig::default(),
        move |dir, config| {
            std::fs::write(dir.join("stories15M.nllm"), &edit_big).unwrap();
            let mut model: GenesisModel = config.models[0].clone();
            model.path = dir.join("stories15M.nllm");
            model.address = big_model.to_string();
            config.models.push(model);
        },
    )
    .await
    else {
        return;
    };
    let mut options = net.write_options("writer", &key, "processor");
    options.fake_free_memory = Some(big_len / 2);
    options.models = Some(vec![lane_model(), big_model]);

    let writer = Writer::open(&options).await.unwrap();

    assert_eq!(writer.models(), &[lane_model()][..]);
    assert_eq!(writer.answers_from(&big_model), None);
    options.models = Some(vec![big_model]);
    let said = Writer::open(&options).await.err().unwrap().to_string();
    assert_eq!(
        said,
        format!(
            "none of the models chosen for this machine runs on it: model {big_model} needs {:.1} GB of free memory to load, and this machine has {:.1} GB free; it isn't offered",
            big_len as f64 / 1e9,
            (big_len / 2) as f64 / 1e9
        )
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_card_that_fails_with_one_model_gets_no_requests_for_any_and_the_others_write_them_all() {
    let Some(mut net) = Net::open("cards-one-faulty", Some(outside(&[&keypair(40)]))).await else {
        return;
    };
    let data = net.dir.join("data");
    let mut genesis = Genesis::load(&data).unwrap().unwrap();
    let (good, other) = (lane_model(), keypair(21).pubkey());
    let mut same_file = genesis.models[0].clone();
    same_file.address = other.to_string();
    genesis.models.push(same_file);
    let config = LaneConfig {
        cards: Some("processor,processor,processor".into()),
        ..Default::default()
    };
    let runner = Runner::new(&genesis, &data, config).unwrap();
    assert_eq!(runner.copies(), 3);

    let checked = AtomicUsize::new(0);
    let right = |model: Pubkey| {
        let worked = runner.work_out_answers(&model, Duration::from_secs(600));
        (model, Arc::new(worked.unwrap()))
    };
    let offered = runner
        .keep_cards_that_pass(&[right(good), right(other)], |copy| MaybeFaulty {
            faulty: checked.fetch_add(1, SeqCst) >= 3 && copy.place() == 0,
            copy,
        })
        .unwrap();

    assert_eq!((offered.models, runner.copies()), (vec![good, other], 2));
    let why = format!(
        "the processor failed its check with model {other}: its work isn't the model's: together: tokens"
    );
    assert!(
        offered.failed.len() == 1 && offered.failed[0].starts_with(&why),
        "{:?}",
        offered.failed
    );
    let conversations = net.ask(0..6);
    let honest = Honest::new(&net);
    for model in [good, other] {
        let requests: Vec<Request> = conversations
            .iter()
            .map(|&conversation| {
                let account = net.node.chain().rollup.get_account(&conversation).unwrap();
                let mut state = Conversation::of(&account).unwrap();
                state.model = model;
                Request {
                    conversation,
                    state,
                }
            })
            .collect();
        for (request, written) in requests.iter().zip(runner.run(&requests, |_, _| {})) {
            let mut asked = request.state.clone();
            asked.model = good;
            assert_eq!(
                written.unwrap().answer,
                honest.answer(request.conversation, &asked)
            );
        }
        let ran = runner.ran(&model).unwrap();
        assert_eq!((ran[0], ran[1] + ran[2]), (0, 6), "{ran:?}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_whose_cards_all_fail_stops_and_asks_for_no_work() {
    let key = keypair(40);
    let Some(mut net) = Net::open("cards-all-faulty", Some(outside(&[&key]))).await else {
        return;
    };
    net.ask(0..2);
    let options = net.write_options("writer", &key, "processor,processor");

    let opened = Writer::open_with(&options, |copy| MaybeFaulty { faulty: true, copy }).await;

    let said = opened.err().expect("no card passed").to_string();
    assert!(
        said.starts_with(
            "no card of this machine passed its check, so it asks for no work: the processor failed"
        ),
        "{said}"
    );
    assert!(net.queue().iter().all(|(_, status)| status == "queued"));
}

fn other_model(i: usize) -> Pubkey {
    keypair(60 + i as u8).pubkey()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_with_a_list_holds_those_models_and_says_which_it_leaves_out() {
    let key = keypair(40);
    let Some(net) = Net::open_with_models("list", Some(outside(&[&key])), 1).await else {
        return;
    };
    let (kept, left) = (lane_model(), other_model(0));
    let mut options = net.write_options("writer", &key, "processor");

    let seen = chain_models(&options).await.unwrap();
    assert_eq!(
        seen.iter().map(|m| m.model).collect::<Vec<_>>(),
        vec![kept, left]
    );
    assert!(seen.iter().all(|m| m.bytes.unwrap() > 100_000), "{seen:?}");

    options.models = Some(vec![kept]);
    let writer = Writer::open(&options).await.unwrap();
    assert_eq!(writer.models(), &[kept][..]);
    assert_eq!(
        writer
            .left_out()
            .iter()
            .map(|m| m.model)
            .collect::<Vec<_>>(),
        vec![left]
    );

    options.models = Some(vec![kept, left]);
    let both = Writer::open(&options).await.unwrap();
    assert_eq!(both.models(), &[kept, left][..]);
    assert!(both.left_out().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_genesis_model_whose_size_is_not_recorded_is_listed_as_size_unknown() {
    let key = keypair(40);
    let Some(net) = Net::open("list-unknown-size", Some(outside(&[&key]))).await else {
        return;
    };
    let options = net.write_options("writer", &key, "processor");
    let sized = chain_models(&options).await.unwrap();
    assert!(sized[0].size().ends_with(" MB") && sized[0].size() != "0.0 MB");

    let path = Genesis::path(&options.data_dir);
    let mut genesis: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    genesis["models"][0]["parts"] = json!([]);
    std::fs::write(&path, serde_json::to_vec(&genesis).unwrap()).unwrap();

    let unsized_ = chain_models(&options).await.unwrap();
    assert_eq!(unsized_[0].size(), "size unknown");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_list_with_a_model_the_chain_does_not_have_is_refused_by_name() {
    let key = keypair(40);
    let Some(net) = Net::open("list-missing", Some(outside(&[&key]))).await else {
        return;
    };
    let nowhere = keypair(99).pubkey();
    let mut options = net.write_options("writer", &key, "processor");
    options.models = Some(vec![lane_model(), nowhere]);

    let said = Writer::open(&options)
        .await
        .err()
        .expect("refused")
        .to_string();

    assert!(
        said.starts_with(&format!("not models of this chain: {nowhere} ")),
        "{said}"
    );
}

/// A call for work that doesn't wait.
fn take(room: usize, holding: &[(Pubkey, u64)]) -> Take {
    Take {
        models: vec![lane_model().to_string()],
        room,
        holding: holding.iter().map(Named::of).collect(),
        wait_ms: 0,
        checks: 0,
        cards: 0,
        card_bytes: None,
        shared: false,
    }
}

/// The words subscribers were sent for each conversation, as a reader would hold them: a word
/// sent for a place takes it, and what stood after it goes.
fn as_read(
    events: &mut tokio::sync::broadcast::Receiver<Arc<LaneEvent>>,
) -> (HashMap<Pubkey, Vec<u32>>, usize) {
    let mut words: HashMap<Pubkey, Vec<u32>> = HashMap::new();
    let mut sent = 0;
    while let Ok(e) = events.try_recv() {
        if let LaneEvent::Token {
            conversation,
            index,
            token,
            ..
        } = &*e
        {
            let w = words.entry(*conversation).or_default();
            assert!(*index as usize <= w.len(), "a word out of turn");
            w.truncate(*index as usize);
            w.push(*token);
            sent += 1;
        }
    }
    (words, sent)
}

/// Where the second machine writes: this machine's card when the test is built with one
/// (`--features gpu`), so two kinds of hardware write one chain's answers.
fn second_place() -> String {
    #[cfg(feature = "gpu")]
    if let Ok(places) = neuron_llm_engine::pool::places_here("all") {
        return places[0].to_string();
    }
    "processor".into()
}

/// Two machines write every answer of a chain whose node only reads them again. A node that
/// replays the chain runs every answer once more and agrees.
#[tokio::test(flavor = "multi_thread")]
async fn operators_machines_write_and_the_node_reads_every_answer_again() {
    let (a, b) = (keypair(40), keypair(41));
    let Some(mut net) = Net::open("outside", Some(outside(&[&a, &b]))).await else {
        return;
    };
    let first = net.writer("writer-a", &a, "processor").await;
    let second = net.writer("writer-b", &b, &second_place()).await;
    let mut events = net.node.lane().unwrap().subscribe();
    let conversations = net.ask(0..40);
    assert!(
        net.queue().iter().all(|(_, status)| status == "queued"),
        "the node's own cards write nothing here"
    );
    let (first, second) = (start(first), start(second));
    let answers = net.answered(40).await;

    // The node's cards wrote none of them, and read all of them.
    let lane = net.node.lane().unwrap();
    assert_eq!(
        net.node
            .lane_runner()
            .unwrap()
            .ran(&lane_model())
            .unwrap()
            .iter()
            .sum::<u64>(),
        0
    );
    let (did_a, did_b) = (net.standing(&a), net.standing(&b));
    assert_eq!(
        (
            did_a.written + did_b.written,
            did_a.late + did_b.late,
            did_a.wrong + did_b.wrong
        ),
        (40, 0, 0),
        "{did_a:?} {did_b:?}"
    );
    assert!(
        did_a.written > 0 && did_b.written > 0,
        "{did_a:?} {did_b:?}"
    );
    // Readers were sent each answer's words as they were written, once.
    let (words, sent) = as_read(&mut events);
    for conv in &conversations {
        assert_eq!(words[conv], answers[conv].tokens);
    }
    assert_eq!(
        sent,
        answers.values().map(|a| a.tokens.len()).sum::<usize>()
    );
    // The trace of an operator's answer is that of the card that read it again.
    let conv = conversations[0];
    let trace = lane.trace(&(conv, answers[&conv].request_slot)).unwrap();
    assert_eq!(
        trace.last().unwrap().fingerprint,
        answers[&conv].fingerprint
    );
    assert_eq!(
        trace.iter().filter(|s| s.written).count(),
        answers[&conv].tokens.len()
    );

    for (pace, ended) in [first, second] {
        pace.send(Pace::Finish).unwrap();
        ended.await.unwrap().unwrap();
    }
    assert_eq!(
        replay_data_dir(&net.dir.join("data"), |_| {})
            .unwrap()
            .chain
            .answers_run()
            .answers,
        40
    );
}

/// The node's own cards and an operator's machine share the questions.
#[tokio::test(flavor = "multi_thread")]
async fn the_nodes_cards_write_beside_an_operators_machine() {
    let a = keypair(40);
    let config = OutsideConfig {
        write_here: true,
        ..outside(&[&a])
    };
    let Some(mut net) = Net::open("outside-beside", Some(config)).await else {
        return;
    };
    let (pace, ended) = start(net.writer("writer", &a, "processor").await);
    // The machine is waiting for work when the questions land.
    tokio::time::sleep(Duration::from_millis(300)).await;
    net.ask(0..60);
    net.answered(60).await;
    let here: u64 = net
        .node
        .lane_runner()
        .unwrap()
        .ran(&lane_model())
        .unwrap()
        .iter()
        .sum();
    let there = net.standing(&a);
    assert_eq!((here + there.written, there.wrong), (60, 0), "{there:?}");
    assert!(here > 0 && there.written > 0, "{here} here, {there:?}");
    pace.send(Pace::Finish).unwrap();
    ended.await.unwrap().unwrap();
}

/// A machine stops in the middle of one request and is late with another. Both go to another
/// machine when their time is up, readers get no word twice, and the answer that comes late is
/// not taken.
#[tokio::test(flavor = "multi_thread")]
async fn a_machine_that_stops_or_is_late_loses_its_requests_to_another() {
    let (slow, good) = (keypair(42), keypair(43));
    let config = OutsideConfig {
        job_ms: 1_500,
        word_ms: 0,
        ..outside(&[&slow, &good])
    };
    let Some(mut net) = Net::open("outside-late", Some(config)).await else {
        return;
    };
    let honest = Honest::new(&net);
    let mut events = net.node.lane().unwrap().subscribe();
    let mut ready: HashMap<Pubkey, Answer> = net
        .ask(0..2)
        .into_iter()
        .map(|c| {
            let account = net.node.chain().rollup.get_account(&c).unwrap();
            (c, honest.answer(c, &Conversation::of(&account).unwrap()))
        })
        .collect();

    let machine = net.client(&slow);
    let given = machine.take(take(2, &[])).await.unwrap();
    assert_eq!((given.jobs.len(), given.chances), (2, 3));
    assert!(given.jobs.iter().all(|j| j.within_ms == 1_500));
    assert!(net.queue().iter().all(|(_, status)| status == "out"));
    let jobs: Vec<(Pubkey, Conversation)> =
        given.jobs.iter().map(|j| j.decode().unwrap()).collect();
    // A call lost on the way: what the machine doesn't say it holds comes again, with the time
    // that is left, and what it does say it holds doesn't.
    let held = (jobs[0].0, jobs[0].1.request_slot);
    let again = machine.take(take(2, &[held])).await.unwrap();
    assert_eq!(again.jobs.len(), 1);
    assert_eq!(again.jobs[0].conversation, jobs[1].0.to_string());
    assert!(again.jobs[0].within_ms <= 1_500);

    // It writes three words of the first and stops. Of the second it sends a wrong word, then
    // nothing until its time is up.
    let answers: Vec<Answer> = jobs.iter().map(|(c, _)| ready.remove(c).unwrap()).collect();
    let words = |i: usize, from: u32, tokens: Vec<u32>| neuron_node::outside::WordsRecord {
        conversation: jobs[i].0.to_string(),
        request_slot: jobs[i].1.request_slot,
        from,
        tokens,
    };
    let wrong_word = answers[1].tokens[0] ^ 1;
    machine
        .words(vec![
            words(0, 0, answers[0].tokens[..3].to_vec()),
            words(1, 0, vec![wrong_word, answers[1].tokens[1]]),
        ])
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(1_700)).await;
    net.until_standing(
        &slow,
        Standing {
            written: 0,
            late: 2,
            wrong: 0,
            behind: 4,
        },
    )
    .await;
    assert!(net.queue().iter().all(|(_, status)| status == "queued"));
    // Its answer is right and too late, and neither request comes to it again.
    let received = machine.answers(&answers[1..]).await.unwrap();
    assert_eq!(received.answers, ["not yours"]);
    let given = machine.take(take(2, &[])).await.unwrap();
    assert!(given.jobs.is_empty());
    assert_eq!((given.standing.behind, given.share_pct), (4, 50));

    let (pace, ended) = start(net.writer("writer", &good, "processor").await);
    let recorded = net.answered(2).await;
    for a in &answers {
        assert_eq!(recorded[&a.conversation], *a);
    }
    let (read, sent) = as_read(&mut events);
    for a in &answers {
        assert_eq!(read[&a.conversation], a.tokens);
    }
    // The three words the first machine wrote weren't sent twice, and the wrong word and the one
    // after it were sent again.
    let all: usize = answers.iter().map(|a| a.tokens.len()).sum();
    assert_eq!(sent, all + 2);
    assert_eq!(net.standing(&good).written, 2);
    assert_eq!(net.standing(&slow).late, 2);
    pace.send(Pace::Finish).unwrap();
    ended.await.unwrap().unwrap();
}

/// A machine built to change a word. Each answer is caught before a block, its request goes to
/// another machine, and at the third the key gets no more work.
#[tokio::test(flavor = "multi_thread")]
async fn a_changed_word_is_caught_each_time_and_the_key_is_out_at_the_third() {
    let (cheat, good) = (keypair(44), keypair(45));
    let Some(mut net) = Net::open("outside-cheat", Some(outside(&[&cheat, &good]))).await else {
        return;
    };
    let honest = Honest::new(&net);
    net.ask(0..5);
    let machine = net.client(&cheat);
    let wrong = |n| Standing {
        written: 0,
        late: 0,
        wrong: n,
        ..Standing::default()
    };
    let mut had = Vec::new();

    // The first word of one answer, then the last word of another.
    for round in 1..=2 {
        let given = machine.take(take(1, &[])).await.unwrap();
        assert_eq!(given.standing, wrong(round - 1));
        let (conversation, state) = given.jobs[0].decode().unwrap();
        assert!(
            !had.contains(&conversation),
            "a request comes to a key once"
        );
        had.push(conversation);
        let mut answer = honest.answer(conversation, &state);
        let word = if round == 1 {
            0
        } else {
            answer.tokens.len() - 1
        };
        answer.tokens[word] ^= 1;
        let received = machine.answers(&[answer]).await.unwrap();
        assert_eq!(received.answers, ["taken"]);
        net.until_standing(&cheat, wrong(round)).await;
    }
    // The other three in hand for the third: a changed word in one, and the rest never answered.
    let given = machine.take(take(3, &[])).await.unwrap();
    let mine: Vec<(Pubkey, Conversation)> =
        given.jobs.iter().map(|j| j.decode().unwrap()).collect();
    assert_eq!(mine.len(), 3);
    assert!(mine
        .iter()
        .all(|(conversation, _)| !had.contains(conversation)));
    // A call of its own is waiting for more when its last chance goes. (The pause lets that call
    // reach the node first. It is refused the same way if it doesn't.)
    let waiting = tokio::spawn({
        let machine = net.client(&cheat);
        let holding: Vec<(Pubkey, u64)> = mine.iter().map(|(c, s)| (*c, s.request_slot)).collect();
        let call = Take {
            wait_ms: 10_000,
            ..take(1, &holding)
        };
        async move { machine.take(call).await }
    });
    tokio::time::sleep(Duration::from_millis(100)).await;
    let mut answer = honest.answer(mine[0].0, &mine[0].1);
    let middle = answer.tokens.len() / 2;
    answer.tokens[middle] ^= 1;
    machine.answers(&[answer]).await.unwrap();
    net.until_standing(&cheat, wrong(3)).await;

    // It is out: no more work, for the call that was waiting or for a new one, and the requests
    // it still held are back in the queue.
    for refused in [
        waiting.await.unwrap().unwrap_err(),
        machine.take(take(1, &[])).await.unwrap_err(),
    ] {
        assert!(
            matches!(&refused, CallError::Refused { status: 403, error, .. } if error == "out"),
            "{refused:?}"
        );
    }
    assert!(net.queue().iter().all(|(_, status)| status == "queued"));
    let received = machine
        .answers(&[honest.answer(mine[1].0, &mine[1].1)])
        .await
        .unwrap();
    assert_eq!(received.answers, ["not yours"]);
    assert!(net.node.outside().unwrap().is_out(&cheat.pubkey()));

    // None of it reached a block: another machine writes all five, and each is the model's.
    let (pace, ended) = start(net.writer("writer", &good, "processor").await);
    net.answered(5).await;
    assert_eq!(net.standing(&good).written, 5);
    assert_eq!(net.standing(&cheat), wrong(3));
    pace.send(Pace::Finish).unwrap();
    ended.await.unwrap().unwrap();

    // What the keys did is kept with the chain, so the key is still out after a restart.
    let started = Instant::now();
    let kept = loop {
        let file = std::fs::read(net.dir.join("data").join(STANDING_FILE)).unwrap_or_default();
        let kept: Value = serde_json::from_slice(&file).unwrap_or_default();
        if kept[good.pubkey().to_string()]["written"] == 5 {
            break kept;
        }
        assert!(started.elapsed() < Duration::from_secs(30), "{kept}");
        tokio::time::sleep(Duration::from_millis(5)).await;
    };
    assert_eq!(kept[cheat.pubkey().to_string()]["wrong"], 3);
    let reopened = Outside::open(
        &outside(&[&cheat, &good]),
        &net.dir.join("data"),
        &net.genesis,
    )
    .unwrap();
    assert!(reopened.is_out(&cheat.pubkey()) && !reopened.is_out(&good.pubkey()));
    assert_eq!(reopened.standing(&good.pubkey()).written, 5);
}

/// A machine is given no more than it has room for. What the node counts as its own past that
/// goes back in the queue, and isn't held against the key: so does everything a machine that
/// leaves had.
#[tokio::test(flavor = "multi_thread")]
async fn what_a_machine_has_no_room_for_goes_back_in_the_queue() {
    let key = keypair(48);
    let Some(mut net) = Net::open("outside-room", Some(outside(&[&key]))).await else {
        return;
    };
    net.ask(0..3);
    let statuses = |net: &Net| -> Vec<String> { net.queue().into_iter().map(|e| e.1).collect() };
    let machine = net.client(&key);
    let given = machine.take(take(3, &[])).await.unwrap();
    let jobs: Vec<(Pubkey, Conversation)> =
        given.jobs.iter().map(|j| j.decode().unwrap()).collect();
    assert_eq!(statuses(&net), ["out", "out", "out"]);

    // It says it is writing the first and has room for one more. Of the two that were lost on
    // the way to it, the older comes again and the other goes back.
    let first = (jobs[0].0, jobs[0].1.request_slot);
    let again = machine.take(take(1, &[first])).await.unwrap();
    assert_eq!(again.jobs.len(), 1);
    assert_eq!(again.jobs[0].conversation, jobs[1].0.to_string());
    assert_eq!(statuses(&net), ["out", "out", "queued"]);

    // A machine that leaves has no room and holds nothing. `neuron-node write` says so once it
    // is told to finish: here before it has asked for anything, so all of it goes back.
    let writer = net.writer("writer", &key, "processor").await;
    let (_pace, paced) = watch::channel(Pace::Finish);
    writer.run(paced).await.unwrap();
    assert_eq!(statuses(&net), ["queued", "queued", "queued"]);
    assert_eq!(net.standing(&key), Standing::default());

    // None of it counted as late, so the requests come to the key again.
    assert_eq!(machine.take(take(3, &[])).await.unwrap().jobs.len(), 3);
}

/// How many cards a machine says it writes on is kept in the data dir for the Operators page. A
/// call that doesn't say keeps the last count, and a count past the most is shown as the most.
#[tokio::test(flavor = "multi_thread")]
async fn a_machine_says_how_many_cards_it_writes_on_and_the_node_keeps_the_count() {
    let key = keypair(47);
    let Some(net) = Net::open("outside-cards", Some(outside(&[&key]))).await else {
        return;
    };
    let kept = || -> Value {
        let file = std::fs::read(net.dir.join("data").join(CARDS_FILE)).unwrap();
        serde_json::from_slice(&file).unwrap()
    };
    let machine = net.client(&key);
    let says = |cards| Take {
        cards,
        ..take(0, &[])
    };
    machine.take(says(3)).await.unwrap();
    assert_eq!(kept(), json!({ key.pubkey().to_string(): { "cards": 3 } }));
    machine.take(says(0)).await.unwrap();
    assert_eq!(kept(), json!({ key.pubkey().to_string(): { "cards": 3 } }));
    machine.take(says(10_000)).await.unwrap();
    assert_eq!(
        kept(),
        json!({ key.pubkey().to_string(): { "cards": MAX_CARDS } })
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_says_how_much_memory_its_cards_have_and_the_node_keeps_it_with_the_count() {
    let key = keypair(47);
    let Some(net) = Net::open("outside-card-bytes", Some(outside(&[&key]))).await else {
        return;
    };
    let kept = || -> Value {
        let file = std::fs::read(net.dir.join("data").join(CARDS_FILE)).unwrap();
        serde_json::from_slice::<Value>(&file).unwrap()[key.pubkey().to_string()].clone()
    };
    let outside = net.node.outside().unwrap();
    let machine = net.client(&key);
    let says = |cards, card_bytes, shared| Take {
        cards,
        card_bytes,
        shared,
        ..take(0, &[])
    };
    let twelve_gb = 12 << 30;

    machine
        .take(says(3, Some(3 * twelve_gb), false))
        .await
        .unwrap();
    assert_eq!(kept(), json!({ "cards": 3, "cardBytes": 3 * twelve_gb }));
    assert_eq!(outside.cards(&key.pubkey()).card_bytes, Some(3 * twelve_gb));

    machine.take(says(1, Some(24 << 30), true)).await.unwrap();
    assert_eq!(
        kept(),
        json!({ "cards": 1, "cardBytes": 24u64 << 30, "shared": true })
    );

    machine.take(says(3, None, true)).await.unwrap();
    assert_eq!(kept(), json!({ "cards": 3 }));
    assert_eq!(
        outside.cards(&key.pubkey()),
        SaidCards {
            cards: 3,
            ..SaidCards::default()
        }
    );

    for nonsense in [0, MAX_CARD_BYTES + 1] {
        machine.take(says(2, Some(nonsense), false)).await.unwrap();
        assert_eq!(kept(), json!({ "cards": 2 }), "{nonsense}");
    }
}

#[test]
fn a_node_reads_the_counts_an_older_node_kept_beside_the_memory_it_keeps_now() {
    let (old, new) = (keypair(47), keypair(48));
    let dir = temp_dir("outside-cards-kept");
    std::fs::write(
        dir.join(CARDS_FILE),
        json!({
            old.pubkey().to_string(): 4,
            new.pubkey().to_string(): { "cards": 2, "cardBytes": 16u64 << 30 },
        })
        .to_string(),
    )
    .unwrap();
    let outside = Outside::open(&outside(&[&old, &new]), &dir, "").unwrap();
    assert_eq!(
        outside.cards(&old.pubkey()),
        SaidCards {
            cards: 4,
            ..SaidCards::default()
        }
    );
    assert_eq!(
        outside.cards(&new.pubkey()),
        SaidCards {
            cards: 2,
            card_bytes: Some(16 << 30),
            shared: false,
        }
    );
}

/// A machine's call for work is held open for longer than a block takes. A node that is told to
/// stop ends it at once, so that the call doesn't keep the node's server from closing, and gives
/// out nothing after that.
#[tokio::test(flavor = "multi_thread")]
async fn a_node_that_stops_lets_go_of_the_calls_it_holds() {
    let key = keypair(49);
    let Some(mut net) = Net::open("outside-stop", Some(outside(&[&key]))).await else {
        return;
    };
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let (addr, served) = serve_until(net.node.clone(), async {
        let _ = stopped.await;
    })
    .await;
    let machine = Client::new(
        Source::new(&format!("http://{addr}"), None).unwrap(),
        key.insecure_clone(),
        &net.genesis,
    );
    let waiting = tokio::spawn(async move {
        let call = Take {
            wait_ms: 20_000,
            ..take(1, &[])
        };
        machine.take(call).await
    });
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(!waiting.is_finished(), "the call waits for work");

    let told = Instant::now();
    stop.send(()).unwrap();
    let given = waiting.await.unwrap().unwrap();
    served.await.unwrap().unwrap();
    assert!(given.jobs.is_empty());
    assert!(
        told.elapsed() < Duration::from_secs(5),
        "the server took {:?} to close",
        told.elapsed()
    );
    // Through a server that is still up: a request is waiting, and the machine gets none.
    net.ask(0..1);
    let given = net.client(&key).take(take(1, &[])).await.unwrap();
    assert!(given.jobs.is_empty());
}

#[test]
fn a_node_that_stops_first_writes_down_what_a_key_did() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("outside-stop");
    let key = keypair(40);
    let genesis = lane_genesis_config(&dir, &blob, GenesisLane::default());
    let options = NodeOptions {
        upgrades: LANE,
        lane: LaneConfig {
            outside: Some(outside(&[&key])),
            ..Default::default()
        },
        ..options(&dir)
    };
    let node = Node::open(options, Some(&genesis), Some(faucet())).unwrap();
    node.produce_block(GENESIS + 1);
    let alice = alice();
    let (conversation, _) = conversation_address(&alice.pubkey(), 0);
    let ask = [
        instruction::open(
            &alice.pubkey(),
            &lane_model(),
            0,
            CAPACITY,
            Sampling::default(),
            7,
        ),
        instruction::add(&alice.pubkey(), &conversation, &[1, 300]),
        instruction::ask(&alice.pubkey(), &conversation, &lane_model(), 30, u64::MAX),
    ];
    let bh = node.chain().rollup.latest_blockhash();
    let tx = Transaction::new_signed_with_payer(&ask, Some(&alice.pubkey()), &[&alice], bh);
    node.submit(tx).unwrap();
    node.produce_block(GENESIS + 2);
    let lane = node.lane().unwrap();
    let call = Call {
        models: &[lane_model()],
        room: 1,
        holding: None,
    };
    let job = lane.hand_out(&key.pubkey(), &call).remove(0);
    let wrong = Answer {
        conversation,
        request_slot: job.state.request_slot,
        tokens: vec![3; 30],
        ended: ENDED_LIMIT,
        rng: 0,
        fingerprint: [0; 32],
        positions_read: job.state.read,
        positions_written: 30,
    };
    assert_eq!(lane.take_answer(&key.pubkey(), wrong), Taken::Yes);
    let is_sent = |entry: &QueueEntry| entry.status == "reading" && entry.positions > 0;
    let sent = Instant::now();
    while lane.entries().iter().any(is_sent) {
        assert!(
            sent.elapsed() < Duration::from_secs(10),
            "no card took the answer to read: {:?}",
            lane.entries()
        );
        std::thread::yield_now();
    }
    drop(node);
    let book = Outside::open(&outside(&[&key]), &dir.join("data"), "").unwrap();
    assert_eq!(book.standing(&key.pubkey()).wrong, 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_cards_a_machine_said_it_has_are_kept_beside_each_answer_it_writes() {
    let machine = keypair(46);
    let Some(mut net) = Net::open("outside-answer-cards", Some(outside(&[&machine]))).await else {
        return;
    };
    says_it_has(&net, &machine, "AMD Radeon RX 7800 XT").await;
    let honest = Honest::new(&net);
    net.ask(0..3);
    let client = net.client(&machine);
    let mut asked = Vec::new();
    for how in ["right", "wrong", "cut short"] {
        let given = client.take(take(1, &[])).await.unwrap();
        let (conversation, state) = given.jobs[0].decode().unwrap();
        let mut answer = honest.answer(conversation, &state);
        match how {
            "wrong" => answer.tokens[0] ^= 1,
            "cut short" => answer.positions_written += 1,
            _ => {}
        }
        client.answers(&[answer]).await.unwrap();
        asked.push((conversation.to_string(), state.request_slot));
    }

    let rows = rows_beside_answers(&net, 4).await;

    let of = |at: usize| -> Vec<Value> {
        let its = rows
            .iter()
            .filter(|row| (row.conversation.clone(), row.request_slot) == asked[at]);
        its.map(|row| json!(row.answer)).collect()
    };
    assert_eq!(
        [of(0), of(1), of(2)],
        [
            vec![json!("taken")],
            vec![json!("taken"), json!("wrong")],
            vec![json!("wrong")]
        ]
    );
    let kinds = json!([{ "system": "linux", "cards": [{ "name": "AMD Radeon RX 7800 XT", "driver": "1.0" }] }]);
    for row in &rows {
        assert_eq!(row.machine, machine.pubkey().to_string());
        assert_eq!(json!(row.kinds), kinds);
    }
}

async fn rows_beside_answers(net: &Net, count: usize) -> Vec<AnswerCards> {
    let started = Instant::now();
    loop {
        let file = net.dir.join("data").join(ANSWER_CARDS_FILE);
        let text = std::fs::read_to_string(file).unwrap_or_default();
        if text.lines().count() >= count {
            let rows = text.lines().map(|line| serde_json::from_str(line).unwrap());
            return rows.collect();
        }
        assert!(started.elapsed() < Duration::from_secs(30), "{text}");
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
}

/// Reading an answer again finds every way it can differ from what the model writes, and says
/// nothing against the answer the model does write.
#[test]
fn reading_again_finds_whatever_was_changed() {
    let Some(blob) = stories260k() else { return };
    let dir = temp_dir("outside-read");
    let config = lane_genesis_config(&dir, &blob, GenesisLane::default());
    let options = NodeOptions {
        upgrades: LANE,
        ..options(&dir)
    };
    let node = Node::open(options, Some(&config), Some(faucet())).unwrap();
    // The node writes nothing: the requests stay as their Asks left them.
    node.lane().unwrap().stop();
    node.produce_block(GENESIS + 1);
    let alice = alice();
    let bh = node.chain().rollup.latest_blockhash();
    let mut requests = Vec::new();
    for i in 0..4u64 {
        let (conv, _) = conversation_address(&alice.pubkey(), i);
        // Two are sampled, and two are greedy with a penalty on words just used.
        let sampling = if i % 2 == 0 {
            WARM
        } else {
            Sampling {
                temp_q16: 0,
                min_p_q16: 0,
                repeat_q16: 75_000,
                repeat_window: 16,
            }
        };
        let ixs = [
            instruction::open(&alice.pubkey(), &lane_model(), i, CAPACITY, sampling, 7 + i),
            instruction::add(&alice.pubkey(), &conv, &[1, 300 + i as u32]),
            instruction::ask(&alice.pubkey(), &conv, &lane_model(), 30, u64::MAX),
        ];
        let tx = Transaction::new_signed_with_payer(&ixs, Some(&alice.pubkey()), &[&alice], bh);
        node.submit(tx).unwrap();
        requests.push(conv);
    }
    let block = node.produce_block(GENESIS + 2);
    assert!(block.transactions.iter().all(|t| t.status.is_ok()));
    let requests: Vec<Request> = requests
        .into_iter()
        .map(|conversation| Request {
            conversation,
            state: Conversation::of(&node.chain().rollup.get_account(&conversation).unwrap())
                .unwrap(),
        })
        .collect();

    let runner = node.lane_runner().unwrap();
    let written: Vec<_> = runner
        .run(&requests, |_, _| {})
        .into_iter()
        .map(|w| w.unwrap())
        .collect();
    let ran = runner.ran(&lane_model()).unwrap();
    let read = |sent: &[(&Request, &Answer)]| -> Vec<Result<Option<Differs>, RunError>> {
        runner
            .read_again(sent)
            .into_iter()
            .map(|r| r.map(|reading| reading.differs))
            .collect()
    };

    // As written: nothing differs, and the card that reads makes the picks the writer made.
    let pairs: Vec<(&Request, &Answer)> = requests
        .iter()
        .zip(&written)
        .map(|(r, w)| (r, &w.answer))
        .collect();
    for (i, reading) in runner.read_again(&pairs).into_iter().enumerate() {
        let (reading, w) = (reading.unwrap(), &written[i]);
        assert_eq!((reading.differs, &reading.trace), (None, &w.trace));
        assert!(w.answer.tokens.len() > 5, "{} words", w.answer.tokens.len());
    }

    // One thing changed in each, all read in one pass beside one left alone.
    let a = |i: usize| written[i].answer.clone();
    let (mut word, mut ending, mut rng, mut fingerprint, mut short) =
        (a(0), a(1), a(2), a(3), a(0));
    word.tokens[5] ^= 1;
    ending.ended = if ending.ended == ENDED_LIMIT {
        ENDED_TURN
    } else {
        ENDED_LIMIT
    };
    rng.rng ^= 8;
    fingerprint.fingerprint[31] ^= 1;
    short.tokens.pop();
    let found = read(&[
        (&requests[0], &word),
        (&requests[1], &ending),
        (&requests[2], &rng),
        (&requests[3], &fingerprint),
        (&requests[0], &short),
        (&requests[1], &written[1].answer),
    ]);
    assert!(
        matches!(found[0], Ok(Some(Differs::Text(Wrong::At { word: 5, .. })))),
        "{:?}",
        found[0]
    );
    assert!(
        matches!(found[1], Ok(Some(Differs::Text(Wrong::At { .. })))),
        "{:?}",
        found[1]
    );
    assert!(
        matches!(found[2], Ok(Some(Differs::Text(Wrong::Rng { .. })))),
        "{:?}",
        found[2]
    );
    assert_eq!(found[3], Ok(Some(Differs::Fingerprint)));
    assert!(
        matches!(found[4], Ok(Some(Differs::Text(Wrong::At { word, .. }))) if word == short.tokens.len()),
        "{:?}",
        found[4]
    );
    assert_eq!(found[5], Ok(None));

    // What can't be read at all doesn't stop the others from being read.
    let (mut unknown, mut other) = (a(2), a(3));
    unknown.tokens[0] = 512;
    other.request_slot += 1;
    let found = read(&[
        (&requests[2], &unknown),
        (&requests[3], &other),
        (&requests[3], &written[3].answer),
    ]);
    assert!(found[0].is_err() && found[1].is_err(), "{found:?}");
    assert_eq!(found[2], Ok(None));
    // Reading is not writing: no session was run for any of it.
    assert_eq!(runner.ran(&lane_model()).unwrap(), ran);
}

/// One signed call, as sent, and what the node answers.
async fn post(url: &str, path: &str, key: &Pubkey, body: String, signature: &str) -> (u16, Value) {
    let response = reqwest::Client::new()
        .post(format!("{url}{path}"))
        .header(KEY_HEADER, key.to_string())
        .header(SIGNATURE_HEADER, signature)
        .body(body)
        .send()
        .await
        .unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

/// The routes take calls signed by a key the node lists, for this chain and this route, made
/// just now, and nothing else.
#[tokio::test(flavor = "multi_thread")]
async fn only_a_listed_keys_own_calls_are_taken() {
    let (listed, stranger) = (keypair(46), keypair(47));
    let Some(net) = Net::open("outside-calls", Some(outside(&[&listed]))).await else {
        return;
    };
    let call = |genesis: &str, at: i64| Signed {
        at,
        ..Signed::new(genesis, take(1, &[]))
    };
    let now = neuron_node::util::now_unix();
    let good = call(&net.genesis, now);
    let (body, signature) = good.sign(TAKE, &listed);
    let refused = |said: (u16, Value)| (said.0, said.1["error"].as_str().unwrap_or("").to_string());

    let said = post(
        &net.url,
        "/sync/work/take",
        &listed.pubkey(),
        body.clone(),
        &signature,
    )
    .await;
    assert_eq!((said.0, &said.1["jobs"]), (200, &json!([])), "{said:?}");

    // A key the node doesn't list, whatever it signs.
    let (theirs, their_signature) = good.sign(TAKE, &stranger);
    let said = post(
        &net.url,
        "/sync/work/take",
        &stranger.pubkey(),
        theirs,
        &their_signature,
    )
    .await;
    assert_eq!(refused(said), (403, "key".into()));
    // A listed key's name on someone else's signature.
    let said = post(
        &net.url,
        "/sync/work/take",
        &listed.pubkey(),
        body.clone(),
        &their_signature,
    )
    .await;
    assert_eq!(refused(said), (403, "signature".into()));
    // A call changed after it was signed.
    let changed = body.replace("\"room\":1", "\"room\":16");
    assert_ne!(changed, body);
    let said = post(
        &net.url,
        "/sync/work/take",
        &listed.pubkey(),
        changed,
        &signature,
    )
    .await;
    assert_eq!(refused(said), (403, "signature".into()));
    // A call signed for one route, sent to another.
    let said = post(
        &net.url,
        "/sync/work/answers",
        &listed.pubkey(),
        body.clone(),
        &signature,
    )
    .await;
    assert_eq!(refused(said), (400, "call".into()));
    let (as_answers, s) = good.sign(ANSWERS, &listed);
    let said = post(
        &net.url,
        "/sync/work/answers",
        &listed.pubkey(),
        as_answers,
        &s,
    )
    .await;
    assert_eq!(refused(said), (400, "call".into()));
    // Another chain's, and one made too long ago.
    let (elsewhere, s) = call(&Pubkey::new_unique().to_string(), now).sign(TAKE, &listed);
    let said = post(&net.url, "/sync/work/take", &listed.pubkey(), elsewhere, &s).await;
    assert_eq!(refused(said), (409, "chain".into()));
    let (old, s) = call(&net.genesis, now - 1_000).sign(TAKE, &listed);
    let said = post(&net.url, "/sync/work/take", &listed.pubkey(), old, &s).await;
    assert_eq!(refused(said), (409, "clock".into()));
    // More than a call ever is.
    let (big, s) = Signed::new(
        &net.genesis,
        Take {
            models: vec![lane_model().to_string(); 4_000],
            ..take(1, &[])
        },
    )
    .sign(TAKE, &listed);
    let said = post(&net.url, "/sync/work/take", &listed.pubkey(), big, &s).await;
    assert_eq!(refused(said), (413, "size".into()));

    // A node that takes no operators' machines has no such routes to speak of.
    let Some(alone) = Net::open("outside-none", None).await else {
        return;
    };
    let (body, signature) = call(&alone.genesis, now).sign(TAKE, &listed);
    let said = post(
        &alone.url,
        "/sync/work/take",
        &listed.pubkey(),
        body,
        &signature,
    )
    .await;
    assert_eq!(refused(said), (404, "none".into()));
}

/// A call that changes the list, signed by `by`, as the node answers it.
async fn invite(net: &Net, by: &Keypair, add: &[&Keypair], remove: &[&Keypair]) -> (u16, Value) {
    let named = |keys: &[&Keypair]| keys.iter().map(|k| k.pubkey().to_string()).collect();
    let change = Invite {
        add: named(add),
        remove: named(remove),
    };
    let (body, signature) = Signed::new(&net.genesis, change).sign(INVITE, by);
    post(
        &net.url,
        "/sync/work/invite",
        &by.pubkey(),
        body,
        &signature,
    )
    .await
}

fn listed(said: &Value) -> Vec<String> {
    let mut keys: Vec<String> = said["keys"]
        .as_array()
        .unwrap()
        .iter()
        .map(|k| k.as_str().unwrap().to_string())
        .collect();
    keys.sort();
    keys
}

/// The key that changes the list lets a machine in, and the machine gets work on its next call,
/// with no restart. Nobody else changes the list.
#[tokio::test(flavor = "multi_thread")]
async fn an_added_machine_gets_work_on_its_next_call_and_only_the_list_key_adds() {
    let (admin, machine, stranger) = (keypair(60), keypair(61), keypair(62));
    let config = OutsideConfig {
        invite_key: Some(admin.pubkey().to_string()),
        gate_key: None,
        ..outside(&[])
    };
    let Some(mut net) = Net::open("outside-invite-add", Some(config)).await else {
        return;
    };
    net.ask(0..1);
    let refused = net.client(&machine).take(take(1, &[])).await.unwrap_err();
    assert!(
        matches!(refused, CallError::Refused { status: 403, .. }),
        "{refused:?}"
    );

    let said = invite(&net, &stranger, &[&machine], &[]).await;
    assert_eq!(
        (said.0, said.1["error"].as_str()),
        (403, Some("key")),
        "{said:?}"
    );
    let said = invite(&net, &machine, &[&machine], &[]).await;
    assert_eq!(
        (said.0, said.1["error"].as_str()),
        (403, Some("key")),
        "{said:?}"
    );
    let (body, _) = Signed::new(&net.genesis, Invite::default()).sign(INVITE, &admin);
    let (_, theirs) = Signed::new(&net.genesis, Invite::default()).sign(INVITE, &stranger);
    let said = post(
        &net.url,
        "/sync/work/invite",
        &admin.pubkey(),
        body,
        &theirs,
    )
    .await;
    assert_eq!(
        (said.0, said.1["error"].as_str()),
        (403, Some("signature")),
        "{said:?}"
    );
    assert!(net.node.outside().unwrap().invited().is_empty());

    let said = invite(&net, &admin, &[&machine], &[]).await;
    assert_eq!(
        (said.0, listed(&said.1)),
        (200, vec![machine.pubkey().to_string()])
    );
    let given = net.client(&machine).take(take(1, &[])).await.unwrap();
    assert_eq!(given.jobs.len(), 1);
    let kept = std::fs::read(net.dir.join("data").join(INVITED_FILE)).unwrap();
    assert_eq!(
        serde_json::from_slice::<Value>(&kept).unwrap()["keys"],
        json!([machine.pubkey().to_string()])
    );
}

/// A machine taken off the list gets no more work, what it held goes straight back in the queue
/// for another, and the node keeps the list across a restart.
#[tokio::test(flavor = "multi_thread")]
async fn a_removed_machine_gets_nothing_more_and_what_it_held_goes_to_another() {
    let (admin, first, second) = (keypair(63), keypair(64), keypair(65));
    let config = OutsideConfig {
        invite_key: Some(admin.pubkey().to_string()),
        gate_key: None,
        ..outside(&[&first, &second])
    };
    let Some(mut net) = Net::open("outside-invite-remove", Some(config)).await else {
        return;
    };
    net.ask(0..2);
    let statuses = |net: &Net| -> Vec<String> { net.queue().into_iter().map(|e| e.1).collect() };
    let given = net.client(&first).take(take(2, &[])).await.unwrap();
    assert_eq!(given.jobs.len(), 2);
    assert_eq!(statuses(&net), ["out", "out"]);

    let said = invite(&net, &admin, &[], &[&first]).await;
    assert_eq!(
        (said.0, listed(&said.1)),
        (200, vec![second.pubkey().to_string()])
    );
    assert_eq!(statuses(&net), ["queued", "queued"]);
    let refused = net.client(&first).take(take(2, &[])).await.unwrap_err();
    assert!(
        matches!(refused, CallError::Refused { status: 403, .. }),
        "{refused:?}"
    );
    assert_eq!(
        net.client(&second)
            .take(take(2, &[]))
            .await
            .unwrap()
            .jobs
            .len(),
        2
    );

    let reopened = Outside::open(&outside(&[&first]), &net.dir.join("data"), &net.genesis).unwrap();
    assert_eq!(reopened.invited(), [second.pubkey()]);
}

/// A change somebody saw go by can't be sent again to undo a later one.
#[tokio::test(flavor = "multi_thread")]
async fn a_captured_add_sent_again_after_a_remove_is_refused() {
    let (admin, machine) = (keypair(66), keypair(67));
    let config = OutsideConfig {
        invite_key: Some(admin.pubkey().to_string()),
        gate_key: None,
        ..outside(&[])
    };
    let Some(net) = Net::open("outside-invite-replay", Some(config)).await else {
        return;
    };
    let now = neuron_node::util::now_unix();
    let change = |at: i64, add: &[&Keypair], remove: &[&Keypair]| {
        let named = |keys: &[&Keypair]| keys.iter().map(|k| k.pubkey().to_string()).collect();
        let call = Signed {
            at,
            ..Signed::new(
                &net.genesis,
                Invite {
                    add: named(add),
                    remove: named(remove),
                },
            )
        };
        call.sign(INVITE, &admin)
    };
    let (add, add_signature) = change(now, &[&machine], &[]);
    let said = post(
        &net.url,
        "/sync/work/invite",
        &admin.pubkey(),
        add.clone(),
        &add_signature,
    )
    .await;
    assert_eq!(said.0, 200, "{said:?}");
    let (remove, remove_signature) = change(now + 1, &[], &[&machine]);
    let said = post(
        &net.url,
        "/sync/work/invite",
        &admin.pubkey(),
        remove,
        &remove_signature,
    )
    .await;
    assert_eq!(said.0, 200, "{said:?}");
    assert!(net.node.outside().unwrap().invited().is_empty());

    let said = post(
        &net.url,
        "/sync/work/invite",
        &admin.pubkey(),
        add,
        &add_signature,
    )
    .await;
    assert_eq!(
        (said.0, said.1["error"].as_str()),
        (409, Some("replay")),
        "{said:?}"
    );
    assert!(net.node.outside().unwrap().invited().is_empty());

    let (own, own_signature) = change(now + 2, &[&admin], &[]);
    let said = post(
        &net.url,
        "/sync/work/invite",
        &admin.pubkey(),
        own,
        &own_signature,
    )
    .await;
    assert_eq!(
        (said.0, said.1["error"].as_str()),
        (400, Some("own key")),
        "{said:?}"
    );
}

async fn join(net: &Net, who: &Keypair) -> (u16, Value) {
    let (body, signature) = Signed::new(&net.genesis, Join::default()).sign(JOIN, who);
    post(&net.url, "/sync/work/join", &who.pubkey(), body, &signature).await
}

async fn requested(net: &Net, by: &Keypair) -> (u16, Value) {
    let (body, signature) = Signed::new(&net.genesis, Requests::default()).sign(REQUESTS, by);
    post(
        &net.url,
        "/sync/work/requests",
        &by.pubkey(),
        body,
        &signature,
    )
    .await
}

fn asked(said: &Value) -> Vec<String> {
    said["requests"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["key"].as_str().unwrap().to_string())
        .collect()
}

fn state(said: &(u16, Value)) -> (u16, Option<&str>) {
    (said.0, said.1["state"].as_str())
}

/// A machine that isn't listed asks to join with a call its key signed. The node keeps the
/// request, with when it came, and the machine is still given nothing.
#[tokio::test(flavor = "multi_thread")]
async fn a_machine_that_is_not_listed_asks_to_join_and_the_node_keeps_the_request() {
    let (admin, machine) = (keypair(70), keypair(71));
    let config = OutsideConfig {
        invite_key: Some(admin.pubkey().to_string()),
        gate_key: None,
        ..outside(&[])
    };
    let Some(net) = Net::open("outside-join", Some(config)).await else {
        return;
    };
    let before = neuron_node::util::now_unix();
    assert_eq!(state(&join(&net, &machine).await), (200, Some("waiting")));
    assert_eq!(state(&join(&net, &machine).await), (200, Some("waiting")));
    let said = requested(&net, &admin).await;
    assert_eq!(said.0, 200, "{said:?}");
    assert_eq!(asked(&said.1), [machine.pubkey().to_string()]);
    assert!(said.1["requests"][0]["at"].as_i64().unwrap() >= before);
    let refused = net.client(&machine).take(take(1, &[])).await.unwrap_err();
    assert!(
        matches!(refused, CallError::Refused { status: 403, .. }),
        "{refused:?}"
    );
    assert!(net.node.outside().unwrap().invited().is_empty());

    invite(&net, &admin, &[&machine], &[]).await;
    assert_eq!(state(&join(&net, &machine).await), (200, Some("invited")));
    assert!(asked(&requested(&net, &admin).await.1).is_empty());
}

/// A request not signed by the key it names is refused and keeps nothing, and only the invite
/// key reads the list of requests.
#[tokio::test(flavor = "multi_thread")]
async fn a_request_not_signed_by_the_key_it_names_is_refused_and_only_the_invite_key_lists() {
    let (admin, machine, other) = (keypair(72), keypair(73), keypair(74));
    let config = OutsideConfig {
        invite_key: Some(admin.pubkey().to_string()),
        gate_key: None,
        ..outside(&[])
    };
    let Some(net) = Net::open("outside-join-forged", Some(config)).await else {
        return;
    };
    let (body, _) = Signed::new(&net.genesis, Join::default()).sign(JOIN, &machine);
    let (_, theirs) = Signed::new(&net.genesis, Join::default()).sign(JOIN, &other);
    let said = post(
        &net.url,
        "/sync/work/join",
        &machine.pubkey(),
        body,
        &theirs,
    )
    .await;
    assert_eq!(
        (said.0, said.1["error"].as_str()),
        (403, Some("signature")),
        "{said:?}"
    );

    let (body, signature) = Signed::new(&net.genesis, Join::default()).sign(TAKE, &machine);
    let said = post(
        &net.url,
        "/sync/work/join",
        &machine.pubkey(),
        body,
        &signature,
    )
    .await;
    assert_eq!(
        (said.0, said.1["error"].as_str()),
        (400, Some("call")),
        "{said:?}"
    );

    let said = join(&net, &admin).await;
    assert_eq!(
        (said.0, said.1["error"].as_str()),
        (403, Some("key")),
        "{said:?}"
    );
    assert!(net
        .node
        .outside()
        .unwrap()
        .requests(neuron_node::util::now_unix())
        .is_empty());

    join(&net, &machine).await;
    let said = requested(&net, &machine).await;
    assert_eq!(
        (said.0, said.1["error"].as_str()),
        (403, Some("key")),
        "{said:?}"
    );
    assert_eq!(asked(&requested(&net, &admin).await.1).len(), 1);
}

/// One person with many keys can't fill the list: past the most kept, a new key is turned away,
/// and a key already waiting still hears that it waits.
#[tokio::test(flavor = "multi_thread")]
async fn requests_stop_at_the_most_kept_and_a_key_waiting_already_is_not_turned_away() {
    let first = keypair(75);
    let Some(net) = Net::open("outside-join-cap", Some(outside(&[]))).await else {
        return;
    };
    join(&net, &first).await;
    for _ in 1..MAX_REQUESTS {
        assert_eq!(state(&join(&net, &Keypair::new()).await).0, 200);
    }
    let over = join(&net, &Keypair::new()).await;
    assert_eq!(
        (over.0, over.1["error"].as_str()),
        (503, Some("full")),
        "{over:?}"
    );
    assert_eq!(state(&join(&net, &first).await), (200, Some("waiting")));
    assert_eq!(
        net.node
            .outside()
            .unwrap()
            .requests(neuron_node::util::now_unix())
            .len(),
        MAX_REQUESTS
    );
}

/// `neuron-node write` with a key the node doesn't list asks to join once, does nothing else,
/// and starts writing on its own once the team lets the key in.
#[tokio::test(flavor = "multi_thread")]
async fn a_machine_that_is_not_listed_asks_to_join_and_writes_once_it_is_let_in() {
    let (admin, machine) = (keypair(76), keypair(77));
    let config = OutsideConfig {
        invite_key: Some(admin.pubkey().to_string()),
        gate_key: None,
        ..outside(&[])
    };
    let Some(mut net) = Net::open("outside-join-writes", Some(config)).await else {
        return;
    };
    let writer = net
        .writer("writer", &machine, "processor")
        .await
        .asking_again_every(Duration::from_millis(50));
    net.ask(0..2);
    let (_pace, task) = start(writer);
    let started = Instant::now();
    while net
        .node
        .outside()
        .unwrap()
        .requests(neuron_node::util::now_unix())
        .len()
        != 1
    {
        assert!(
            started.elapsed() < Duration::from_secs(20),
            "no request to join"
        );
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert_eq!(
        net.node
            .outside()
            .unwrap()
            .requests(neuron_node::util::now_unix())[0]
            .0,
        machine.pubkey()
    );
    assert!(net.queue().iter().all(|(_, status)| status == "queued"));

    invite(&net, &admin, &[&machine], &[]).await;
    net.answered(2).await;
    assert_eq!(net.standing(&machine).written, 2);
    task.abort();
}

/// A machine of the test's own that only reads other machines' answers again, with an engine
/// that is right: what an honest `neuron-node write` does with the answers it is given.
async fn read_for(
    net: &Net,
    checker: &Keypair,
    honest: &Honest,
    take: Take,
) -> (usize, Vec<String>) {
    let client = net.client(checker);
    let given = client.take(take).await.unwrap();
    let mut found = Vec::new();
    for check in &given.checks {
        let (conversation, state) = check.job.decode().unwrap();
        let request = Request {
            conversation,
            state,
        };
        let answer = check.answer.decode().unwrap();
        let reading = honest
            .0
            .read_again(&[(&request, &answer)])
            .remove(0)
            .unwrap();
        found.push(CheckedRecord {
            conversation: conversation.to_string(),
            request_slot: answer.request_slot,
            right: reading.differs.is_none(),
        });
    }
    if found.is_empty() {
        return (0, Vec::new());
    }
    (
        given.checks.len(),
        client.checked(found).await.unwrap().checks,
    )
}

fn can_read(room: usize) -> Take {
    Take {
        models: Vec::new(),
        room: 0,
        holding: Vec::new(),
        wait_ms: 0,
        checks: room,
        cards: 0,
        card_bytes: None,
        shared: false,
    }
}

fn slow_to_give_up() -> LaneConfig {
    LaneConfig {
        check_wait_ms: 120_000,
        ..Default::default()
    }
}

async fn until_all_are_with_checkers(net: &Net, n: usize) {
    let started = Instant::now();
    while net.queue().iter().filter(|(_, s)| s == "checking").count() < n {
        assert!(
            started.elapsed() < Duration::from_secs(60),
            "{:?}",
            net.queue()
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

/// One machine writes, another only reads again: the writer is never offered its own answers,
/// the other gets them all, and the node's own cards read none.
async fn two_machines(name: &str, level: Option<u8>, checked_by_machine: bool) {
    let (a, b) = (keypair(40), keypair(41));
    let Some(mut net) = Net::open_levels(name, Some(outside(&[&a, &b])), slow_to_give_up()).await
    else {
        return;
    };
    let honest = Honest::new(&net);
    let (n, taken) = read_for(&net, &b, &honest, can_read(8)).await;
    assert_eq!((n, taken.len()), (0, 0));
    net.ask_at(0..6, level);
    let (pace, ended) = start(net.writer("writer-a", &a, "processor").await);
    if checked_by_machine {
        until_all_are_with_checkers(&net, 6).await;
        let (_, own) = read_for(&net, &a, &honest, can_read(8)).await;
        assert!(own.is_empty(), "the writer was offered its own answers");
        let (n, taken) = read_for(&net, &b, &honest, can_read(8)).await;
        assert_eq!((n, taken), (6, vec!["taken".to_string(); 6]));
    }
    net.answered(6).await;
    let checks = net.node.lane().unwrap().look_status().checks;
    if checked_by_machine {
        assert_eq!((checks.by_machines, checks.by_node), (6, 0));
    } else {
        assert_eq!(checks.by_machines, 0);
        assert!(checks.by_node <= 6, "{checks:?}");
    }
    if checked_by_machine {
        assert_eq!(net.standing(&a).written, 6);
    }
    pace.send(Pace::Finish).unwrap();
    ended.await.unwrap().unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_level_1_answer_is_read_again_by_a_machine_that_did_not_write_it() {
    two_machines("levels-two", Some(1), true).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_conversation_with_no_level_is_level_1_once_the_chain_has_levels() {
    two_machines("levels-none", None, true).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_level_0_answer_is_not_handed_to_another_machine() {
    two_machines("levels-zero", Some(0), false).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn before_the_chain_has_levels_a_machines_answer_is_read_by_the_node_as_it_was() {
    let (a, b) = (keypair(40), keypair(41));
    let Some(mut net) = Net::open("levels-before", Some(outside(&[&a, &b]))).await else {
        return;
    };
    let honest = Honest::new(&net);
    read_for(&net, &b, &honest, can_read(8)).await;
    net.ask(0..4);
    let (pace, ended) = start(net.writer("writer-a", &a, "processor").await);
    net.answered(4).await;
    let checks = net.node.lane().unwrap().look_status().checks;
    assert_eq!((checks.by_machines, checks.by_node), (0, 4));
    pace.send(Pace::Finish).unwrap();
    ended.await.unwrap().unwrap();
}

/// The only machine wrote the answers, so the node's own card reads them again.
#[tokio::test(flavor = "multi_thread")]
async fn with_one_machine_the_nodes_own_card_reads_a_level_1_answer_again() {
    let a = keypair(40);
    let Some(mut net) =
        Net::open_levels("levels-one", Some(outside(&[&a])), slow_to_give_up()).await
    else {
        return;
    };
    net.ask_at(0..4, Some(1));
    let (pace, ended) = start(net.writer("writer-a", &a, "processor").await);
    net.answered(4).await;
    let checks = net.node.lane().unwrap().look_status().checks;
    assert_eq!(
        (checks.by_machines, checks.by_node, checks.lapsed),
        (0, 4, 0)
    );
    pace.send(Pace::Finish).unwrap();
    ended.await.unwrap().unwrap();
}

/// The node's one card wrote them, and a machine that asked to read reads them.
#[tokio::test(flavor = "multi_thread")]
async fn a_machine_reads_again_what_the_nodes_one_card_wrote() {
    let b = keypair(41);
    let config = OutsideConfig {
        write_here: true,
        ..outside(&[&b])
    };
    let Some(mut net) = Net::open_levels("levels-card", Some(config), slow_to_give_up()).await
    else {
        return;
    };
    let honest = Honest::new(&net);
    read_for(&net, &b, &honest, can_read(8)).await;
    net.ask_at(0..4, Some(1));
    until_all_are_with_checkers(&net, 4).await;
    let (n, taken) = read_for(&net, &b, &honest, can_read(8)).await;
    assert_eq!((n, taken), (4, vec!["taken".to_string(); 4]));
    net.answered(4).await;
    let checks = net.node.lane().unwrap().look_status().checks;
    assert_eq!((checks.by_machines, checks.by_node), (4, 0));
}

fn one_card_waiting(wait_ms: u64) -> LaneConfig {
    LaneConfig {
        cards: Some("processor".into()),
        check_wait_ms: wait_ms,
        ..Default::default()
    }
}

/// A node with one card and no machine: level 1 answers wait a little, then the card that wrote
/// them reads them again as a last resort, and it says that this is not a second check.
#[tokio::test(flavor = "multi_thread")]
async fn a_one_card_node_with_no_machine_says_level_1_cant_get_a_second_card_and_reads_after_the_wait(
) {
    let Some(mut net) = Net::open_levels("levels-single", None, one_card_waiting(300)).await else {
        return;
    };
    net.ask_at(0..4, Some(1));
    net.answered(4).await;
    let look = net.node.lane().unwrap().look_status();
    assert!(!look.has_second_card);
    assert_eq!(
        (
            look.checks.by_machines,
            look.checks.by_node,
            look.checks.on_writers_card,
            look.checks.lapsed
        ),
        (0, 0, 4, 4)
    );
    let queue = result(&net.node, "getLaneQueue", json!([]));
    let note = queue["levelOne"]["note"].as_str().unwrap();
    assert!(
        note.contains("level 1")
            && note.contains("second card")
            && note.contains("one card")
            && note.contains("last resort")
            && note.contains("not a second check"),
        "{note}"
    );
    assert_eq!(queue["levelOne"]["waitMs"], 300);
    assert_eq!(queue["levelOne"]["checkedByNode"], 0);
    assert_eq!(queue["levelOne"]["readOnWritersCard"], 4);
    assert_eq!(queue["levelOne"]["readByNodeAfterWaiting"], 4);
}

/// The last resort reads: a level 1 answer the node's one card wrote wrong is caught on that
/// card, never recorded, and written again.
#[tokio::test(flavor = "multi_thread")]
async fn a_level_1_answer_a_one_card_node_wrote_wrong_is_caught_on_that_card() {
    let Some(mut net) = Net::open_levels("levels-single-wrong", None, one_card_waiting(300)).await
    else {
        return;
    };
    net.node.lane_runner().unwrap().fake_wrong_writes_on(0, 1);
    net.ask_at(0..4, Some(1));
    net.answered(4).await;
    let look = net.node.lane().unwrap().look_status();
    assert_eq!(
        (look.checks.by_node, look.checks.on_writers_card),
        (0, 5),
        "four answers and the one written again were read on the card"
    );
    assert!(look.numbers.out.is_empty(), "the only card stays in use");
}

/// With two cards and no machine, a no-level conversation on a chain with levels is level 1:
/// every answer is read again on the other card, even with the shares at none.
#[tokio::test(flavor = "multi_thread")]
async fn on_a_chain_with_levels_a_no_level_answer_is_read_again_whatever_the_shares_say() {
    let lane = LaneConfig {
        cards: Some("processor,processor".into()),
        second_look_idle: neuron_node::lane::Share::None,
        second_look_busy: neuron_node::lane::Share::None,
        ..Default::default()
    };
    let Some(mut net) = Net::open_levels("levels-shares", None, lane).await else {
        return;
    };
    net.ask(0..6);
    net.answered(6).await;
    let look = net.node.lane().unwrap().look_status();
    assert!(look.has_second_card);
    assert_eq!(look.numbers.read, 6);
}

fn says(take: &str, field: &str) -> bool {
    take.contains(&format!("\"{field}\""))
}

async fn in_front(
    to: std::net::SocketAddr,
    takes: Arc<std::sync::Mutex<Vec<String>>>,
    refuses: &'static [&'static str],
) -> std::net::SocketAddr {
    type Behind = (
        std::net::SocketAddr,
        Arc<std::sync::Mutex<Vec<String>>>,
        &'static [&'static str],
    );
    async fn pass(State((to, takes, refuses)): State<Behind>, request: HttpRequest) -> Response {
        let (parts, body) = request.into_parts();
        let body = axum::body::to_bytes(body, 8 << 20).await.unwrap();
        let path = parts
            .uri
            .path_and_query()
            .map(|p| p.as_str())
            .unwrap_or("/");
        if refuses.contains(&"checks") && path.starts_with("/sync/check/") {
            return StatusCode::NOT_FOUND.into_response();
        }
        if path == "/sync/work/take" {
            let take = String::from_utf8_lossy(&body).to_string();
            let is_refused = refuses.iter().any(|field| says(&take, field));
            takes.lock().unwrap().push(take);
            if is_refused {
                let said = r#"{"error":"call","message":"This isn't a call this route takes (version 1)."}"#;
                let mut out = said.into_response();
                *out.status_mut() = StatusCode::BAD_REQUEST;
                out.headers_mut()
                    .insert("content-type", "application/json".parse().unwrap());
                return out;
            }
        }
        let mut call = reqwest::Client::new().request(parts.method, format!("http://{to}{path}"));
        for (name, value) in &parts.headers {
            if name != "host" && name != "content-length" {
                call = call.header(name, value);
            }
        }
        let response = call.body(body).send().await.unwrap();
        let (status, headers) = (response.status(), response.headers().clone());
        let mut out = response.bytes().await.unwrap().to_vec().into_response();
        *out.status_mut() = status;
        if let Some(kind) = headers.get("content-type") {
            out.headers_mut().insert("content-type", kind.clone());
        }
        out
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let app = Router::new()
        .fallback(pass)
        .with_state((to, takes, refuses));
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    addr
}

#[tokio::test(flavor = "multi_thread")]
async fn a_writer_whose_node_refuses_checks_asks_again_without_them_and_keeps_writing() {
    let a = keypair(40);
    let Some(mut net) = Net::open("outside-older", Some(outside(&[&a]))).await else {
        return;
    };
    let takes = Arc::default();
    let behind = net.url.trim_start_matches("http://").parse().unwrap();
    let older = in_front(behind, Arc::clone(&takes), &["checks"]).await;
    let mut options = net.write_options("writer-older", &a, "processor,processor");
    options.from = format!("http://{older}");
    let writer = Writer::open(&options).await.unwrap();
    assert_eq!(writer.answers_from(&lane_model()), Some(AnswersFrom::Here));
    net.ask(0..4);
    let (pace, ended) = start(writer);
    net.answered(4).await;
    assert_eq!(net.standing(&a).written, 4);
    {
        let takes = takes.lock().unwrap();
        assert!(takes.len() >= 2, "{takes:?}");
        assert!(
            says(&takes[0], "checks"),
            "it offered to read answers first"
        );
        assert!(
            takes[1..].iter().all(|take| !says(take, "checks")),
            "{takes:?}"
        );
    }
    pace.send(Pace::Finish).unwrap();
    ended.await.unwrap().unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_writer_whose_node_refuses_its_cards_memory_asks_again_without_it_and_keeps_writing() {
    let a = keypair(40);
    let Some(mut net) = Net::open("outside-older-memory", Some(outside(&[&a]))).await else {
        return;
    };
    let takes = Arc::default();
    let behind = net.url.trim_start_matches("http://").parse().unwrap();
    let older = in_front(behind, Arc::clone(&takes), &["cardBytes"]).await;
    let mut options = net.write_options("writer-older-memory", &a, "processor,processor");
    options.from = format!("http://{older}");
    options.fake_cards_memory = Some(CardsMemory {
        bytes: 36 << 30,
        shared: false,
    });
    let writer = Writer::open(&options).await.unwrap();
    net.ask(0..4);
    let (pace, ended) = start(writer);
    net.answered(4).await;
    assert_eq!(net.standing(&a).written, 4);
    {
        let takes = takes.lock().unwrap();
        assert!(takes.len() >= 2, "{takes:?}");
        assert!(
            says(&takes[0], "cardBytes"),
            "it said its cards' memory first"
        );
        assert!(
            takes[1..].iter().all(|take| !says(take, "cardBytes")),
            "{takes:?}"
        );
        assert!(
            says(&takes[1], "checks"),
            "it still offers to read answers: {takes:?}"
        );
    }
    pace.send(Pace::Finish).unwrap();
    ended.await.unwrap().unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_writer_whose_node_knows_neither_card_memory_nor_checks_drops_both_and_keeps_writing() {
    let a = keypair(40);
    let Some(mut net) = Net::open("outside-oldest", Some(outside(&[&a]))).await else {
        return;
    };
    let takes = Arc::default();
    let behind = net.url.trim_start_matches("http://").parse().unwrap();
    let older = in_front(behind, Arc::clone(&takes), &["cardBytes", "checks"]).await;
    let mut options = net.write_options("writer-oldest", &a, "processor,processor");
    options.from = format!("http://{older}");
    options.fake_cards_memory = Some(CardsMemory {
        bytes: 36 << 30,
        shared: true,
    });
    let writer = Writer::open(&options).await.unwrap();
    net.ask(0..4);

    let (pace, ended) = start(writer);
    net.answered(4).await;

    let said: Vec<[bool; 3]> = {
        let takes = takes.lock().unwrap();
        let fields = ["cardBytes", "shared", "checks"];
        takes
            .iter()
            .map(|take| fields.map(|field| says(take, field)))
            .collect()
    };
    assert_eq!(said[..2], [[true, true, true], [false, false, true]]);
    assert!(said[2..].iter().all(|take| *take == [false; 3]), "{said:?}");
    pace.send(Pace::Finish).unwrap();
    ended.await.unwrap().unwrap();
}

/// A machine reads other machines' answers on a card it keeps for them, so it offers to only
/// while two of its cards are free: one card never offers, and two offer at the first call.
#[tokio::test(flavor = "multi_thread")]
async fn a_machine_offers_to_read_answers_again_only_with_a_card_to_keep_for_them() {
    let a = keypair(40);
    let Some(net) = Net::open("outside-keeps-a-card", Some(outside(&[&a]))).await else {
        return;
    };
    let behind = net.url.trim_start_matches("http://").parse().unwrap();
    for (cards, offers) in [("processor", false), ("processor,processor", true)] {
        let takes: Arc<std::sync::Mutex<Vec<String>>> = Arc::default();
        let front = in_front(behind, Arc::clone(&takes), &[]).await;
        let mut options = net.write_options(&format!("writer-{offers}"), &a, cards);
        options.from = format!("http://{front}");
        let (pace, ended) = start(Writer::open(&options).await.unwrap());
        let started = Instant::now();
        while takes.lock().unwrap().is_empty() {
            assert!(started.elapsed() < Duration::from_secs(30));
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        pace.send(Pace::Finish).unwrap();
        ended.await.unwrap().unwrap();
        assert_eq!(says(&takes.lock().unwrap()[0], "checks"), offers, "{cards}");
    }
}

/// Waits until `key` has had `written` answers counted right, and holds that the machine's
/// task hasn't ended meanwhile.
async fn until_written(
    net: &Net,
    key: &Keypair,
    written: u64,
    ended: &tokio::task::JoinHandle<anyhow::Result<()>>,
) {
    let started = Instant::now();
    while net.standing(key).written < written {
        assert!(!ended.is_finished(), "the machine stopped");
        assert!(
            started.elapsed() < Duration::from_secs(60),
            "{:?} after a minute; the queue: {:?}",
            net.standing(key),
            net.queue()
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

/// A machine with two free cards is given an answer to read and more requests than one card
/// holds, among them one it held before it started. It keeps one card to read and asks only
/// for the requests the other can write.
#[tokio::test(flavor = "multi_thread")]
async fn a_machine_given_an_answer_to_read_and_many_requests_keeps_a_card_to_read_it() {
    let (a, b) = (keypair(40), keypair(41));
    let Some(mut net) = Net::open_levels(
        "levels-read-and-write",
        Some(outside(&[&a, &b])),
        slow_to_give_up(),
    )
    .await
    else {
        return;
    };
    let honest = Honest::new(&net);
    read_for(&net, &a, &honest, can_read(8)).await;
    let first = net.ask_at(0..1, Some(1))[0];
    let other = net.client(&b);
    let given = other.take(take(1, &[])).await.unwrap();
    let (conversation, state) = given.jobs[0].decode().unwrap();
    assert_eq!(conversation, first);
    other
        .answers(&[honest.answer(conversation, &state)])
        .await
        .unwrap();
    until_all_are_with_checkers(&net, 1).await;
    net.ask_at(1..18, Some(1));
    let held = net.client(&a).take(take(1, &[])).await.unwrap();
    assert_eq!(held.jobs.len(), 1);
    let (pace, ended) = start(net.writer("writer-a", &a, "processor,processor").await);
    until_written(&net, &a, 17, &ended).await;
    net.answered(18).await;
    let checks = net.node.lane().unwrap().look_status().checks;
    assert_eq!(checks.by_machines, 1);
    assert_eq!(net.standing(&b).written, 1);
    pace.send(Pace::Finish).unwrap();
    ended.await.unwrap().unwrap();
}

/// A machine waiting in its call to read answers again is woken as soon as one is there to
/// read, whether the node's one card wrote it or another machine did.
async fn woken_to_read(name: &str, by_machine: bool) {
    let (a, b) = (keypair(40), keypair(41));
    let config = OutsideConfig {
        write_here: !by_machine,
        ..outside(&[&a, &b])
    };
    let lane = LaneConfig {
        cards: Some("processor".into()),
        ..slow_to_give_up()
    };
    let Some(mut net) = Net::open_levels(name, Some(config), lane).await else {
        return;
    };
    let reader = net.client(&b);
    let waiting = tokio::spawn(async move {
        let started = Instant::now();
        let given = reader
            .take(Take {
                wait_ms: 20_000,
                ..can_read(8)
            })
            .await
            .unwrap();
        (given.checks.len(), started.elapsed())
    });
    tokio::time::sleep(Duration::from_millis(300)).await;
    net.ask_at(0..1, Some(1));
    let writer = match by_machine {
        true => Some(start(net.writer("writer-a", &a, "processor").await)),
        false => None,
    };
    let (checks, waited) = waiting.await.unwrap();
    assert_eq!(checks, 1);
    assert!(waited < Duration::from_secs(10), "woken after {waited:?}");
    if let Some((pace, ended)) = writer {
        pace.send(Pace::Finish).unwrap();
        ended.await.unwrap().unwrap();
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_waiting_to_read_is_woken_by_an_answer_the_nodes_card_wrote() {
    woken_to_read("levels-woken-card", false).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_waiting_to_read_is_woken_by_an_answer_another_machine_wrote() {
    woken_to_read("levels-woken-machine", true).await;
}

/// A node whose cards only read again: a card waiting for work is idle, so level 0 answers are
/// read by the idle share.
#[tokio::test(flavor = "multi_thread")]
async fn a_node_that_only_reads_draws_level_0_answers_from_the_idle_share() {
    let a = keypair(40);
    let lane = LaneConfig {
        second_look_idle: neuron_node::lane::Share::All,
        second_look_busy: neuron_node::lane::Share::None,
        ..Default::default()
    };
    let Some(mut net) = Net::open_levels("levels-zero-idle", Some(outside(&[&a])), lane).await
    else {
        return;
    };
    net.ask_at(0..4, Some(0));
    let (pace, ended) = start(net.writer("writer-a", &a, "processor").await);
    net.answered(4).await;
    let checks = net.node.lane().unwrap().look_status().checks;
    assert!(checks.by_node >= 1, "{checks:?}");
    pace.send(Pace::Finish).unwrap();
    ended.await.unwrap().unwrap();
}

fn lending(admin: &Keypair, gate_key: &Keypair) -> OutsideConfig {
    lending_on(SITE, admin, gate_key)
}

fn lending_on(site: &str, admin: &Keypair, gate_key: &Keypair) -> OutsideConfig {
    OutsideConfig {
        invite_key: Some(admin.pubkey().to_string()),
        gate_key: Some(gate_key.pubkey().to_string()),
        site: Some(site.to_string()),
        ..outside(&[])
    }
}

fn words_for(wallet: &Keypair, machine: &Pubkey, genesis: &str, ago: i64) -> WalletWords {
    let issued_at = Timestamp::now() - SignedDuration::from_secs(ago);
    WalletWords {
        site: SITE.into(),
        wallet: wallet.pubkey(),
        statement: link_words::statement(machine),
        nonce: "3f9a1c7e5b2d4860".into(),
        issued_at,
        expires_at: issued_at + SignedDuration::from_mins(5),
        chain: genesis.into(),
    }
}

fn signed_by(wallet: &Keypair, words: WalletWords) -> Link {
    let words = words.to_string();
    let signature = neuron_node::util::b64(wallet.sign_message(words.as_bytes()).as_ref());
    Link { words, signature }
}

fn wallet_says(wallet: &Keypair, machine: &Pubkey, genesis: &str, ago: i64) -> Link {
    signed_by(wallet, words_for(wallet, machine, genesis, ago))
}

async fn link(net: &Net, machine: &Keypair, call: impl Serialize) -> (u16, Value) {
    let (body, signature) = Signed::new(&net.genesis, call).sign(LINK, machine);
    post(
        &net.url,
        "/sync/work/link",
        &machine.pubkey(),
        body,
        &signature,
    )
    .await
}

async fn link_to(net: &Net, machine: &Keypair, wallet: &Keypair, ago: i64) -> (u16, Value) {
    let said = wallet_says(wallet, &machine.pubkey(), &net.genesis, ago);
    link(net, machine, said).await
}

async fn gate_says(net: &Net, by: &Keypair, wallets: &[&Keypair], ahead: i64) -> (u16, Value) {
    let call = Signed {
        at: neuron_node::util::now_unix() + ahead,
        ..Signed::new(
            &net.genesis,
            Gate {
                passing: wallets.iter().map(|w| w.pubkey().to_string()).collect(),
            },
        )
    };
    let (body, signature) = call.sign(GATE, by);
    post(&net.url, "/sync/work/gate", &by.pubkey(), body, &signature).await
}

fn why(said: (u16, Value)) -> (u16, String) {
    (said.0, said.1["error"].as_str().unwrap_or("").to_string())
}

fn refused_with(e: CallError) -> (u16, String) {
    match e {
        CallError::Refused { status, error, .. } => (status, error),
        other => panic!("{other:?}"),
    }
}

async fn lend(net: &Net, machine: &Keypair, wallet: &Keypair, gate_key: &Keypair, ahead: i64) {
    assert_eq!(link_to(net, machine, wallet, 5).await.0, 200);
    assert_eq!(state(&join(net, machine).await), (200, Some("waiting")));
    assert_eq!(gate_says(net, gate_key, &[wallet], ahead).await.0, 200);
    assert_eq!(state(&join(net, machine).await), (200, Some("invited")));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_link_signed_by_only_one_side_or_for_another_machine_or_chain_is_refused() {
    let (admin, gate_key) = (keypair(80), keypair(81));
    let (machine, other_machine, wallet, thief) =
        (keypair(82), keypair(83), keypair(84), keypair(85));
    let Some(net) = Net::open("outside-link-sides", Some(lending(&admin, &gate_key))).await else {
        return;
    };
    let node = net.node.outside().unwrap();

    let by_thief = signed_by(
        &thief,
        words_for(&wallet, &machine.pubkey(), &net.genesis, 5),
    );
    assert_eq!(
        why(link(&net, &machine, by_thief).await),
        (403, "wallet".into())
    );

    let for_other = wallet_says(&wallet, &other_machine.pubkey(), &net.genesis, 5);
    assert_eq!(
        why(link(&net, &machine, for_other).await),
        (403, "wallet".into())
    );

    let for_other_chain = wallet_says(&wallet, &machine.pubkey(), "SomeOtherChain", 5);
    assert_eq!(
        why(link(&net, &machine, for_other_chain).await),
        (409, "chain".into())
    );

    let on_another_site = WalletWords {
        site: "https://neuronnetwork.example".into(),
        ..words_for(&wallet, &machine.pubkey(), &net.genesis, 5)
    };
    assert_eq!(
        why(link(&net, &machine, signed_by(&wallet, on_another_site)).await),
        (403, "site".into())
    );

    let theirs = wallet_says(&wallet, &machine.pubkey(), &net.genesis, 5);
    let (body, _) = Signed::new(&net.genesis, theirs.clone()).sign(LINK, &machine);
    let (_, by_wallet_only) = Signed::new(&net.genesis, theirs).sign(LINK, &wallet);
    let said = post(
        &net.url,
        "/sync/work/link",
        &machine.pubkey(),
        body,
        &by_wallet_only,
    )
    .await;
    assert_eq!(why(said), (403, "signature".into()));
    assert_eq!(node.wallet_of(&machine.pubkey()), None);

    let said = link_to(&net, &machine, &wallet, 5).await;
    assert_eq!(said.0, 200, "{said:?}");
    assert_eq!(said.1["wallet"], wallet.pubkey().to_string());
    assert_eq!(said.1["state"], "linked");
    assert_eq!(node.wallet_of(&machine.pubkey()), Some(wallet.pubkey()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_link_sent_again_is_refused_and_does_not_point_the_machine_back_at_its_old_wallet() {
    let (admin, gate_key) = (keypair(86), keypair(87));
    let (machine, first, second) = (keypair(88), keypair(89), keypair(90));
    let Some(net) = Net::open("outside-link-replay", Some(lending(&admin, &gate_key))).await else {
        return;
    };
    let node = net.node.outside().unwrap();

    let old = wallet_says(&first, &machine.pubkey(), &net.genesis, 60);
    assert_eq!(link(&net, &machine, old.clone()).await.0, 200);
    assert_eq!(
        why(link(&net, &machine, old.clone()).await),
        (409, "replay".into())
    );
    assert_eq!(link_to(&net, &machine, &second, 30).await.0, 200);
    assert_eq!(node.wallet_of(&machine.pubkey()), Some(second.pubkey()));
    assert_eq!(why(link(&net, &machine, old).await), (409, "replay".into()));
    assert_eq!(node.wallet_of(&machine.pubkey()), Some(second.pubkey()));

    let stale = link_to(&net, &machine, &first, 3_600).await;
    assert_eq!(why(stale), (409, "clock".into()));
    let ahead = link_to(&net, &machine, &first, -3_600).await;
    assert_eq!(why(ahead), (409, "clock".into()));
    assert_eq!(node.wallet_of(&machine.pubkey()), Some(second.pubkey()));
}

#[tokio::test(flavor = "multi_thread")]
async fn only_the_gates_key_says_which_wallets_pass_and_an_old_word_is_not_taken() {
    let (admin, gate_key, machine, wallet) = (keypair(91), keypair(92), keypair(93), keypair(94));
    let Some(net) = Net::open("outside-gate-key", Some(lending(&admin, &gate_key))).await else {
        return;
    };
    assert_eq!(
        why(gate_says(&net, &machine, &[&wallet], 1).await),
        (403, "key".into())
    );
    assert_eq!(
        why(gate_says(&net, &admin, &[&wallet], 1).await),
        (403, "key".into())
    );
    assert_eq!(gate_says(&net, &gate_key, &[&wallet], 5).await.0, 200);
    assert_eq!(
        why(gate_says(&net, &gate_key, &[], 4).await),
        (409, "replay".into())
    );
    assert_eq!(
        why(gate_says(&net, &gate_key, &[], 3).await),
        (409, "replay".into())
    );
    assert_eq!(gate_says(&net, &gate_key, &[], 6).await.0, 200);
    let said = join(&net, &gate_key).await;
    assert_eq!(
        why(said),
        (403, "key".into()),
        "the gate's key never takes work"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_linked_machine_is_let_in_when_its_wallet_passes_and_not_when_it_does_not() {
    let (admin, gate_key) = (keypair(95), keypair(96));
    let (machine, poor, wallet, poor_wallet) =
        (keypair(97), keypair(98), keypair(99), keypair(100));
    let Some(net) = Net::open("outside-let-in", Some(lending(&admin, &gate_key))).await else {
        return;
    };
    let node = net.node.outside().unwrap();
    for (m, w) in [(&machine, &wallet), (&poor, &poor_wallet)] {
        assert_eq!(link_to(&net, m, w, 5).await.0, 200);
        let refused = net.client(m).take(take(1, &[])).await.unwrap_err();
        assert_eq!(refused_with(refused), (403, "key".into()));
    }
    assert_eq!(state(&join(&net, &machine).await), (200, Some("waiting")));
    assert_eq!(state(&join(&net, &poor).await), (200, Some("waiting")));
    assert!(
        node.invited().is_empty(),
        "no word from the gate: nobody is let in"
    );

    assert_eq!(gate_says(&net, &gate_key, &[&wallet], 1).await.0, 200);
    assert_eq!(
        node.invited(),
        [machine.pubkey()],
        "the wallet that passes is let in and the other is not"
    );
    assert!(net.client(&machine).take(take(1, &[])).await.is_ok());
    assert_eq!(state(&join(&net, &poor).await), (200, Some("waiting")));
    assert_eq!(
        asked(&requested(&net, &admin).await.1),
        [poor.pubkey().to_string()]
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_order_of_the_link_the_join_and_the_gate_does_not_matter() {
    let (admin, gate_key) = (keypair(101), keypair(102));
    let (late_link, late_gate, wallet) = (keypair(103), keypair(104), keypair(105));
    let Some(net) = Net::open("outside-let-in-order", Some(lending(&admin, &gate_key))).await
    else {
        return;
    };
    let node = net.node.outside().unwrap();
    assert_eq!(gate_says(&net, &gate_key, &[&wallet], 1).await.0, 200);
    assert_eq!(state(&join(&net, &late_link).await), (200, Some("waiting")));
    let said = link_to(&net, &late_link, &wallet, 5).await;
    assert_eq!(
        (said.0, said.1["state"].as_str()),
        (200, Some("invited")),
        "{said:?}"
    );
    assert!(node.lists(&late_link.pubkey()));

    assert_eq!(gate_says(&net, &gate_key, &[], 2).await.0, 200);
    assert_eq!(link_to(&net, &late_gate, &wallet, 5).await.0, 200);
    assert_eq!(state(&join(&net, &late_gate).await), (200, Some("waiting")));
    assert_eq!(gate_says(&net, &gate_key, &[&wallet], 3).await.0, 200);
    assert!(node.lists(&late_gate.pubkey()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wallet_that_stops_passing_has_its_machine_paused_and_what_it_holds_goes_to_another() {
    let (admin, gate_key) = (keypair(106), keypair(107));
    let (lender, team, wallet) = (keypair(108), keypair(109), keypair(110));
    let config = OutsideConfig {
        keys: vec![team.pubkey().to_string()],
        ..lending(&admin, &gate_key)
    };
    let Some(mut net) = Net::open("outside-pause", Some(config)).await else {
        return;
    };
    net.ask(0..1);
    lend(&net, &lender, &wallet, &gate_key, 1).await;
    let held = net.client(&lender).take(take(1, &[])).await.unwrap();
    assert_eq!(held.jobs.len(), 1, "the lender holds the request");
    assert!(net
        .client(&team)
        .take(take(1, &[]))
        .await
        .unwrap()
        .jobs
        .is_empty());

    assert_eq!(gate_says(&net, &gate_key, &[], 2).await.0, 200);
    assert!(!net.node.outside().unwrap().lists(&lender.pubkey()));
    let refused = net.client(&lender).take(take(1, &[])).await.unwrap_err();
    let CallError::Refused {
        status,
        error,
        message,
    } = refused
    else {
        panic!("not a refusal");
    };
    assert_eq!((status, error.as_str()), (403, "paused"));
    assert!(message.contains("gate"), "{message}");
    assert_eq!(
        net.client(&team)
            .take(take(1, &[]))
            .await
            .unwrap()
            .jobs
            .len(),
        1,
        "what it held goes to another"
    );

    assert_eq!(gate_says(&net, &gate_key, &[&wallet], 3).await.0, 200);
    assert!(
        net.client(&lender).take(take(0, &[])).await.is_ok(),
        "it carries on by itself"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn only_a_machine_itself_hears_that_it_is_paused() {
    let (admin, gate_key) = (keypair(101), keypair(102));
    let (lender, wallet) = (keypair(103), keypair(104));
    let Some(net) = Net::open("outside-pause-private", Some(lending(&admin, &gate_key))).await
    else {
        return;
    };
    lend(&net, &lender, &wallet, &gate_key, 1).await;
    assert_eq!(gate_says(&net, &gate_key, &[], 2).await.0, 200);
    let stranger = keypair(105);
    let call = Signed::new(&net.genesis, take(1, &[]));
    let (body, by_a_stranger) = call.sign(TAKE, &stranger);
    let asks_as = |key: Pubkey, body: String| {
        let (url, signature) = (net.url.clone(), by_a_stranger.clone());
        async move { post(&url, "/sync/work/take", &key, body, &signature).await }
    };

    let of_the_paused = asks_as(lender.pubkey(), body.clone()).await;
    let of_an_unknown = asks_as(keypair(106).pubkey(), body).await;
    let long_of_the_paused = asks_as(lender.pubkey(), "x".repeat(65_537)).await;
    let long_of_an_unknown = asks_as(keypair(106).pubkey(), "x".repeat(65_537)).await;

    assert_eq!(of_the_paused, of_an_unknown);
    assert_eq!(of_the_paused.1["error"], "signature");
    assert_eq!(long_of_the_paused, long_of_an_unknown);
    assert_eq!(long_of_the_paused.0, 413);
    let itself = net.client(&lender).take(take(1, &[])).await.unwrap_err();
    assert_eq!(refused_with(itself), (403, "paused".into()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_long_call_by_a_stranger_does_not_show_which_machines_get_no_work() {
    let (admin, gate_key) = (keypair(101), keypair(102));
    let (working, paused) = (keypair(103), keypair(104));
    let (paying, sold) = (keypair(105), keypair(106));
    let Some(net) = Net::open("outside-long-calls", Some(lending(&admin, &gate_key))).await else {
        return;
    };
    lend(&net, &working, &paying, &gate_key, 1).await;
    lend(&net, &paused, &sold, &gate_key, 2).await;
    assert_eq!(gate_says(&net, &gate_key, &[&paying], 3).await.0, 200);
    let outside = net.node.outside().unwrap();
    assert!(outside.lists(&working.pubkey()) && !outside.lists(&paused.pubkey()));

    for path in ["/sync/work/words", "/sync/work/answers"] {
        for (length, status) in [(70_000, 403), ((4 << 20) + 1, 413)] {
            for key in [&working, &paused, &keypair(107)] {
                let said = post(&net.url, path, &key.pubkey(), "x".repeat(length), "").await;
                assert_eq!(said.0, status, "{path} {length}");
            }
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_call_held_open_ends_with_a_clear_refusal_when_the_wallet_stops_passing() {
    let (admin, gate_key) = (keypair(111), keypair(112));
    let (lender, wallet) = (keypair(113), keypair(114));
    let Some(net) = Net::open("outside-pause-held", Some(lending(&admin, &gate_key))).await else {
        return;
    };
    lend(&net, &lender, &wallet, &gate_key, 1).await;
    let client = net.client(&lender);
    let waiting = tokio::spawn(async move {
        client
            .take(Take {
                wait_ms: 20_000,
                ..take(1, &[])
            })
            .await
    });
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(gate_says(&net, &gate_key, &[], 2).await.0, 200);
    let ended = tokio::time::timeout(Duration::from_secs(5), waiting)
        .await
        .expect("the held call ended within seconds of the pause")
        .unwrap();
    let (status, error) = refused_with(ended.unwrap_err());
    assert_eq!((status, error.as_str()), (403, "paused"));
}

#[tokio::test(flavor = "multi_thread")]
async fn all_of_a_wallets_machines_pause_and_resume_together_and_another_wallets_carry_on() {
    let (admin, gate_key) = (keypair(115), keypair(116));
    let (one, two, other) = (keypair(117), keypair(118), keypair(119));
    let (wallet, other_wallet) = (keypair(120), keypair(121));
    let Some(net) = Net::open("outside-several", Some(lending(&admin, &gate_key))).await else {
        return;
    };
    let node = net.node.outside().unwrap();
    for (m, w) in [(&one, &wallet), (&two, &wallet), (&other, &other_wallet)] {
        assert_eq!(link_to(&net, m, w, 5).await.0, 200);
        join(&net, m).await;
    }
    assert_eq!(
        gate_says(&net, &gate_key, &[&wallet, &other_wallet], 1)
            .await
            .0,
        200
    );
    let listed = |keys: &[&Keypair]| {
        keys.iter()
            .map(|k| node.lists(&k.pubkey()))
            .collect::<Vec<_>>()
    };
    assert_eq!(listed(&[&one, &two, &other]), [true, true, true]);

    assert_eq!(gate_says(&net, &gate_key, &[&other_wallet], 2).await.0, 200);
    assert_eq!(listed(&[&one, &two, &other]), [false, false, true]);
    assert_eq!(
        gate_says(&net, &gate_key, &[&wallet, &other_wallet], 3)
            .await
            .0,
        200
    );
    assert_eq!(listed(&[&one, &two, &other]), [true, true, true]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_the_team_removed_is_not_let_back_in_when_its_wallet_passes() {
    let (admin, gate_key) = (keypair(122), keypair(123));
    let (machine, wallet) = (keypair(124), keypair(125));
    let Some(net) = Net::open("outside-removed", Some(lending(&admin, &gate_key))).await else {
        return;
    };
    let node = net.node.outside().unwrap();
    lend(&net, &machine, &wallet, &gate_key, 1).await;
    assert_eq!(invite(&net, &admin, &[], &[&machine]).await.0, 200);
    assert!(!node.lists(&machine.pubkey()));

    assert_eq!(gate_says(&net, &gate_key, &[&wallet], 2).await.0, 200);
    assert_eq!(state(&join(&net, &machine).await), (200, Some("waiting")));
    assert_eq!(link_to(&net, &machine, &wallet, 2).await.0, 200);
    assert!(!node.lists(&machine.pubkey()));
    assert!(node.invited().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn without_a_fresh_word_from_the_gate_a_linked_machine_is_paused() {
    let (admin, gate_key) = (keypair(126), keypair(127));
    let (listed, unlinked, wallet) = (keypair(128), keypair(129), keypair(130));
    let Some(net) = Net::open("outside-stale", Some(lending(&admin, &gate_key))).await else {
        return;
    };
    let node = net.node.outside().unwrap();
    assert_eq!(
        invite(&net, &admin, &[&listed, &unlinked], &[]).await.0,
        200
    );
    assert_eq!(link_to(&net, &listed, &wallet, 5).await.0, 200);
    let now = neuron_node::util::now_unix();
    assert!(!node.lists_at(&listed.pubkey(), now), "no word yet");
    assert!(
        node.lists_at(&unlinked.pubkey(), now),
        "a machine with no wallet is the team's"
    );

    assert_eq!(gate_says(&net, &gate_key, &[&wallet], 1).await.0, 200);
    let now = neuron_node::util::now_unix();
    assert!(node.lists_at(&listed.pubkey(), now));
    assert!(node.lists_at(&listed.pubkey(), now + GATE_FRESH_SECS - 5));
    assert!(
        !node.lists_at(&listed.pubkey(), now + GATE_FRESH_SECS + 10),
        "the word has gone stale"
    );
    assert!(node.lists_at(&unlinked.pubkey(), now + GATE_FRESH_SECS + 10));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_writer_waits_while_its_wallet_does_not_pass_and_writes_once_it_does() {
    let (admin, gate_key) = (keypair(131), keypair(132));
    let (machine, wallet) = (keypair(133), keypair(134));
    let Some(mut net) = Net::open("outside-writer-gate", Some(lending(&admin, &gate_key))).await
    else {
        return;
    };
    assert_eq!(link_to(&net, &machine, &wallet, 5).await.0, 200);
    let writer = net
        .writer("writer", &machine, "processor")
        .await
        .asking_again_every(Duration::from_millis(50));
    net.ask(0..2);
    let (_pace, task) = start(writer);
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert!(net.queue().iter().all(|(_, status)| status == "queued"));
    assert_eq!(gate_says(&net, &gate_key, &[&wallet], 1).await.0, 200);
    net.answered(2).await;
    assert_eq!(net.standing(&machine).written, 2);

    assert_eq!(gate_says(&net, &gate_key, &[], 2).await.0, 200);
    net.ask(2..3);
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert!(
        net.queue().iter().any(|(_, status)| status == "queued"),
        "paused: it takes nothing"
    );
    assert_eq!(gate_says(&net, &gate_key, &[&wallet], 3).await.0, 200);
    net.answered(1).await;
    assert_eq!(net.standing(&machine).written, 3);
    task.abort();
}

async fn unblock_says(net: &Net, by: &Keypair, wallets: &[&Keypair], ahead: i64) -> (u16, Value) {
    let call = Signed {
        at: neuron_node::util::now_unix() + ahead,
        ..Signed::new(
            &net.genesis,
            Unblock {
                wallets: wallets.iter().map(|w| w.pubkey().to_string()).collect(),
            },
        )
    };
    let (body, signature) = call.sign(UNBLOCK, by);
    post(
        &net.url,
        "/sync/work/unblock",
        &by.pubkey(),
        body,
        &signature,
    )
    .await
}

async fn lend_all(net: &Net, machines: &[&Keypair], wallet: &Keypair, gate_key: &Keypair) {
    for (i, machine) in machines.iter().enumerate() {
        assert_eq!(link_to(net, machine, wallet, 5).await.0, 200);
        join(net, machine).await;
        assert_eq!(
            gate_says(net, gate_key, &[wallet], 1 + i as i64).await.0,
            200
        );
        assert!(net.node.outside().unwrap().lists(&machine.pubkey()));
    }
}

fn take_out(net: &Net, machine: &Keypair) {
    let node = net.node.outside().unwrap();
    for _ in 0..3 {
        node.count_wrong(&machine.pubkey());
    }
    assert!(node.is_out(&machine.pubkey()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_linked_machine_gets_a_quarter_share_until_it_has_100_correct_answers() {
    let (admin, gate_key) = (keypair(140), keypair(141));
    let (lender, team, wallet) = (keypair(142), keypair(143), keypair(144));
    let config = OutsideConfig {
        keys: vec![team.pubkey().to_string()],
        ..lending(&admin, &gate_key)
    };
    let Some(net) = Net::open("outside-trial", Some(config)).await else {
        return;
    };
    let node = net.node.outside().unwrap();
    lend(&net, &lender, &wallet, &gate_key, 1).await;
    assert_eq!(node.share_pct(&lender.pubkey()), 25);
    assert_eq!(node.share_pct(&team.pubkey()), 100);
    for _ in 0..TRIAL_ANSWERS - 1 {
        node.count_right(&lender.pubkey());
    }
    assert_eq!(node.share_pct(&lender.pubkey()), 25);
    node.count_right(&lender.pubkey());
    assert_eq!(node.share_pct(&lender.pubkey()), 100);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wallet_whose_third_machine_is_taken_out_is_blocked_and_cannot_link_another() {
    let (admin, gate_key) = (keypair(145), keypair(146));
    let (one, two, three, four, fifth) = (
        keypair(147),
        keypair(148),
        keypair(149),
        keypair(150),
        keypair(151),
    );
    let (wallet, other_wallet, other_machine) = (keypair(152), keypair(153), keypair(154));
    let Some(net) = Net::open("outside-block", Some(lending(&admin, &gate_key))).await else {
        return;
    };
    let node = net.node.outside().unwrap();
    lend_all(&net, &[&one, &two, &three, &four], &wallet, &gate_key).await;
    assert_eq!(link_to(&net, &other_machine, &other_wallet, 5).await.0, 200);
    join(&net, &other_machine).await;
    assert_eq!(
        gate_says(&net, &gate_key, &[&wallet, &other_wallet], 9)
            .await
            .0,
        200
    );

    take_out(&net, &one);
    take_out(&net, &two);
    assert!(!node.is_blocked(&wallet.pubkey()));
    assert!(node.lists(&three.pubkey()) && node.lists(&four.pubkey()));

    take_out(&net, &three);
    assert!(node.is_blocked(&wallet.pubkey()));
    assert!(!node.lists(&four.pubkey()));
    let refused = net.client(&four).take(take(1, &[])).await.unwrap_err();
    assert_eq!(refused_with(refused), (403, "blocked".into()));
    assert_eq!(
        why(link_to(&net, &fifth, &wallet, 5).await),
        (403, "blocked".into())
    );
    assert_eq!(node.wallet_of(&fifth.pubkey()), None);
    assert!(node.lists(&other_machine.pubkey()));
    assert!(!node.is_blocked(&other_wallet.pubkey()));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_team_can_let_a_blocked_wallet_lend_again_and_nobody_else_can() {
    let (admin, gate_key) = (keypair(155), keypair(156));
    let (one, two, three, four, fifth) = (
        keypair(157),
        keypair(158),
        keypair(159),
        keypair(160),
        keypair(161),
    );
    let wallet = keypair(162);
    let Some(net) = Net::open("outside-unblock", Some(lending(&admin, &gate_key))).await else {
        return;
    };
    let node = net.node.outside().unwrap();
    lend_all(&net, &[&one, &two, &three, &four], &wallet, &gate_key).await;
    for machine in [&one, &two, &three] {
        take_out(&net, machine);
    }
    assert!(node.is_blocked(&wallet.pubkey()));

    assert_eq!(
        why(unblock_says(&net, &gate_key, &[&wallet], 1).await),
        (403, "key".into())
    );
    assert_eq!(
        why(unblock_says(&net, &one, &[&wallet], 1).await),
        (403, "key".into())
    );
    assert!(node.is_blocked(&wallet.pubkey()));

    let said = unblock_says(&net, &admin, &[&wallet], 5).await;
    assert_eq!((said.0, said.1["machines"].as_u64()), (200, Some(3)));
    assert_eq!(
        why(unblock_says(&net, &admin, &[&wallet], 4).await),
        (409, "replay".into())
    );
    assert!(!node.is_blocked(&wallet.pubkey()));
    assert!(!node.is_out(&one.pubkey()));
    assert!(node.lists(&four.pubkey()));
    assert_eq!(link_to(&net, &fifth, &wallet, 5).await.0, 200);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_the_team_listed_before_it_linked_is_not_let_in_again_after_the_team_removes_it()
{
    let (admin, gate_key) = (keypair(170), keypair(171));
    let (machine, wallet) = (keypair(172), keypair(173));
    let Some(net) = Net::open(
        "outside-listed-then-linked",
        Some(lending(&admin, &gate_key)),
    )
    .await
    else {
        return;
    };
    let node = net.node.outside().unwrap();
    assert_eq!(invite(&net, &admin, &[&machine], &[]).await.0, 200);
    assert_eq!(link_to(&net, &machine, &wallet, 5).await.0, 200);
    assert_eq!(gate_says(&net, &gate_key, &[&wallet], 1).await.0, 200);
    assert!(node.lists(&machine.pubkey()));

    tokio::time::sleep(Duration::from_millis(1100)).await;
    assert_eq!(invite(&net, &admin, &[], &[&machine]).await.0, 200);
    assert!(!node.lists(&machine.pubkey()));
    assert_eq!(gate_says(&net, &gate_key, &[&wallet], 2).await.0, 200);
    assert_eq!(state(&join(&net, &machine).await), (200, Some("waiting")));
    assert!(!node.lists(&machine.pubkey()));
    assert!(node.invited().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_that_is_out_or_on_a_blocked_wallet_cannot_link_to_a_fresh_wallet() {
    let (admin, gate_key) = (keypair(174), keypair(175));
    let (one, two, three, four) = (keypair(176), keypair(177), keypair(178), keypair(179));
    let (wallet, fresh) = (keypair(180), keypair(181));
    let Some(net) = Net::open("outside-relink-escape", Some(lending(&admin, &gate_key))).await
    else {
        return;
    };
    let node = net.node.outside().unwrap();
    lend_all(&net, &[&one, &two, &three, &four], &wallet, &gate_key).await;
    for machine in [&one, &two, &three] {
        take_out(&net, machine);
    }
    assert!(node.is_blocked(&wallet.pubkey()));

    assert_eq!(
        why(link_to(&net, &one, &fresh, 3).await),
        (403, "out".into())
    );
    assert_eq!(
        why(link_to(&net, &four, &fresh, 3).await),
        (403, "blocked".into())
    );
    assert_eq!(node.wallet_of(&one.pubkey()), Some(wallet.pubkey()));
    assert_eq!(node.wallet_of(&four.pubkey()), Some(wallet.pubkey()));
    assert!(node.is_blocked(&wallet.pubkey()));
    assert!(!node.is_blocked(&fresh.pubkey()));
}

#[test]
fn a_link_made_before_the_words_named_a_site_still_stands() {
    let dir = temp_dir("outside-link-kept");
    let (machine, wallet) = (keypair(208).pubkey(), keypair(209).pubkey());
    let kept = format!(r#"{{"{machine}":{{"wallet":"{wallet}","at":1797000000,"letIn":true}}}}"#);
    std::fs::write(dir.join("lane-links.json"), kept).unwrap();

    let node = Outside::open(&outside(&[]), &dir, "genesis").unwrap();

    assert_eq!(node.wallet_of(&machine), Some(wallet));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_link_from_an_older_neuron_node_is_told_which_version_it_needs() {
    let (admin, gate_key, machine, wallet) =
        (keypair(204), keypair(205), keypair(206), keypair(207));
    let Some(net) = Net::open("outside-link-older", Some(lending(&admin, &gate_key))).await else {
        return;
    };
    let from_before = json!({
        "wallet": wallet.pubkey().to_string(),
        "at": neuron_node::util::now_unix(),
        "signature": "c2lnbmVk",
    });

    let said = link(&net, &machine, from_before).await;

    assert_eq!(why(said.clone()), (400, "upgrade".into()));
    let message = said.1["message"].as_str().unwrap();
    assert!(message.contains("neuron-node 0.2.0"), "{message}");
    let node = net.node.outside().unwrap();
    assert_eq!(node.wallet_of(&machine.pubkey()), None);
}

async fn run_link(url: &str, key_file: &std::path::Path, said: &Link) -> std::process::Output {
    let words = neuron_node::util::b64(said.words.as_bytes());
    let mut command = std::process::Command::new(env!("CARGO_BIN_EXE_neuron-node"));
    command
        .args(["link", "--to", url, "--key"])
        .arg(key_file)
        .args(["--words", &words, "--signature", &said.signature])
        .env_remove("NEURON_FOLLOW_TOKEN");
    tokio::task::spawn_blocking(move || command.output().unwrap())
        .await
        .unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn the_shipped_link_command_signs_with_the_machine_key_and_the_node_takes_it() {
    let (admin, gate_key) = (keypair(182), keypair(183));
    let (machine, thief, wallet) = (keypair(184), keypair(185), keypair(186));
    let listeners = Listeners::bind("127.0.0.1:0".parse().unwrap())
        .await
        .unwrap();
    let site = format!("http://{}", listeners.http.local_addr().unwrap());
    let config = lending_on(&site, &admin, &gate_key);
    let Some(net) = Net::open("outside-link-command", Some(config)).await else {
        return;
    };
    tokio::spawn(server::serve(
        net.node.clone(),
        listeners,
        std::future::pending(),
    ));
    let node = net.node.outside().unwrap();
    let files = |name: &str, key: &Keypair| {
        let file = net.dir.join(name);
        solana_keypair::write_keypair_file(key, &file).unwrap();
        file
    };
    let (machine_file, thief_file) = (files("m.json", &machine), files("t.json", &thief));
    let said = signed_by(
        &wallet,
        WalletWords {
            site: site.clone(),
            ..words_for(&wallet, &machine.pubkey(), &net.genesis, 5)
        },
    );

    let wrong = run_link(&site, &thief_file, &said).await;
    assert!(!wrong.status.success());
    assert!(String::from_utf8_lossy(&wrong.stderr).contains("hasn't signed"));
    assert_eq!(node.wallet_of(&thief.pubkey()), None);
    assert_eq!(node.wallet_of(&machine.pubkey()), None);

    let elsewhere = run_link(&net.url, &machine_file, &said).await;
    assert!(!elsewhere.status.success());
    assert!(String::from_utf8_lossy(&elsewhere.stderr).contains("nothing was sent"));
    assert_eq!(node.wallet_of(&machine.pubkey()), None);

    let right = run_link(&site, &machine_file, &said).await;
    assert!(
        right.status.success(),
        "{}",
        String::from_utf8_lossy(&right.stderr)
    );
    assert!(String::from_utf8_lossy(&right.stdout)
        .contains(&format!("linked to {}: linked", wallet.pubkey())));
    assert_eq!(node.wallet_of(&machine.pubkey()), Some(wallet.pubkey()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_writer_on_a_blocked_wallet_waits_and_writes_soon_after_the_team_lets_it_lend_again() {
    let (admin, gate_key) = (keypair(187), keypair(188));
    let (one, two, three, machine) = (keypair(189), keypair(190), keypair(191), keypair(192));
    let wallet = keypair(193);
    let Some(mut net) = Net::open("outside-blocked-writer", Some(lending(&admin, &gate_key))).await
    else {
        return;
    };
    lend_all(&net, &[&one, &two, &three, &machine], &wallet, &gate_key).await;
    for m in [&one, &two, &three] {
        take_out(&net, m);
    }
    assert!(net.node.outside().unwrap().is_blocked(&wallet.pubkey()));
    let writer = net
        .writer("writer", &machine, "processor")
        .await
        .asking_again_every(Duration::from_millis(50));
    net.ask(0..1);
    let (_pace, task) = start(writer);
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert!(net.queue().iter().all(|(_, status)| status == "queued"));

    assert_eq!(unblock_says(&net, &admin, &[&wallet], 5).await.0, 200);
    tokio::time::timeout(Duration::from_secs(3), net.answered(1))
        .await
        .expect("it writes within seconds of the unblock");
    task.abort();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_last_word_of_the_gate_survives_a_restart_so_a_recent_one_cannot_be_sent_again() {
    let dir = temp_dir("outside-gate-restart");
    let config = outside(&[]);
    let now = neuron_node::util::now_unix();
    let first = Outside::open(&config, &dir, "genesis").unwrap();
    assert!(first.gate(now + 5, Default::default(), now).is_ok());
    drop(first);
    let again = Outside::open(&config, &dir, "genesis").unwrap();
    assert!(matches!(
        again.gate(now + 5, Default::default(), now),
        Err(NotGated::Replayed)
    ));
    assert!(matches!(
        again.gate(now + 3, Default::default(), now),
        Err(NotGated::Replayed)
    ));
    assert!(again.gate(now + 6, Default::default(), now).is_ok());
}

#[test]
fn a_corrupt_record_of_the_gates_last_word_starts_the_node_with_lending_paused_and_old_words_refused(
) {
    let dir = temp_dir("outside-gate-corrupt");
    std::fs::write(dir.join(neuron_node::outside::GATE_FILE), b"{ not json").unwrap();
    let (team, lender, wallet) = (keypair(200), keypair(201), keypair(202));
    let config = OutsideConfig {
        keys: vec![team.pubkey().to_string(), lender.pubkey().to_string()],
        ..outside(&[])
    };
    let opened = Outside::open(&config, &dir, "genesis");
    assert!(opened.is_ok(), "{:?}", opened.as_ref().err());
    let node = opened.unwrap();
    let now = neuron_node::util::now_unix();

    assert!(node
        .link(&lender.pubkey(), &wallet.pubkey(), now, now)
        .is_ok());
    assert!(
        !node.lists_at(&lender.pubkey(), now),
        "no linked machine passes"
    );
    assert!(
        node.lists_at(&team.pubkey(), now),
        "a machine the team listed works"
    );

    assert!(matches!(
        node.gate(now - 30, [wallet.pubkey()].into(), now),
        Err(NotGated::Replayed)
    ));
    assert!(matches!(
        node.gate(now, [wallet.pubkey()].into(), now),
        Err(NotGated::Replayed)
    ));
    assert!(node.gate(now + 1, [wallet.pubkey()].into(), now).is_ok());
    assert!(node.lists_at(&lender.pubkey(), now));
}

async fn lent(net: &Net, gate_key: &Keypair, machines: &[(&Keypair, &Keypair)]) {
    for (machine, wallet) in machines {
        assert_eq!(link_to(net, machine, wallet, 5).await.0, 200);
        assert_eq!(join(net, machine).await.0, 200);
    }
    let wallets: Vec<&Keypair> = machines.iter().map(|(_, wallet)| *wallet).collect();
    assert_eq!(gate_says(net, gate_key, &wallets, 1).await.0, 200);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wallets_other_machine_is_never_given_its_answers_to_read_again() {
    let (admin, gate_key) = (keypair(130), keypair(131));
    let (writer, its_other, wallet) = (keypair(132), keypair(133), keypair(134));
    let config = Some(lending(&admin, &gate_key));
    let Some(mut net) = Net::open_levels("levels-one-owner", config, slow_to_give_up()).await
    else {
        return;
    };
    lent(
        &net,
        &gate_key,
        &[(&writer, &wallet), (&its_other, &wallet)],
    )
    .await;
    let honest = Honest::new(&net);
    read_for(&net, &its_other, &honest, can_read(8)).await;

    net.ask_at(0..4, Some(1));
    let (pace, ended) = start(net.writer("writer-a", &writer, "processor").await);
    net.answered(4).await;

    let checks = net.node.lane().unwrap().look_status().checks;
    assert_eq!(
        (checks.by_machines, checks.by_node, checks.lapsed),
        (0, 4, 0)
    );
    pace.send(Pace::Finish).unwrap();
    ended.await.unwrap().unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn another_wallets_machine_reads_what_the_writers_other_machine_may_not() {
    let (admin, gate_key) = (keypair(130), keypair(131));
    let (writer, its_other, wallet) = (keypair(132), keypair(133), keypair(134));
    let (stranger, strangers_wallet) = (keypair(135), keypair(136));
    let config = Some(lending(&admin, &gate_key));
    let Some(mut net) = Net::open_levels("levels-two-owners", config, slow_to_give_up()).await
    else {
        return;
    };
    let machines = [
        (&writer, &wallet),
        (&its_other, &wallet),
        (&stranger, &strangers_wallet),
    ];
    lent(&net, &gate_key, &machines).await;
    let honest = Honest::new(&net);
    read_for(&net, &stranger, &honest, can_read(8)).await;

    net.ask_at(0..4, Some(1));
    let (pace, ended) = start(net.writer("writer-a", &writer, "processor").await);
    until_all_are_with_checkers(&net, 4).await;

    assert_eq!(read_for(&net, &its_other, &honest, can_read(8)).await.0, 0);
    assert_eq!(read_for(&net, &stranger, &honest, can_read(8)).await.0, 4);
    net.answered(4).await;
    pace.send(Pace::Finish).unwrap();
    ended.await.unwrap().unwrap();
}

async fn says_it_has(net: &Net, machine: &Keypair, name: &str) {
    let row = card_reporting::row(card_reporting::card(name, "1.0"), Found::Passed);
    let report = card_reporting::report(vec![row]);
    let (body, signature) = Signed::new(&net.genesis, report).sign(route::CARDS, machine);
    let key = machine.pubkey();
    let (status, _) = post(&net.url, route::PATH, &key, body, &signature).await;
    assert_eq!(status, 200);
}

async fn who_reads_nvidias_answers(name: &str, is_apple_proven: bool) -> (usize, usize) {
    let (writer, nvidia, apple) = (keypair(140), keypair(141), keypair(142));
    let written = match is_apple_proven {
        true => TRIAL_ANSWERS,
        false => TRIAL_ANSWERS - 1,
    };
    let records =
        json!({ apple.pubkey().to_string(): { "written": written, "late": 0, "wrong": 0 } });
    let had_records = |dir: &PathBuf, _: &mut GenesisConfig| {
        std::fs::create_dir_all(dir.join("data")).unwrap();
        std::fs::write(dir.join("data").join(STANDING_FILE), records.to_string()).unwrap();
    };
    let machines = Some(outside(&[&writer, &nvidia, &apple]));
    let net = Net::open_edited(name, machines, true, slow_to_give_up(), had_records).await;
    let Some(mut net) = net else {
        return if is_apple_proven { (0, 4) } else { (4, 0) };
    };
    says_it_has(&net, &writer, "NVIDIA GeForce RTX 3060").await;
    says_it_has(&net, &nvidia, "NVIDIA GeForce RTX 4090").await;
    says_it_has(&net, &apple, "Apple M5").await;
    let honest = Honest::new(&net);
    let can_read_the_model = || Take {
        models: vec![lane_model().to_string()],
        ..can_read(8)
    };
    read_for(&net, &nvidia, &honest, can_read_the_model()).await;
    read_for(&net, &apple, &honest, can_read_the_model()).await;

    net.ask_at(0..4, Some(1));
    let (pace, ended) = start(net.writer("writer-a", &writer, "processor").await);
    until_all_are_with_checkers(&net, 4).await;
    let (by_nvidia, _) = read_for(&net, &nvidia, &honest, can_read_the_model()).await;
    let (by_apple, _) = read_for(&net, &apple, &honest, can_read_the_model()).await;

    net.answered(4).await;
    pace.send(Pace::Finish).unwrap();
    ended.await.unwrap().unwrap();
    (by_nvidia, by_apple)
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_is_left_to_a_proven_machine_with_another_make_of_card() {
    assert_eq!(
        who_reads_nvidias_answers("makes-proven", true).await,
        (0, 4)
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_without_a_record_gets_no_first_pick_by_saying_it_has_another_make() {
    assert_eq!(who_reads_nvidias_answers("makes-new", false).await, (4, 0));
}
