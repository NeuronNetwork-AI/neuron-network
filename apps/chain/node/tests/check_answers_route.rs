use {
    common::*,
    neuron_node::{config::GenesisLane, lane::card_reference, node::RpcOptions, Node, NodeOptions},
    scratch::Scratch,
    solana_pubkey::Pubkey,
    std::sync::Arc,
};

mod common;
mod scratch;

struct Served {
    dir: Scratch,
    url: String,
}

impl Served {
    async fn open(rpc: RpcOptions) -> Option<Served> {
        let blob = stories260k()?;
        let dir = Scratch::new();
        let path = dir.path().to_path_buf();
        let config = lane_genesis_config(&path, &blob, GenesisLane::default());
        let options = NodeOptions {
            upgrades: LANE,
            rpc,
            ..options(&path)
        };
        let node = Arc::new(Node::open(options, Some(&config), Some(faucet())).unwrap());
        let url = format!("http://{}", serve(node).await);
        Some(Served { dir, url })
    }

    fn keep_answers(&self, bytes: &[u8]) {
        let file = card_reference::path(&self.dir.path().join("data"), &lane_model());
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, bytes).unwrap();
    }

    async fn ask(&self, address: &str) -> (u16, String) {
        let url = format!("{}/sync/check/{address}", self.url);
        let response = reqwest::get(url).await.unwrap();
        (response.status().as_u16(), response.text().await.unwrap())
    }
}

fn token_needed() -> RpcOptions {
    RpcOptions {
        auth_token: Some("open-sesame".into()),
        ..Default::default()
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn answers_the_node_has_kept_are_served_as_they_are() {
    let Some(node) = Served::open(RpcOptions::default()).await else {
        return;
    };
    node.keep_answers(b"the kept bytes");

    let said = node.ask(&lane_model().to_string()).await;

    assert_eq!(said, (200, "the kept bytes".to_string()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_model_the_chain_does_not_have_is_not_found() {
    let Some(node) = Served::open(RpcOptions::default()).await else {
        return;
    };

    let (status, body) = node.ask(&Pubkey::new_from_array([9; 32]).to_string()).await;

    assert_eq!(status, 404);
    assert!(body.contains("This chain has no such model."), "{body}");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_address_that_is_not_one_is_not_found() {
    let Some(node) = Served::open(RpcOptions::default()).await else {
        return;
    };

    let (status, body) = node.ask("not-an-address").await;

    assert_eq!(status, 404);
    assert!(body.contains("This chain has no such model."), "{body}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_node_with_a_read_token_does_not_serve_answers_without_it() {
    let Some(node) = Served::open(token_needed()).await else {
        return;
    };
    node.keep_answers(b"the kept bytes");
    let model = lane_model();

    let without = node.ask(&model.to_string()).await;
    let with = node.ask(&format!("{model}?token=open-sesame")).await;

    assert_eq!(without.0, 401);
    assert_eq!(with, (200, "the kept bytes".to_string()));
}

#[tokio::test(flavor = "multi_thread")]
async fn answers_the_node_cannot_keep_are_answered_with_why() {
    let Some(node) = Served::open(RpcOptions::default()).await else {
        return;
    };
    std::fs::write(node.dir.path().join("data/checks"), b"in the way").unwrap();

    let (status, body) = node.ask(&lane_model().to_string()).await;

    assert_eq!(status, 500);
    assert!(
        body.contains(
            "This node couldn't work out the check's answers for that model: keeping them: "
        ),
        "{body}"
    );
}
