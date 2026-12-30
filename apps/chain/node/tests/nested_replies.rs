mod scratch;

use {
    axum::Router,
    neuron_node::{
        check_answer::{check_answer, CheckOptions},
        follow::Source,
    },
    scratch::Scratch,
    solana_pubkey::Pubkey,
};

const FAR_PAST_THE_LIMIT: usize = 100_000;

fn nested_lists() -> String {
    "[".repeat(FAR_PAST_THE_LIMIT) + &"]".repeat(FAR_PAST_THE_LIMIT)
}

fn nested_objects() -> String {
    r#"{"in":"#.repeat(FAR_PAST_THE_LIMIT) + "1" + &"}".repeat(FAR_PAST_THE_LIMIT)
}

fn lists_that_get_past_the_limit(layers: usize) -> String {
    (0..layers).fold("1".to_string(), |inner, _| {
        let lists = "[".repeat(120) + &inner + &"]".repeat(120);
        let escaped = lists.replace('\\', "\\u005c").replace('"', "\\u0022");
        format!(r#"{{"$serde_json::private::RawValue":"{escaped}"}}"#)
    })
}

async fn server_that_always_says(reply: String) -> String {
    let app = Router::new().fallback(move || std::future::ready(reply.clone()));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    url
}

async fn checking_an_answer_from(url: &str) -> String {
    let models = Scratch::new();
    let options = CheckOptions {
        from: url.to_string(),
        token: None,
        conversation: Pubkey::new_from_array([7; 32]),
        slot: None,
        model: None,
        models_dir: models.path().to_path_buf(),
        max_download_bytes: 0,
        solana: None,
    };
    check_answer(&options, |_| {})
        .await
        .unwrap_err()
        .to_string()
}

async fn following(url: &str) -> String {
    let source = Source::new(url, None).unwrap();
    source.info().await.unwrap_err().to_string()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_result_of_lists_nested_too_deep_is_refused_when_checking_an_answer() {
    let reply = format!(r#"{{"jsonrpc":"2.0","id":1,"result":{}}}"#, nested_lists());
    let url = server_that_always_says(reply).await;

    let said = checking_an_answer_from(&url).await;

    assert_eq!(
        said,
        format!("{url}/rpc answered 200 OK, and not as a neuron-node's RPC does")
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_result_of_objects_nested_too_deep_is_refused_when_checking_an_answer() {
    let reply = format!(
        r#"{{"jsonrpc":"2.0","id":1,"result":{}}}"#,
        nested_objects()
    );
    let url = server_that_always_says(reply).await;

    let said = checking_an_answer_from(&url).await;

    assert_eq!(
        said,
        format!("{url}/rpc answered 200 OK, and not as a neuron-node's RPC does")
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_followed_node_whose_reply_is_nested_too_deep_is_refused() {
    let reply = format!(r#"{{"version":1,"extra":{}}}"#, nested_lists());
    let url = server_that_always_says(reply).await;

    let said = following(&url).await;

    assert_eq!(
        said,
        format!("{url}/sync didn't answer as a neuron-node does")
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_result_made_to_get_past_the_nesting_limit_is_refused_when_checking_an_answer() {
    let reply = format!(
        r#"{{"jsonrpc":"2.0","id":1,"result":{}}}"#,
        lists_that_get_past_the_limit(400)
    );
    let url = server_that_always_says(reply).await;

    let said = checking_an_answer_from(&url).await;

    assert_eq!(
        said,
        format!("{url}/rpc answered 200 OK, and not as a neuron-node's RPC does")
    );
}
