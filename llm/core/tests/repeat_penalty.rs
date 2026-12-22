use neuron_llm_core::forward::penalize;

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
