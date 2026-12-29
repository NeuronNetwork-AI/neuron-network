mod card_reporting;

use {
    card_reporting::{card, report, row},
    neuron_node::card_reports::{makes_in, Found, Make, Makes, Readers},
    solana_pubkey::Pubkey,
};

fn makes_of(names: &[&str]) -> Option<Makes> {
    let rows = names
        .iter()
        .map(|name| row(card(name, "1.0"), Found::Passed));
    makes_in(&report(rows.collect()))
}

#[test]
fn a_card_is_known_by_its_makers_name() {
    for (name, make) in [
        ("NVIDIA GeForce RTX 3060 Ti", Make::Nvidia),
        ("GeForce GTX 1080", Make::Nvidia),
        ("AMD Radeon RX 7900 XTX (RADV NAVI31)", Make::Amd),
        ("Radeon RX 580 Series", Make::Amd),
        ("Apple M5", Make::Apple),
        ("Intel(R) Arc(TM) A770 Graphics", Make::Intel),
    ] {
        assert_eq!(makes_of(&[name]), Some(Makes::from([make])), "{name}");
    }
}

#[test]
fn a_machine_with_a_card_of_no_known_maker_has_no_known_makes() {
    assert_eq!(makes_of(&["llvmpipe (LLVM 15.0.7, 256 bits)"]), None);
    assert_eq!(makes_of(&["Apple M5", "Famdisk 3000"]), None);
    assert_eq!(makes_of(&[]), None);
}

#[test]
fn a_machine_with_two_makes_has_both() {
    let both = Makes::from([Make::Nvidia, Make::Amd]);
    assert_eq!(makes_of(&["NVIDIA H100", "AMD Radeon VII"]), Some(both));
}

#[test]
fn another_make_is_there_only_for_a_model_it_holds_and_with_no_make_in_common() {
    let [small, large] = [1, 2].map(|n| Pubkey::new_from_array([n; 32]));
    let nvidia = Makes::from([Make::Nvidia]);
    let mut readers = Readers::default();
    readers.add(&[small, large], &nvidia);
    readers.add(&[large], &Makes::from([Make::Nvidia, Make::Apple]));
    assert!(!readers.has_another_make(&small, &nvidia));
    assert!(!readers.has_another_make(&large, &nvidia));

    readers.add(&[small], &Makes::from([Make::Apple]));

    assert!(readers.has_another_make(&small, &nvidia));
    assert!(!readers.has_another_make(&large, &nvidia));
}
