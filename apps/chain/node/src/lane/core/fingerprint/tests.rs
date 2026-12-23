use super::*;

const SLOT: Slot = 5;
const START: &str = "66f0fa499a0e7b521612905bfb023f423478a98fce24fbd647369e2f8679269f";
const AFTER_A_WORD: &str = "a9d7c64948c14525ce7e9d82b674fa4f84fae62bcb3e61aa97b906a96becc71f";
const AFTER_THE_END: &str = "621f4c6324acb5f64d120d483649c6cfab55af86439ee26f64f580bdf2567625";

#[test]
fn the_fingerprint_recorded_in_blocks_never_changes() {
    let mut work = WorkTrace::start((Pubkey::new_from_array([3; 32]), SLOT));
    assert_eq!(hex::encode(work.fingerprint), START);
    work.add(&Pick {
        session: 0,
        pos: 2,
        token: 300,
        written: true,
        residual: &[1, -2],
    });
    assert_eq!(hex::encode(work.fingerprint), AFTER_A_WORD);
    work.add(&Pick {
        session: 0,
        pos: 3,
        token: 7,
        written: false,
        residual: &[i32::MAX],
    });
    assert_eq!(hex::encode(work.fingerprint), AFTER_THE_END);
}

#[test]
fn the_pick_that_ends_the_turn_is_a_step_and_not_a_word() {
    let mut work = WorkTrace::start((Pubkey::default(), SLOT));
    for (token, written) in [(300, true), (301, true), (2, false)] {
        work.add(&Pick {
            session: 0,
            pos: 0,
            token,
            written,
            residual: &[],
        });
    }
    assert_eq!(work.words(), [300, 301]);
    assert_eq!(work.steps.len(), 3);
}
