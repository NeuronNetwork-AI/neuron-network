use {
    neuron_node::{config::LaneConfig, lane::Runner, models, Genesis},
    serde_json::json,
    solana_pubkey::Pubkey,
};

mod common;
mod scratch;

use scratch::Scratch;

const SMALL: Pubkey = Pubkey::new_from_array([1; 32]);
const BIG: Pubkey = Pubkey::new_from_array([2; 32]);

fn runner(dir: &Scratch) -> Runner {
    let genesis: Genesis = serde_json::from_value(json!({
        "version": 1, "genesis_time": 0, "accounts": [], "programs": [], "faucet": null,
        "genesis_blockhash": "", "genesis_state_root": "",
    }))
    .unwrap();
    Runner::new(&genesis, dir.path(), LaneConfig::default()).unwrap()
}

fn keep_model(dir: &Scratch, address: &Pubkey, bytes: &[u8]) {
    let file = models::path(dir.path(), address);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, bytes).unwrap();
}

#[test]
fn a_model_exactly_as_big_as_the_free_memory_has_room_to_be_checked() {
    let dir = Scratch::new();
    keep_model(&dir, &SMALL, &[0; 1_000]);
    let runner = runner(&dir);
    runner.fake_free_memory(1_000);

    assert!(runner.has_room_to_check(&SMALL));
}

#[test]
fn a_model_one_byte_bigger_than_the_free_memory_has_no_room_to_be_checked() {
    let dir = Scratch::new();
    keep_model(&dir, &SMALL, &[0; 1_000]);
    let runner = runner(&dir);
    runner.fake_free_memory(999);

    assert!(!runner.has_room_to_check(&SMALL));
}

#[test]
fn a_model_whose_turned_weights_do_not_fit_beside_its_file_has_no_room_to_be_checked() {
    let Some(blob) = common::stories260k() else {
        return;
    };
    let dir = Scratch::new();
    keep_model(&dir, &SMALL, &blob);
    keep_model(&dir, &BIG, &blob);
    let runner = runner(&dir);

    runner.fake_free_memory(591_127);
    assert!(runner.has_room_to_check(&SMALL));
    runner.fake_free_memory(591_126);
    assert!(!runner.has_room_to_check(&BIG));
}

#[test]
fn a_model_without_room_stays_without_it_when_memory_frees_up() {
    let dir = Scratch::new();
    keep_model(&dir, &SMALL, &[0; 1_000]);
    let runner = runner(&dir);
    runner.fake_free_memory(1);
    assert!(!runner.has_room_to_check(&SMALL));
    runner.fake_free_memory(1_000_000);

    assert!(!runner.has_room_to_check(&SMALL));
}

#[test]
fn a_model_with_room_keeps_it_when_memory_runs_low_later() {
    let dir = Scratch::new();
    keep_model(&dir, &SMALL, &[0; 1_000]);
    let runner = runner(&dir);
    runner.fake_free_memory(1_000_000);
    assert!(runner.has_room_to_check(&SMALL));
    runner.fake_free_memory(1);

    assert!(runner.has_room_to_check(&SMALL));
}

#[test]
fn only_the_models_without_room_are_listed_as_taken_as_recorded() {
    let dir = Scratch::new();
    keep_model(&dir, &SMALL, &[0; 10]);
    keep_model(&dir, &BIG, &[0; 1_000]);
    let runner = runner(&dir);
    runner.fake_free_memory(100);
    runner.has_room_to_check(&SMALL);
    runner.has_room_to_check(&BIG);

    assert_eq!(runner.taken_as_recorded(), [BIG]);
}

#[test]
fn a_model_whose_file_is_missing_is_not_taken_as_recorded() {
    let dir = Scratch::new();
    let runner = runner(&dir);
    runner.fake_free_memory(0);

    assert!(runner.has_room_to_check(&SMALL));
    assert_eq!(runner.taken_as_recorded(), []);
}

#[test]
fn a_model_already_read_has_room_however_little_is_free() {
    let Some(blob) = common::stories260k() else {
        return;
    };
    let dir = Scratch::new();
    keep_model(&dir, &SMALL, &blob);
    let runner = runner(&dir);
    runner.model(&SMALL).unwrap();
    runner.fake_free_memory(1);

    assert!(runner.has_room_to_check(&SMALL));
    assert_eq!(runner.taken_as_recorded(), []);
}

#[test]
fn a_model_accepted_and_not_read_yet_leaves_less_room_for_the_next() {
    let dir = Scratch::new();
    keep_model(&dir, &SMALL, &[0; 1_000]);
    keep_model(&dir, &BIG, &[0; 1_000]);
    let two_that_fit = runner(&dir);
    two_that_fit.fake_free_memory(2_000);
    let one_too_many = runner(&dir);
    one_too_many.fake_free_memory(1_999);

    let fits = |runner: &Runner| [SMALL, BIG].map(|model| runner.has_room_to_check(&model));

    assert_eq!(fits(&two_that_fit), [true, true]);
    assert_eq!(fits(&one_too_many), [true, false]);
    assert_eq!(one_too_many.taken_as_recorded(), [BIG]);
}

#[test]
fn a_model_that_was_read_is_not_counted_twice() {
    let Some(blob) = common::stories260k() else {
        return;
    };
    let dir = Scratch::new();
    keep_model(&dir, &SMALL, &blob);
    keep_model(&dir, &BIG, &blob);
    let runner = runner(&dir);
    runner.fake_free_memory(591_127);
    assert!(runner.has_room_to_check(&SMALL));
    runner.model(&SMALL).unwrap();

    assert!(runner.has_room_to_check(&BIG));
}

#[test]
fn a_model_that_has_no_room_takes_none_from_the_others() {
    let dir = Scratch::new();
    keep_model(&dir, &BIG, &[0; 1_000]);
    keep_model(&dir, &SMALL, &[0; 10]);
    let runner = runner(&dir);
    runner.fake_free_memory(100);
    assert!(!runner.has_room_to_check(&BIG));

    assert!(runner.has_room_to_check(&SMALL));
}
