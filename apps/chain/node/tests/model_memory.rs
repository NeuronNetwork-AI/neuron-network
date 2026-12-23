use {
    neuron_llm_engine::{
        pool::{Place, Room},
        Options,
    },
    neuron_node::memory::{self, Needs},
    solana_pubkey::Pubkey,
};

mod common;
mod scratch;

use scratch::Scratch;

const MODEL: Pubkey = Pubkey::new_from_array([7; 32]);
const SMALL_FILE: u64 = 313_751;
const SMALL_TURNED: u64 = 277_376;

fn needs_of(memory: u64, free_memory: u64) -> Needs {
    Needs {
        memory,
        free_memory: Some(free_memory),
        copies: vec![],
    }
}

fn card(card: usize, needs: u64, free: Option<u64>) -> Room {
    Room {
        card,
        name: "A".into(),
        needs,
        free,
    }
}

fn on_cards(copy: Vec<Room>) -> Needs {
    Needs {
        memory: 1,
        free_memory: Some(2),
        copies: vec![copy],
    }
}

fn header_of_file_of(length: usize) -> Option<usize> {
    let dir = Scratch::new();
    let file = dir.path().join("model.nllm");
    std::fs::write(&file, vec![5; length]).unwrap();

    memory::header_of(&file).map(|header| header.len())
}

#[test]
fn a_model_exactly_as_big_as_the_free_memory_is_not_lacking_any() {
    let needs = needs_of(4_000_000_000, 4_000_000_000);

    assert_eq!(needs.lacks(&MODEL), None);
    assert_eq!(needs.lines(), ["memory: needs 4.0 GB, 4.0 GB free: fits"]);
}

#[test]
fn a_model_one_byte_bigger_than_the_free_memory_lacks_memory() {
    let needs = needs_of(4_000_000_000, 3_999_999_999);

    let lacks = needs.lacks(&MODEL).unwrap();

    assert_eq!(
        lacks,
        format!(
            "model {MODEL} needs 4.0 GB of free memory to load, and this machine has 4.0 GB free"
        )
    );
}

#[test]
fn a_split_copy_with_one_card_short_of_room_is_lacking_and_names_that_card() {
    let needs = on_cards(vec![
        card(0, 2_000_000_000, Some(3_000_000_000)),
        card(1, 2_000_000_000, Some(1_000_000_000)),
    ]);

    assert_eq!(
        needs.lacks(&MODEL),
        Some(format!("model {MODEL} doesn't fit: it needs 2.0 GB free on card 1 (A), and that card has 1.0 GB free"))
    );
}

#[test]
fn a_card_whose_free_memory_is_unknown_is_let_try() {
    let needs = on_cards(vec![card(3, 2_000_000_000, None)]);

    assert_eq!(needs.lacks(&MODEL), None);
    assert_eq!(
        needs.lines()[1],
        "card 3 (A): needs 2.0 GB, its free memory unknown: fits"
    );
}

#[test]
fn a_model_file_of_exactly_a_header_has_a_header() {
    assert_eq!(header_of_file_of(64), Some(64));
}

#[test]
fn a_model_file_one_byte_short_of_a_header_has_none() {
    assert_eq!(header_of_file_of(63), None);
}

#[test]
fn a_header_cut_short_leaves_only_the_memory_known() {
    let options = Options { max_rows: 1 };

    let needs = memory::needs(10, Some(&[0; 63]), &[], options, Some(20));

    assert_eq!(
        needs,
        Needs {
            memory: 10,
            free_memory: Some(20),
            copies: vec![],
        }
    );
}

fn memory_for_the_small_model_on(places: &[Place]) -> Option<u64> {
    let blob = common::stories260k()?;
    let needs = memory::needs(
        blob.len() as u64,
        Some(&blob),
        places,
        Options { max_rows: 1 },
        None,
    );
    Some(needs.memory)
}

#[test]
fn a_model_on_the_processor_needs_memory_for_its_file_and_a_turned_copy_of_its_weights() {
    let Some(memory) = memory_for_the_small_model_on(&[Place::Processor]) else {
        return;
    };

    assert_eq!(memory, SMALL_FILE + SMALL_TURNED);
}

#[test]
fn each_copy_of_a_model_on_the_processor_needs_a_turned_copy_of_its_own() {
    let places = [Place::Processor, Place::Processor];
    let Some(memory) = memory_for_the_small_model_on(&places) else {
        return;
    };

    assert_eq!(memory, SMALL_FILE + SMALL_TURNED + SMALL_TURNED);
}

#[test]
fn a_model_on_a_card_needs_memory_for_its_file_alone() {
    let Some(memory) = memory_for_the_small_model_on(&[Place::Cards(vec![0])]) else {
        return;
    };

    assert_eq!(memory, SMALL_FILE);
}

#[cfg(target_os = "macos")]
#[test]
fn a_mac_does_not_say_how_much_memory_is_free() {
    assert_eq!(memory::free(), None);
}
