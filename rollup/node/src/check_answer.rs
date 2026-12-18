//! `neuron-node check-answer`: check one answer completely, without a copy of the chain
//! (docs/checking-answers.md, "Check one answer").
//!
//! Any node of the chain can be asked, and it isn't believed. What it gives has to show:
//!
//! 1. that the block it names holds this answer, to this question ([`crate::proof::AnswerProof`]);
//! 2. that the block leads to a checkpoint the chain has on Solana, which is read from Solana
//!    ([`Settled`] says when there is none to lead to yet);
//! 3. that the model's file, here or fetched, is the one the question was put to.
//!
//! Then the text goes through the model once, a layer at a time from the file
//! (`neuron_llm_engine::reread`), and every word of the answer has to be the one the model picks,
//! with the recorded ending, sampling state and work fingerprint.

use {
    crate::{
        config::SettlementConfig,
        follow::{safe_genesis_path, their_genesis, SolanaOptions, Source},
        genesis::{sync_dir, MODELS_DIR},
        lane::{fingerprint_start, fingerprint_step},
        proof::{linked, AnswerProof, BlockHeader, NotTheModel, Recorded},
        rpc::MAX_HEADERS,
        settlement::{Posted, RollupState, Settlement},
    },
    anyhow::{anyhow, Context},
    neuron_llm_core::layout::{Model, DONE_EOS, DONE_FULL, DONE_LIMIT},
    neuron_llm_engine::{reread_by_layer, Claim, EngineError, Next, Options, Text, Wrong},
    neuron_sequencer::lane::{Answer, Conversation, ENDED_FULL, ENDED_LIMIT, ENDED_TURN},
    serde_json::json,
    solana_clock::Slot,
    solana_hash::Hash,
    solana_pubkey::Pubkey,
    std::{
        fs::File,
        path::{Path, PathBuf},
        time::{Duration, Instant},
    },
};

/// The most blocks followed from an answer to a checkpoint, whatever the node would give: a little
/// more than a node keeps unless told otherwise (`PROOF_SLOTS`). Their headers are about 85 MB.
pub const MAX_BLOCKS_TO_CHECKPOINT: u64 = 250_000;
/// The most of a node's answer that is read: a proof holds one conversation, at most 4 bytes a
/// word, and headers are about 400 bytes each.
const MAX_ANSWER_BYTES: usize = 16 << 20;

#[derive(Debug, Clone)]
pub struct CheckOptions {
    /// The node to ask: the address of its RPC, or of a site that passes /rpc and /sync on.
    pub from: String,
    /// That node's `rpc_auth_token`, if it has one.
    pub token: Option<String>,
    pub conversation: Pubkey,
    /// The block of the answer or of its question (`None`: the conversation's newest answer).
    pub slot: Option<Slot>,
    /// The model's file. `None`: `<model's address>.nllm` in `models_dir`, fetched from the node
    /// when it isn't there.
    pub model: Option<PathBuf>,
    pub models_dir: PathBuf,
    /// The largest model file fetched.
    pub max_download_bytes: u64,
    /// Where the chain's checkpoints are read (`None`: don't look).
    pub solana: Option<SolanaOptions>,
}

/// Why a check has no result.
#[derive(Debug, thiserror::Error)]
pub enum CheckError {
    /// What the node gave doesn't hold together, or isn't the chain that is on Solana. It shows
    /// nothing about the answer, and something about the node.
    #[error("{0}")]
    DoesNotHold(String),
    /// Something was missing: the network, the model's file, a proof the node no longer has.
    #[error("{0:#}")]
    Couldnt(anyhow::Error),
}

impl From<anyhow::Error> for CheckError {
    fn from(e: anyhow::Error) -> Self {
        CheckError::Couldnt(e)
    }
}

type Result<T> = std::result::Result<T, CheckError>;

fn doesnt_hold(e: impl std::fmt::Display) -> CheckError {
    CheckError::DoesNotHold(e.to_string())
}

/// What the answer's block was tied to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Settled {
    /// The block leads to this checkpoint, `blocks` blocks later, which is on Solana.
    OnSolana {
        chain_id: u64,
        genesis: Hash,
        checkpoint: Slot,
        blocks: u64,
    },
    /// The newest checkpoint on Solana is of an earlier block.
    NotYet {
        chain_id: u64,
        genesis: Hash,
        newest: Slot,
    },
    /// The node says its chain posts no checkpoints.
    PostsNone,
    /// Not asked for.
    NotLooked,
}

/// A finished check.
#[derive(Debug, Clone)]
pub struct Checked {
    /// The block that recorded the answer.
    pub slot: Slot,
    pub question: Conversation,
    pub answer: Answer,
    pub settled: Settled,
    pub model_file: PathBuf,
    pub model_bytes: u64,
    /// The words of the question's last turn, and the answer's, as text. Control characters are
    /// left out: it came from the chain, where anyone can write.
    pub question_text: String,
    pub answer_text: String,
    /// Words the model read for the check, and how long that took (hashing the file included).
    pub read: usize,
    pub took: Duration,
    /// How the recorded answer differs from what the model writes: `None` when it doesn't.
    pub wrong: Option<String>,
}

/// Check the answer `options` names. `say` hears what it is doing, for the parts that take a while.
pub async fn check_answer(options: &CheckOptions, say: impl Fn(&str)) -> Result<Checked> {
    // The same address is right whether or not it ends in /rpc.
    let from = options.from.trim_end_matches('/');
    let source = Source::new(
        from.strip_suffix("/rpc").unwrap_or(from),
        options.token.clone(),
    )?;

    // 1. The answer, and what shows that its block holds it.
    let config = options
        .slot
        .map_or(json!({}), |slot| json!({ "slot": slot }));
    let got = source
        .rpc(
            "getAnswerProof",
            json!([options.conversation.to_string(), config]),
            MAX_ANSWER_BYTES,
        )
        .await?;
    if got.is_null() {
        let what = options.slot.map_or("no answer".into(), |slot| {
            format!("no answer in block {slot}, and none to a question in it,")
        });
        return Err(anyhow!(
            "{} has {what} for conversation {}. It may be older than the blocks that node keeps",
            source.base(),
            options.conversation
        )
        .into());
    }
    let proof: AnswerProof =
        serde_json::from_value(got).context("the node's answer isn't a proof")?;
    let asked_for = proof.answer.conversation == options.conversation
        && options
            .slot
            .is_none_or(|s| s == proof.slot || s == proof.answer.request_slot);
    if !asked_for || proof.slot < 2 {
        return Err(doesnt_hold("the node gave the proof of another answer"));
    }
    let mut headers = headers(&source, proof.slot - 1, 2).await?;
    linked(&headers).map_err(doesnt_hold)?;
    let Recorded { question, answer } = proof
        .verify(&headers[0], &headers[1])
        .map_err(doesnt_hold)?;

    // 2. The checkpoint on Solana its block leads to.
    let settled = match &options.solana {
        None => Settled::NotLooked,
        Some(solana) => settle(&source, solana, proof.slot, &mut headers).await?,
    };

    // 3. The model's file, then the answer itself.
    let before = headers.swap_remove(0);
    let path = match &options.model {
        Some(path) => path.clone(),
        None => options.models_dir.join(format!("{}.nllm", question.model)),
    };
    let fetched = match options.model.is_some() || path.exists() {
        true => None,
        false => Some(
            fetch_model(
                &source,
                &question.model,
                &path,
                options.max_download_bytes,
                &say,
            )
            .await?,
        ),
    };
    let from = source.base().to_string();
    let file = fetched.clone().unwrap_or_else(|| path.clone());
    say(&format!(
        "reading {} words through the model",
        question.tokens.len() + answer.tokens.len()
    ));
    let read = tokio::task::spawn_blocking(move || {
        read(
            proof,
            question,
            answer,
            &before,
            &file,
            fetched.is_some().then_some(from),
            settled,
        )
    });
    let mut checked = read.await.context("the check stopped")??;
    if checked.model_file != path {
        // Fetched, and the model the question was put to: kept for the next check.
        tokio::fs::rename(&checked.model_file, &path)
            .await
            .with_context(|| format!("moving {} into place", path.display()))?;
        sync_dir(path.parent().expect("a path in a folder"))?;
        checked.model_file = path;
    }
    Ok(checked)
}

/// The headers of `count` blocks from `slot` on.
async fn headers(source: &Source, slot: Slot, count: u64) -> Result<Vec<BlockHeader>> {
    let mut out: Vec<BlockHeader> = Vec::new();
    while (out.len() as u64) < count {
        let (next, limit) = (
            slot + out.len() as u64,
            MAX_HEADERS.min(count - out.len() as u64),
        );
        let got = source
            .rpc(
                "getBlockHeaders",
                json!([next, { "limit": limit }]),
                MAX_ANSWER_BYTES,
            )
            .await?;
        let got: Vec<BlockHeader> = serde_json::from_value(got)
            .context("the node's answer isn't a list of block headers")?;
        if got.is_empty() {
            return Err(anyhow!(
                "{} hasn't got to block {} yet, which is on Solana already: try again when it has",
                source.base(),
                slot + count - 1
            )
            .into());
        }
        if got[0].slot != next || got.len() as u64 > limit {
            return Err(doesnt_hold(format!("the node was asked for the headers of {limit} blocks from {next} on, and gave others")));
        }
        out.extend(got);
    }
    Ok(out)
}

/// Follow the blocks from the answer's (the last of `headers`, which hold it and the one before)
/// to the first checkpoint on Solana after it.
async fn settle(
    source: &Source,
    solana: &SolanaOptions,
    slot: Slot,
    headers_: &mut Vec<BlockHeader>,
) -> Result<Settled> {
    let chain_id = match solana.chain_id {
        Some(id) => id,
        None => match source
            .info()
            .await
            .context("asking the node where its chain posts checkpoints (--chain-id says it here)")?
            .settlement
        {
            Some(s) => s.chain_id,
            None => return Ok(Settled::PostsNone),
        },
    };
    let settlement = Settlement::new(&SettlementConfig::reading(&solana.rpc_url, chain_id));
    let state = settlement.fetch_state().await?;
    let state = state.with_context(|| {
        format!(
            "no chain is registered under id {chain_id} on Solana at {}",
            settlement.url()
        )
    })?;
    let genesis = Hash::new_from_array(state.genesis_blockhash);
    let Some(checkpoint) = checkpoint_after(&state, slot) else {
        return Ok(Settled::NotYet {
            chain_id,
            genesis,
            newest: state.latest_slot,
        });
    };
    let blocks = checkpoint.slot - slot;
    if blocks > MAX_BLOCKS_TO_CHECKPOINT {
        return Err(anyhow!(
            "block {slot} is {blocks} blocks before the oldest checkpoint Solana still lists (block {}), and this follows at most {MAX_BLOCKS_TO_CHECKPOINT}. \
             --no-solana checks the answer without it",
            checkpoint.slot
        )
        .into());
    }
    if blocks > 0 {
        headers_.extend(headers(source, slot + 1, blocks).await?);
    }
    let last = *linked(headers_)
        .map_err(doesnt_hold)?
        .last()
        .expect("two headers at least");
    let state_root = headers_.last().expect("two headers at least").state_root;
    if last.to_bytes() != checkpoint.blockhash || state_root != checkpoint.state_root {
        return Err(doesnt_hold(format!(
            "the blocks {} gives lead to another chain than the one on Solana: its block {} is {last}, and the checkpoint of chain id {chain_id} says {}",
            source.base(),
            checkpoint.slot,
            Hash::new_from_array(checkpoint.blockhash)
        )));
    }
    Ok(Settled::OnSolana {
        chain_id,
        genesis,
        checkpoint: checkpoint.slot,
        blocks,
    })
}

/// The first checkpoint that stands at `slot` or after it.
fn checkpoint_after(state: &RollupState, slot: Slot) -> Option<Posted> {
    state.recent.iter().find(|c| c.slot >= slot).copied()
}

/// Get `model`'s file from the node, beside its place at `path`: it goes there once it is known to
/// be the model's. Returns where it is.
async fn fetch_model(
    source: &Source,
    model: &Pubkey,
    path: &Path,
    max_bytes: u64,
    say: &impl Fn(&str),
) -> Result<PathBuf> {
    // A model placed at genesis goes by the name the genesis file gives it, and one added since by
    // its address.
    let genesis = their_genesis(source).await.context("asking the node for its genesis file, to find the model (--model gives a file that is here)")?;
    let file = match genesis
        .models
        .iter()
        .find(|m| m.address == model.to_string())
    {
        Some(m) => m.file.clone(),
        None => format!("{MODELS_DIR}/{model}.nllm"),
    };
    if !safe_genesis_path(&file) {
        return Err(doesnt_hold(format!(
            "the node's genesis file names {file:?}, which isn't a file in {MODELS_DIR}/"
        )));
    }
    let dir = path.parent().context("the folder for models")?;
    tokio::fs::create_dir_all(dir)
        .await
        .with_context(|| format!("creating {}", dir.display()))?;
    say(&format!(
        "getting model {model} from {} (kept in {} for the next check)",
        source.base(),
        dir.display()
    ));
    let new = path.with_extension("nllm.new");
    let mut left = max_bytes;
    source
        .download(&format!("/sync/file/{file}"), &new, &mut left)
        .await
        .context("the model's file (--max-download-mb sets the most it may be)")?;
    Ok(new)
}

/// Check that `file` is the model the question was put to, and read the answer through it.
/// `fetched`: the node it came from just now.
fn read(
    proof: AnswerProof,
    question: Conversation,
    answer: Answer,
    before: &BlockHeader,
    file: &Path,
    fetched: Option<String>,
    settled: Settled,
) -> Result<Checked> {
    let started = Instant::now();
    let opened = File::open(file).with_context(|| format!("opening {}", file.display()))?;
    // SAFETY: the file is only read. If something else changes it meanwhile, the words come out
    // wrong or the process is stopped; nothing here relies on its bytes staying the same.
    let blob = unsafe { memmap2::Mmap::map(&opened) }
        .with_context(|| format!("reading {}", file.display()))?;
    // Before anything of it is run: it may have come from a node nobody knows.
    match proof.names_model(&question, before, &blob) {
        Ok(()) => {}
        Err(NotTheModel::Account(why)) => return Err(doesnt_hold(why)),
        Err(NotTheModel::File(why)) => {
            return Err(match fetched {
                Some(from) => {
                    let _ = std::fs::remove_file(file);
                    doesnt_hold(format!(
                        "the file {from} gives for model {} isn't it: {why}",
                        question.model
                    ))
                }
                None => anyhow!(
                    "{} isn't model {}, which the question was put to: {why}",
                    file.display(),
                    question.model
                )
                .into(),
            });
        }
    }
    let outcome = compare(&question, &answer, &blob)?;
    Ok(Checked {
        slot: proof.slot,
        settled,
        model_file: file.to_path_buf(),
        model_bytes: blob.len() as u64,
        question_text: outcome.question_text,
        answer_text: outcome.answer_text,
        read: outcome.read,
        took: started.elapsed(),
        wrong: outcome.wrong,
        question,
        answer,
    })
}

struct Compared {
    question_text: String,
    answer_text: String,
    read: usize,
    wrong: Option<String>,
}

fn compare(question: &Conversation, answer: &Answer, blob: &[u8]) -> Result<Compared> {
    let model = Model::parse_final(blob)
        .map_err(|e| anyhow!("the file isn't a model this neuron-node can run: {e:?}"))?;
    let from = question.tokens.len();
    let text = Text {
        tokens: question
            .tokens
            .iter()
            .chain(&answer.tokens)
            .copied()
            .collect(),
        max_seq: question.capacity as usize,
        temp_q16: question.temp_q16,
        min_p_q16: question.min_p_q16,
        repeat_q16: question.repeat_q16,
        repeat_window: question.repeat_window as usize,
        claims: vec![Claim {
            from,
            len: answer.tokens.len(),
            max_new: question.max_new as usize,
            ended: match answer.ended {
                ENDED_TURN => DONE_EOS,
                ENDED_FULL => DONE_FULL,
                ENDED_LIMIT => DONE_LIMIT,
                other => return Err(doesnt_hold(format!("an answer can't end {other}"))),
            },
            rng: question.rng,
            rng_after: answer.rng,
        }],
    };
    let mut fingerprint = fingerprint_start(&answer.conversation, answer.request_slot);
    let found = reread_by_layer(
        &model,
        std::slice::from_ref(&text),
        Options::default(),
        |_, p| {
            fingerprint = fingerprint_step(&fingerprint, p.pos, p.token, p.residual);
        },
    );
    let found = found.map_err(|e| match e {
        EngineError::BadSession(_) => {
            doesnt_hold("the recorded text can't be a conversation with this model")
        }
        e => anyhow!("the engine: {e:?}").into(),
    })?;
    let word = |t: u32| format!("{:?} (token {t})", words(&model, 0, &[t]));
    let ending = |done: u32| match done {
        DONE_EOS => "the model ended its turn",
        DONE_FULL => "the conversation was full",
        _ => "it had the most words asked for",
    };
    let wrong = match found.claims[0][0] {
        Some(Wrong::At { word: at, claimed, model }) => Some(match (claimed, model) {
            (Next::Word(a), Next::Word(b)) => format!("word {} is recorded as {}, and the model writes {}", at + 1, word(a), word(b)),
            (Next::Word(a), Next::End(b)) => format!("the model stops after {at} words, because {}, and the recorded answer goes on with {}", ending(b), word(a)),
            (Next::End(_), Next::Word(b)) => format!("the recorded answer stops after {at} words, and the model goes on with {}", word(b)),
            (Next::End(a), Next::End(b)) => format!("it is recorded as stopping because {}, and the model stops because {}", ending(a), ending(b)),
        }),
        Some(Wrong::Rng { .. }) => Some("the words are the model's, and the sampling state recorded after them isn't".into()),
        None if fingerprint != answer.fingerprint => Some("the words are the model's, and the fingerprint recorded for the work isn't".into()),
        None => None,
    };
    // The question's last turn: what was added since the answer before it.
    let turn = question.answered.min(from as u32) as usize;
    Ok(Compared {
        question_text: words(
            &model,
            turn.checked_sub(1).map_or(0, |i| question.tokens[i]),
            &question.tokens[turn..],
        ),
        answer_text: words(
            &model,
            question.tokens.last().copied().unwrap_or(0),
            &answer.tokens,
        ),
        read: found.positions,
        wrong,
    })
}

/// `tokens` as text fit for a terminal.
fn words(model: &Model, before: u32, tokens: &[u32]) -> String {
    let known: Vec<u32> = tokens
        .iter()
        .copied()
        .filter(|&t| (t as usize) < model.cfg.vocab)
        .collect();
    String::from_utf8_lossy(&neuron_llm_core::host::decode(model, before, &known))
        .chars()
        .filter(|c| !c.is_control() || *c == '\n')
        .collect()
}
