mod common;
mod live_client;

use {
    common::*,
    live_client::*,
    neuron_node::node::RpcOptions,
    serde_json::{json, Value},
    solana_pubkey::Pubkey,
};

const SYSTEM_PROGRAM: &str = "11111111111111111111111111111111";
const EVENTS_A_CONNECTION_CAN_FALL_BEHIND: i64 = 1_024;

#[tokio::test(flavor = "multi_thread")]
async fn a_subscription_that_makes_no_sense_is_refused_with_the_reason() {
    let (_node, mut client) = connected("live-refused", RpcOptions::default()).await;
    let one_pubkey = "Invalid params: mentions takes exactly one pubkey";
    let all_or_one = "Invalid params: expected \"all\" or {\"mentions\": [pubkey]}";
    let cases = [
        (
            "signatureSubscribe",
            json!([]),
            -32602,
            "Invalid params: expected a signature",
        ),
        (
            "signatureSubscribe",
            json!(["abc"]),
            -32602,
            "Invalid param: abc is not a valid signature",
        ),
        ("logsSubscribe", json!([]), -32602, all_or_one),
        ("logsSubscribe", json!(["some"]), -32602, all_or_one),
        (
            "logsSubscribe",
            json!([{"mentions": []}]),
            -32602,
            one_pubkey,
        ),
        (
            "logsSubscribe",
            json!([{"mentions": [SYSTEM_PROGRAM, SYSTEM_PROGRAM]}]),
            -32602,
            one_pubkey,
        ),
        (
            "logsSubscribe",
            json!([{"mentions": ["abc"]}]),
            -32602,
            "Invalid pubkey: abc",
        ),
        (
            "laneSubscribe",
            json!([SYSTEM_PROGRAM]),
            -32601,
            "this node makes no blocks with the model lane",
        ),
        (
            "slotUnsubscribe",
            json!(["1"]),
            -32602,
            "Invalid params: expected a subscription id",
        ),
        ("", json!([]), -32601, "Method not found: "),
    ];

    for (method, params, code, why) in cases {
        let answer = client.ask(method, params.clone()).await;
        assert_eq!(
            answer,
            refusal(json!("asked"), code, why),
            "{method} {params}"
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn each_block_is_told_with_the_one_before_it_until_the_client_unsubscribes() {
    let (node, mut client) = connected("live-slots", RpcOptions::default()).await;
    let subscription = client.subscribe("slotSubscribe", json!([])).await;

    let block = node.produce_block(GENESIS + 2);

    let told = client.heard().await;
    assert_eq!(told["method"], "slotNotification");
    assert_eq!(told["params"]["subscription"], subscription);
    assert_eq!(
        told["params"]["result"],
        json!({"parent": block.slot - 1, "root": block.slot, "slot": block.slot})
    );
    client.ask("slotUnsubscribe", json!([subscription])).await;
    node.produce_block(GENESIS + 3);
    assert_eq!(
        client.ask("slotUnsubscribe", json!([subscription])).await["id"],
        "asked"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_client_hears_the_logs_of_the_address_it_named_and_of_no_other() {
    let (node, mut client) = connected("live-logs", RpcOptions::default()).await;
    let (named, other) = (Pubkey::new_unique(), Pubkey::new_unique());
    let mentions = json!([{"mentions": [named.to_string()]}]);
    let subscription = client.subscribe("logsSubscribe", mentions).await;

    pay(&node, &other, SOL);
    node.produce_block(GENESIS + 2);
    let signature = pay(&node, &named, SOL);
    node.produce_block(GENESIS + 3);

    let told = client.heard().await;
    assert_eq!(told["params"]["subscription"], subscription);
    assert_eq!(told["params"]["result"]["value"]["signature"], signature);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_client_that_asked_for_all_logs_hears_every_transaction() {
    let (node, mut client) = connected("live-logs-all", RpcOptions::default()).await;
    client.subscribe("logsSubscribe", json!(["all"])).await;

    let first = pay(&node, &Pubkey::new_unique(), SOL);
    let second = pay(&node, &Pubkey::new_unique(), 2 * SOL);
    node.produce_block(GENESIS + 2);

    let signature = |told: Value| told["params"]["result"]["value"]["signature"].clone();
    let told = [
        signature(client.heard().await),
        signature(client.heard().await),
    ];
    assert_eq!(told, [json!(first), json!(second)]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_client_is_told_why_its_transaction_was_turned_down() {
    let (node, mut client) = connected("live-turned-down", RpcOptions::default()).await;
    let fee = 5_000;
    pay(&node, &Pubkey::new_unique(), 100 * SOL - fee);
    let signature = pay(&node, &Pubkey::new_unique(), SOL);
    let subscription = client
        .subscribe("signatureSubscribe", json!([signature]))
        .await;

    let block = node.produce_block(GENESIS + 2);

    let told = client.heard().await;
    assert_eq!(told["params"]["subscription"], subscription);
    assert_eq!(
        told["params"]["result"],
        json!({"context": {"slot": block.slot}, "value": {"err": "AccountNotFound"}})
    );
}

#[tokio::test(flavor = "current_thread")]
async fn a_client_that_fell_far_behind_is_still_told_its_transaction_landed() {
    let (node, mut client) = connected("live-behind", RpcOptions::default()).await;
    let signature = pay(&node, &Pubkey::new_unique(), SOL);
    let subscription = client
        .subscribe("signatureSubscribe", json!([signature]))
        .await;

    let landed = node.produce_block(GENESIS + 2);
    for later in 0..=EVENTS_A_CONNECTION_CAN_FALL_BEHIND {
        node.produce_block(GENESIS + 3 + later);
    }

    let told = client.heard().await;
    assert_eq!(told["params"]["subscription"], subscription);
    assert_eq!(
        told["params"]["result"],
        json!({"context": {"slot": landed.slot}, "value": {"err": null}})
    );
}
