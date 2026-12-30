mod common;

use {
    common::*,
    neuron_node::{
        config::{GenesisLane, LaneConfig, OutsideConfig},
        invite,
        outside::Invite,
        util::now_unix,
        write::CallError,
        Node, NodeOptions,
    },
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    std::sync::Arc,
};

const ANN: Pubkey = Pubkey::new_from_array([51; 32]);
const BOB: Pubkey = Pubkey::new_from_array([52; 32]);

fn lending_to(keys: &[Pubkey]) -> OutsideConfig {
    OutsideConfig {
        keys: keys.iter().map(Pubkey::to_string).collect(),
        chances: 3,
        write_here: false,
        keep_owners: Vec::new(),
        job_ms: 30_000,
        word_ms: 500,
        follow_ms: 0,
        late_cut_pct: 25,
        late_floor_pct: 10,
        late_recover: 2,
        invite_key: Some(keypair(50).pubkey().to_string()),
        gate_key: None,
        site: None,
        open: false,
    }
}

async fn node_inviting(name: &str, keys: &[Pubkey]) -> (Arc<Node>, String) {
    let dir = temp_dir(name);
    let mut genesis = genesis_config(&dir);
    genesis.lane = Some(GenesisLane {
        expiry_slots: 100_000,
        max_positions: 4_096,
        authority: None,
    });
    let lane = LaneConfig {
        outside: Some(lending_to(keys)),
        ..LaneConfig::default()
    };
    let options = NodeOptions {
        upgrades: LANE,
        lane,
        ..options(&dir)
    };
    let node = Arc::new(Node::open(options, Some(&genesis), Some(faucet())).unwrap());
    let url = format!("http://{}", serve(node.clone()).await);
    (node, url)
}

fn change(add: &[Pubkey], remove: &[Pubkey]) -> Invite {
    Invite {
        add: add.iter().map(Pubkey::to_string).collect(),
        remove: remove.iter().map(Pubkey::to_string).collect(),
    }
}

fn why_refused<T: std::fmt::Debug>(said: Result<T, CallError>) -> (u16, String) {
    match said {
        Err(CallError::Refused { status, error, .. }) => (status, error),
        other => panic!("it was not refused: {other:?}"),
    }
}

#[tokio::test]
async fn an_invite_answers_with_the_list_as_it_is_after_the_change() {
    let (_node, url) = node_inviting("invite-list", &[ANN]).await;
    let list = invite::send(&url, None, keypair(50), change(&[BOB], &[ANN])).await;
    assert_eq!(list.unwrap(), [BOB.to_string()]);
}

#[tokio::test]
async fn an_invite_signed_by_another_key_is_refused_and_the_list_stays() {
    let (node, url) = node_inviting("invite-other-key", &[ANN]).await;
    let said = invite::send(&url, None, keypair(53), change(&[BOB], &[])).await;
    assert_eq!(why_refused(said).0, 403);
    assert_eq!(node.outside().unwrap().invited(), [ANN]);
}

#[tokio::test]
async fn the_machines_that_asked_to_join_are_listed_oldest_first() {
    let (node, url) = node_inviting("invite-requests", &[]).await;
    let now = now_unix();
    let outside = node.outside().unwrap();
    outside.ask_to_join(&BOB, now - 60).unwrap();
    outside.ask_to_join(&ANN, now - 30).unwrap();
    assert_eq!(
        invite::requests(&url, None, keypair(50)).await.unwrap(),
        [(BOB.to_string(), now - 60), (ANN.to_string(), now - 30)]
    );
}

#[tokio::test]
async fn a_key_that_may_not_invite_cannot_read_who_asked_to_join() {
    let (_node, url) = node_inviting("invite-requests-other-key", &[]).await;
    let said = invite::requests(&url, None, keypair(53)).await;
    assert_eq!(why_refused(said).0, 403);
}

#[tokio::test]
async fn unblocking_a_wallet_with_no_blocked_machine_says_none_were_let_back() {
    let (_node, url) = node_inviting("invite-unblock", &[ANN]).await;
    let freed = invite::unblock(&url, None, keypair(50), vec![BOB.to_string()]).await;
    assert_eq!(freed.unwrap(), 0);
}

#[tokio::test]
async fn a_node_that_cannot_be_reached_is_an_error_worth_another_try() {
    let nowhere = "http://127.0.0.1:1";
    let said = invite::send(nowhere, None, keypair(50), change(&[ANN], &[])).await;
    assert!(matches!(said, Err(CallError::Other(_))), "{said:?}");
}
