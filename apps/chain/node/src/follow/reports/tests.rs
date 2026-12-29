use super::*;

#[test]
fn a_report_names_no_checkpoint_newer_than_its_block() {
    let told =
        [None, Some(1_199), Some(1_200), Some(1_950)].map(|newest| matched_through(newest, 1_200));

    assert_eq!(told, [None, None, Some(1_200), Some(1_200)]);
}

#[test]
fn a_wait_is_over_once_it_has_passed_and_never_begins_without_a_start() {
    let wait = Duration::from_secs(600);
    let since = [None, Some(599), Some(600)].map(|secs| secs.map(Duration::from_secs));

    assert_eq!(
        since.map(|since| is_within(since, wait)),
        [false, true, false]
    );
}

#[test]
fn machines_report_at_their_own_moment_of_the_first_half_hour() {
    let last_two = |high, low| {
        let mut bytes = [0; 32];
        (bytes[30], bytes[31]) = (high, low);
        wait_after_midnight(&Pubkey::new_from_array(bytes)).as_secs()
    };

    assert_eq!(
        [last_two(0, 0), last_two(7, 7), last_two(7, 8)],
        [0, 1_799, 0]
    );
}
