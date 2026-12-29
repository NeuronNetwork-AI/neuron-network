mod bridge_on_solana;
mod common;
mod relaying;

use {common::keypair, relaying::*, solana_pubkey::Pubkey};

const USDC: Pubkey = Pubkey::new_from_array([40; 32]);
const BONK: Pubkey = Pubkey::new_from_array([41; 32]);
const ANN: Pubkey = Pubkey::new_from_array([42; 32]);
const BOB: Pubkey = Pubkey::new_from_array([43; 32]);

#[tokio::test]
async fn each_deposit_on_solana_becomes_the_same_amount_for_its_recipient() {
    let relaying = relaying("relay-each").await;
    relaying.solana.bridge().takes(&ANN, &USDC, 25);
    relaying.solana.bridge().takes(&BOB, &USDC, 3);
    relaying.solana.bridge().takes(&ANN, &BONK, 7);
    relaying.relayed(3).await;
    assert_eq!(relaying.balance(&ANN, &USDC), 25);
    assert_eq!(relaying.balance(&BOB, &USDC), 3);
    assert_eq!(relaying.balance(&ANN, &BONK), 7);
}

#[tokio::test]
async fn a_deposit_is_relayed_once_however_often_solana_is_read() {
    let relaying = relaying("relay-once").await;
    relaying.solana.bridge().takes(&ANN, &USDC, 25);
    relaying.relayed(1).await;
    relaying.two_more_reads().await;
    relaying.solana.bridge().takes(&ANN, &USDC, 1);
    relaying.relayed(2).await;
    assert_eq!(relaying.balance(&ANN, &USDC), 26);
}

#[tokio::test]
async fn more_deposits_than_fit_in_one_round_are_all_relayed() {
    let relaying = relaying("relay-many").await;
    for _ in 0..20 {
        relaying.solana.bridge().takes(&ANN, &USDC, 2);
    }
    relaying.relayed(20).await;
    assert_eq!(relaying.balance(&ANN, &USDC), 40);
}

#[tokio::test]
async fn a_deposit_solana_does_not_show_yet_holds_back_those_after_it() {
    let relaying = relaying("relay-hidden").await;
    let hidden = {
        let mut bridge = relaying.solana.bridge();
        for amount in [1, 10, 100] {
            bridge.takes(&ANN, &USDC, amount);
        }
        let address = bridge.address_of(1);
        (address.clone(), bridge.records.remove(&address).unwrap())
    };
    relaying.relayed(1).await;
    let sent = relaying.node.chain().transaction_count();
    relaying.two_more_reads().await;
    assert_eq!(relaying.node.chain().transaction_count(), sent);
    relaying.solana.bridge().records.extend([hidden]);
    relaying.relayed(3).await;
    assert_eq!(relaying.balance(&ANN, &USDC), 111);
}

#[tokio::test]
async fn a_record_that_names_another_deposit_is_not_relayed() {
    let relaying = relaying("relay-misnamed").await;
    {
        let mut bridge = relaying.solana.bridge();
        bridge.takes(&ANN, &USDC, 1);
        bridge.takes(&ANN, &USDC, 10);
        let (first, second) = (bridge.address_of(0), bridge.address_of(1));
        let first_record = bridge.records[&first].clone();
        bridge.records.insert(second, first_record);
    }
    relaying.relayed(1).await;
    let sent = relaying.node.chain().transaction_count();
    relaying.two_more_reads().await;
    assert_eq!(relaying.node.chain().transaction_count(), sent);
    assert_eq!(relaying.balance(&ANN, &USDC), 1);
}

#[tokio::test]
async fn a_key_the_bridge_does_not_name_relays_nothing() {
    let relaying = relaying_as("relay-other-key", keypair(33)).await;
    relaying.sets_up_the_bridge().await;
    relaying.solana.bridge().takes(&ANN, &USDC, 25);
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    assert_eq!(relaying.solana.bridge().reads, 0);
    assert_eq!(relaying.next_deposit(), 0);
}

#[tokio::test]
async fn deposits_made_before_the_bridge_is_set_up_here_are_relayed_once_it_is() {
    let relaying = relaying_as("relay-early", relayer()).await;
    relaying.solana.bridge().takes(&ANN, &USDC, 25);
    tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    relaying.sets_up_the_bridge().await;
    relaying.relayed(1).await;
    assert_eq!(relaying.balance(&ANN, &USDC), 25);
}

#[tokio::test]
async fn relaying_goes_on_once_solana_can_be_reached_again() {
    let relaying = relaying("relay-unreachable").await;
    relaying.solana.bridge().unreachable = true;
    relaying.solana.bridge().takes(&ANN, &USDC, 25);
    relaying.two_more_reads().await;
    assert_eq!(relaying.next_deposit(), 0);
    relaying.solana.bridge().unreachable = false;
    relaying.relayed(1).await;
    assert_eq!(relaying.balance(&ANN, &USDC), 25);
}
