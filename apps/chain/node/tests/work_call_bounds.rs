mod common;
mod scratch;
mod work_desk;

use {
    common::*,
    neuron_node::util::now_unix,
    work_desk::{post, post_signed, served, take_at},
};

#[tokio::test(flavor = "multi_thread")]
async fn a_call_dated_five_minutes_ahead_is_taken() {
    let listed = keypair(46);
    let Some(served) = served(&listed).await else {
        return;
    };
    let (body, signature) = take_at(&served, now_unix() + 300, &listed);

    let said = post(&served, "/sync/work/take", &listed, body, signature).await;

    assert_eq!(said, (200, String::new()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_call_dated_more_than_five_minutes_ahead_is_refused_for_its_clock() {
    let listed = keypair(46);
    let Some(served) = served(&listed).await else {
        return;
    };
    let (body, signature) = take_at(&served, now_unix() + 330, &listed);

    let said = post(&served, "/sync/work/take", &listed, body, signature).await;

    assert_eq!(said, (409, "clock".into()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_call_dated_just_over_five_minutes_ago_is_refused_for_its_clock() {
    let listed = keypair(46);
    let Some(served) = served(&listed).await else {
        return;
    };
    let (body, signature) = take_at(&served, now_unix() - 301, &listed);

    let said = post(&served, "/sync/work/take", &listed, body, signature).await;

    assert_eq!(said, (409, "clock".into()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_call_of_another_version_is_refused() {
    let listed = keypair(46);
    let Some(served) = served(&listed).await else {
        return;
    };
    let (body, _) = take_at(&served, now_unix(), &listed);
    let newer = body.replace("\"v\":1", "\"v\":2");

    let said = post_signed(&served, "/sync/work/take", &listed, newer).await;

    assert_eq!(said, (400, "call".into()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_call_with_a_field_this_node_does_not_know_is_refused() {
    let listed = keypair(46);
    let Some(served) = served(&listed).await else {
        return;
    };
    let (body, _) = take_at(&served, now_unix(), &listed);
    let extra = body.replace("\"room\":1", "\"room\":1,\"gpus\":2");

    let said = post_signed(&served, "/sync/work/take", &listed, extra).await;

    assert_eq!(said, (400, "call".into()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_to_join_over_1_kib_is_refused_for_its_size() {
    let listed = keypair(46);
    let Some(served) = served(&listed).await else {
        return;
    };
    let body = "x".repeat(1025);

    let said = post_signed(&served, "/sync/work/join", &keypair(47), body).await;

    assert_eq!(said, (413, "size".into()));
}
