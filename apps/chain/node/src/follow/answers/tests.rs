use super::*;

const STATE: FollowerState = FollowerState {
    since: 0,
    from: 1_000,
    answers_from: Some(1_100),
    answers_mode: Some(AnswersMode::All),
    answers_seen: 10_000,
    answers_run: 10_000,
    answers_taken: 0,
};

fn told(state: FollowerState, recorded: &[Pubkey]) -> serde_json::Value {
    serde_json::to_value(AnswersChecked::of(&state, recorded)).unwrap()
}

#[test]
fn a_node_that_runs_every_answer_tells_exact_counts() {
    assert_eq!(
        told(STATE, &[]),
        serde_json::json!({"mode": "all", "from": 1100, "seen": 10000, "run": 10000})
    );
}

#[test]
fn a_node_that_picks_tells_its_count_in_coarse_steps_only() {
    let picking = FollowerState {
        answers_mode: Some(AnswersMode::Picked),
        answers_run: 1_234,
        ..STATE
    };
    assert_eq!(
        told(picking, &[]),
        serde_json::json!({"mode": "picked", "from": 1100, "seen": 10000, "run": 1000})
    );
}

#[test]
fn answers_taken_for_want_of_room_are_told_with_the_models_taken_now() {
    let short = FollowerState {
        answers_taken: 4_000,
        ..STATE
    };
    let model = Pubkey::new_from_array([7; 32]);
    assert_eq!(
        told(short, &[model]),
        serde_json::json!({"mode": "all", "from": 1100, "seen": 10000, "run": 10000, "taken": 4000, "recorded": [model.to_string()]})
    );
    assert_eq!(
        told(short, &[]),
        serde_json::json!({"mode": "all", "from": 1100, "seen": 10000, "run": 10000, "taken": 4000})
    );
}

#[test]
fn a_node_that_takes_every_answer_as_recorded_names_no_model() {
    let trusting = FollowerState {
        answers_from: None,
        answers_mode: Some(AnswersMode::None),
        answers_seen: 7,
        answers_run: 0,
        answers_taken: 4_000,
        ..STATE
    };
    let model = Pubkey::new_from_array([7; 32]);
    assert_eq!(
        told(trusting, &[model]),
        serde_json::json!({"mode": "none", "seen": 7, "run": 0})
    );
}
