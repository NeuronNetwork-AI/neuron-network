use {
    axum::{
        body::{Body, Bytes},
        extract::{Request, State},
        response::Response,
        Router,
    },
    common::*,
    futures_util::{stream, StreamExt},
    neuron_node::write::WriteOptions,
    serde_json::Value,
    std::{
        sync::{
            atomic::{AtomicU32, Ordering::Relaxed},
            Arc,
        },
        time::Duration,
    },
    writing_machine::*,
};

mod common;
mod scratch;
mod writing_machine;

type Lie = Arc<dyn Fn(&str, Vec<u8>) -> Vec<u8> + Send + Sync>;

async fn pass_on(State((node, lie)): State<(String, Lie)>, request: Request) -> Response {
    let path = request.uri().path().to_string();
    let (method, headers) = (request.method().clone(), request.headers().clone());
    let body: Bytes = axum::body::to_bytes(request.into_body(), 1 << 20)
        .await
        .unwrap();
    let said = reqwest::Client::new()
        .request(method, format!("{node}{path}"))
        .headers(headers)
        .body(body)
        .send()
        .await
        .unwrap();
    let status = said.status();
    let said = said.bytes().await.unwrap().to_vec();
    let length = said.len();
    let told = lie(&path, said);
    let is_cut_off = path.starts_with("/sync/file/") && told.len() < length;
    let answer = Response::builder().status(status);
    match is_cut_off {
        true => answer.header("content-length", length).body(cut_off(told)),
        false => answer.body(Body::from(told)),
    }
    .unwrap()
}

fn cut_off(told: Vec<u8>) -> Body {
    let broken = async {
        tokio::time::sleep(Duration::from_millis(200)).await;
        Err(std::io::Error::other("cut off"))
    };
    Body::from_stream(stream::iter([Ok(told)]).chain(stream::once(broken)))
}

async fn through(
    net: &Net,
    lie: impl Fn(&str, Vec<u8>) -> Vec<u8> + Send + Sync + 'static,
) -> WriteOptions {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let from = format!("http://{}", listener.local_addr().unwrap());
    let app = Router::new()
        .fallback(pass_on)
        .with_state((net.url.clone(), Arc::new(lie) as Lie));
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    WriteOptions {
        from,
        ..net.options(Some(vec![lane_model()]))
    }
}

fn changed_in_json(told: &[u8], change: impl Fn(&mut Value)) -> Vec<u8> {
    let mut said: Value = serde_json::from_slice(told).unwrap();
    change(&mut said);
    serde_json::to_vec(&said).unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_model_file_that_was_changed_on_the_way_is_not_kept() {
    let Some(net) = Net::open().await else { return };
    let options = through(&net, |path, mut told| {
        if path.starts_with("/sync/file/models/") {
            told[1_000] ^= 1;
        }
        told
    })
    .await;

    let said = refusal(&options).await;

    assert!(
        said.contains("from the followed node has sha256 "),
        "{said}"
    );
    let left = std::fs::read_dir(options.data_dir.join("models")).unwrap();
    assert_eq!(left.count(), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_download_that_is_cut_off_leaves_nothing_on_the_disk() {
    let Some(net) = Net::open().await else { return };
    let options = through(&net, |path, mut told| {
        if path.starts_with("/sync/file/models/") {
            told.truncate(told.len() / 2);
        }
        told
    })
    .await;

    let said = refusal(&options).await;

    assert!(said.contains(": downloading http://"), "{said}");
    let left = std::fs::read_dir(options.data_dir.join("models")).unwrap();
    assert_eq!(left.count(), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_download_cut_off_once_is_asked_for_again_and_both_models_are_served() {
    let Some(net) = Net::open().await else { return };
    let second = format!("/sync/file/models/{}.nllm", second_model());
    let asked = AtomicU32::new(0);
    let passing = through(&net, move |path, mut told| {
        if path == second && asked.fetch_add(1, Relaxed) == 0 {
            told.truncate(told.len() / 2);
        }
        told
    })
    .await;
    let options = WriteOptions {
        models: Some(vec![lane_model(), second_model()]),
        ..passing
    };

    assert_eq!(serves(&options).await, [lane_model(), second_model()]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_model_file_named_outside_the_machines_folder_is_refused() {
    let Some(net) = Net::open().await else { return };
    let options = through(&net, |path, told| {
        if path != "/sync/genesis.json" {
            return told;
        }
        changed_in_json(&told, |genesis| {
            genesis["models"][0]["file"] = "models/../../taken.nllm".into();
        })
    })
    .await;

    let said = refusal(&options).await;

    assert!(
        said.contains("which isn't a file in programs/ or models/"),
        "{said}"
    );
    assert!(!net.dir.path().join("taken.nllm").exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_model_listed_with_another_files_hash_is_refused() {
    let Some(net) = Net::open().await else { return };
    net.add_a_model().await;
    let options = through(&net, |path, told| {
        if path != "/rpc" {
            return told;
        }
        changed_in_json(&told, |said| {
            let listed = said["result"]["value"]["live"].as_array_mut().unwrap();
            let later = listed.iter_mut().find(|m| m["sha256"].is_string()).unwrap();
            later["sha256"] = "11".repeat(32).into();
        })
    })
    .await;

    let said = refusal(&options).await;

    assert!(
        said.ends_with("has a file whose hash gives another address"),
        "{said}"
    );
}
