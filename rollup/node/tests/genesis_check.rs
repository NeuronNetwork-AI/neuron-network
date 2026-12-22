mod genesis_record;

use {
    genesis_record::{refusal, upgraded},
    neuron_node::genesis::Upgrades,
};

#[test]
fn big_models_from_a_later_slot_are_refused() {
    let genesis = upgraded(Upgrades {
        big_models: Some(1),
        ..Upgrades::default()
    });

    let err = refusal(&genesis);

    assert!(err.contains("big models start at slot 1"), "{err}");
}

#[test]
fn wide_models_from_a_later_slot_are_refused() {
    let genesis = upgraded(Upgrades {
        big_models: Some(0),
        wide_models: Some(4),
        ..Upgrades::default()
    });

    let err = refusal(&genesis);

    assert!(err.contains("wide models start at slot 4"), "{err}");
}

#[test]
fn a_file_with_wide_models_and_no_big_models_is_refused() {
    let genesis = upgraded(Upgrades {
        wide_models: Some(0),
        ..Upgrades::default()
    });

    let err = refusal(&genesis);

    assert!(err.contains("wide models without big models"), "{err}");
}
