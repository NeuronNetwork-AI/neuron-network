mod common;
mod one_answer;
mod scratch;

use {
    common::lane_model,
    neuron_node::{
        config::LaneConfig,
        follow::{FollowOptions, Follower},
        lane::Share,
    },
    one_answer::OneAnswer,
    solana_pubkey::Pubkey,
};

fn checking(chain: &OneAnswer, models: Option<Vec<Pubkey>>) -> FollowOptions {
    let options = chain.follower(Share::All);
    FollowOptions {
        lane: LaneConfig {
            checked_models: models,
            ..options.lane.clone()
        },
        ..options
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_model_the_machine_does_not_check_has_its_answers_taken_as_recorded() {
    let Some(chain) = OneAnswer::open().await else {
        return;
    };
    let mut follower = Follower::open(&checking(&chain, Some(vec![])))
        .await
        .unwrap();

    chain.catch_up(&mut follower).await;

    assert_eq!(follower.state.answers_taken, 1);
    assert_eq!(follower.node.chain().answers_run().answers, 0);
    assert_eq!(follower.node.chain().taken_as_recorded(), [lane_model()]);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_choice_is_kept_and_named_in_reports_from_the_next_start() {
    let Some(chain) = OneAnswer::open().await else {
        return;
    };
    let mut follower = Follower::open(&checking(&chain, Some(vec![])))
        .await
        .unwrap();
    chain.catch_up(&mut follower).await;
    drop(follower);

    let started_again = Follower::open(&checking(&chain, None)).await.unwrap();

    let recorded = started_again.answers().unwrap().recorded;
    assert_eq!(recorded, [lane_model().to_string()]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chosen_model_is_checked() {
    let Some(chain) = OneAnswer::open().await else {
        return;
    };
    let chosen = Some(vec![lane_model()]);
    let mut follower = Follower::open(&checking(&chain, chosen)).await.unwrap();

    chain.catch_up(&mut follower).await;

    assert_eq!(follower.state.answers_taken, 0);
    assert!(follower.node.chain().taken_as_recorded().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_model_not_on_the_chain_is_refused() {
    let Some(chain) = OneAnswer::open().await else {
        return;
    };
    let stranger = Pubkey::new_unique();

    let refused = Follower::open(&checking(&chain, Some(vec![stranger])))
        .await
        .err()
        .expect("it refuses");

    let said = format!("{refused:#}");
    assert!(said.contains("not models of this chain"), "{said}");
}
