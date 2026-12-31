use {super::*, crate::lane::core::fixtures::answer, neuron_sequencer::lane::ENDED_LIMIT};

#[test]
fn the_first_difference_is_the_word_then_the_fingerprint_then_anything_else() {
    let ran = answer(&[4, 5, 6]);
    let other_work = Answer {
        fingerprint: [9; 32],
        ..ran.clone()
    };
    let other_ending = Answer {
        ended: ENDED_LIMIT,
        ..other_work.clone()
    };
    let cases = [
        (answer(&[4, 7, 6]), "first different token at 1"),
        (answer(&[4, 5]), "first different token at 2"),
        (answer(&[4, 5, 6, 7]), "first different token at 3"),
        (other_work, "the same tokens, another fingerprint"),
        (other_ending, "the same tokens, recorded otherwise"),
    ];
    for (recorded, said) in cases {
        assert_eq!(first_difference(&recorded, &ran), said);
    }
}

#[test]
fn the_part_of_the_words_that_differs_is_its_place_and_both_words() {
    let ran = answer(&[4, 5, 6]);
    let part = |recorded: &[u32]| {
        let WordsPart { at, recorded, ran } = words_part(&answer(recorded), &ran);
        (at, recorded, ran)
    };
    assert_eq!(part(&[4, 7, 6]), (Some(1), Some(7), Some(5)));
    assert_eq!(part(&[4, 5]), (Some(2), None, Some(6)));
    assert_eq!(part(&[4, 5, 6, 7]), (Some(3), Some(7), None));
    assert_eq!(part(&[4, 5, 6]), (None, None, None));
}

#[test]
fn a_summary_shows_the_start_of_the_fingerprint() {
    assert_eq!(
        summary(&answer(&[4, 5])),
        "2 tokens ended 1 fingerprint 0000000000000000"
    );
}
