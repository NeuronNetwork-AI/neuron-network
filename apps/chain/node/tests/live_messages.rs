mod common;
mod live_client;

use {
    common::*,
    live_client::*,
    neuron_node::node::RpcOptions,
    serde_json::{json, Value},
    solana_pubkey::Pubkey,
};

#[tokio::test(flavor = "multi_thread")]
async fn a_batch_is_answered_in_one_message_and_in_order() {
    let (_node, mut client) = connected("live-batch", RpcOptions::default()).await;
    let heartbeat = json!({"jsonrpc": "2.0", "method": "ping"});

    client
        .send(
            json!([
                request(json!(7), "slotUnsubscribe", json!([1])),
                heartbeat,
                request(json!("b"), "getLuck", json!([])),
            ])
            .to_string(),
        )
        .await;

    assert_eq!(
        client.heard().await,
        json!([
            {"jsonrpc": "2.0", "result": true, "id": 7},
            refusal(json!("b"), -32601, "Method not found: getLuck"),
        ])
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_batch_asking_after_a_landed_transaction_is_answered_before_it_is_told() {
    let (node, mut client) = connected("live-batch-landed", RpcOptions::default()).await;
    let signature = pay(&node, &Pubkey::new_unique(), SOL);
    let block = node.produce_block(GENESIS + 2);

    let ask = request(json!(1), "signatureSubscribe", json!([signature]));
    client.send(json!([ask]).to_string()).await;

    let subscription = client.heard().await[0]["result"].as_u64().unwrap();
    let told = client.heard().await;
    assert_eq!(told["params"]["subscription"], subscription);
    assert_eq!(
        told["params"]["result"],
        json!({"context": {"slot": block.slot}, "value": {"err": null}})
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_batch_of_heartbeats_alone_is_left_unanswered() {
    let (_node, mut client) = connected("live-heartbeats", RpcOptions::default()).await;
    let heartbeat = json!({"jsonrpc": "2.0", "method": "ping"});

    client.send(json!([heartbeat, heartbeat]).to_string()).await;

    assert_eq!(
        client.ask("slotUnsubscribe", json!([1])).await["id"],
        "asked"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_batch_over_the_limit_is_refused_and_none_of_it_is_done() {
    let rpc = RpcOptions {
        max_batch: 2,
        ..RpcOptions::default()
    };
    let (node, mut client) = connected("live-batch-limit", rpc).await;
    let subscribe = request(json!(1), "slotSubscribe", json!([]));

    client
        .send(json!([subscribe, subscribe, subscribe]).to_string())
        .await;

    let too_many = "Batch of 3 requests exceeds the limit of 2";
    assert_eq!(client.heard().await, refusal(Value::Null, -32600, too_many));
    node.produce_block(GENESIS + 2);
    assert_eq!(
        client.ask("slotUnsubscribe", json!([1])).await["id"],
        "asked"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_message_that_is_not_json_is_refused_and_the_connection_stays_open() {
    let (_node, mut client) = connected("live-damaged", RpcOptions::default()).await;

    client.send(r#"{"jsonrpc": "2.0", "id": 1, "#).await;

    assert_eq!(
        client.heard().await,
        refusal(Value::Null, -32700, "Parse error")
    );
    assert_eq!(
        client.ask("slotUnsubscribe", json!([1])).await["result"],
        true
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_sent_as_bytes_is_answered_like_text() {
    let (_node, mut client) = connected("live-bytes", RpcOptions::default()).await;
    let bytes = request(json!(5), "slotUnsubscribe", json!([1])).to_string();

    client.send(bytes.into_bytes()).await;

    assert_eq!(
        client.heard().await,
        json!({"jsonrpc": "2.0", "result": true, "id": 5})
    );
}
