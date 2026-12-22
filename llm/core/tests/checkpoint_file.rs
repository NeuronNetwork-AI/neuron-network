#![cfg(feature = "host")]

use neuron_llm_core::host::llama2c::Checkpoint;

const SMALL: [i32; 7] = [4, 4, 1, 2, 1, 4, 4];
const SMALL_WEIGHTS: usize = 132;

fn file(header: [i32; 7], weights: usize) -> Vec<u8> {
    let mut out: Vec<u8> = header.iter().flat_map(|v| v.to_le_bytes()).collect();
    out.resize(out.len() + weights * 4, 0);
    out
}

fn refusal(bytes: &[u8]) -> String {
    Checkpoint::parse(bytes).err().expect("an error")
}

#[test]
fn a_checkpoint_of_the_size_its_header_names_loads() {
    let checkpoint = Checkpoint::parse(&file(SMALL, SMALL_WEIGHTS)).unwrap();

    assert_eq!((checkpoint.wq.len(), checkpoint.wk.len()), (16, 8));
}

#[test]
fn a_file_shorter_than_the_header_is_too_short() {
    let bytes = file(SMALL, 0);

    assert_eq!(refusal(&bytes[..27]), "checkpoint too short");
}

#[test]
fn a_checkpoint_missing_its_last_weight_is_truncated() {
    let bytes = file(SMALL, SMALL_WEIGHTS - 1);

    assert_eq!(refusal(&bytes), "checkpoint truncated");
}

#[test]
fn a_checkpoint_ending_inside_a_weight_has_trailing_bytes() {
    let mut bytes = file(SMALL, SMALL_WEIGHTS);
    bytes.push(0);

    assert_eq!(refusal(&bytes), "trailing bytes");
}

#[test]
fn a_header_with_a_size_of_zero_is_bad() {
    for field in 0..7 {
        let mut header = SMALL;
        header[field] = 0;

        let error = refusal(&file(header, SMALL_WEIGHTS));

        assert!(error.starts_with("bad config"), "{field}: {error}");
    }
}

#[test]
fn heads_that_do_not_divide_the_width_are_refused() {
    let bytes = file([4, 4, 1, 3, 1, 4, 4], SMALL_WEIGHTS);

    assert_eq!(refusal(&bytes), "heads don't divide dim");
}

#[test]
fn a_header_naming_huge_sizes_over_a_small_file_is_an_error() {
    for field in [0, 1, 2, 5, 6] {
        let mut header = SMALL;
        header[field] = 1 << 30;

        assert!(
            Checkpoint::parse(&file(header, SMALL_WEIGHTS)).is_err(),
            "{field}"
        );
    }
}
