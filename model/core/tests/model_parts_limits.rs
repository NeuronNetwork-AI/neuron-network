#![cfg(feature = "host")]

mod common;

use common::zero_model;
use neuron_llm_core::host::convert::{genesis_part_lens, part_lens, part_lens_by_region};

#[test]
fn a_model_exactly_the_size_of_a_part_is_one_part() {
    let blob = zero_model();

    let lengths = part_lens(&blob, blob.len(), blob.len()).unwrap();

    assert_eq!(lengths, [blob.len()]);
}

#[test]
fn a_model_one_byte_over_a_part_is_two_parts_that_hold_all_of_it() {
    let blob = zero_model();

    let lengths = part_lens(&blob, blob.len() - 1, blob.len()).unwrap();

    assert_eq!(lengths.len(), 2, "{lengths:?}");
    assert_eq!(lengths.iter().sum::<usize>(), blob.len());
}

#[test]
fn a_small_model_is_stored_whole_at_genesis() {
    let blob = zero_model();

    assert_eq!(genesis_part_lens(&blob).unwrap(), [blob.len()]);
}

#[test]
fn a_cut_off_model_is_reported_and_not_split() {
    let blob = zero_model();
    let cut = &blob[..blob.len() - 1];

    let error = part_lens_by_region(cut, 1 << 20).unwrap_err();

    assert_eq!(error, "bad blob: TooShort");
}

#[test]
fn a_part_too_small_for_one_layer_is_an_error() {
    let blob = zero_model();

    let error = part_lens_by_region(&blob, 128).unwrap_err();

    assert!(error.contains("doesn't fit"), "{error}");
}
