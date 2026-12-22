use anchor_lang::prelude::Pubkey;
use neuron_allowance::state::{Allowance, AllowanceRules};

fn allowance(period_seconds: i64, period_start: i64) -> Allowance {
    Allowance {
        owner: Pubkey::default(),
        agent: Pubkey::default(),
        agent_id: [0; 32],
        mint: Pubkey::default(),
        vault: Pubkey::default(),
        period_limit: 100,
        period_seconds,
        period_start,
        spent_in_period: 70,
        approval_threshold: 50,
        restrict_payees: false,
        paused: false,
        request_count: 0,
        pending_requests: 0,
        payee_count: 0,
        bump: 0,
        judge: Pubkey::default(),
        judge_categories: 0,
        payee_marks: Vec::new(),
    }
}

#[test]
fn a_period_longer_than_all_time_never_resets() {
    let mut allowance = allowance(i64::MAX, 1_000);

    allowance.roll_period(i64::MAX);

    assert_eq!(allowance.remaining(), 30);
}

#[test]
fn a_one_second_period_at_the_last_second_resets() {
    let mut allowance = allowance(1, 0);

    allowance.roll_period(i64::MAX);

    assert_eq!(
        (allowance.period_start, allowance.remaining()),
        (i64::MAX, 100)
    );
}

#[test]
fn a_negative_period_is_refused() {
    let rules = |period_seconds| AllowanceRules {
        period_limit: 1,
        period_seconds,
        approval_threshold: 1,
        restrict_payees: false,
    };

    assert!(rules(-1).validate().is_err());
    assert!(rules(1).validate().is_ok());
}

#[test]
fn a_limit_lowered_below_what_was_spent_leaves_nothing() {
    let mut allowance = allowance(100, 0);
    allowance.period_limit = 69;

    assert_eq!(allowance.remaining(), 0);
}
