mod common;

use {
    common::*,
    futures_util::{SinkExt, StreamExt},
    serde_json::{json, Value},
    std::{sync::Arc, time::Duration},
    tokio_tungstenite::tungstenite::Message,
};

const HEARTBEAT: &str = r#"{"jsonrpc": "2.0", "method": "ping"}"#;

fn refused(id: Value) -> Value {
    json!({"jsonrpc": "2.0", "error": {"code": -32600, "message": "Invalid request"}, "id": id})
}

async fn first_heard_after(name: &str, message: &str) -> Value {
    let dir = temp_dir(name);
    let node = Arc::new(open_node(&dir));
    node.produce_block(GENESIS + 1);
    let addr = serve(node).await;
    let url = format!("ws://127.0.0.1:{}", addr.port() + 1);
    let (mut socket, _) = tokio_tungstenite::connect_async(url).await.unwrap();
    let next = json!({"jsonrpc": "2.0", "id": "next", "method": "slotUnsubscribe", "params": [1]});

    socket.send(Message::text(message)).await.unwrap();
    socket.send(Message::text(next.to_string())).await.unwrap();

    let heard = tokio::time::timeout(Duration::from_secs(10), socket.next()).await;
    let heard = heard.expect("the node said nothing").unwrap().unwrap();
    serde_json::from_str(heard.to_text().unwrap()).unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_message_that_is_no_request_is_refused() {
    for message in ["[]", "5", "null", r#""ping""#, "{}", r#"{"method": 5}"#] {
        let heard = first_heard_after("live-no-request", message).await;
        assert_eq!(heard, refused(Value::Null), "{message}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn what_is_no_request_in_a_batch_is_refused_in_its_place() {
    let request = r#"{"jsonrpc": "2.0", "id": 7, "method": "slotUnsubscribe", "params": [1]}"#;
    let batch = format!("[5, {HEARTBEAT}, {request}, {{}}]");

    let heard = first_heard_after("live-no-request-batch", &batch).await;

    let done = json!({"jsonrpc": "2.0", "result": true, "id": 7});
    assert_eq!(
        heard,
        json!([refused(Value::Null), done, refused(Value::Null)])
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_heartbeat_is_left_unanswered_alone_or_in_a_batch() {
    for message in [HEARTBEAT.to_string(), format!("[{HEARTBEAT}, {HEARTBEAT}]")] {
        let heard = first_heard_after("live-heartbeat", &message).await;
        assert_eq!(heard["id"], "next", "{message}");
    }
}
