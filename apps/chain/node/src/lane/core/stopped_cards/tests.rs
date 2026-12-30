use super::stopped_words;

const LOST: &str = "card 1 (NVIDIA GeForce RTX 3060): Parent device is lost";

#[test]
fn a_stopped_card_is_named_with_the_cards_that_go_on_and_what_to_check() {
    assert_eq!(
        stopped_words(&[LOST.into()], 3),
        "stopped working: card 1 (NVIDIA GeForce RTX 3060): Parent device is lost. The model keeps running on 2 of 3 cards, and a stopped card gets no work until this program restarts. What to check: the card's driver is up to date, the card isn't overheating or overclocked, and no other program keeps it busy."
    );
}

#[test]
fn when_the_last_card_stops_it_says_the_model_cant_run() {
    let both = [LOST.into(), "card 0 (Tesla T4): out of memory".into()];

    assert_eq!(
        stopped_words(&both, 2),
        "stopped working: card 1 (NVIDIA GeForce RTX 3060): Parent device is lost; card 0 (Tesla T4): out of memory. No card is left for this model, so this machine can't run it until it restarts. What to check: the card's driver is up to date, the card isn't overheating or overclocked, and no other program keeps it busy."
    );
}
