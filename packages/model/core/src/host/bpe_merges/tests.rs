use super::*;

const A: u32 = 0;
const B: u32 = 1;
const C: u32 = 2;
const AA: u32 = 10;
const BC: u32 = 11;
const AB: u32 = 12;
const ABC: u32 = 13;

fn merges() -> Merges {
    let learned = [((B, C), BC), ((A, A), AA), ((A, B), AB), ((A, BC), ABC)];
    let ranked = learned.into_iter().enumerate();
    Merges(
        ranked
            .map(|(rank, (pair, made))| (pair, Merge { rank, made }))
            .collect(),
    )
}

#[test]
fn the_pair_learned_earlier_is_joined_even_when_another_comes_first() {
    assert_eq!(merges().apply(&[A, B, C]), [ABC]);
    assert_eq!(merges().apply(&[A, B, B, C]), [AB, BC]);
}

#[test]
fn a_run_of_one_letter_is_joined_from_the_left() {
    assert_eq!(merges().apply(&[A, A, A]), [AA, A]);
    assert_eq!(merges().apply(&[A, A, A, B]), [AA, AB]);
    assert_eq!(merges().apply(&[C, A, A, A, A]), [C, AA, AA]);
}

#[test]
fn a_word_with_nothing_to_join_stays_as_it_is() {
    assert_eq!(merges().apply(&[]), Vec::<u32>::new());
    assert_eq!(merges().apply(&[C]), [C]);
    assert_eq!(merges().apply(&[C, B, A]), [C, B, A]);
}
