mod poster;
mod settlement_program;

use {poster::*, settlement_program::Checkpoint, std::time::Duration};

const OF_ANOTHER_CHAIN: [u8; 32] = [9; 32];

#[tokio::test]
async fn a_checkpoint_waits_until_the_chain_is_far_enough_past_the_last_one() {
    let poster = posting(genesis(), 9, |_| {}).await;
    poster
        .until("Solana was read", |p| !p.reads.is_empty())
        .await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(poster.sent_slots(), [0u64; 0]);
    poster.reaches(10);
    assert_eq!(poster.landed(1).await, [10]);
}

#[tokio::test]
async fn a_checkpoint_carries_the_block_at_the_last_round_slot_and_the_checkpoint_before() {
    let poster = posting((10, blockhash(10)), 27, |_| {}).await;
    poster.landed(1).await;
    assert_eq!(
        poster.solana.program().landed,
        [Checkpoint {
            slot: 20,
            blockhash: blockhash(20),
            state_root: state_root(20),
            parent: blockhash(10),
        }]
    );
}

#[tokio::test]
async fn each_checkpoint_follows_the_one_just_posted_without_reading_solana_again() {
    let poster = posting(genesis(), 10, |_| {}).await;
    poster.landed(1).await;
    poster.reaches(20);
    assert_eq!(poster.landed(2).await, [10, 20]);
    let program = poster.solana.program();
    assert_eq!(program.landed[1].parent, blockhash(10));
    assert_eq!(program.reads.len(), 1);
}

#[tokio::test]
async fn after_a_long_outage_it_catches_up_in_steps_the_program_accepts() {
    let poster = posting(genesis(), 2_500_000, |_| {}).await;
    assert_eq!(poster.landed(3).await, [1_000_000, 2_000_000, 2_500_000]);
}

#[tokio::test]
async fn a_checkpoint_of_another_chain_is_never_built_on() {
    let poster = posting((20, OF_ANOTHER_CHAIN), 50, |_| {}).await;
    poster
        .until("Solana was read twice", |p| p.reads.len() >= 2)
        .await;
    assert_eq!(poster.sent_slots(), [0u64; 0]);
}

#[tokio::test]
async fn a_node_behind_the_last_checkpoint_waits_until_it_is_past_it() {
    let poster = posting((30, blockhash(30)), 10, |_| {}).await;
    poster
        .until("Solana was read", |p| !p.reads.is_empty())
        .await;
    poster.reaches(29);
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(poster.solana.program().reads.len(), 1);
    poster.reaches(40);
    assert_eq!(poster.landed(1).await, [40]);
}

#[tokio::test]
async fn it_stops_with_the_node_while_it_waits_for_blocks() {
    let poster = posting(genesis(), 5, |_| {}).await;
    poster
        .until("Solana was read", |p| !p.reads.is_empty())
        .await;
    drop(poster.tips);
    let stopped = tokio::time::timeout(Duration::from_secs(5), poster.task).await;
    stopped.expect("it kept running").unwrap();
}

#[tokio::test]
async fn it_stops_with_the_node_while_solana_is_ahead() {
    let poster = posting((30, blockhash(30)), 10, |_| {}).await;
    poster
        .until("Solana was read", |p| !p.reads.is_empty())
        .await;
    drop(poster.tips);
    let stopped = tokio::time::timeout(Duration::from_secs(5), poster.task).await;
    stopped.expect("it kept running").unwrap();
}
