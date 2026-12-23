use anchor_lang::prelude::Pubkey;
use neuron_check::state::WalletRules;

fn rules(period_seconds: i64, period_start: i64) -> WalletRules {
    WalletRules {
        wallet: Pubkey::default(),
        authority: Pubkey::default(),
        period_seconds,
        period_start,
        sol_limit: 10,
        sol_spent: 7,
        tokens: vec![],
        contacts: vec![],
        open: false,
        lamports_before: 0,
        watched: vec![],
        passed: 0,
        bump: 0,
    }
}

#[test]
fn a_period_longer_than_all_time_never_resets() {
    let mut rules = rules(i64::MAX, 1_000);

    rules.roll_period(i64::MAX);

    assert_eq!((rules.period_start, rules.sol_spent), (1_000, 7));
}

#[test]
fn a_one_second_period_at_the_last_second_resets() {
    let mut rules = rules(1, 0);

    rules.roll_period(i64::MAX);

    assert_eq!((rules.period_start, rules.sol_spent), (i64::MAX, 0));
}

#[test]
fn a_clock_at_the_other_end_of_time_from_the_start_does_not_overflow() {
    let mut rules = rules(100, i64::MAX);

    rules.roll_period(i64::MIN);

    assert_eq!((rules.period_start, rules.sol_spent), (i64::MAX, 7));
}

#[test]
fn a_period_of_no_length_keeps_what_was_spent() {
    for period in [0, -1] {
        let mut rules = rules(period, 0);

        rules.roll_period(1_000);

        assert_eq!((rules.period_start, rules.sol_spent), (0, 7), "{period}");
    }
}
