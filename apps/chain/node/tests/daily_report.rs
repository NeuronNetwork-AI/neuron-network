mod common;
mod one_answer;
mod scratch;

use {
    neuron_node::{
        follow::{FollowOptions, Follower, Report},
        lane::Share,
    },
    one_answer::OneAnswer,
    serde_json::{json, Value},
};

const FIRST_DAY: &str = "2026-09-21";
const SECOND_DAY: &str = "2026-09-22";
const THIRD_DAY: &str = "2026-09-23";
const TO_THE_NEXT_DAY: i64 = 36_000;
const A_DAY: i64 = 86_400;

async fn followed(chain: &OneAnswer, options: &FollowOptions) -> Follower {
    let mut follower = Follower::open(options).await.unwrap();
    chain.catch_up(&mut follower).await;
    follower
}

fn report(follower: &Follower, today: &str) -> Report {
    follower.daily_report(today).unwrap().verify().unwrap()
}

fn answers(follower: &Follower, today: &str) -> Value {
    serde_json::to_value(report(follower, today).answers).unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_new_copy_first_reports_where_it_started_and_that_it_ran_nothing_yet() {
    let Some(chain) = OneAnswer::open().await else {
        return;
    };
    let follower = followed(&chain, &chain.follower(Share::All)).await;
    assert!(follower.node.chain().slot() > 0);

    let first = report(&follower, FIRST_DAY);

    assert_eq!((first.slot, first.from, first.checked), (0, 0, 0));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_report_speaks_for_the_last_block_of_the_day_before() {
    let Some(mut chain) = OneAnswer::open().await else {
        return;
    };
    let options = chain.follower(Share::All);
    let mut follower = followed(&chain, &options).await;
    let last = follower.node.chain().tip().clone();
    chain.later(TO_THE_NEXT_DAY);
    chain.ask_again();

    chain.catch_up(&mut follower).await;

    let told = report(&follower, SECOND_DAY);
    assert_eq!((told.slot, told.checked), (last.slot, last.slot));
    assert_eq!(told.blockhash, last.blockhash.to_string());
    assert_eq!(told.state_root, hex::encode(last.state_root));
    assert_eq!(follower.node.chain().answers_run().answers, 2);
    assert_eq!(
        answers(&follower, SECOND_DAY),
        json!({"mode": "all", "from": 0, "seen": 1, "run": 1})
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_report_says_no_time_of_the_day() {
    let Some(mut chain) = OneAnswer::open().await else {
        return;
    };
    chain.later(TO_THE_NEXT_DAY);
    let follower = followed(&chain, &chain.follower(Share::All)).await;

    let Value::Object(told) = serde_json::to_value(report(&follower, SECOND_DAY)).unwrap() else {
        panic!("a report is an object");
    };

    let mut names: Vec<&str> = told.keys().map(String::as_str).collect();
    names.sort_unstable();
    assert_eq!(
        names,
        [
            "answers",
            "blockhash",
            "checked",
            "day",
            "from",
            "genesis",
            "key",
            "since",
            "slot",
            "software",
            "stateRoot",
            "v"
        ]
    );
    assert_eq!(told["day"], SECOND_DAY);
    assert_eq!(told["since"].as_str().unwrap().len(), "2026-09-22".len());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_that_was_off_at_midnight_signs_the_same_bytes_as_one_that_was_on() {
    let Some(mut chain) = OneAnswer::open().await else {
        return;
    };
    let on = chain.follower(Share::All);
    let key = on.data_dir.with_file_name("shared-key.json");
    let named = |name: &str| FollowOptions {
        data_dir: on.data_dir.with_file_name(name),
        key: Some(key.clone()),
        ..on.clone()
    };
    let mut always_on = followed(&chain, &named("always-on")).await;
    drop(followed(&chain, &named("often-off")).await);
    chain.later(TO_THE_NEXT_DAY);
    chain.catch_up(&mut always_on).await;
    let at_once = always_on.daily_report(SECOND_DAY).unwrap();
    chain.ask_again();
    chain.later(A_DAY / 4);

    let often_off = followed(&chain, &named("often-off")).await;

    assert_eq!(often_off.daily_report(SECOND_DAY).unwrap(), at_once);
    chain.catch_up(&mut always_on).await;
    assert_eq!(always_on.daily_report(SECOND_DAY).unwrap(), at_once);
}

#[tokio::test(flavor = "multi_thread")]
async fn no_report_is_due_until_the_chain_has_begun_the_day() {
    let Some(mut chain) = OneAnswer::open().await else {
        return;
    };
    chain.later(TO_THE_NEXT_DAY);
    let follower = followed(&chain, &chain.follower(Share::All)).await;

    assert!(follower.daily_report(SECOND_DAY).is_some());
    assert!(follower.daily_report(THIRD_DAY).is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_copy_that_missed_days_reports_only_the_newest() {
    let Some(mut chain) = OneAnswer::open().await else {
        return;
    };
    chain.later(TO_THE_NEXT_DAY);
    let last = {
        chain.later(1);
        followed(&chain, &chain.follower(Share::All))
            .await
            .node
            .chain()
            .slot()
    };
    chain.later(A_DAY);

    let follower = followed(&chain, &chain.follower(Share::All)).await;

    assert!(follower.daily_report(SECOND_DAY).is_none());
    assert_eq!(report(&follower, THIRD_DAY).slot, last);
}

#[tokio::test(flavor = "multi_thread")]
async fn answers_checked_another_way_are_counted_from_the_end_of_that_day() {
    let Some(mut chain) = OneAnswer::open().await else {
        return;
    };
    drop(followed(&chain, &chain.follower(Share::All)).await);
    let options = chain.follower(Share::None);
    let mut follower = followed(&chain, &options).await;
    chain.ask_again();
    chain.catch_up(&mut follower).await;
    assert_eq!(follower.state.answers_seen, 1);
    drop(follower);

    chain.later(TO_THE_NEXT_DAY);
    let mut follower = followed(&chain, &options).await;
    assert_eq!(
        answers(&follower, SECOND_DAY),
        json!({"mode": "none", "seen": 0, "run": 0})
    );
    chain.ask_again();
    chain.later(A_DAY);
    chain.catch_up(&mut follower).await;

    assert_eq!(
        answers(&follower, THIRD_DAY),
        json!({"mode": "none", "seen": 1, "run": 0})
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_copy_from_before_daily_reports_waits_for_the_end_of_a_day() {
    let Some(mut chain) = OneAnswer::open().await else {
        return;
    };
    let options = chain.follower(Share::All);
    drop(followed(&chain, &options).await);
    std::fs::remove_file(options.data_dir.join(neuron_node::follow::DAILY_FILE)).unwrap();

    let mut follower = Follower::open(&options).await.unwrap();
    assert!(follower.daily_report(FIRST_DAY).is_none());
    let last = follower.node.chain().slot();
    chain.later(TO_THE_NEXT_DAY);
    chain.catch_up(&mut follower).await;

    assert_eq!(report(&follower, SECOND_DAY).slot, last);
    assert_eq!(
        answers(&follower, SECOND_DAY),
        json!({"mode": "all", "from": last, "seen": 0, "run": 0})
    );
}
