use super::*;

fn conversation(i: u32) -> Pubkey {
    let mut bytes = [0u8; 32];
    bytes[..4].copy_from_slice(&i.to_le_bytes());
    Pubkey::new_from_array(bytes)
}

fn picked(picker: &Picker, share: Fraction) -> Vec<u32> {
    (0..4_000)
        .filter(|&i| picker.picks(&conversation(i), share))
        .collect()
}

#[test]
fn a_setting_is_auto_all_none_or_a_share() {
    assert_eq!("auto".parse(), Ok(Share::Auto));
    assert_eq!("all".parse(), Ok(Share::All));
    assert_eq!("none".parse(), Ok(Share::None));
    assert_eq!("1/20".parse(), Ok(Share::Of(1, 20)));
    assert_eq!("3/4".parse(), Ok(Share::Of(3, 4)));
}

#[test]
fn a_share_that_is_not_between_nothing_and_everything_is_refused() {
    for text in [
        "", "some", "1/0", "0/5", "5/3", "1/", "/2", "1/2/3", "-1/2", "1.5/3",
    ] {
        assert!(text.parse::<Share>().is_err(), "{text:?}");
    }
}

#[test]
fn each_setting_says_what_fraction_of_answers_it_checks() {
    let f = |n, d| Fraction { n, d };
    assert_eq!(Share::All.fraction(10_000), f(1, 1));
    assert_eq!(Share::None.fraction(0), f(0, 1));
    assert_eq!(Share::Of(1, 20).fraction(0), f(1, 20));
    assert_eq!(Share::Of(1, 20).fraction(10_000), f(1, 20));
}

#[test]
fn auto_checks_every_answer_while_keeping_up_and_fewer_as_the_node_falls_behind() {
    let f = |n, d| Fraction { n, d };
    assert_eq!(Share::Auto.fraction(0), f(1, 1));
    assert_eq!(Share::Auto.fraction(KEEPING_UP_SLOTS), f(1, 1));
    assert_eq!(Share::Auto.fraction(100), f(5, 100));
    assert_eq!(Share::Auto.fraction(1_000), f(5, 1_000));
}

#[test]
fn a_share_picks_about_that_share_of_conversations() {
    let picker = Picker::new([7; 32]);
    let quarter = picked(&picker, Fraction { n: 1, d: 4 });
    assert!((900..=1_100).contains(&quarter.len()), "{}", quarter.len());
    let twentieth = picked(&picker, Fraction { n: 1, d: 20 });
    assert!(
        (140..=260).contains(&twentieth.len()),
        "{}",
        twentieth.len()
    );
}

#[test]
fn everything_is_picked_at_one_and_nothing_at_zero() {
    let picker = Picker::new([7; 32]);
    assert_eq!(picked(&picker, Fraction { n: 1, d: 1 }).len(), 4_000);
    assert_eq!(picked(&picker, Fraction { n: 0, d: 1 }).len(), 0);
}

#[test]
fn a_conversation_picked_at_a_smaller_share_is_picked_at_a_larger_one() {
    let picker = Picker::new([9; 32]);
    let small = picked(&picker, Fraction { n: 1, d: 20 });
    let large = picked(&picker, Fraction { n: 1, d: 4 });
    assert!(!small.is_empty());
    assert!(small.iter().all(|i| large.contains(i)));
}

#[test]
fn the_same_secret_picks_the_same_and_another_secret_picks_others() {
    let share = Fraction { n: 1, d: 4 };
    let a = picked(&Picker::new([1; 32]), share);
    assert_eq!(a, picked(&Picker::new([1; 32]), share));
    let b = picked(&Picker::new([2; 32]), share);
    assert_ne!(a, b);
}

#[test]
fn the_choice_follows_the_hash_of_the_secret_then_the_conversation() {
    use sha2::{Digest, Sha256};
    let secret = [3u8; 32];
    let picker = Picker::new(secret);
    for i in 0..200 {
        let key = conversation(i);
        let mut hasher = Sha256::new();
        hasher.update(secret);
        hasher.update(key.as_ref());
        let hash = hasher.finalize();
        let under_a_half = hash[0] < 128;
        assert_eq!(
            picker.picks(&key, Fraction { n: 1, d: 2 }),
            under_a_half,
            "conversation {i}"
        );
    }
}

#[test]
fn a_conversations_extra_delay_is_under_ten_minutes_and_follows_the_secret() {
    let a = Picker::new([1; 32]);
    let b = Picker::new([2; 32]);
    let delays: Vec<i64> = (0..200).map(|i| a.delay(&conversation(i))).collect();
    assert!(delays.iter().all(|d| (0..600).contains(d)));
    assert!(delays.iter().any(|&d| d > 300) && delays.iter().any(|&d| d < 300));
    assert_eq!(delays[7], Picker::new([1; 32]).delay(&conversation(7)));
    let others: Vec<i64> = (0..200).map(|i| b.delay(&conversation(i))).collect();
    assert_ne!(delays, others);
}

#[test]
fn the_extra_delay_is_not_the_choice() {
    let picker = Picker::new([5; 32]);
    let half = Fraction { n: 1, d: 2 };
    let picked: Vec<i64> = (0..400)
        .filter(|&i| picker.picks(&conversation(i), half))
        .map(|i| picker.delay(&conversation(i)))
        .collect();
    let others: Vec<i64> = (0..400)
        .filter(|&i| !picker.picks(&conversation(i), half))
        .map(|i| picker.delay(&conversation(i)))
        .collect();
    let mean = |v: &[i64]| v.iter().sum::<i64>() / v.len() as i64;
    assert!((mean(&picked) - mean(&others)).abs() < 60);
}

#[test]
fn a_reported_count_of_answers_run_is_rounded_down_to_a_twentieth_of_those_seen() {
    assert_eq!(coarse_run(10_000, 0), 0);
    assert_eq!(coarse_run(10_000, 499), 0);
    assert_eq!(coarse_run(10_000, 500), 500);
    assert_eq!(coarse_run(10_000, 1_234), 1_000);
    assert_eq!(coarse_run(60, 7), 0);
    assert_eq!(coarse_run(60, 12), 10);
    assert_eq!(coarse_run(60, 60), 60);
}

#[test]
fn one_conversation_counts_for_a_tenth_of_a_reported_step_at_most() {
    assert_eq!(conversation_credit(0), 1);
    assert_eq!(conversation_credit(15), 1);
    assert_eq!(conversation_credit(399), 1);
    assert_eq!(conversation_credit(400), 2);
    assert_eq!(conversation_credit(10_000), 50);
    assert_eq!(coarse_run(15, 9 * conversation_credit(15)), 0);
    assert_eq!(coarse_run(10_000, 9 * conversation_credit(10_000)), 0);
}
