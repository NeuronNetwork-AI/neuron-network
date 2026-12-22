use neuron_llm_core::{
    forward::{logits_slices, penalize, pick},
    layout::{xorshift_star, MatView},
    matmul::Reference,
};

const UNIT_TEMPERATURE: u32 = 65_536;

#[test]
fn the_generator_gives_the_published_xorshift_star_value_for_seed_one() {
    let mut state = 1;

    let value = xorshift_star(&mut state);

    assert_eq!((value, state), (5_180_492_295_206_395_165, 33_554_433));
}

#[test]
fn temperature_zero_takes_the_top_token_and_draws_nothing() {
    let mut scores = [0, 9, 3];
    let mut state = 1;

    let token = pick(&mut scores, 1, 9, 0, 0, &mut state);

    assert_eq!((token, state), (1, 1));
}

#[test]
fn a_draw_from_the_same_seed_gives_the_same_token() {
    let mut first_state = 1;
    let mut second_state = 1;

    let first = pick(&mut [0, 0], 0, 0, UNIT_TEMPERATURE, 0, &mut first_state);
    let second = pick(&mut [0, 0], 0, 0, UNIT_TEMPERATURE, 0, &mut second_state);

    assert_eq!((first, second), (0, 0));
    assert_eq!((first_state, second_state), (33_554_433, 33_554_433));
}

#[test]
fn a_cut_off_of_one_leaves_only_the_top_token() {
    let mut drawn = vec![];
    for seed in 1..50 {
        let mut state = seed;
        let mut scores = [0, 65_536, 65_535];

        drawn.push(pick(
            &mut scores,
            1,
            65_536,
            UNIT_TEMPERATURE,
            65_536,
            &mut state,
        ));
    }

    assert_eq!(drawn, [1; 49]);
}

#[test]
fn no_cut_off_lets_a_close_second_be_drawn() {
    let mut drawn = vec![];
    for seed in 1..50 {
        let mut state = 0x9E37_79B9_7F4A_7C15_u64.wrapping_mul(seed);
        let mut scores = [65_535, 65_536];

        drawn.push(pick(
            &mut scores,
            1,
            65_536,
            UNIT_TEMPERATURE,
            0,
            &mut state,
        ));
    }

    assert!(drawn.contains(&0) && drawn.contains(&1), "{drawn:?}");
}

#[test]
fn the_first_of_two_equal_top_scores_wins() {
    let weights = [0i8, 1, 1];
    let scale = 65_536i32.to_le_bytes().repeat(3);
    let sums = [0u8; 12];
    let block = MatView {
        w: &weights,
        m: &scale,
        s: &sums,
        k: 1,
        n: 3,
    };
    let gain = 65_536i32.to_le_bytes();
    let (mut normed, mut bytes, mut scores) = ([0; 1], [0; 1], [0; 3]);

    let (best, _) = logits_slices(
        &mut Reference,
        &[65_536],
        &gain,
        42_950,
        &[block],
        &mut normed,
        &mut bytes,
        &mut scores,
    );

    assert_eq!((best, scores[1] == scores[2]), (1, true));
}

#[test]
fn the_penalty_divides_a_positive_score_and_multiplies_a_negative_one() {
    let mut scores = [300, -300, 300];

    penalize(&mut scores, &[0, 1], 131_072);

    assert_eq!(scores, [150, -600, 300]);
}

#[test]
fn a_token_used_twice_is_penalized_once() {
    let mut scores = [300];

    penalize(&mut scores, &[0, 0, 0], 131_072);

    assert_eq!(scores, [150]);
}

#[test]
fn a_recent_token_outside_the_vocabulary_changes_nothing_else() {
    let mut scores = [300, 300];

    penalize(&mut scores, &[2, u32::MAX, 1], 131_072);

    assert_eq!(scores, [300, 150]);
}

#[test]
fn a_penalty_below_one_is_none() {
    let mut scores = [300, -300];

    penalize(&mut scores, &[0, 1], 32_768);

    assert_eq!(scores, [300, -300]);
}

#[test]
fn a_penalty_on_the_lowest_score_stops_at_the_lowest() {
    let mut scores = [i32::MIN];

    penalize(&mut scores, &[0], u32::MAX);

    assert_eq!(scores, [i32::MIN]);
}
