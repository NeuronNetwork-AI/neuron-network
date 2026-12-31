use {
    jiff::{SignedDuration, Timestamp},
    neuron_node::{
        link_words::{check, statement, Asked, Refused, WalletLink},
        outside::Link,
        util::b64,
        wallet_words::WalletWords,
    },
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
};

const SITE: &str = "https://neuronnetwork.dev";
const CHAIN: &str = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const MACHINE: Pubkey = Pubkey::new_from_array([7; 32]);

fn made_at() -> Timestamp {
    "2026-12-29T14:05:09.120Z".parse().unwrap()
}

fn wallet() -> Keypair {
    Keypair::new_from_array([1; 32])
}

fn words() -> WalletWords {
    WalletWords {
        site: SITE.into(),
        wallet: wallet().pubkey(),
        statement: statement(&MACHINE),
        nonce: "3f9a1c7e5b2d4860".into(),
        issued_at: made_at(),
        expires_at: made_at() + SignedDuration::from_mins(5),
        chain: CHAIN.into(),
    }
}

fn signed(words: &WalletWords, by: &Keypair) -> Link {
    let words = words.to_string();
    let signature = b64(by.sign_message(words.as_bytes()).as_ref());
    Link { words, signature }
}

fn answer(link: &Link, after: SignedDuration) -> Result<WalletLink, Refused> {
    let asked = Asked {
        site: Some(SITE),
        chain: CHAIN,
        machine: &MACHINE,
    };
    check(link, &asked, made_at() + after)
}

fn code(changed: WalletWords) -> &'static str {
    answer(&signed(&changed, &wallet()), SignedDuration::ZERO)
        .unwrap_err()
        .code()
}

#[test]
fn words_signed_for_this_site_chain_and_machine_name_the_wallet_and_when_it_signed() {
    let link = signed(&words(), &wallet());
    let taken = WalletLink {
        wallet: wallet().pubkey(),
        at: 1_798_553_109,
    };
    assert_eq!(answer(&link, SignedDuration::from_secs(30)), Ok(taken));
}

#[test]
fn a_signature_counts_until_its_words_run_out_and_not_a_moment_longer() {
    let link = signed(&words(), &wallet());
    assert!(answer(&link, SignedDuration::from_mins(5)).is_ok());
    assert_eq!(
        answer(&link, SignedDuration::from_millis(300_001)),
        Err(Refused::RanOut)
    );
}

#[test]
fn words_from_more_than_a_minute_ahead_are_refused() {
    let link = signed(&words(), &wallet());
    assert!(answer(&link, SignedDuration::from_mins(-1)).is_ok());
    assert_eq!(
        answer(&link, SignedDuration::from_millis(-60_001)),
        Err(Refused::RanOut)
    );
}

#[test]
fn words_that_ask_for_longer_than_five_minutes_are_refused() {
    let long = WalletWords {
        expires_at: made_at() + SignedDuration::from_millis(300_001),
        ..words()
    };
    assert_eq!(code(long), "clock");
}

#[test]
fn words_for_another_site_chain_machine_or_action_are_refused() {
    let other_site = WalletWords {
        site: "https://neuronnetwork.app".into(),
        ..words()
    };
    let other_chain = WalletWords {
        chain: "SomeOtherChain".into(),
        ..words()
    };
    let other_machine = WalletWords {
        statement: statement(&Pubkey::new_from_array([8; 32])),
        ..words()
    };
    let sign_in = WalletWords {
        statement: "Sign in as a NEURON holder.".into(),
        ..words()
    };
    assert_eq!(code(other_site), "site");
    assert_eq!(code(other_chain), "chain");
    assert_eq!(code(other_machine), "wallet");
    assert_eq!(code(sign_in), "wallet");
}

#[test]
fn words_signed_by_another_wallet_or_with_no_signature_are_refused() {
    let by_thief = signed(&words(), &Keypair::new_from_array([2; 32]));
    let unsigned = Link {
        signature: String::new(),
        ..signed(&words(), &wallet())
    };
    assert_eq!(
        answer(&by_thief, SignedDuration::ZERO),
        Err(Refused::Unsigned)
    );
    assert_eq!(
        answer(&unsigned, SignedDuration::ZERO),
        Err(Refused::Unsigned)
    );
}

#[test]
fn a_node_that_was_not_told_its_site_takes_no_link() {
    let asked = Asked {
        site: None,
        chain: CHAIN,
        machine: &MACHINE,
    };
    let link = signed(&words(), &wallet());
    assert_eq!(check(&link, &asked, made_at()), Err(Refused::NoSite));
}
