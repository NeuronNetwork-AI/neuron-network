#![allow(dead_code)]

use {
    crate::common::*,
    futures_util::{SinkExt, StreamExt},
    neuron_node::{node::RpcOptions, Node},
    serde_json::{json, Value},
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_system_interface::instruction::transfer,
    solana_transaction::Transaction,
    std::{sync::Arc, time::Duration},
    tokio::net::TcpStream,
    tokio_tungstenite::{tungstenite::Message, MaybeTlsStream, WebSocketStream},
};

pub struct Client(WebSocketStream<MaybeTlsStream<TcpStream>>);

impl Client {
    pub async fn send(&mut self, message: impl Into<Message>) {
        self.0.send(message.into()).await.unwrap();
    }

    pub async fn heard(&mut self) -> Value {
        let message = tokio::time::timeout(Duration::from_secs(10), self.0.next())
            .await
            .expect("the node said nothing")
            .expect("the node hung up")
            .unwrap();
        serde_json::from_str(message.to_text().unwrap()).unwrap()
    }

    pub async fn ask(&mut self, method: &str, params: Value) -> Value {
        self.send(request(json!("asked"), method, params).to_string())
            .await;
        self.heard().await
    }

    pub async fn subscribe(&mut self, method: &str, params: Value) -> u64 {
        self.ask(method, params).await["result"].as_u64().unwrap()
    }
}

pub fn request(id: Value, method: &str, params: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params})
}

pub fn refusal(id: Value, code: i64, message: &str) -> Value {
    json!({"jsonrpc": "2.0", "error": {"code": code, "message": message}, "id": id})
}

pub async fn connected(name: &str, rpc: RpcOptions) -> (Arc<Node>, Client) {
    let dir = temp_dir(name);
    let mut options = options(&dir);
    options.rpc = rpc;
    let node = Node::open(options, Some(&genesis_config(&dir)), Some(faucet())).unwrap();
    let node = Arc::new(node);
    node.produce_block(GENESIS + 1);
    let addr = serve(node.clone()).await;
    let url = format!("ws://127.0.0.1:{}", addr.port() + 1);
    let (socket, _) = tokio_tungstenite::connect_async(url).await.unwrap();
    (node, Client(socket))
}

pub fn pay(node: &Node, to: &Pubkey, lamports: u64) -> String {
    let alice = alice();
    let blockhash = node.chain().rollup.latest_blockhash();
    let instructions = [transfer(&alice.pubkey(), to, lamports)];
    let transaction = Transaction::new_signed_with_payer(
        &instructions,
        Some(&alice.pubkey()),
        &[&alice],
        blockhash,
    );
    node.submit(transaction).unwrap().to_string()
}
