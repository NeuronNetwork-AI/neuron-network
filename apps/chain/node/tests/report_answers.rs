use neuron_node::follow::{AnswersChecked, AnswersMode};

fn read(said: &str) -> AnswersChecked {
    serde_json::from_str(said).unwrap()
}

#[test]
fn answers_taken_from_no_model_named_now_still_read() {
    let answers = read(r#"{"mode":"all","seen":3,"run":3,"taken":2}"#);

    assert_eq!(
        answers,
        AnswersChecked {
            mode: AnswersMode::All,
            from: None,
            seen: 3,
            run: 3,
            taken: Some(2),
            recorded: vec![],
        }
    );
}
