use neuron_llm_core::fixed::{exp_q16, quantize, rescale, rmsnorm, sat32, silu, softmax};

const ONE_EACH: [u8; 8] = [0, 0, 1, 0, 0, 0, 1, 0];

#[test]
fn a_value_past_either_end_of_32_bits_stops_at_that_end() {
    assert_eq!(sat32(2_147_483_648), 2_147_483_647);
    assert_eq!(sat32(-2_147_483_649), -2_147_483_648);
    assert_eq!(sat32(-7), -7);
}

#[test]
fn the_largest_accumulator_and_multiplier_saturate_and_do_not_wrap() {
    assert_eq!(rescale(i32::MAX, i32::MAX, 65_536), i32::MAX);
    assert_eq!(rescale(i32::MIN, i32::MAX, 65_536), i32::MIN);
}

#[test]
fn a_zero_vector_quantizes_to_zeros_with_no_scale() {
    let mut out = [5i8; 3];

    let scale = quantize(&[0, 0, 0], &mut out);

    assert_eq!((scale, out), (0, [0, 0, 0]));
}

#[test]
fn a_single_value_quantizes_to_the_full_range_however_small() {
    let mut out = [0i8; 1];

    let scale = quantize(&[1], &mut out);

    assert_eq!((scale, out), (1, [127]));
}

#[test]
fn the_most_negative_value_quantizes_without_overflow() {
    let mut out = [0i8; 2];

    let scale = quantize(&[i32::MIN, 0], &mut out);

    assert_eq!((scale, out), (i32::MAX, [-127, 0]));
}

#[test]
fn normalizing_a_zero_vector_gives_zeros() {
    let mut out = [9; 2];

    rmsnorm(&mut out, &[0, 0], &ONE_EACH);

    assert_eq!(out, [0, 0]);
}

#[test]
fn normalizing_the_largest_values_gives_one_each() {
    let mut out = [0; 2];

    rmsnorm(&mut out, &[i32::MAX, i32::MAX], &ONE_EACH);

    assert_eq!(out, [65_536, 65_536]);
}

#[test]
fn the_only_score_has_the_whole_probability() {
    let mut scores = [i32::MIN];

    softmax(&mut scores);

    assert_eq!(scores, [65_536]);
}

#[test]
fn equal_scores_share_the_probability() {
    let mut scores = [i32::MAX, i32::MAX];

    softmax(&mut scores);

    assert_eq!(scores, [32_768, 32_768]);
}

#[test]
fn a_score_a_whole_range_below_the_top_gets_nothing() {
    let mut scores = [i32::MIN, i32::MAX];

    softmax(&mut scores);

    assert_eq!(scores, [0, 65_536]);
}

#[test]
fn an_exponent_far_below_zero_is_nothing_and_above_zero_is_one() {
    assert_eq!(exp_q16(-(1 << 40)), 0);
    assert_eq!(exp_q16(1), 65_536);
}

#[test]
fn the_activation_at_the_ends_of_the_range_is_the_input_or_nothing() {
    assert_eq!(silu(i32::MAX), i32::MAX);
    assert_eq!(silu(i32::MIN), 0);
    assert_eq!(silu(0), 0);
}
