#![allow(dead_code)]

use {
    super::{common::*, scratch::Scratch},
    neuron_node::{
        config::{GenesisLane, LaneConfig, OutsideConfig},
        outside::{Signed, Take, KEY_HEADER, SIGNATURE_HEADER, TAKE},
        util::b64,
        version::Oldest,
        Node, NodeOptions,
    },
    serde_json::Value,
    solana_keypair::Keypair,
    solana_signer::Signer,
    std::sync::Arc,
};

pub struct Served {
    pub url: String,
    pub genesis: String,
    _dir: Scratch,
}

pub async fn served(listed: &Keypair) -> Option<Served> {
    served_from(listed, None).await
}

pub async fn served_from(listed: &Keypair, oldest: Option<Oldest>) -> Option<Served> {
    let blob = stories260k()?;
    let scratch = Scratch::new();
    let dir = scratch.path().to_path_buf();
    let lane = GenesisLane {
        expiry_slots: 100,
        max_positions: 4096,
        authority: None,
    };
    let config = lane_genesis_config(&dir, &blob, lane);
    let outside: OutsideConfig =
        toml::from_str(&format!("keys = [\"{}\"]", listed.pubkey())).unwrap();
    let options = NodeOptions {
        upgrades: LANE,
        lane: LaneConfig {
            outside: Some(outside),
            oldest,
            ..LaneConfig::default()
        },
        ..options(&dir)
    };
    let node = Arc::new(Node::open(options, Some(&config), Some(faucet())).unwrap());
    let genesis = node.chain().genesis.genesis_blockhash.clone();
    let url = format!("http://{}", serve(node).await);
    Some(Served {
        url,
        genesis,
        _dir: scratch,
    })
}

pub fn take_at(served: &Served, at: i64, key: &Keypair) -> (String, String) {
    let call = Take {
        models: vec![lane_model().to_string()],
        room: 1,
        holding: Vec::new(),
        wait_ms: 0,
        checks: 0,
        cards: 0,
        card_bytes: None,
        shared: false,
    };
    Signed {
        at,
        ..Signed::new(&served.genesis, call)
    }
    .sign(TAKE, key)
}

pub async fn post(
    served: &Served,
    path: &str,
    key: &Keypair,
    body: String,
    signature: String,
) -> (u16, String) {
    let response = reqwest::Client::new()
        .post(format!("{}{path}", served.url))
        .header(KEY_HEADER, key.pubkey().to_string())
        .header(SIGNATURE_HEADER, signature)
        .body(body)
        .send()
        .await
        .unwrap();
    let status = response.status().as_u16();
    let said: Value = response.json().await.unwrap_or(Value::Null);
    (status, said["error"].as_str().unwrap_or("").to_string())
}

pub async fn post_signed(
    served: &Served,
    path: &str,
    key: &Keypair,
    body: String,
) -> (u16, String) {
    let signature = b64(key.sign_message(body.as_bytes()).as_ref());
    post(served, path, key, body, signature).await
}
