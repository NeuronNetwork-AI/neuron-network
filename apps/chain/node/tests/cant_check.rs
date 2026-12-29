mod common;
mod one_answer;
mod scratch;

use {
    axum::{body::Bytes, extract::State, routing::post, Router},
    common::lane_model,
    neuron_node::{
        follow::{FollowError, FollowOptions, Follower, Report, ReportOptions, SignedReport},
        genesis::Genesis,
        lane::Share,
    },
    one_answer::OneAnswer,
    serde_json::{json, Value},
    std::{
        path::{Path, PathBuf},
        sync::{Arc, Mutex},
        time::{Duration, Instant},
    },
};

const MARKER: &str = "someone-private";
const TODAY: &str = "2026-12-28";
const NEXT_DAY: &str = "2026-09-22";
const NEARLY_ALL: Share = Share::Of(u32::MAX - 1, u32::MAX);
const PAST_EVERY_DELAY: i64 = 1_200;
const A_DAY: i64 = 86_400;

fn in_a_private_folder(chain: &OneAnswer, share: Share) -> FollowOptions {
    let options = chain.follower(share);
    FollowOptions {
        data_dir: options.data_dir.with_file_name(MARKER),
        ..options
    }
}

fn model_file(data_dir: &Path) -> PathBuf {
    let genesis = Genesis::load(data_dir).unwrap().unwrap();
    data_dir.join(&genesis.models[0].file)
}

async fn fault_met(follower: &mut Follower) -> String {
    let started = Instant::now();
    while started.elapsed() < Duration::from_secs(60) {
        match follower.step(Duration::ZERO).await {
            Ok(_) => {}
            Err(FollowError::CantCheck(fault)) => return fault.to_string(),
            Err(e) => panic!("{e}"),
        }
    }
    panic!("the answer was never checked");
}

fn sent(follower: &Follower) -> (String, Report) {
    let signed = follower.daily_report(TODAY).unwrap();
    let report = signed.verify().unwrap();
    (serde_json::to_string(&signed).unwrap(), report)
}

fn assert_only_says(follower: &Follower, reason: &str) {
    let (bytes, report) = sent(follower);
    let fault: Value = serde_json::to_value(&report.fault).unwrap();
    assert_eq!(
        fault,
        json!({"reason": reason, "model": lane_model().to_string()})
    );
    assert_eq!(report.disagrees, None);
    assert!(!bytes.contains(MARKER), "{bytes}");
}

async fn assert_recovers(chain: &OneAnswer, follower: &mut Follower) {
    chain.catch_up(follower).await;
    let (_, report) = sent(follower);
    assert_eq!(report.fault, None);
    assert_eq!(follower.node.chain().answers_run().answers, 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_model_file_that_cant_be_read_is_told_without_its_path() {
    let Some(chain) = OneAnswer::open().await else {
        return;
    };
    let options = in_a_private_folder(&chain, Share::All);
    let mut follower = Follower::open(&options).await.unwrap();
    let file = model_file(&options.data_dir);
    let aside = file.with_extension("aside");
    std::fs::rename(&file, &aside).unwrap();

    let on_screen = fault_met(&mut follower).await;

    assert!(on_screen.contains(MARKER), "{on_screen}");
    assert_only_says(&follower, "model-file");
    std::fs::rename(&aside, &file).unwrap();
    assert_recovers(&chain, &mut follower).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_that_isnt_a_model_is_this_machines_fault() {
    let Some(chain) = OneAnswer::open().await else {
        return;
    };
    let options = in_a_private_folder(&chain, Share::All);
    let mut follower = Follower::open(&options).await.unwrap();
    let file = model_file(&options.data_dir);
    let whole = std::fs::read(&file).unwrap();
    std::fs::write(&file, MARKER).unwrap();

    fault_met(&mut follower).await;

    assert_only_says(&follower, "model-refused");
    std::fs::write(&file, whole).unwrap();
    assert_recovers(&chain, &mut follower).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_engine_that_fails_is_told_without_what_it_said() {
    let Some(chain) = OneAnswer::open().await else {
        return;
    };
    let options = in_a_private_folder(&chain, Share::All);
    let mut follower = Follower::open(&options).await.unwrap();
    let said = format!("no memory for /Users/{MARKER}/kernel.metal");
    follower.node.chain().fake_engine_error(Some(said.clone()));

    let on_screen = fault_met(&mut follower).await;

    assert!(on_screen.contains(&said), "{on_screen}");
    assert_only_says(&follower, "engine");
    follower.node.chain().fake_engine_error(None);
    assert_recovers(&chain, &mut follower).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_held_answer_that_cant_be_checked_yet_is_kept_and_checked_later() {
    let Some(mut chain) = OneAnswer::open().await else {
        return;
    };
    let options = in_a_private_folder(&chain, NEARLY_ALL);
    let mut follower = Follower::open(&options).await.unwrap();
    chain.catch_up(&mut follower).await;
    assert_eq!(follower.node.chain().pending_answers(), 1);
    follower
        .node
        .chain()
        .fake_engine_error(Some(MARKER.to_string()));

    chain.later(PAST_EVERY_DELAY);
    chain.catch_up(&mut follower).await;

    assert_eq!(follower.node.chain().pending_answers(), 1);
    let (bytes, report) = sent(&follower);
    let fault = serde_json::to_value(&report.fault).unwrap();
    assert_eq!(fault["reason"], "engine");
    assert!(!bytes.contains(MARKER), "{bytes}");

    follower.node.chain().fake_engine_error(None);
    chain.later(PAST_EVERY_DELAY);
    chain.catch_up(&mut follower).await;

    assert_eq!(follower.node.chain().pending_answers(), 0);
    assert_eq!(follower.node.chain().answers_run().answers, 1);
    let (_, report) = sent(&follower);
    assert_eq!(report.fault, None);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_that_cant_check_for_days_still_reports_each_day_as_of_the_last_one_it_reached() {
    let Some(mut chain) = OneAnswer::open().await else {
        return;
    };
    let mut follower = Follower::open(&chain.follower(Share::All)).await.unwrap();
    chain.later(A_DAY);
    chain.catch_up(&mut follower).await;
    let reached = follower.daily_report(NEXT_DAY).unwrap().verify().unwrap();
    assert!(reached.slot > 0);
    assert_eq!(follower.daily_report(TODAY), None);
    let engine_fails = Some(MARKER.to_string());
    follower.node.chain().fake_engine_error(engine_fails);
    chain.ask_again();

    fault_met(&mut follower).await;

    let (_, report) = sent(&follower);
    assert_eq!((report.day.as_str(), report.slot), (TODAY, reached.slot));
    assert!(report.fault.is_some());
}

type Collected = Arc<Mutex<Vec<Bytes>>>;

async fn collector() -> (String, Collected) {
    async fn take(State(got): State<Collected>, body: Bytes) -> &'static str {
        got.lock().unwrap().push(body);
        r#"{"ok": true}"#
    }
    let got = Collected::default();
    let app = Router::new()
        .route("/feed/operators", post(take))
        .with_state(got.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let to = format!("http://{}/feed/operators", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (to, got)
}

fn reporting(chain: &OneAnswer, share: Share, to: String) -> FollowOptions {
    let every = Duration::from_secs(600);
    FollowOptions {
        report: Some(ReportOptions { to, every }),
        ..in_a_private_folder(chain, share)
    }
}

async fn wait_for(got: &Collected, count: usize) -> Value {
    let started = Instant::now();
    while got.lock().unwrap().len() < count {
        assert!(started.elapsed() < Duration::from_secs(30), "no report");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    let bytes = String::from_utf8(got.lock().unwrap()[count - 1].to_vec()).unwrap();
    assert!(!bytes.contains(MARKER), "{bytes}");
    let signed: SignedReport = serde_json::from_str(&bytes).unwrap();
    serde_json::to_value(signed.verify().unwrap()).unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_running_follower_reports_the_fault_once_that_day_and_goes_on_trying() {
    let Some(chain) = OneAnswer::open().await else {
        return;
    };
    let (to, got) = collector().await;
    let options = reporting(&chain, Share::All, to);
    let follower = Follower::open(&options).await.unwrap();
    let node = follower.node.clone();
    let file = model_file(&options.data_dir);
    let aside = file.with_extension("aside");
    std::fs::rename(&file, &aside).unwrap();
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let running = tokio::spawn(follower.run(async {
        let _ = stopped.await;
    }));

    let report = wait_for(&got, 1).await;

    assert_eq!(report["fault"]["reason"], "model-file");
    assert_eq!(report.get("disagrees"), None);
    assert!(!node.disagreed());
    stop.send(()).unwrap();
    running.await.unwrap().unwrap();
    assert_eq!(got.lock().unwrap().len(), 1);
    std::fs::rename(&aside, &file).unwrap();
    let again = Follower::open(&options).await.unwrap();
    assert!(again
        .daily_report(report["day"].as_str().unwrap())
        .is_none());
}
