mod common;

use common::{small_config, zero_model};
use neuron_llm_core::layout::{Config, Error, Model, RemotePart, MAX_PARTS};

#[test]
fn a_written_header_reads_back_the_same_settings() {
    let blob = zero_model();

    let read = Config::read(&blob).unwrap();

    assert_eq!(read, small_config());
}

#[test]
fn a_header_one_byte_short_is_too_short() {
    let blob = zero_model();

    assert_eq!(Config::read(&blob[..63]), Err(Error::TooShort));
    assert!(Config::read(&blob[..64]).is_ok());
}

#[test]
fn a_header_of_another_format_is_bad_magic() {
    let mut blob = zero_model();
    blob[3] = b'2';

    assert_eq!(Config::read(&blob), Err(Error::BadMagic));
}

#[test]
fn a_header_with_any_size_of_zero_is_refused() {
    for field in [4, 8, 12, 16, 20, 24, 28] {
        let mut blob = zero_model();
        blob[field..field + 4].copy_from_slice(&[0; 4]);

        assert_eq!(Config::read(&blob), Err(Error::BadConfig), "offset {field}");
    }
}

#[test]
fn a_header_with_any_huge_size_is_refused() {
    for field in [4, 8, 12, 16, 20, 24, 28, 44, 48, 60] {
        let mut blob = zero_model();
        blob[field..field + 4].copy_from_slice(&u32::MAX.to_le_bytes());

        assert_eq!(Config::read(&blob), Err(Error::BadConfig), "offset {field}");
    }
}

#[test]
fn a_model_cut_short_at_any_length_is_an_error() {
    let blob = zero_model();

    assert!(Model::parse(&blob).is_ok());
    for length in 0..blob.len() {
        assert!(Model::parse(&blob[..length]).is_err(), "length {length}");
    }
}

#[test]
fn a_vocabulary_that_points_past_the_end_is_too_short() {
    let mut blob = zero_model();
    let last_offset = Model::parse(&blob).unwrap().lay.vocab_off + 16 * 4;
    blob[last_offset] = 1;

    assert_eq!(Model::parse(&blob).err(), Some(Error::TooShort));
}

#[test]
fn a_model_in_no_parts_or_too_many_is_refused() {
    let blob = zero_model();
    let empty: &[u8] = &[];
    let mut most = vec![empty; MAX_PARTS];
    most[0] = &blob;
    let mut too_many = most.clone();
    too_many.push(empty);

    assert!(Model::parse_parts(&most).is_ok());
    assert_eq!(Model::parse_parts(&[]).err(), Some(Error::BadParts));
    assert_eq!(Model::parse_parts(&too_many).err(), Some(Error::BadParts));
}

#[test]
fn parts_that_overlap_are_refused() {
    let blob = zero_model();
    let total = blob.len();

    let overlapping = Model::parse_present(vec![(0, &blob[..100]), (99, &blob[99..])], total);
    let adjoining = Model::parse_present(vec![(0, &blob[..100]), (100, &blob[100..])], total);

    assert_eq!(overlapping.err(), Some(Error::BadParts));
    assert!(adjoining.is_ok());
}

#[test]
fn a_named_part_must_be_inside_the_model_and_overlap_nothing() {
    let blob = zero_model();
    let total = blob.len();
    let mut model = Model::parse_present(vec![(0, &blob[..64])], total).unwrap();
    let part = |start, len| RemotePart {
        start,
        len,
        handle: [1; 32],
        skip: 0,
    };

    assert_eq!(model.add_remote(part(63, 8)), Err(Error::BadParts));
    assert_eq!(model.add_remote(part(64, 0)), Err(Error::BadParts));
    assert_eq!(model.add_remote(part(64, total - 63)), Err(Error::BadParts));
    assert_eq!(model.add_remote(part(usize::MAX, 2)), Err(Error::BadParts));
    assert_eq!(model.add_remote(part(64, total - 64)), Ok(()));
    assert_eq!(model.add_remote(part(100, 8)), Err(Error::BadParts));
}
