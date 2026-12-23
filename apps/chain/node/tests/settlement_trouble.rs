mod poster;
mod settlement_program;

use {
    poster::*,
    settlement_program::{Trouble, WRONG_PARENT},
    std::time::Duration,
};

#[tokio::test]
async fn a_refused_checkpoint_is_sent_again_after_reading_solana_again() {
    let poster = posting(genesis(), 10, |p| {
        p.troubles.push_back(Trouble::Refuses(WRONG_PARENT))
    })
    .await;
    assert_eq!(poster.landed(1).await, [10]);
    assert_eq!(poster.sent_slots(), [10, 10]);
    assert_eq!(poster.solana.program().reads.len(), 2);
}

#[tokio::test]
async fn a_checkpoint_that_landed_though_its_reply_was_lost_is_not_sent_twice() {
    let poster = posting(genesis(), 10, |p| {
        p.troubles.push_back(Trouble::LosesTheReply)
    })
    .await;
    poster
        .until("Solana was read again", |p| p.reads.len() >= 2)
        .await;
    poster.reaches(20);
    assert_eq!(poster.landed(2).await, [10, 20]);
    assert_eq!(poster.sent_slots(), [10, 20]);
}

#[tokio::test]
async fn it_waits_longer_after_each_refusal_in_a_row() {
    let poster = posting(genesis(), 10, |p| {
        p.troubles.push_back(Trouble::Refuses(WRONG_PARENT));
        p.troubles.push_back(Trouble::Refuses(WRONG_PARENT));
    })
    .await;
    poster.landed(1).await;
    let program = poster.solana.program();
    let waited = |n: usize| program.sent[n].0 - program.sent[n - 1].0;
    assert!(waited(1) >= Duration::from_secs(1), "{:?}", waited(1));
    assert!(waited(2) >= Duration::from_secs(2), "{:?}", waited(2));
}

#[tokio::test]
async fn posting_starts_once_the_chain_is_registered_on_solana() {
    let poster = posting(genesis(), 10, |p| p.registered = false).await;
    poster
        .until("Solana was read twice", |p| p.reads.len() >= 2)
        .await;
    assert_eq!(poster.sent_slots(), [0u64; 0]);
    poster.solana.program().registered = true;
    assert_eq!(poster.landed(1).await, [10]);
}

#[tokio::test]
async fn posting_goes_on_once_the_admin_lifts_a_pause() {
    let poster = posting(genesis(), 10, |p| p.paused = true).await;
    poster
        .until("Solana was read twice", |p| p.reads.len() >= 2)
        .await;
    assert_eq!(poster.sent_slots(), [0u64; 0]);
    poster.solana.program().paused = false;
    assert_eq!(poster.landed(1).await, [10]);
}

#[tokio::test]
async fn posting_goes_on_once_solana_can_be_reached_again() {
    let poster = posting(genesis(), 10, |p| p.unreachable = true).await;
    poster
        .until("Solana was asked", |p| !p.reads.is_empty())
        .await;
    poster.solana.program().unreachable = false;
    assert_eq!(poster.landed(1).await, [10]);
}

#[tokio::test]
async fn a_last_checkpoint_older_than_the_blocks_it_holds_does_not_make_it_flood_solana() {
    let poster = posting_with_blocks_from(100, (50, blockhash(50)), 200, |_| {}).await;
    poster
        .until("Solana was read", |p| !p.reads.is_empty())
        .await;
    tokio::time::sleep(Duration::from_millis(500)).await;
    let reads = poster.solana.program().reads.len();
    assert_eq!(reads, 1, "Solana was read {reads} times in half a second");
}
