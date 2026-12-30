mod common;
mod scratch;
mod work_desk;

use {
    common::*,
    neuron_node::{
        outside::{Join, Signed, JOIN, KEY_HEADER, SIGNATURE_HEADER},
        util::now_unix,
    },
    serde_json::Value,
    solana_keypair::Keypair,
    solana_signer::Signer,
    work_desk::{served_from, take_at, Served},
};

const LONG_AGO: &str = "0.2.0 from 2026-01-01";
const FAR_AHEAD: &str = "0.2.0 from 2999-01-01";

async fn call(
    served: &Served,
    path: &str,
    key: &Keypair,
    (body, signature): (String, String),
    software: Option<&str>,
) -> (u16, Value) {
    let mut request = reqwest::Client::new()
        .post(format!("{}{path}", served.url))
        .header(KEY_HEADER, key.pubkey().to_string())
        .header(SIGNATURE_HEADER, signature)
        .body(body);
    if let Some(software) = software {
        request = request.header("user-agent", software);
    }
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

async fn take(served: &Served, key: &Keypair, software: Option<&str>) -> (u16, Value) {
    let signed = take_at(served, now_unix(), key);
    call(served, "/sync/work/take", key, signed, software).await
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_older_than_the_oldest_taken_gets_no_work_and_is_told_what_to_do() {
    let listed = keypair(46);
    let Some(served) = served_from(&listed, LONG_AGO.parse().ok()).await else {
        return;
    };

    let (status, said) = take(&served, &listed, Some("neuron-node 0.1.9")).await;

    assert_eq!((status, &said["error"]), (403, &Value::from("old")));
    assert_eq!(
        said["message"],
        "from 2026-01-01 on, the network gives work only to neuron-node 0.2.0 or newer, and this machine runs 0.1.9. Stop it, get the newest release at https://github.com/NeuronNetwork-AI/neuron-network/releases/latest and start it again with the same data dir"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_that_names_no_version_counts_as_too_old() {
    let listed = keypair(46);
    let Some(served) = served_from(&listed, LONG_AGO.parse().ok()).await else {
        return;
    };

    for software in [None, Some("curl/8.7.1")] {
        assert_eq!(take(&served, &listed, software).await.0, 403);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_that_is_new_enough_gets_work() {
    let listed = keypair(46);
    let Some(served) = served_from(&listed, LONG_AGO.parse().ok()).await else {
        return;
    };

    let (status, _) = take(&served, &listed, Some("neuron-node 0.2.0")).await;

    assert_eq!(status, 200);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_older_machine_gets_work_until_the_day_named() {
    let listed = keypair(46);
    let Some(served) = served_from(&listed, FAR_AHEAD.parse().ok()).await else {
        return;
    };

    let (status, _) = take(&served, &listed, Some("neuron-node 0.1.9")).await;

    assert_eq!(status, 200);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_that_is_too_old_is_not_let_in() {
    let (listed, asking) = (keypair(46), keypair(47));
    let Some(served) = served_from(&listed, LONG_AGO.parse().ok()).await else {
        return;
    };
    let signed = Signed::new(&served.genesis, Join {}).sign(JOIN, &asking);

    let (status, said) = call(
        &served,
        "/sync/work/join",
        &asking,
        signed,
        Some("neuron-node 0.1.9"),
    )
    .await;

    assert_eq!((status, &said["error"]), (403, &Value::from("old")));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_node_tells_everyone_the_oldest_version_it_will_take() {
    let Some(served) = served_from(&keypair(46), FAR_AHEAD.parse().ok()).await else {
        return;
    };

    let response = reqwest::get(format!("{}/sync", served.url)).await.unwrap();
    let info: Value = response.json().await.unwrap();

    assert_eq!(info["oldest"], FAR_AHEAD);
}
