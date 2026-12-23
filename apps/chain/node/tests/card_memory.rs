mod scratch;

use {
    neuron_node::{
        config::LaneConfig,
        genesis::{Genesis, Upgrades},
        lane::Runner,
        memory::{of_cards, CardsMemory},
    },
    scratch::Scratch,
};

fn memory_said_with(cards: &str) -> Option<CardsMemory> {
    let genesis = Genesis {
        version: 2,
        genesis_time: 0,
        accounts: Vec::new(),
        programs: Vec::new(),
        faucet: None,
        genesis_blockhash: String::new(),
        genesis_state_root: String::new(),
        models: Vec::new(),
        upgrades: Upgrades::default(),
        lane: None,
    };
    let config = LaneConfig {
        cards: Some(cards.into()),
        ..Default::default()
    };
    Runner::new(&genesis, Scratch::new().path(), config)
        .unwrap()
        .cards_memory()
}

#[cfg(target_os = "macos")]
fn memory_macos_reports() -> u64 {
    let asked = std::process::Command::new("sysctl")
        .args(["-n", "hw.memsize"])
        .output()
        .unwrap();
    String::from_utf8(asked.stdout)
        .unwrap()
        .trim()
        .parse()
        .unwrap()
}

#[test]
fn a_machine_that_writes_on_its_processor_says_no_card_memory() {
    assert_eq!(memory_said_with("processor"), None);
}

#[test]
fn cards_of_different_sizes_are_added_up() {
    let said = of_cards(&[Some(8_000), Some(24_000)], None, false);

    assert_eq!(
        said,
        Some(CardsMemory {
            bytes: 32_000,
            shared: false
        })
    );
}

#[cfg(target_os = "macos")]
#[test]
fn a_mac_knows_how_much_memory_it_has() {
    assert_eq!(neuron_node::memory::total(), Some(memory_macos_reports()));
}

#[cfg(all(target_os = "macos", feature = "gpu"))]
#[test]
fn a_mac_that_writes_on_its_card_says_the_whole_machines_memory_as_shared() {
    assert_eq!(
        memory_said_with("0"),
        Some(CardsMemory {
            bytes: memory_macos_reports(),
            shared: true
        })
    );
}
