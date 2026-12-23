use super::pieces;

#[test]
fn work_of_exactly_one_piece_stays_one_piece() {
    assert_eq!(pieces(10, 10), 10);
}

#[test]
fn work_of_one_unit_more_than_a_piece_is_cut_in_two_even_halves() {
    assert_eq!(pieces(11, 10), 6);
}
