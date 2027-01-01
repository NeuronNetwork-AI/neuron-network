#![allow(dead_code)]

use {
    axum::{extract::State, routing::post, Json, Router},
    neuron_node::{
        config::{
            GenesisAccount, GenesisConfig, GenesisLane, GenesisModel, GenesisProgram,
            UpgradesConfig,
        },
        rpc,
        server::{self, Listeners},
        util::b64,
        Node, NodeOptions,
    },
    serde_json::{json, Value},
    solana_instruction::{AccountMeta, Instruction},
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    std::{
        net::SocketAddr,
        path::PathBuf,
        sync::{
            atomic::{AtomicUsize, Ordering},
            Arc, Mutex,
        },
    },
};

pub const GENESIS: i64 = 1_790_000_000;
pub const SOL: u64 = 1_000_000_000;
pub const TOKEN: Pubkey = Pubkey::from_str_const("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const ATA: Pubkey = Pubkey::from_str_const("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

pub fn rollup_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
}

/// A fresh, empty directory under apps/chain/target/tmp.
pub fn temp_dir(name: &str) -> PathBuf {
    static N: AtomicUsize = AtomicUsize::new(0);
    let dir = rollup_dir().join("target/tmp/node-tests").join(format!(
        "{name}-{}-{}",
        std::process::id(),
        N.fetch_add(1, Ordering::Relaxed)
    ));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

pub fn keypair(n: u8) -> Keypair {
    Keypair::new_from_array([n; 32])
}

pub fn alice() -> Keypair {
    keypair(1)
}

pub fn faucet() -> Keypair {
    keypair(9)
}

/// Genesis: SPL Token + ATA, alice with 100 SOL, a faucet with 1,000 SOL.
pub fn genesis_config(dir: &PathBuf) -> GenesisConfig {
    let faucet_path = dir.join("faucet.json");
    solana_keypair::write_keypair_file(&faucet(), &faucet_path).unwrap();
    GenesisConfig {
        genesis_time: Some(GENESIS),
        accounts: vec![
            GenesisAccount {
                pubkey: Some(alice().pubkey().to_string()),
                keypair: None,
                lamports: 100 * SOL,
            },
            GenesisAccount {
                pubkey: None,
                keypair: Some(faucet_path.clone()),
                lamports: 1_000 * SOL,
            },
        ],
        programs: vec![
            GenesisProgram {
                program_id: TOKEN.to_string(),
                path: rollup_dir().join("fixtures/spl_token.so"),
                upgrade_authority: None,
            },
            GenesisProgram {
                program_id: ATA.to_string(),
                path: rollup_dir().join("fixtures/spl_associated_token_account.so"),
                upgrade_authority: None,
            },
        ],
        faucet_keypair: Some(faucet_path),
        models: vec![],
        lane: None,
    }
}

pub fn options(dir: &PathBuf) -> NodeOptions {
    NodeOptions {
        data_dir: dir.join("data"),
        block_time_ms: 50,
        empty_block_ms: 2_000,
        ..NodeOptions::default()
    }
}

/// Open (or reopen) the node in `dir`.
pub fn open_node(dir: &PathBuf) -> Node {
    let config = genesis_config(dir);
    Node::open(options(dir), Some(&config), Some(faucet())).unwrap()
}

/// One JSON-RPC call through the same dispatcher the HTTP server uses.
pub fn call(node: &Node, method: &str, params: Value) -> Value {
    rpc::handle_request(
        node,
        json!({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}),
    )
}

#[track_caller]
pub fn result(node: &Node, method: &str, params: Value) -> Value {
    let response = call(node, method, params);
    assert!(
        response.get("error").is_none(),
        "{method} failed: {response}"
    );
    response["result"].clone()
}

pub fn ata(wallet: &Pubkey, mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[wallet.as_ref(), TOKEN.as_ref(), mint.as_ref()], &ATA).0
}

pub fn initialize_mint2(mint: &Pubkey, authority: &Pubkey, decimals: u8) -> Instruction {
    let mut data = vec![20u8, decimals];
    data.extend_from_slice(authority.as_ref());
    data.push(0);
    Instruction::new_with_bytes(TOKEN, &data, vec![AccountMeta::new(*mint, false)])
}

pub fn create_ata(payer: &Pubkey, wallet: &Pubkey, mint: &Pubkey) -> Instruction {
    Instruction::new_with_bytes(
        ATA,
        &[1], // CreateIdempotent
        vec![
            AccountMeta::new(*payer, true),
            AccountMeta::new(ata(wallet, mint), false),
            AccountMeta::new_readonly(*wallet, false),
            AccountMeta::new_readonly(*mint, false),
            AccountMeta::new_readonly(solana_sdk_ids::system_program::id(), false),
            AccountMeta::new_readonly(TOKEN, false),
        ],
    )
}

pub fn mint_to(mint: &Pubkey, dest: &Pubkey, authority: &Pubkey, amount: u64) -> Instruction {
    let mut data = vec![7u8];
    data.extend_from_slice(&amount.to_le_bytes());
    Instruction::new_with_bytes(
        TOKEN,
        &data,
        vec![
            AccountMeta::new(*mint, false),
            AccountMeta::new(*dest, false),
            AccountMeta::new_readonly(*authority, true),
        ],
    )
}

pub fn token_transfer(source: &Pubkey, dest: &Pubkey, owner: &Pubkey, amount: u64) -> Instruction {
    let mut data = vec![3u8];
    data.extend_from_slice(&amount.to_le_bytes());
    Instruction::new_with_bytes(
        TOKEN,
        &data,
        vec![
            AccountMeta::new(*source, false),
            AccountMeta::new(*dest, false),
            AccountMeta::new_readonly(*owner, true),
        ],
    )
}

// ---------- the model lane ----------

pub const LANE: UpgradesConfig = UpgradesConfig {
    post_quantum_keys: false,
    big_models: false,
    wide_models: false,
    model_lane: true,
    model_lane_from: None,
    answer_levels: false,
    answer_levels_from: None,
    bigger_models: false,
    bigger_models_from: None,
};
pub const READ_PRICE: u64 = 100;
pub const WRITE_PRICE: u64 = 1_000;

/// stories260K as a blob, or `None` without the weights (packages/model/scripts/fetch.sh).
pub fn stories260k() -> Option<Vec<u8>> {
    use neuron_llm_core::host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer};
    let weights = rollup_dir().join("../../packages/model/weights");
    let (Ok(ck), Ok(tk)) = (
        std::fs::read(weights.join("stories260K.bin")),
        std::fs::read(weights.join("tok512.bin")),
    ) else {
        eprintln!("no weights; skipped");
        return None;
    };
    let ck = Checkpoint::parse(&ck).unwrap();
    Some(convert(
        &ck,
        &Tokenizer::parse(&tk, ck.shape.vocab).unwrap(),
    ))
}

pub fn with_its_own_classifier() -> Vec<u8> {
    use neuron_llm_core::host::{
        convert::convert,
        llama2c::{Checkpoint, Shape},
        tokenizer::TextTokenizer,
    };
    struct Numbered;
    impl TextTokenizer for Numbered {
        fn encode(&self, _: &str, _: bool) -> Vec<u32> {
            unimplemented!("tokens are given as ids")
        }
        fn decoded_piece(&self, tok: u32) -> Vec<u8> {
            format!("<{tok}>").into_bytes()
        }
    }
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

pub fn stories15m() -> Option<Vec<u8>> {
    use neuron_llm_core::host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer};
    let weights = rollup_dir().join("../../packages/model/weights");
    let (Ok(ck), Ok(tk)) = (
        std::fs::read(weights.join("stories15M.bin")),
        std::fs::read(weights.join("tokenizer.bin")),
    ) else {
        eprintln!("no stories15M weights; skipped");
        return None;
    };
    let ck = Checkpoint::parse(&ck).unwrap();
    Some(convert(
        &ck,
        &Tokenizer::parse(&tk, ck.shape.vocab).unwrap(),
    ))
}

/// The address stories260K is placed at.
pub fn lane_model() -> Pubkey {
    keypair(20).pubkey()
}

/// Genesis with the model lane: `blob` at genesis (owned by the rollup build of the LLM
/// program), priced at READ_PRICE and WRITE_PRICE, with `lane`'s rules.
pub fn lane_genesis_config(dir: &PathBuf, blob: &[u8], lane: GenesisLane) -> GenesisConfig {
    std::fs::write(dir.join("stories260K.nllm"), blob).unwrap();
    let program = Pubkey::new_from_array([77; 32]);
    let mut config = genesis_config(dir);
    config.programs.push(GenesisProgram {
        program_id: program.to_string(),
        path: rollup_dir().join("target/deploy/neuron_llm_rollup.so"),
        upgrade_authority: None,
    });
    config.models.push(GenesisModel {
        path: dir.join("stories260K.nllm"),
        address: lane_model().to_string(),
        program_id: program.to_string(),
        authority: alice().pubkey().to_string(),
        read_price: Some(READ_PRICE),
        write_price: Some(WRITE_PRICE),
    });
    config.lane = Some(lane);
    config
}

// ---------- nodes over HTTP ----------

/// `node` served over HTTP, as `neuron-node` serves it.
pub async fn serve(node: Arc<Node>) -> SocketAddr {
    serve_until(node, std::future::pending()).await.0
}

/// [`serve`] until `stop` resolves. The task ends once the server has closed.
pub async fn serve_until(
    node: Arc<Node>,
    stop: impl std::future::Future<Output = ()> + Send + 'static,
) -> (SocketAddr, tokio::task::JoinHandle<anyhow::Result<()>>) {
    let mut listeners = None;
    for _ in 0..20 {
        if let Ok(l) = Listeners::bind("127.0.0.1:0".parse().unwrap()).await {
            listeners = Some(l);
            break;
        }
    }
    let listeners = listeners.expect("bind RPC ports");
    let addr = listeners.http.local_addr().unwrap();
    (addr, tokio::spawn(server::serve(node, listeners, stop)))
}

/// A stand-in for Solana's RPC: every call is answered with `account`, as `getAccountInfo` would
/// (empty: there is no such account).
pub async fn fake_solana(account: Arc<Mutex<Vec<u8>>>) -> SocketAddr {
    async fn rpc(
        State(account): State<Arc<Mutex<Vec<u8>>>>,
        Json(call): Json<Value>,
    ) -> Json<Value> {
        let data = account.lock().unwrap().clone();
        let value = (!data.is_empty()).then(|| {
            json!({
                "data": [b64(&data), "base64"], "executable": false, "lamports": 1_000_000_000u64,
                "owner": "11111111111111111111111111111111", "rentEpoch": 0, "space": data.len()
            })
        });
        Json(
            json!({"jsonrpc": "2.0", "id": call["id"], "result": {"context": {"slot": 1}, "value": value}}),
        )
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let app = Router::new().route("/", post(rpc)).with_state(account);
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    addr
}
