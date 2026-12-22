mod common;
mod scratch;

use {
    common::*,
    neuron_node::{
        config::{GenesisLane, LaneConfig, OutsideConfig},
        outside::{Signed, Take, KEY_HEADER, SIGNATURE_HEADER, TAKE},
        util::{b64, now_unix},
        Node, NodeOptions,
    },
    scratch::Scratch,
    serde_json::Value,
    solana_keypair::Keypair,
    solana_signer::Signer,
    std::sync::Arc,
};

struct Served {
    url: String,
    genesis: String,
    _dir: Scratch,
}

async fn served(listed: &Keypair) -> Option<Served> {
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

fn take_at(served: &Served, at: i64, key: &Keypair) -> (String, String) {
    let call = Take {
        models: vec![lane_model().to_string()],
        room: 1,
        holding: Vec::new(),
        wait_ms: 0,
        checks: 0,
    };
    Signed {
        at,
        ..Signed::new(&served.genesis, call)
    }
    .sign(TAKE, key)
}

async fn post(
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

async fn post_signed(served: &Served, path: &str, key: &Keypair, body: String) -> (u16, String) {
    let signature = b64(key.sign_message(body.as_bytes()).as_ref());
    post(served, path, key, body, signature).await
}

#[tokio::test(flavor = "multi_thread")]
async fn a_call_dated_five_minutes_ahead_is_taken() {
    let listed = keypair(46);
    let Some(served) = served(&listed).await else {
        return;
    };
    let (body, signature) = take_at(&served, now_unix() + 300, &listed);

    let said = post(&served, "/sync/work/take", &listed, body, signature).await;

    assert_eq!(said, (200, String::new()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_call_dated_more_than_five_minutes_ahead_is_refused_for_its_clock() {
    let listed = keypair(46);
    let Some(served) = served(&listed).await else {
        return;
    };
    let (body, signature) = take_at(&served, now_unix() + 330, &listed);

    let said = post(&served, "/sync/work/take", &listed, body, signature).await;

    assert_eq!(said, (409, "clock".into()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_call_dated_just_over_five_minutes_ago_is_refused_for_its_clock() {
    let listed = keypair(46);
    let Some(served) = served(&listed).await else {
        return;
    };
    let (body, signature) = take_at(&served, now_unix() - 301, &listed);

    let said = post(&served, "/sync/work/take", &listed, body, signature).await;

    assert_eq!(said, (409, "clock".into()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_call_of_another_version_is_refused() {
    let listed = keypair(46);
    let Some(served) = served(&listed).await else {
        return;
    };
    let (body, _) = take_at(&served, now_unix(), &listed);
    let newer = body.replace("\"v\":1", "\"v\":2");

    let said = post_signed(&served, "/sync/work/take", &listed, newer).await;

    assert_eq!(said, (400, "call".into()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_call_with_a_field_this_node_does_not_know_is_refused() {
    let listed = keypair(46);
    let Some(served) = served(&listed).await else {
        return;
    };
    let (body, _) = take_at(&served, now_unix(), &listed);
    let extra = body.replace("\"room\":1", "\"room\":1,\"gpus\":2");

    let said = post_signed(&served, "/sync/work/take", &listed, extra).await;

    assert_eq!(said, (400, "call".into()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_to_join_over_1_kib_is_refused_for_its_size() {
    let listed = keypair(46);
    let Some(served) = served(&listed).await else {
        return;
    };
    let body = "x".repeat(1025);

    let said = post_signed(&served, "/sync/work/join", &keypair(47), body).await;

    assert_eq!(said, (413, "size".into()));
}
