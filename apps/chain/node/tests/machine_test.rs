use {
    common::*,
    neuron_node::write::{kept_models, list_models, Asked, Job, WriteOptions},
    std::process::Output,
    writing_machine::*,
};

mod common;
mod scratch;
mod writing_machine;

async fn models(net: &Net, more: &[&str]) -> Output {
    tokio::process::Command::new(env!("CARGO_BIN_EXE_neuron-node"))
        .args(["models", "--for", &net.url, "--cards", "processor"])
        .arg("--data-dir")
        .arg(net.options(None).data_dir)
        .args(more)
        .output()
        .await
        .unwrap()
}

fn text(shown: &Output) -> String {
    String::from_utf8(shown.stdout.clone()).unwrap()
}

fn said_of(shown: &Output, start: &str) -> Vec<String> {
    let text = text(shown);
    let says = |line: &&str| line.trim_start().starts_with(start);
    text.lines().filter(says).map(String::from).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn the_machine_test_says_what_the_machine_has_and_what_it_can_run() {
    let Some(net) = Net::open().await else { return };

    let shown = models(&net, &[]).await;

    assert!(shown.status.success(), "{shown:?}");
    assert!(
        text(&shown).starts_with("This machine\n    card"),
        "{}",
        text(&shown)
    );
    assert_eq!(said_of(&shown, "memory: ").len(), 3);
    assert_eq!(said_of(&shown, "sealed: no.").len(), 1);
    assert_eq!(
        said_of(&shown, "writes answers: "),
        ["    writes answers: yes", "    writes answers: yes"]
    );
    assert_eq!(
        said_of(&shown, "checks the chain, on the processor: yes").len(),
        2
    );
    assert!(said_of(&shown, "private questions").is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn the_models_a_machine_checks_are_chosen_apart_from_those_it_writes_with() {
    let Some(net) = Net::open().await else { return };
    let data_dir = net.options(None).data_dir;

    let chosen = models(
        &net,
        &["--job", "check", "--choose", &second_model().to_string()],
    )
    .await;

    assert!(chosen.status.success(), "{chosen:?}");
    let heading = format!("{}  ", second_model());
    let second = said_of(&chosen, &heading);
    assert!(second[0].ends_with(" MB  checked"), "{second:?}");
    assert_eq!(
        kept_models(&data_dir, Job::Check).unwrap(),
        Some(vec![second_model()])
    );
    assert_eq!(kept_models(&data_dir, Job::Write).unwrap(), None);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_job_shows_only_the_models_that_fit_this_machine_for_it() {
    let Some(net) = Net::open().await else { return };
    let cramped = WriteOptions {
        fake_free_memory: Some(1),
        ..net.options(None)
    };
    let for_checking = Asked {
        jobs: vec![Job::Check],
        choose: None,
    };

    let all = list_models(&cramped, &Asked::default()).await.unwrap();
    let fitting = list_models(&cramped, &for_checking).await.unwrap();

    assert_eq!(all.models.len(), 2);
    assert!(all
        .models
        .iter()
        .all(|m| !m.can(Job::Write) && !m.can(Job::Check)));
    assert!(fitting.models.is_empty());
    assert_eq!(fitting.left_out, 2);
    let said = fitting.lines().join("\n");
    assert!(
        said.contains("2 more don't fit this machine for that job"),
        "{said}"
    );
}
