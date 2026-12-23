//! Asks a model on the model lane of a running neuron-node, turn by turn, and times each answer:
//! from the block holding the Ask to the block holding the answer. A measuring tool for
//! docs/model-lane.md (milestone 3), not part of the node.
//!
//! ```text
//! cargo run --release --example lane_ask -- --rpc http://127.0.0.1:8999 --keypair alice.json \
//!     --model <address> --hf ../../packages/model/weights/qwen3-4b-instruct-2507 [--id 1] [--max-new 96] \
//!     [--capacity 2048] "first question" ["a follow-up" ...]
//! ```
//!
//! A question given as `@FILE` is read from that file.

use {
    anyhow::{anyhow, bail, Context, Result},
    neuron_llm_core::host::{bpe::Bpe, tokenizer::TextTokenizer},
    neuron_sequencer::lane::{
        conversation_address, instruction, model_terms_address, ModelTerms, Sampling,
    },
    serde_json::{json, Value},
    solana_hash::Hash,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_transaction::Transaction,
    std::{
        str::FromStr,
        time::{Duration, Instant},
    },
};

struct Rpc {
    url: String,
    http: reqwest::Client,
}

impl Rpc {
    async fn call(&self, method: &str, params: Value) -> Result<Value> {
        let body = json!({"jsonrpc": "2.0", "id": 1, "method": method, "params": params});
        let response: Value = self
            .http
            .post(&self.url)
            .json(&body)
            .send()
            .await?
            .json()
            .await?;
        if let Some(e) = response.get("error") {
            bail!("{method}: {e}");
        }
        Ok(response["result"].clone())
    }

    async fn send(
        &self,
        signer: &solana_keypair::Keypair,
        ixs: &[solana_instruction::Instruction],
    ) -> Result<u64> {
        let bh = self.call("getLatestBlockhash", json!([])).await?;
        let bh = Hash::from_str(bh["value"]["blockhash"].as_str().unwrap())?;
        let tx = Transaction::new_signed_with_payer(ixs, Some(&signer.pubkey()), &[signer], bh);
        let wire = base64::Engine::encode(
            &base64::engine::general_purpose::STANDARD,
            bincode::serialize(&tx)?,
        );
        let sig = self
            .call("sendTransaction", json!([wire, {"encoding": "base64"}]))
            .await?;
        loop {
            let status = self.call("getSignatureStatuses", json!([[sig]])).await?;
            let s = &status["value"][0];
            if !s.is_null() {
                if !s["err"].is_null() {
                    bail!("the transaction failed: {}", s["err"]);
                }
                return Ok(s["slot"].as_u64().unwrap());
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let get = |name: &str| {
        args.iter()
            .position(|a| a == name)
            .and_then(|i| args.get(i + 1))
            .cloned()
    };
    let rpc = Rpc {
        url: get("--rpc").unwrap_or("http://127.0.0.1:8999".into()),
        http: reqwest::Client::new(),
    };
    let owner = solana_keypair::read_keypair_file(get("--keypair").context("--keypair FILE")?)
        .map_err(|e| anyhow!("{e}"))?;
    let model = Pubkey::from_str(&get("--model").context("--model ADDRESS")?)?;
    let hf = std::path::PathBuf::from(get("--hf").context("--hf DIR (the tokenizer)")?);
    let id: u64 = get("--id").map_or(Ok(1), |v| v.parse())?;
    let max_new: u32 = get("--max-new").map_or(Ok(96), |v| v.parse())?;
    let mut skip = false;
    let mut questions = Vec::new();
    for a in &args {
        if skip {
            skip = false;
        } else if a.starts_with("--") {
            skip = true;
        } else {
            questions.push(match a.strip_prefix('@') {
                Some(path) => std::fs::read_to_string(path)?,
                None => a.clone(),
            });
        }
    }
    if questions.is_empty() {
        bail!("give at least one question");
    }

    // The model's terms: its BOS, vocabulary and context, and its prices.
    let terms = rpc
        .call(
            "getAccountInfo",
            json!([model_terms_address(&model).to_string(), {"encoding": "base64"}]),
        )
        .await?;
    let data = base64::Engine::decode(
        &base64::engine::general_purpose::STANDARD,
        terms["value"]["data"][0]
            .as_str()
            .context("no terms: is the model on the lane?")?,
    )?;
    let terms = ModelTerms::unpack(&data).context("the model's terms")?;
    let capacity: u32 = get("--capacity").map_or(Ok(terms.context), |v| v.parse())?;
    let bpe = Bpe::parse(&std::fs::read(hf.join("tokenizer.json"))?, terms.bos)
        .map_err(|e| anyhow!("tokenizer.json: {e}"))?;
    // ChatML, as packages/model/cli's chat writes it: Qwen's turns open with <|im_start|>, and a model that
    // can think is told not to with an empty thought.
    let thinks = std::fs::read_to_string(hf.join("tokenizer_config.json"))
        .is_ok_and(|t| t.contains("enable_thinking"));
    let reply = if thinks {
        "<think>\n\n</think>\n\n"
    } else {
        ""
    };

    let (conv, _) = conversation_address(&owner.pubkey(), id);
    println!(
        "conversation {conv}, capacity {capacity}, prices {} / {} lamports a word",
        terms.read_price, terms.write_price
    );
    for (turn, q) in questions.iter().enumerate() {
        let tokens = if turn == 0 {
            bpe.encode(&format!("<|im_start|>system\nYou are a helpful assistant.<|im_end|>\n<|im_start|>user\n{q}<|im_end|>\n<|im_start|>assistant\n{reply}"), true)
        } else {
            bpe.encode(
                &format!(
                    "<|im_end|>\n<|im_start|>user\n{q}<|im_end|>\n<|im_start|>assistant\n{reply}"
                ),
                false,
            )
        };
        let mut ixs = Vec::new();
        if turn == 0 {
            ixs.push(instruction::open(
                &owner.pubkey(),
                &model,
                id,
                capacity,
                Sampling::default(),
                0,
            ));
        }
        ixs.push(instruction::add(&owner.pubkey(), &conv, &tokens));
        ixs.push(instruction::ask(
            &owner.pubkey(),
            &conv,
            &model,
            max_new,
            u64::MAX,
        ));
        let started = Instant::now();
        let ask_slot = rpc.send(&owner, &ixs).await?;
        let landed = started.elapsed();
        // Wait for the answer's block.
        let c = loop {
            let c = rpc
                .call("getConversation", json!([conv.to_string()]))
                .await?;
            let v = c["value"].clone();
            if v["status"] == "idle" && v["lastAnswerSlot"].as_u64().unwrap_or(0) > ask_slot {
                break v;
            }
            if started.elapsed() > Duration::from_secs(1_800) {
                bail!("no answer after 30 minutes");
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        };
        let answered = started.elapsed() - landed;
        let all: Vec<u32> = c["tokens"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t.as_u64().unwrap() as u32)
            .collect();
        let answer_slot = c["lastAnswerSlot"].as_u64().unwrap();
        let block = rpc
            .call(
                "getBlock",
                json!([answer_slot, {"transactionDetails": "none"}]),
            )
            .await?;
        let a = block["neuron"]["answers"]
            .as_array()
            .unwrap()
            .iter()
            .find(|a| a["conversation"] == conv.to_string())
            .cloned()
            .unwrap();
        let written = a["positionsWritten"].as_u64().unwrap() as usize;
        let text: Vec<u8> = all[all.len() - written..]
            .iter()
            .flat_map(|&t| bpe.decoded_piece(t))
            .collect();
        println!(
            "\nturn {}: {} words added, {} read (paid), {written} written, ended {}; Ask in slot {ask_slot} ({:.2} s to land), answer in slot {answer_slot}, {:.2} s after the Ask landed",
            turn + 1,
            tokens.len(),
            a["positionsRead"],
            a["ended"],
            landed.as_secs_f64(),
            answered.as_secs_f64(),
        );
        println!(
            "Q: {}\nA: {}",
            if q.len() > 200 {
                format!(
                    "{}… ({} chars)",
                    &q[..q.char_indices().nth(200).map_or(q.len(), |(i, _)| i)],
                    q.len()
                )
            } else {
                q.clone()
            },
            String::from_utf8_lossy(&text).trim()
        );
    }
    Ok(())
}
