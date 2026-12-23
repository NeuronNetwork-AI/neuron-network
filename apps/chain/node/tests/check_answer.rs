//! `neuron-node check-answer` (docs/checking-answers.md, step 2): someone without a copy of the
//! chain checks one answer. Right answers are found right, with the model and the checkpoint they
//! were tied to. Wrong answers in a chain that is otherwise sound are found wrong, and a node that
//! gives anything else than what its chain holds is caught at it. Uses stories260K (packages/model/scripts/fetch.sh);
//! skipped without the weights.

mod common;

use {
    axum::{body::Bytes, extract::Request, response::IntoResponse, Router},
    common::*,
    neuron_node::{
        chain::Chain as Rollup,
        check_answer::{check_answer, CheckError, CheckOptions, Checked, Settled},
        config::{GenesisLane, LaneConfig, StorageConfig},
        follow::SolanaOptions,
        lane::Answers,
        proof::{linked, AnswerProof, BlockHeader, NotTheModel},
        settlement::{account_discriminator, Posted},
        store::{read_blocks, BlockRecord},
        Genesis, Node, NodeOptions,
    },
    neuron_sequencer::{
        added::{model_address, Announcement},
        lane::{
            conversation_address, instruction, Answer, Sampling, ENDED_FULL, ENDED_LIMIT,
            ENDED_TURN,
        },
    },
    serde_json::{json, Value},
    solana_instruction::Instruction,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_transaction::Transaction,
    std::{
        io::Write,
        net::SocketAddr,
        path::{Path, PathBuf},
        sync::{Arc, Mutex},
        time::{Duration, Instant},
    },
};

const CAPACITY: u32 = 96;
const WARM: Sampling = Sampling {
    temp_q16: 52_429,
    min_p_q16: 3_277,
    repeat_q16: 6_554,
    repeat_window: 16,
};

struct Chain {
    dir: PathBuf,
    node: Arc<Node>,
}

impl Chain {
    fn new(name: &str, blob: &[u8], f: impl FnOnce(&mut NodeOptions)) -> Chain {
        let dir = temp_dir(name);
        let rules = GenesisLane {
            authority: Some(alice().pubkey().to_string()),
            ..GenesisLane::default()
        };
        let mut options = NodeOptions {
            upgrades: LANE,
            ..options(&dir)
        };
        f(&mut options);
        let node = Arc::new(
            Node::open(
                options,
                Some(&lane_genesis_config(&dir, blob, rules)),
                Some(faucet()),
            )
            .unwrap(),
        );
        node.produce_block(GENESIS + 1);
        Chain { dir, node }
    }

    fn slot(&self) -> u64 {
        self.node.chain().slot()
    }

    fn block(&self) -> neuron_sequencer::Block {
        self.node.produce_block(GENESIS + self.slot() as i64 + 1)
    }

    fn grow(&self, n: u64) {
        (0..n).for_each(|_| drop(self.block()));
    }

    #[track_caller]
    fn send(&self, ixs: &[Instruction]) -> u64 {
        let bh = self.node.chain().rollup.latest_blockhash();
        self.node
            .submit(Transaction::new_signed_with_payer(
                ixs,
                Some(&alice().pubkey()),
                &[alice()],
                bh,
            ))
            .unwrap();
        let block = self.block();
        assert!(
            block.transactions[0].status.is_ok(),
            "{:?}",
            block.transactions[0].logs
        );
        block.slot
    }

    /// Ask in a new conversation, or go on with one, and wait for the answer. The slots of the
    /// question and of the answer.
    #[track_caller]
    fn ask(
        &self,
        id: u64,
        model: &Pubkey,
        sampling: Option<Sampling>,
        words: &[u32],
        max_new: u32,
    ) -> (u64, u64) {
        let alice = alice().pubkey();
        let (conv, _) = conversation_address(&alice, id);
        let mut ixs: Vec<Instruction> = sampling
            .map(|s| instruction::open(&alice, model, id, CAPACITY, s, 7))
            .into_iter()
            .collect();
        ixs.extend([
            instruction::add(&alice, &conv, words),
            instruction::ask(&alice, &conv, model, max_new, u64::MAX),
        ]);
        let asked = self.send(&ixs);
        let started = Instant::now();
        loop {
            let block = self.block();
            if !block.lane.answers.is_empty() {
                return (asked, block.slot);
            }
            assert!(
                started.elapsed() < Duration::from_secs(60),
                "no answer after a minute"
            );
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    fn posted(&self, slot: u64) -> Posted {
        let chain = self.node.chain();
        let h = chain.header(slot).expect("a held block");
        Posted {
            slot,
            blockhash: h.blockhash.to_bytes(),
            state_root: h.state_root,
        }
    }

    /// What Solana holds for this chain, with these checkpoints.
    fn on_solana(&self, recent: &[Posted]) -> Vec<u8> {
        rollup_state(self.node.chain().genesis_hash().to_bytes(), recent)
    }

    fn header(&self, slot: u64) -> BlockHeader {
        let got = result(&self.node, "getBlockHeaders", json!([slot, { "limit": 1 }]));
        serde_json::from_value(got[0].clone()).unwrap()
    }

    fn proof(&self, id: u64, slot: Option<u64>) -> AnswerProof {
        let config = slot.map_or(json!({}), |s| json!({ "slot": s }));
        serde_json::from_value(result(
            &self.node,
            "getAnswerProof",
            json!([conversation(id).to_string(), config]),
        ))
        .unwrap()
    }

    fn options(&self, addr: SocketAddr, id: u64) -> CheckOptions {
        CheckOptions {
            from: format!("http://{addr}"),
            token: None,
            conversation: conversation(id),
            slot: None,
            model: None,
            models_dir: self.dir.join("kept-models"),
            max_download_bytes: 64 << 20,
            solana: None,
        }
    }
}

fn conversation(id: u64) -> Pubkey {
    conversation_address(&alice().pubkey(), id).0
}

/// The settlement program's account for chain id 1, with `recent` in its list, newest last.
fn rollup_state(genesis: [u8; 32], recent: &[Posted]) -> Vec<u8> {
    let mut data = vec![0u8; 8 + 233 + 8 * 81];
    data[..8].copy_from_slice(&account_discriminator("RollupState"));
    data[72..80].copy_from_slice(&1u64.to_le_bytes());
    data[80..112].copy_from_slice(&genesis);
    for (i, c) in recent.iter().enumerate() {
        // As the ring leaves them: not in order.
        let at = 233 + 81 * ((i + 3) % 8);
        data[at..at + 8].copy_from_slice(&c.slot.to_le_bytes());
        data[at + 8..at + 40].copy_from_slice(&c.blockhash);
        data[at + 40..at + 72].copy_from_slice(&c.state_root);
        data[at + 72..at + 80].copy_from_slice(&GENESIS.to_le_bytes());
    }
    if let Some(c) = recent.last() {
        data[112..120].copy_from_slice(&c.slot.to_le_bytes());
        data[120..152].copy_from_slice(&c.blockhash);
        data[152..184].copy_from_slice(&c.state_root);
    }
    data
}

async fn check(options: &CheckOptions) -> Result<Checked, CheckError> {
    check_answer(options, |_| {}).await
}

#[track_caller]
fn doesnt_hold(found: Result<Checked, CheckError>, saying: &str) {
    match found {
        Err(CheckError::DoesNotHold(why)) => assert!(why.contains(saying), "{why}"),
        other => panic!("{saying:?} expected, and: {other:?}"),
    }
}

#[track_caller]
fn couldnt(found: Result<Checked, CheckError>, saying: &str) {
    match found {
        Err(CheckError::Couldnt(e)) => assert!(format!("{e:#}").contains(saying), "{e:#}"),
        other => panic!("{saying:?} expected, and: {other:?}"),
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_right_answer_is_found_right_and_tied_to_solana() {
    let Some(blob) = stories260k() else { return };
    let chain = Chain::new("check-right", &blob, |_| {});
    // Two turns of one conversation, sampled, and a greedy one that stops at its limit.
    let (asked, answered) = chain.ask(1, &lane_model(), Some(WARM), &[1], 24);
    let (asked2, answered2) = chain.ask(1, &lane_model(), None, &[5, 9, 12], 30);
    chain.grow(3);
    let (_, answered3) = chain.ask(2, &lane_model(), Some(Sampling::default()), &[1], 12);
    let end = chain.slot() + 2;
    chain.grow(6);

    let addr = serve(chain.node.clone()).await;
    let account = Arc::new(Mutex::new(chain.on_solana(&[
        chain.posted(2),
        chain.posted(answered2),
        chain.posted(end),
    ])));
    let solana = Some(SolanaOptions {
        rpc_url: format!("http://{}", fake_solana(account.clone()).await),
        chain_id: Some(1),
    });
    let genesis = chain.node.chain().genesis_hash();
    let options = CheckOptions {
        solana,
        ..chain.options(addr, 1)
    };

    // The newest answer of the conversation. Its block is a checkpoint itself.
    let c = check(&options).await.unwrap();
    assert_eq!(
        (c.slot, c.answer.request_slot, c.wrong.as_deref()),
        (answered2, asked2, None)
    );
    assert_eq!(
        c.settled,
        Settled::OnSolana {
            chain_id: 1,
            genesis,
            checkpoint: answered2,
            blocks: 0
        }
    );
    assert!(
        !c.answer_text.is_empty() && c.question_text.len() < c.answer_text.len(),
        "{:?} {:?}",
        c.question_text,
        c.answer_text
    );
    // The model's file was fetched, and is kept for the next check.
    let kept = options.models_dir.join(format!("{}.nllm", lane_model()));
    assert_eq!(
        (&c.model_file, std::fs::read(&kept).unwrap() == blob),
        (&kept, true)
    );
    assert_eq!(
        std::fs::read_dir(&options.models_dir).unwrap().count(),
        1,
        "nothing half fetched is left"
    );

    // The first answer, by its own block and by its question's. It leads to the same checkpoint.
    for slot in [asked, answered] {
        let c = check(&CheckOptions {
            slot: Some(slot),
            ..options.clone()
        })
        .await
        .unwrap();
        assert_eq!((c.slot, c.wrong.as_deref()), (answered, None));
        assert_eq!(
            c.settled,
            Settled::OnSolana {
                chain_id: 1,
                genesis,
                checkpoint: answered2,
                blocks: answered2 - answered
            }
        );
    }
    // Another conversation, from a site's address for the RPC, with a file that is here.
    let here = CheckOptions {
        from: format!("http://{addr}/rpc/"),
        model: Some(chain.dir.join("stories260K.nllm")),
        conversation: conversation(2),
        ..options.clone()
    };
    let c = check(&here).await.unwrap();
    assert_eq!(
        (c.slot, c.answer.ended, c.wrong.as_deref()),
        (answered3, ENDED_LIMIT, None)
    );
    assert_eq!(
        c.settled,
        Settled::OnSolana {
            chain_id: 1,
            genesis,
            checkpoint: end,
            blocks: end - answered3
        }
    );

    // Newer than anything on Solana, a chain that posts nothing, and not asked.
    *account.lock().unwrap() = chain.on_solana(&[chain.posted(2)]);
    assert_eq!(
        check(&options).await.unwrap().settled,
        Settled::NotYet {
            chain_id: 1,
            genesis,
            newest: 2
        }
    );
    let unsaid = options.solana.clone().map(|s| SolanaOptions {
        chain_id: None,
        ..s
    });
    assert_eq!(
        check(&CheckOptions {
            solana: unsaid,
            ..options.clone()
        })
        .await
        .unwrap()
        .settled,
        Settled::PostsNone
    );
    assert_eq!(
        check(&CheckOptions {
            solana: None,
            ..options.clone()
        })
        .await
        .unwrap()
        .settled,
        Settled::NotLooked
    );

    // Another chain's checkpoint, a chain id nobody registered, and a checkpoint of a block the node hasn't got.
    let other = Posted {
        blockhash: [9; 32],
        ..chain.posted(end)
    };
    *account.lock().unwrap() = chain.on_solana(&[other]);
    doesnt_hold(
        check(&options).await,
        "another chain than the one on Solana",
    );
    let other = Posted {
        state_root: [9; 32],
        ..chain.posted(end)
    };
    *account.lock().unwrap() = chain.on_solana(&[other]);
    doesnt_hold(
        check(&options).await,
        "another chain than the one on Solana",
    );
    let ahead = Posted {
        slot: chain.slot() + 5,
        ..chain.posted(end)
    };
    *account.lock().unwrap() = chain.on_solana(&[ahead]);
    couldnt(check(&options).await, "hasn't got to block");
    account.lock().unwrap().clear();
    couldnt(check(&options).await, "no chain is registered under id 1");

    // Nothing to check.
    couldnt(
        check(&CheckOptions {
            conversation: conversation(8),
            ..options.clone()
        })
        .await,
        "has no answer for conversation",
    );
    couldnt(
        check(&CheckOptions {
            slot: Some(answered3),
            ..options.clone()
        })
        .await,
        "no answer in block",
    );
    let elsewhere = options.solana.clone().unwrap().rpc_url;
    couldnt(
        check(&CheckOptions {
            from: elsewhere,
            ..options
        })
        .await,
        "not as a neuron-node's RPC does",
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_model_is_the_one_the_question_was_put_to() {
    let Some(blob) = stories260k() else { return };
    let chain = Chain::new("check-model", &blob, |_| {});
    // Another model, added to the running chain.
    let mut second = blob.clone();
    (blob.len() / 4..blob.len() * 3 / 4)
        .step_by(97)
        .for_each(|i| second[i] ^= 4);
    let seen = neuron_sequencer::added::inspect(&second).unwrap();
    let a = Announcement {
        sha256: seen.sha256,
        length: seen.length,
        read_price: READ_PRICE,
        write_price: WRITE_PRICE,
        from_slot: chain.slot() + 3,
    };
    chain.send(&[instruction::announce(&alice().pubkey(), &a)]);
    let added = model_address(&seen.sha256);
    std::fs::write(chain.dir.join("second.nllm"), &second).unwrap();
    neuron_node::models::place(&chain.dir.join("data"), &chain.dir.join("second.nllm")).unwrap();
    let started = Instant::now();
    while !chain.block().lane.added.contains(&added) {
        assert!(
            started.elapsed() < Duration::from_secs(60),
            "the second model isn't live after a minute"
        );
        std::thread::sleep(Duration::from_millis(5));
    }
    chain.ask(1, &lane_model(), Some(WARM), &[1], 20);
    chain.ask(2, &added, Some(WARM), &[1], 20);

    let addr = serve(chain.node.clone()).await;
    let (first, other) = (chain.options(addr, 1), chain.options(addr, 2));
    assert_eq!(check(&first).await.unwrap().wrong, None);
    assert_eq!(check(&other).await.unwrap().wrong, None);
    assert!(
        chain.proof(1, None).model.is_some() && chain.proof(2, None).model.is_none(),
        "an added model's address says which file it is"
    );

    // A file that is here, and is another model's or damaged: nothing is said of the answer.
    let damaged = chain.dir.join("damaged.nllm");
    let mut bytes = blob.clone();
    *bytes.last_mut().unwrap() ^= 1;
    std::fs::write(&damaged, &bytes).unwrap();
    let with = |options: &CheckOptions, file: &Path| CheckOptions {
        model: Some(file.to_path_buf()),
        ..options.clone()
    };
    couldnt(
        check(&with(&first, &damaged)).await,
        "which the question was put to: its fingerprint",
    );
    couldnt(
        check(&with(&first, &chain.dir.join("second.nllm"))).await,
        "which the question was put to: its fingerprint",
    );
    couldnt(
        check(&with(&other, &chain.dir.join("stories260K.nllm"))).await,
        "its SHA-256 isn't the one",
    );
    bytes.pop();
    std::fs::write(&damaged, &bytes).unwrap();
    couldnt(
        check(&with(&first, &damaged)).await,
        "which the question was put to: it is",
    );
    couldnt(
        check(&with(&first, &chain.dir.join("none.nllm"))).await,
        "opening",
    );
    couldnt(
        check(&CheckOptions {
            models_dir: chain.dir.join("empty"),
            max_download_bytes: 1_000,
            ..first.clone()
        })
        .await,
        "--max-download-mb",
    );

    // A node that gives another file for the model: it isn't kept.
    let data = chain.dir.join("data");
    let named = Genesis::load(&data).unwrap().unwrap().models[0]
        .file
        .clone();
    for (options, file) in [
        (&first, data.join(named)),
        (&other, neuron_node::models::path(&data, &added)),
    ] {
        *bytes.first_mut().unwrap() = blob[0];
        std::fs::write(&file, &bytes).unwrap();
        let empty = CheckOptions {
            models_dir: chain.dir.join("empty"),
            ..options.clone()
        };
        doesnt_hold(check(&empty).await, "isn't it");
        assert_eq!(std::fs::read_dir(&empty.models_dir).unwrap().count(), 0);
    }
}

/// The chain in `from` as a producer would have made it that recorded `alter`'s answers instead of
/// the engine's in its last block with any: every hash in it is right for what it says.
fn made_with(from: &Chain, name: &str, alter: impl Fn(&mut Answer)) -> Chain {
    let dir = temp_dir(name);
    let data = dir.join("data");
    for sub in ["programs", "models"] {
        std::fs::create_dir_all(data.join(sub)).unwrap();
        for f in std::fs::read_dir(from.dir.join("data").join(sub))
            .unwrap()
            .flatten()
        {
            std::fs::copy(f.path(), data.join(sub).join(f.file_name())).unwrap();
        }
    }
    std::fs::copy(
        from.dir.join("data/genesis.json"),
        data.join("genesis.json"),
    )
    .unwrap();
    let records: Vec<BlockRecord> = read_blocks(&from.dir.join("data")).unwrap().blocks;
    let last = records.iter().rposition(|r| !r.answers.is_empty()).unwrap();
    let mut rollup = Rollup::new(Genesis::load(&data).unwrap().unwrap(), &data).unwrap();
    rollup.set_answers(Answers::Trust);
    let mut log = std::fs::File::create(data.join("blocks.jsonl")).unwrap();
    for (i, r) in records.iter().enumerate() {
        let mut work = r.lane_work().unwrap();
        if i == last {
            work.answers.iter_mut().for_each(&alter);
        }
        let (_, record, refused) =
            rollup.produce_with_lane(r.decode_transactions().unwrap(), r.unix_timestamp, work);
        assert!(refused.is_empty(), "{refused:?}");
        writeln!(log, "{}", serde_json::to_string(&record).unwrap()).unwrap();
    }
    drop(log);
    // It serves what it made, and doesn't run the answers again.
    let options = NodeOptions {
        lane: LaneConfig {
            trust_answers: true,
            ..Default::default()
        },
        ..options(&dir)
    };
    Chain {
        node: Arc::new(Node::open(options, None, Some(faucet())).unwrap()),
        dir,
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wrong_answer_is_found_wrong_however_it_is_wrong() {
    let Some(blob) = stories260k() else { return };
    let chain = Chain::new("check-wrong", &blob, |_| {});
    chain.ask(1, &lane_model(), Some(WARM), &[1], 24);
    let (_, answered) = chain.ask(1, &lane_model(), None, &[5, 9, 12], 30);
    chain.grow(3);
    let honest = chain.proof(1, None).answer;
    assert_eq!(
        (honest.tokens.len(), &honest.ended[..]),
        (30, "limit"),
        "the changes below count on it"
    );

    let shorter = |a: &mut Answer, n: usize| {
        a.tokens.truncate(n);
        a.positions_written = n as u32;
        a.ended = ENDED_TURN;
    };
    type Alter = Box<dyn Fn(&mut Answer)>;
    let wrongs: Vec<(&str, Alter, &str)> = vec![
        (
            "word",
            Box::new(|a| a.tokens[12] = (a.tokens[12] + 1) % 512),
            "word 13 is recorded as",
        ),
        (
            "last-word",
            Box::new(|a| *a.tokens.last_mut().unwrap() ^= 1),
            "word 30 is recorded as",
        ),
        (
            "cut-short",
            Box::new(move |a| shorter(a, 10)),
            "the recorded answer stops after 10 words, and the model goes on with",
        ),
        (
            "nothing",
            Box::new(move |a| shorter(a, 0)),
            "the recorded answer stops after 0 words",
        ),
        (
            "rng",
            Box::new(|a| a.rng ^= 1 << 60),
            "the sampling state recorded after them isn't",
        ),
        (
            "fingerprint",
            Box::new(|a| a.fingerprint[31] ^= 1),
            "the fingerprint recorded for the work isn't",
        ),
    ];
    for (name, alter, saying) in wrongs {
        let bad = made_with(&chain, &format!("check-wrong-{name}"), alter);
        let addr = serve(bad.node.clone()).await;
        let end = bad.slot();
        let account = Arc::new(Mutex::new(bad.on_solana(&[bad.posted(end)])));
        let solana = Some(SolanaOptions {
            rpc_url: format!("http://{}", fake_solana(account).await),
            chain_id: Some(1),
        });
        let c = check(&CheckOptions {
            solana,
            ..bad.options(addr, 1)
        })
        .await
        .unwrap();
        assert!(
            c.wrong.as_ref().is_some_and(|w| w.contains(saying)),
            "{name}: {:?}",
            c.wrong
        );
        // It is in a block the chain put on Solana: the producer can't say it never was.
        assert!(
            matches!(c.settled, Settled::OnSolana { blocks, .. } if blocks == end - answered),
            "{name}: {:?}",
            c.settled
        );
        // The turn before it is still right.
        let first = bad
            .node
            .chain()
            .block_lane(answered)
            .map(|_| bad.proof(1, None).answer.request_slot - 1)
            .unwrap();
        let c = check(&CheckOptions {
            slot: Some(first),
            ..bad.options(addr, 1)
        })
        .await
        .unwrap();
        assert_eq!((c.wrong, c.slot < answered), (None, true), "{name}");
    }
    // Nothing altered, the same way: so it is the change that was found.
    let same = made_with(&chain, "check-wrong-not", |_| {});
    let addr = serve(same.node.clone()).await;
    assert_eq!(check(&same.options(addr, 1)).await.unwrap().wrong, None);
    assert_eq!(
        same.node.chain().tip().blockhash,
        chain.node.chain().tip().blockhash
    );
}

/// A model too big for one account is cut between several, and only the first is proven: it holds
/// the fingerprint of all of them.
#[tokio::test(flavor = "multi_thread")]
async fn a_model_in_several_accounts_is_known_by_its_fingerprint() {
    use neuron_llm_core::host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer};
    let weights = rollup_dir().join("../../packages/model/weights");
    let (Ok(ck), Ok(tk)) = (
        std::fs::read(weights.join("stories15M.bin")),
        std::fs::read(weights.join("tokenizer.bin")),
    ) else {
        eprintln!("no stories15M; skipped");
        return;
    };
    let ck = Checkpoint::parse(&ck).unwrap();
    let blob = convert(&ck, &Tokenizer::parse(&tk, ck.shape.vocab).unwrap());
    let chain = Chain::new("check-parts", &blob, |_| {});
    chain.ask(1, &lane_model(), Some(WARM), &[1], 20);
    let proof = chain.proof(1, None);
    let account = proof.model.as_ref().unwrap();
    assert!(
        account.data.len() > 96 && account.space < blob.len() as u64,
        "{} of {} bytes in the first account",
        account.space,
        blob.len()
    );

    let addr = serve(chain.node.clone()).await;
    assert_eq!(check(&chain.options(addr, 1)).await.unwrap().wrong, None);
    // Damaged past what the first account holds.
    let damaged = chain.dir.join("damaged.nllm");
    let mut bytes = blob;
    *bytes.last_mut().unwrap() ^= 1;
    std::fs::write(&damaged, &bytes).unwrap();
    couldnt(
        check(&CheckOptions {
            model: Some(damaged),
            ..chain.options(addr, 1)
        })
        .await,
        "its fingerprint isn't the one",
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_full_conversation_is_checked_to_its_last_word() {
    let Some(blob) = stories260k() else { return };
    let chain = Chain::new("check-full", &blob, |_| {});
    let (_, at) = chain.ask(
        1,
        &lane_model(),
        Some(Sampling {
            temp_q16: 0,
            ..WARM
        }),
        &[1],
        CAPACITY - 1,
    );
    let addr = serve(chain.node.clone()).await;
    let c = check(&chain.options(addr, 1)).await.unwrap();
    assert_eq!((c.slot, c.wrong), (at, None));
    assert!([ENDED_FULL, ENDED_LIMIT, ENDED_TURN].contains(&c.answer.ended));
    if c.answer.ended != ENDED_TURN {
        assert_eq!(
            c.question.tokens.len() + c.answer.tokens.len(),
            CAPACITY as usize
        );
    }
}

/// Passes requests on to `behind`, with the result of every RPC call as `change` leaves it.
async fn lying(
    behind: SocketAddr,
    change: impl Fn(&str, &mut Value) + Clone + Send + Sync + 'static,
) -> SocketAddr {
    let app = Router::new().fallback(move |request: Request| {
        let change = change.clone();
        async move {
            let path = request
                .uri()
                .path_and_query()
                .map(|p| p.as_str().to_string())
                .unwrap_or_default();
            let (parts, body) = request.into_parts();
            let body: Bytes = axum::body::to_bytes(body, 1 << 20).await.unwrap();
            let client = reqwest::Client::new();
            if parts.method == "GET" {
                return client
                    .get(format!("http://{behind}{path}"))
                    .send()
                    .await
                    .unwrap()
                    .bytes()
                    .await
                    .unwrap()
                    .to_vec()
                    .into_response();
            }
            let call: Value = serde_json::from_slice(&body).unwrap();
            let mut said: Value = client
                .post(format!("http://{behind}{path}"))
                .body(body.to_vec())
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            change(call["method"].as_str().unwrap(), &mut said["result"]);
            axum::Json(said).into_response()
        }
    });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    addr
}

#[tokio::test(flavor = "multi_thread")]
async fn a_node_that_gives_something_else_is_caught() {
    let Some(blob) = stories260k() else { return };
    let chain = Chain::new("check-lies", &blob, |_| {});
    chain.ask(1, &lane_model(), Some(WARM), &[1], 24);
    let (_, answered) = chain.ask(2, &lane_model(), Some(WARM), &[1, 4], 24);
    chain.ask(1, &lane_model(), None, &[5, 9, 12], 30);
    let end = chain.slot() + 4;
    chain.grow(8);
    let addr = serve(chain.node.clone()).await;
    let account = Arc::new(Mutex::new(chain.on_solana(&[chain.posted(end)])));
    let solana = Some(SolanaOptions {
        rpc_url: format!("http://{}", fake_solana(account).await),
        chain_id: Some(1),
    });
    let honest = CheckOptions {
        solana,
        ..chain.options(addr, 2)
    };
    assert_eq!(check(&honest).await.unwrap().wrong, None);

    // Each lie about the proof, or about a header on the way to the checkpoint.
    let other = result(
        &chain.node,
        "getAnswerProof",
        json!([conversation(1).to_string()]),
    );
    type Lie = Arc<dyn Fn(&mut Value) + Send + Sync>;
    let proofs: Vec<(Lie, &str)> = vec![
        (
            Arc::new(|p| p["answer"]["tokens"][3] = json!(77)),
            "doesn't hold this answer",
        ),
        (
            Arc::new(|p| p["answer"]["fingerprint"] = json!("07".repeat(32))),
            "doesn't hold this answer",
        ),
        (
            Arc::new(|p| p["answer"]["rng"] = json!("5")),
            "doesn't hold this answer",
        ),
        (
            Arc::new(|p| p["answer"]["requestSlot"] = json!(1)),
            "doesn't hold this answer",
        ),
        (
            Arc::new(|p| p["answerPlace"]["leafIndex"] = json!(1)),
            "doesn't hold this answer",
        ),
        (
            Arc::new(|p| p["conversation"]["lamports"] = json!("1")),
            "isn't in the chain's state",
        ),
        (
            Arc::new(|p| p["conversation"]["space"] = json!(1)),
            "isn't in the chain's state",
        ),
        (
            Arc::new(|p| p["conversation"]["proof"][0] = json!("07".repeat(32))),
            "isn't in the chain's state",
        ),
        // The conversation as it is now, after its answer.
        (
            Arc::new({
                let node = chain.node.clone();
                move |p| {
                    p["conversation"]["data"] = result(
                        &node,
                        "getAccountInfo",
                        json!([conversation(2).to_string(), {"encoding": "base64"}]),
                    )["value"]["data"][0]
                        .clone()
                }
            }),
            "isn't in the chain's state",
        ),
        // Another conversation's proof, whole or in part.
        (
            Arc::new({
                let other = other.clone();
                move |p| *p = other.clone()
            }),
            "the proof of another answer",
        ),
        (
            Arc::new(move |p| p["conversation"] = other["conversation"].clone()),
            "isn't in the chain's state",
        ),
        (
            Arc::new(|p| p["model"]["lamports"] = json!("1")),
            "the account given for model",
        ),
        (
            Arc::new(|p| p["model"]["pubkey"] = json!(alice().pubkey().to_string())),
            "the account given for model",
        ),
    ];
    for (lie, saying) in proofs {
        let addr = lying(addr, move |method, said| {
            if method == "getAnswerProof" {
                lie(said)
            }
        })
        .await;
        doesnt_hold(
            check(&CheckOptions {
                from: format!("http://{addr}"),
                ..honest.clone()
            })
            .await,
            saying,
        );
    }
    // No proof of a model placed at genesis: nothing says which file is its.
    let quiet = lying(addr, |method, said| {
        if method == "getAnswerProof" {
            drop(said.as_object_mut().unwrap().remove("model"))
        }
    })
    .await;
    couldnt(
        check(&CheckOptions {
            from: format!("http://{quiet}"),
            ..honest.clone()
        })
        .await,
        "its SHA-256 isn't the one",
    );

    for (field, value) in [
        ("blockTime", json!(1)),
        ("stateRoot", json!("07".repeat(32))),
        ("transactionsRoot", json!("07".repeat(32))),
        ("laneRoot", json!("07".repeat(32))),
    ] {
        for slot in [answered - 1, answered, answered + 1, end] {
            let value = value.clone();
            let addr = lying(addr, move |method, said| {
                if method == "getBlockHeaders" {
                    said.as_array_mut()
                        .unwrap()
                        .iter_mut()
                        .filter(|h| h["slot"] == slot)
                        .for_each(|h| h[field] = value.clone());
                }
            })
            .await;
            match check(&CheckOptions {
                from: format!("http://{addr}"),
                ..honest.clone()
            })
            .await
            {
                Err(CheckError::DoesNotHold(_)) => {}
                other => panic!("{field} of block {slot}: {other:?}"),
            }
        }
    }
    // Headers left out, and others than those asked for.
    let skips = lying(addr, |method, said| {
        if method == "getBlockHeaders" && said.as_array().unwrap().len() > 2 {
            drop(said.as_array_mut().unwrap().remove(1))
        }
    })
    .await;
    doesnt_hold(
        check(&CheckOptions {
            from: format!("http://{skips}"),
            ..honest.clone()
        })
        .await,
        "is followed by that of block",
    );
    let again = lying(addr, |method, said| {
        if method == "getBlockHeaders" {
            said.as_array_mut().unwrap().remove(0);
        }
    })
    .await;
    doesnt_hold(
        check(&CheckOptions {
            from: format!("http://{again}"),
            ..honest.clone()
        })
        .await,
        "and gave others",
    );
}

/// The proof by itself, as anyone else's checker would use it: nothing in it can be changed.
#[test]
fn a_proof_holds_only_as_it_is() {
    let Some(blob) = stories260k() else { return };
    let chain = Chain::new("check-proof", &blob, |_| {});
    let (asked, answered) = chain.ask(1, &lane_model(), Some(WARM), &[1], 24);
    chain.grow(2);
    let proof = chain.proof(1, Some(answered));
    let (before, block) = (chain.header(answered - 1), chain.header(answered));
    let recorded = proof.verify(&before, &block).unwrap();
    assert_eq!(
        (
            recorded.question.request_slot,
            recorded.question.max_new,
            recorded.question.waiting
        ),
        (asked, 24, true)
    );
    assert_eq!(
        recorded.answer,
        chain.node.chain().block_lane(answered).unwrap().answers[0]
    );
    assert_eq!(
        linked(&[before.clone(), block.clone()]).unwrap()[1],
        chain.node.chain().header(answered).unwrap().blockhash
    );
    proof
        .names_model(&recorded.question, &before, &blob)
        .unwrap();

    // The headers of other blocks, or the right ones the other way round.
    assert!(proof.verify(&block, &before).is_err());
    assert!(proof.verify(&block, &chain.header(answered + 1)).is_err());
    assert!(linked(&[block.clone(), before.clone()]).is_err());
    assert!(linked(&[before.clone(), chain.header(answered + 1)]).is_err());

    // Every field of it, one at a time. How many leaves a tree has is only the way to walk the
    // path: with another number that gives the same walk, the same leaf leads to the same root.
    let whole = serde_json::to_value(&proof).unwrap();
    let mut changed = 0;
    for path in leaves(&whole, String::new())
        .into_iter()
        .filter(|p| !p.ends_with("/leafCount"))
    {
        let mut other = whole.clone();
        let v = other.pointer_mut(&path).unwrap();
        *v = match v.clone() {
            Value::Number(n) => json!(n.as_u64().unwrap() + 1),
            Value::Bool(b) => json!(!b),
            Value::String(s) if s == "turn" => json!("full"),
            Value::String(s) if path == "/answer/ended" => {
                json!(if s == "limit" { "turn" } else { "limit" })
            }
            Value::String(s) if s.parse::<u64>().is_ok() => {
                json!((s.parse::<u64>().unwrap() ^ 1).to_string())
            }
            Value::String(s) if s.parse::<Pubkey>().is_ok() => {
                json!(Pubkey::new_from_array([3; 32]).to_string())
            }
            Value::String(s) if s.len() == 64 && hex::decode(&s).is_ok() => json!(format!(
                "{}{}",
                if s.starts_with('0') { "1" } else { "0" },
                &s[1..]
            )),
            // Base64: one bit, in the middle.
            Value::String(s) => {
                let mut bytes = neuron_node::util::unb64(&s).unwrap();
                let i = bytes.len() / 2;
                bytes[i] ^= 1;
                json!(neuron_node::util::b64(&bytes))
            }
            other => panic!("{path}: {other}"),
        };
        let other: AnswerProof = serde_json::from_value(other).unwrap();
        let holds = other
            .verify(&before, &block)
            .is_ok_and(|r| other.names_model(&r.question, &before, &blob).is_ok());
        assert!(!holds, "{path} can be changed");
        changed += 1;
    }
    assert!(changed > 50, "{changed} fields");

    // A path longer or shorter than the tree is deep.
    for cut in [true, false] {
        let mut other = proof.clone();
        let path = &mut other.conversation.place.proof;
        if cut {
            path.truncate(path.len() - 1)
        } else {
            path.push([0; 32])
        }
        assert!(other.verify(&before, &block).is_err());
    }
    // A model's account that says it has another number of parts, or none.
    for parts in [0u32, 2, u32::MAX] {
        let mut other = proof.clone();
        other.model.as_mut().unwrap().data[12..16].copy_from_slice(&parts.to_le_bytes());
        assert!(
            matches!(
                other.names_model(&recorded.question, &before, &blob),
                Err(NotTheModel::Account(_))
            ),
            "{parts} parts"
        );
    }
}

/// The JSON pointers of every value in `v` that holds no others.
fn leaves(v: &Value, at: String) -> Vec<String> {
    match v {
        Value::Object(o) => o
            .iter()
            .flat_map(|(k, v)| leaves(v, format!("{at}/{k}")))
            .collect(),
        Value::Array(a) => a
            .iter()
            .enumerate()
            .flat_map(|(i, v)| leaves(v, format!("{at}/{i}")))
            .collect(),
        _ => vec![at],
    }
}

#[test]
fn proofs_outlast_their_blocks_and_come_back_for_the_blocks_run_again() {
    let Some(blob) = stories260k() else { return };
    let storage = StorageConfig {
        snapshot_every_slots: 1_000_000,
        snapshots_keep: 2,
        archive_max_bytes: 0,
    };
    let chain = Chain::new("check-kept", &blob, |o| {
        o.storage = Some(storage);
        o.tx_history_slots = Some(10);
        o.lane.proof_slots = 40;
    });
    let (_, first) = chain.ask(1, &lane_model(), Some(WARM), &[1], 8);
    chain.node.save_snapshot().unwrap().expect("a snapshot");
    let (_, second) = chain.ask(2, &lane_model(), Some(WARM), &[1], 8);
    let kept = (chain.proof(1, None), chain.proof(2, None));
    assert_eq!((kept.0.slot, kept.1.slot), (first, second));
    let options = chain.node.options.clone();
    let Chain { dir, node } = chain;
    drop(node);

    // Started again from the snapshot: the blocks after it are run again, and proven again. The
    // one before it is still known, and the node says it can't prove it.
    let chain = Chain {
        dir,
        node: Arc::new(Node::open(options, None, Some(faucet())).unwrap()),
    };
    assert_eq!(chain.proof(2, None), kept.1);
    let gone = call(
        &chain.node,
        "getAnswerProof",
        json!([conversation(1).to_string()]),
    );
    assert!(
        gone["error"]["message"]
            .as_str()
            .unwrap()
            .contains(&format!("The answer in block {first} is from before")),
        "{gone}"
    );
    assert_eq!(
        result(
            &chain.node,
            "getAnswerProof",
            json!([conversation(9).to_string()])
        ),
        Value::Null
    );

    // The node holds only the last 10 blocks, and still shows how the answer's leads to the tip.
    let refused = |slot: u64| {
        call(&chain.node, "getBlockHeaders", json!([slot]))["error"]["message"].is_string()
    };
    while chain.slot() < second + 39 {
        chain.block();
        let tip = chain.slot();
        assert_eq!(
            chain.proof(2, None),
            kept.1,
            "{} blocks later",
            tip - second
        );
        let headers: Vec<BlockHeader> =
            serde_json::from_value(result(&chain.node, "getBlockHeaders", json!([second - 1])))
                .unwrap();
        assert_eq!(
            (
                headers.len() as u64,
                *linked(&headers).unwrap().last().unwrap()
            ),
            (tip - second + 2, chain.node.chain().tip().blockhash)
        );
        kept.1.verify(&headers[0], &headers[1]).unwrap();
        assert!(
            tip < second + 11
                || (chain.node.chain().first_available_slot() == tip - 10 && refused(second - 2)),
            "block {tip}"
        );
    }
    // Then it goes, and the headers with it.
    chain.block();
    assert_eq!(
        result(
            &chain.node,
            "getAnswerProof",
            json!([conversation(2).to_string()])
        ),
        Value::Null
    );
    let tip = chain.slot();
    assert!(refused(second) && refused(tip - 11) && !refused(tip - 10));
}

/// Two questions that differ only in whose they are, answered in one block: each is proven by its
/// own conversation, and the other's doesn't pass for it.
#[test]
fn another_conversation_in_the_same_block_doesnt_pass_for_the_one_asked() {
    let Some(blob) = stories260k() else { return };
    let chain = Chain::new("check-two", &blob, |_| {});
    let alice = alice().pubkey();
    // Both are asked in one block. Their answers nearly always go into one block too.
    for pair in 0..20 {
        let ids = [10 + 2 * pair, 11 + 2 * pair];
        let ixs: Vec<Instruction> = ids
            .iter()
            .flat_map(|&id| {
                let conv = conversation(id);
                [
                    instruction::open(&alice, &lane_model(), id, CAPACITY, WARM, id),
                    instruction::add(&alice, &conv, &[1]),
                    instruction::ask(&alice, &conv, &lane_model(), 8, u64::MAX),
                ]
            })
            .collect();
        chain.send(&ixs);
        let started = Instant::now();
        let mut answers = 0;
        while answers < 2 {
            answers += chain.block().lane.answers.len();
            assert!(
                started.elapsed() < Duration::from_secs(60),
                "no answers after a minute"
            );
            std::thread::sleep(Duration::from_millis(5));
        }
        let [one, two] = ids.map(|id| chain.proof(id, None));
        if one.slot != two.slot {
            continue;
        }
        let (before, block) = (chain.header(one.slot - 1), chain.header(one.slot));
        for (own, other) in [(&one, &two), (&two, &one)] {
            own.verify(&before, &block).unwrap();
            let swapped = AnswerProof {
                conversation: other.conversation.clone(),
                ..own.clone()
            };
            assert!(swapped.verify(&before, &block).is_err());
        }
        return;
    }
    panic!("no two answers in one block in 20 tries");
}

#[test]
fn headers_are_given_in_order_up_to_the_limit() {
    let Some(blob) = stories260k() else { return };
    let chain = Chain::new("check-headers", &blob, |_| {});
    chain.grow(9);
    let got = |params: Value| -> Vec<BlockHeader> {
        serde_json::from_value(result(&chain.node, "getBlockHeaders", params)).unwrap()
    };
    let all = got(json!([1]));
    assert_eq!(all.len(), 10);
    let hashes = linked(&all).unwrap();
    assert_eq!(*hashes.last().unwrap(), chain.node.chain().tip().blockhash);
    assert_eq!(all[0].previous_blockhash, chain.node.chain().genesis_hash());
    assert_eq!(got(json!([4, { "limit": 3 }])), all[3..6]);
    assert!(got(json!([11])).is_empty(), "past the tip");
    for refused in [
        json!([0]),
        json!([1, { "limit": 0 }]),
        json!([1, { "limit": 1_001 }]),
        json!([]),
    ] {
        assert!(
            call(&chain.node, "getBlockHeaders", refused.clone())
                .get("error")
                .is_some(),
            "{refused}"
        );
    }
    // A chain without the lane: headers without a lane root, hashed as its blocks are.
    let plain = open_node(&temp_dir("check-headers-plain"));
    plain.produce_block(GENESIS + 1);
    let one: Vec<BlockHeader> =
        serde_json::from_value(result(&plain, "getBlockHeaders", json!([1]))).unwrap();
    assert_eq!(
        (one[0].lane_root, one[0].blockhash()),
        (None, plain.chain().tip().blockhash)
    );
    assert!(call(
        &plain,
        "getAnswerProof",
        json!([conversation(1).to_string()])
    )["error"]["message"]
        .as_str()
        .unwrap()
        .contains("no model lane"));
}
