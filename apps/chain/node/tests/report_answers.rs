use neuron_node::follow::{AnswersChecked, AnswersMode};

fn read(said: &str) -> AnswersChecked {
    serde_json::from_str(said).unwrap()
}

#[test]
fn the_answers_of_a_version_2_report_still_read() {
    let answers = read(r#"{"checked":true,"from":7}"#);

    assert_eq!(
        answers,
        AnswersChecked::Whether {
            checked: true,
            from: Some(7),
        }
    );
}

#[test]
fn a_version_4_report_naming_no_model_still_reads_its_count_taken() {
    let answers = read(r#"{"mode":"all","seen":3,"run":3,"taken":2}"#);

    assert_eq!(
        answers,
        AnswersChecked::Counted {
            mode: AnswersMode::All,
            from: None,
            seen: 3,
            run: 3,
            taken: Some(2),
            recorded: vec![],
        }
    );
}
