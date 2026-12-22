mod node_config;
mod scratch;

use {
    neuron_node::lane::Share,
    node_config::{load, refusal},
};

#[test]
fn check_answers_takes_auto_all_none_and_a_share() {
    let set = |text: &str| {
        load(&format!("[lane]\ncheck_answers = \"{text}\""))
            .unwrap()
            .lane
            .check_answers
    };

    assert_eq!(set("auto"), Share::Auto);
    assert_eq!(set("all"), Share::All);
    assert_eq!(set("none"), Share::None);
    assert_eq!(set("1/20"), Share::Of(1, 20));
    assert_eq!(set("20/20"), Share::Of(20, 20));
}

#[test]
fn check_answers_is_auto_when_the_config_does_not_say() {
    let lane = load("").unwrap().lane;

    assert_eq!(lane.check_answers, Share::Auto);
}

#[test]
fn a_check_answers_share_outside_nothing_to_everything_is_refused() {
    for text in [
        "0/20", "21/20", "1/0", "every", "", "Auto", "1/20 ", "+1/20",
    ] {
        let err = refusal(&format!("[lane]\ncheck_answers = \"{text}\""));

        assert!(
            err.contains("is not auto, all, none or a share such as 1/20"),
            "{text:?}: {err}"
        );
    }
}

#[test]
fn a_node_that_trusts_answers_checks_none_whatever_check_answers_says() {
    let lane = load("[lane]\ncheck_answers = \"all\"\ntrust_answers = true")
        .unwrap()
        .lane;

    assert_eq!(lane.share(), Share::None);
}
