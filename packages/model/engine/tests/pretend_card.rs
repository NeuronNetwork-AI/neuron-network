#![cfg(feature = "pretend-card")]

use neuron_llm_engine::gpu;

#[test]
fn a_build_with_the_stand_in_card_finds_it_so_no_card_test_is_skipped() {
    let cards = gpu::cards();
    let usable: Vec<&str> = gpu::usable(&cards)
        .iter()
        .map(|&at| cards[at].name.as_str())
        .collect();

    assert!(
        usable.iter().any(|name| name.contains("llvmpipe")),
        "{cards:?}"
    );
}
