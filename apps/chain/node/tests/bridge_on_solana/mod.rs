#![allow(dead_code)]

use {
    axum::{extract::State, http::StatusCode, routing::post, Json, Router},
    neuron_node::{
        bridge::{bridge_pda, deposit_pda, DepositRecord},
        settlement::account_discriminator,
        util::b64,
    },
    serde_json::{json, Value},
    sha2::{Digest, Sha256},
    solana_pubkey::Pubkey,
    std::{
        collections::HashMap,
        sync::{Arc, Mutex, MutexGuard},
    },
};

#[derive(Default)]
pub struct Bridge {
    pub unreachable: bool,
    pub reads: usize,
    pub deposit_count: u64,
    pub records: HashMap<String, Vec<u8>>,
    chain_id: u64,
    last: [u8; 32],
}

#[derive(Clone)]
pub struct Solana(Arc<Mutex<Bridge>>);

impl Solana {
    pub async fn start(chain_id: u64) -> (Self, String) {
        let solana = Solana(Arc::new(Mutex::new(Bridge {
            chain_id,
            ..Bridge::default()
        })));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let app = Router::new()
            .route("/", post(answer))
            .with_state(solana.clone());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (solana, url)
    }

    pub fn bridge(&self) -> MutexGuard<'_, Bridge> {
        self.0.lock().unwrap()
    }
}

impl Bridge {
    pub fn takes(&mut self, recipient: &Pubkey, mint: &Pubkey, amount: u64) {
        let mut deposit = DepositRecord {
            index: self.deposit_count,
            depositor: Pubkey::new_from_array([5; 32]),
            recipient: *recipient,
            mint: *mint,
            amount,
            decimals: 6,
            chain: [0; 32],
        };
        deposit.chain = folded(&self.last, &deposit);
        self.last = deposit.chain;
        self.records
            .insert(self.address_of(deposit.index), record(&deposit));
        self.deposit_count += 1;
    }

    pub fn address_of(&self, index: u64) -> String {
        deposit_pda(&bridge_pda(self.chain_id), index).to_string()
    }

    fn account(&self) -> Vec<u8> {
        let mut data = vec![0u8; 162];
        data[..8].copy_from_slice(&account_discriminator("Bridge"));
        data[72..80].copy_from_slice(&self.chain_id.to_le_bytes());
        data[113..121].copy_from_slice(&self.deposit_count.to_le_bytes());
        data[121..153].copy_from_slice(&self.last);
        data
    }
}

fn folded(last: &[u8; 32], deposit: &DepositRecord) -> [u8; 32] {
    let mut hash = Sha256::new();
    hash.update(b"neuron-bridge-deposit-v1");
    hash.update(last);
    hash.update(deposit.index.to_le_bytes());
    hash.update(deposit.depositor);
    hash.update(deposit.recipient);
    hash.update(deposit.mint);
    hash.update(deposit.amount.to_le_bytes());
    hash.update([deposit.decimals]);
    hash.finalize().into()
}

fn record(deposit: &DepositRecord) -> Vec<u8> {
    let mut data = account_discriminator("Deposit").to_vec();
    data.extend_from_slice(&deposit.index.to_le_bytes());
    data.extend_from_slice(deposit.depositor.as_ref());
    data.extend_from_slice(deposit.recipient.as_ref());
    data.extend_from_slice(deposit.mint.as_ref());
    data.extend_from_slice(&deposit.amount.to_le_bytes());
    data.push(deposit.decimals);
    data.extend_from_slice(&deposit.chain);
    data.resize(162, 0);
    data
}

fn as_account(data: &[u8]) -> Value {
    json!({
        "data": [b64(data), "base64"], "executable": false, "lamports": 1,
        "owner": "11111111111111111111111111111111", "rentEpoch": 0, "space": data.len()
    })
}

async fn answer(
    State(solana): State<Solana>,
    Json(call): Json<Value>,
) -> Result<Json<Value>, StatusCode> {
    let mut bridge = solana.bridge();
    bridge.reads += 1;
    if bridge.unreachable {
        return Err(StatusCode::BAD_GATEWAY);
    }
    let value = match call["method"].as_str().unwrap() {
        "getAccountInfo" => as_account(&bridge.account()),
        "getMultipleAccounts" => {
            let asked = call["params"][0].as_array().unwrap().iter();
            let found = asked.map(|key| bridge.records.get(key.as_str().unwrap()));
            found.map(|data| data.map(|d| as_account(d))).collect()
        }
        other => panic!("the stand-in for Solana doesn't know {other}"),
    };
    Ok(Json(json!({
        "jsonrpc": "2.0", "id": call["id"], "result": {"context": {"slot": 1}, "value": value}
    })))
}
