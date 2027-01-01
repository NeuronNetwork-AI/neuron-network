mod receiving_node;

use {
    neuron_node::{
        models::ModelFile,
        upload::{self, Progress},
    },
    receiving_node::{ReceivingNode, Reply},
    serde_json::json,
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    std::time::Duration,
};

const MODEL: Pubkey = Pubkey::new_from_array([61; 32]);
const FILE: &[u8] = b"0123456789";
const PIECE: usize = 5;
const TIME_TO_END: Duration = Duration::from_secs(20);

struct Sent {
    ended: Result<Progress, String>,
    said: Vec<String>,
}

fn progress(status: &str, have: u64) -> Reply {
    let body = json!({
        "genesis": "the chain", "model": MODEL.to_string(), "length": 10, "have": have,
        "status": status, "why": null, "fromSlot": 40
    });
    (200, body)
}

fn unusable(have: u64, why: &str) -> Reply {
    let (status, mut body) = progress("no file", have);
    body["why"] = json!(why);
    (status, body)
}

fn refusal(status: u16, error: &str, message: &str) -> Reply {
    (status, json!({"error": error, "message": message}))
}

const FILE_OF: ModelFile = ModelFile {
    model: MODEL,
    sha256: [7; 32],
    length: 10,
};

async fn send_to(address: &str, token: Option<&str>) -> Sent {
    let authority = Keypair::new_from_array([62; 32]);
    sent_by(address, token, Some(&authority)).await
}

async fn sent_by(address: &str, token: Option<&str>, authority: Option<&Keypair>) -> Sent {
    let token = token.map(str::to_string);
    let mut said = Vec::new();
    let say = |line: &str| said.push(line.to_string());
    let sending = upload::send(address, token, authority, &FILE_OF, FILE, PIECE, say);
    let ended = tokio::time::timeout(TIME_TO_END, sending).await;
    let ended = ended
        .expect("the sending went on")
        .map_err(|e| format!("{e:#}"));
    Sent { ended, said }
}

fn piece(at: u64, bytes: &[u8]) -> (String, Vec<u8>) {
    (format!("/sync/upload/{MODEL}?at={at}"), bytes.to_vec())
}

#[tokio::test]
async fn a_file_goes_in_pieces_in_order_and_sending_ends_once_the_node_has_checked_it() {
    let node = ReceivingNode::that_answers([
        progress("no file", 0),
        progress("no file", 5),
        progress("preparing", 10),
        progress("ready", 10),
    ])
    .await;

    let sent = send_to(&node.url, None).await;

    assert_eq!(sent.ended.unwrap().status, "ready");
    assert_eq!(node.pieces(), [piece(0, b"01234"), piece(5, b"56789")]);
}

#[tokio::test]
async fn sending_carries_on_from_what_the_node_has_already() {
    let node = ReceivingNode::that_answers([
        progress("no file", 7),
        progress("ready", 10),
        progress("ready", 10),
    ])
    .await;

    let sent = send_to(&node.url, None).await;

    assert_eq!(sent.ended.unwrap().status, "ready");
    assert_eq!(node.pieces(), [piece(7, b"789")]);
}

#[tokio::test]
async fn a_node_that_wants_another_piece_is_sent_that_one() {
    let node = ReceivingNode::that_answers([
        progress("no file", 0),
        (
            409,
            json!({"error": "at", "message": "not here", "have": 6}),
        ),
        progress("ready", 10),
        progress("ready", 10),
    ])
    .await;

    let sent = send_to(&node.url, None).await;

    assert_eq!(sent.ended.unwrap().status, "ready");
    assert_eq!(node.pieces(), [piece(0, b"01234"), piece(6, b"6789")]);
}

#[tokio::test]
async fn a_model_that_is_live_already_is_not_sent() {
    let live = progress("live", 10);
    let node = ReceivingNode::that_answers([live.clone(), live]).await;

    let sent = send_to(&node.url, None).await;

    assert_eq!(sent.ended.unwrap().status, "live");
    assert_eq!(node.pieces(), []);
}

async fn sent_again_after(trouble: Reply) -> Sent {
    let node = ReceivingNode::that_answers([
        progress("no file", 5),
        trouble,
        progress("ready", 10),
        progress("ready", 10),
    ])
    .await;
    let sent = send_to(&node.url, None).await;
    assert_eq!(node.pieces(), [piece(5, b"56789"), piece(5, b"56789")]);
    sent
}

#[tokio::test]
async fn a_piece_is_sent_again_after_trouble_that_passes() {
    let (busy, slow, too_many, damaged) = tokio::join!(
        sent_again_after(refusal(503, "busy", "Not just now.")),
        sent_again_after(refusal(408, "slow", "Too slow.")),
        sent_again_after(refusal(429, "rate", "Too many.")),
        sent_again_after(refusal(400, "piece", "Damaged on the way.")),
    );

    for (sent, why) in [
        (busy, "answered: Not just now.; trying again in 2s"),
        (slow, "answered: Too slow.; trying again in 2s"),
        (too_many, "answered: Too many.; trying again in 2s"),
        (damaged, "answered: Damaged on the way.; trying again in 2s"),
    ] {
        assert_eq!(sent.ended.unwrap().status, "ready", "{why}");
        assert!(sent.said[1].ends_with(why), "{:?}", sent.said);
    }
}

#[tokio::test]
async fn trouble_that_stays_ends_the_sending_at_once_with_the_nodes_reason() {
    for (trouble, why) in [
        (
            refusal(507, "disk", "The disk is full."),
            "The disk is full.",
        ),
        (refusal(403, "signature", "Not your key."), "Not your key."),
        (refusal(404, "none", "Never announced."), "Never announced."),
    ] {
        let node = ReceivingNode::that_answers([progress("no file", 0), trouble]).await;

        let sent = send_to(&node.url, None).await;

        let expected = format!("{} answered: {why}", node.url);
        assert_eq!(sent.ended.unwrap_err(), expected);
        assert_eq!(node.pieces().len(), 1, "{why}");
    }
}

#[tokio::test]
async fn a_file_the_node_cannot_use_ends_the_sending_with_the_reason() {
    let node =
        ReceivingNode::that_answers([progress("no file", 5), unusable(0, "it has another sha256")])
            .await;

    let sent = send_to(&node.url, None).await;

    let expected = "the node can't use the file: it has another sha256";
    assert_eq!(sent.ended.unwrap_err(), expected);
}

#[tokio::test]
async fn a_site_that_is_no_node_is_named() {
    for reply in [(200, json!("welcome")), (409, json!({"have": 3}))] {
        let site = ReceivingNode::that_answers([reply]).await;

        let why = send_to(&site.url, None).await.ended.unwrap_err();

        let expected = format!("{} didn't answer as a neuron-node does", site.url);
        assert!(why.starts_with(&expected), "{why}");
        assert_eq!(site.calls().len(), 1);
    }
}

#[tokio::test]
async fn an_address_that_is_not_a_web_address_is_refused() {
    let nowhere = send_to("nowhere", None).await.ended.unwrap_err();
    let ftp = send_to("ftp://node.example", None).await.ended.unwrap_err();

    assert!(nowhere.starts_with("nowhere isn't a URL"), "{nowhere}");
    let expected = "ftp://node.example: send to an http:// or https:// address";
    assert_eq!(ftp, expected);
}

#[tokio::test]
async fn every_call_carries_the_nodes_token() {
    let node = ReceivingNode::that_answers([
        progress("no file", 5),
        progress("ready", 10),
        progress("ready", 10),
    ])
    .await;

    let sent = send_to(&format!("{}/", node.url), Some("let-me-in")).await;

    assert_eq!(sent.ended.unwrap().status, "ready");
    let calls = node.calls().into_iter();
    let seen: Vec<_> = calls.map(|c| (c.method, c.address, c.token)).collect();
    let token = Some("Bearer let-me-in".to_string());
    let path = format!("/sync/upload/{MODEL}");
    assert_eq!(
        seen,
        [
            ("GET".into(), path.clone(), token.clone()),
            ("POST".into(), format!("{path}?at=5"), token.clone()),
            ("GET".into(), path, token),
        ]
    );
}

#[tokio::test]
async fn without_the_key_each_piece_carries_a_name_made_from_the_file_and_waits_while_another_sends(
) {
    let node = ReceivingNode::that_answers([
        progress("no file", 0),
        refusal(409, "taken", "Another sender is sending this file."),
        progress("no file", 5),
        progress("ready", 10),
        progress("ready", 10),
    ])
    .await;

    let sent = sent_by(&node.url, None, None).await;

    assert_eq!(sent.ended.unwrap().status, "ready");
    assert!(
        sent.said[0].ends_with("Another sender is sending this file.; trying again in 2s"),
        "{:?}",
        sent.said
    );
    let name = upload::sender_name("the chain", &MODEL, FILE);
    let posts: Vec<_> = node
        .calls()
        .into_iter()
        .filter(|c| c.method == "POST")
        .collect();
    assert_eq!(posts.len(), 3);
    for call in posts {
        assert_eq!(
            (call.sender.as_deref(), call.signed),
            (Some(name.as_str()), false)
        );
    }
    assert_eq!(name, upload::sender_name("the chain", &MODEL, FILE));
    assert_ne!(name, upload::sender_name("another chain", &MODEL, FILE));
}
