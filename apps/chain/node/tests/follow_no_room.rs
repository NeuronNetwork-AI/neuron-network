mod common;
mod one_answer;
mod scratch;

use {
    common::lane_model,
    neuron_node::{
        follow::{AnswersChecked, AnswersMode, Follower, STATE_FILE},
        lane::Share,
    },
    one_answer::OneAnswer,
};

const NEARLY_ALL: Share = Share::Of(u32::MAX - 1, u32::MAX);
const PAST_EVERY_DELAY: i64 = 1_200;

async fn follow_without_room(chain: &OneAnswer) {
    let mut follower = Follower::open(&chain.follower(Share::All)).await.unwrap();
    follower.node.chain().fake_free_memory(1);
    chain.catch_up(&mut follower).await;
    assert_eq!(follower.state.answers_taken, 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn answers_taken_for_want_of_room_are_still_reported_after_a_restart_with_room() {
    let Some(chain) = OneAnswer::open().await else {
        return;
    };
    follow_without_room(&chain).await;

    let follower = Follower::open(&chain.follower(Share::All)).await.unwrap();

    let report = follower.report(None).verify().unwrap();
    assert_eq!(
        (report.v, report.answers),
        (
            4,
            Some(AnswersChecked::Counted {
                mode: AnswersMode::All,
                from: Some(0),
                seen: 0,
                run: 0,
                taken: Some(1),
                recorded: vec![],
            })
        )
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn changing_how_many_answers_are_checked_starts_the_count_taken_again() {
    let Some(chain) = OneAnswer::open().await else {
        return;
    };
    follow_without_room(&chain).await;

    let follower = Follower::open(&chain.follower(NEARLY_ALL)).await.unwrap();

    assert_eq!(follower.state.answers_mode, Some(AnswersMode::Picked));
    assert_eq!(follower.state.answers_taken, 0);
    assert_eq!(follower.report(None).verify().unwrap().v, 3);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_data_dir_from_before_the_count_taken_opens_with_none_taken() {
    let Some(chain) = OneAnswer::open().await else {
        return;
    };
    let options = chain.follower(Share::All);
    let mut follower = Follower::open(&options).await.unwrap();
    chain.catch_up(&mut follower).await;
    drop(follower);
    let file = options.data_dir.join(STATE_FILE);
    let mut state: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    assert!(state
        .as_object_mut()
        .unwrap()
        .remove("answers_taken")
        .is_some());
    std::fs::write(&file, serde_json::to_vec(&state).unwrap()).unwrap();

    let follower = Follower::open(&options).await.unwrap();

    assert_eq!(follower.state.answers_taken, 0);
    assert_eq!(follower.state.answers_seen, 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_held_answer_is_not_run_after_a_restart_that_leaves_no_room_for_its_model() {
    let Some(mut chain) = OneAnswer::open().await else {
        return;
    };
    let options = chain.follower(NEARLY_ALL);
    let mut follower = Follower::open(&options).await.unwrap();
    chain.catch_up(&mut follower).await;
    let node = follower.node.clone();
    follower.run(async {}).await.unwrap();
    node.wait_for_upkeep();
    drop(node);
    let mut follower = Follower::open(&options).await.unwrap();
    assert_eq!(follower.node.chain().pending_answers(), 1);
    follower.node.chain().fake_free_memory(1);
    chain.later(PAST_EVERY_DELAY);

    chain.catch_up(&mut follower).await;
    follower.node.wait_for_upkeep();

    assert_eq!(follower.node.chain().pending_answers(), 0);
    assert_eq!(follower.node.chain().answers_run().answers, 0);
    assert_eq!(follower.node.chain().taken_as_recorded(), [lane_model()]);
}
