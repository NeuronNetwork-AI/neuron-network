use neuron_node::invite::utc;

#[test]
fn the_leap_day_of_a_leap_century_is_named() {
    assert_eq!(utc(951_782_400), "2000-02-29 00:00:00Z");
    assert_eq!(utc(951_868_800), "2000-03-01 00:00:00Z");
}

#[test]
fn a_century_that_is_no_leap_year_goes_from_february_28_to_march() {
    assert_eq!(utc(4_107_456_000), "2100-02-28 00:00:00Z");
    assert_eq!(utc(4_107_542_400), "2100-03-01 00:00:00Z");
}

#[test]
fn the_last_second_of_a_year_is_followed_by_the_new_year() {
    assert_eq!(utc(1_798_761_599), "2026-12-31 23:59:59Z");
    assert_eq!(utc(1_798_761_600), "2027-01-01 00:00:00Z");
}

#[test]
fn a_time_before_1970_counts_back_from_it() {
    assert_eq!(utc(-1), "1969-12-31 23:59:59Z");
}
