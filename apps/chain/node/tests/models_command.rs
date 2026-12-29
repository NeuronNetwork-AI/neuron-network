use {
    common::*,
    neuron_node::{
        config::LaneConfig,
        follow::{FollowOptions, Follower},
    },
    std::process::Output,
    writing_machine::*,
};

mod common;
mod scratch;
mod writing_machine;

async fn run(net: &Net, command: &str, more: &[&str]) -> Output {
    tokio::process::Command::new(env!("CARGO_BIN_EXE_neuron-node"))
        .args([
            command,
            "--for",
            &net.url,
            "--cards",
            "processor",
            "--data-dir",
        ])
        .arg(net.options(None).data_dir)
        .args(more)
        .output()
        .await
        .unwrap()
}

fn headings(shown: &Output) -> Vec<String> {
    let text = String::from_utf8(shown.stdout.clone()).unwrap();
    let is_heading = |line: &&str| !line.starts_with(' ') && line.contains(" MB");
    text.lines().filter(is_heading).map(String::from).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn the_models_command_shows_the_chains_models_and_changes_the_choice() {
    let Some(net) = Net::open().await else { return };
    let size = format!("{:.1} MB", net.blob.len() as f64 / 1e6);
    let (first, second) = (lane_model(), second_model());

    let shown = run(&net, "models", &[]).await;
    assert!(shown.status.success(), "{shown:?}");
    assert_eq!(
        headings(&shown),
        [format!("{first}  {size}"), format!("{second}  {size}")]
    );

    let changed = run(&net, "models", &["--choose", &second.to_string()]).await;
    assert!(changed.status.success(), "{changed:?}");
    let listed = run(
        &net,
        "write",
        &["--list-models", "--models", &first.to_string()],
    )
    .await;
    let want = [
        format!("{first}  {size}"),
        format!("{second}  {size}  chosen"),
    ];
    assert_eq!(headings(&changed), want);
    assert_eq!(headings(&listed), want);

    assert!(net.files_of(&net.options(None)).await.is_empty());
    assert_eq!(serves(&net.options(None)).await, [second]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_new_machine_started_with_no_choice_shows_the_models_and_how_to_choose() {
    let Some(net) = Net::open().await else { return };

    let stopped = run(&net, "write", &[]).await;

    let said = String::from_utf8(stopped.stderr.clone()).unwrap();
    assert_eq!(stopped.status.code(), Some(1), "{said}");
    assert_eq!(headings(&stopped).len(), 2);
    assert!(
        said.contains("Choose with --models and their addresses"),
        "{said}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_writing_machines_folder_can_follow_the_chain_afterwards() {
    let Some(net) = Net::open().await else { return };
    let options = net.options(Some(vec![lane_model()]));
    assert_eq!(serves(&options).await, [lane_model()]);

    let follower = Follower::open(&FollowOptions {
        from: net.url.clone(),
        token: None,
        data_dir: options.data_dir.clone(),
        key: None,
        solana: None,
        report: None,
        max_download_bytes: 1 << 30,
        accept_upgrades: false,
        storage: toml::from_str("").unwrap(),
        tx_history_slots: None,
        lane: LaneConfig::default(),
        rpc: Default::default(),
    })
    .await;

    if let Err(e) = follower {
        panic!("{e:#}");
    }
    assert_eq!(net.files_of(&options).await, [lane_model(), second_model()]);
}

fn told_to_delete(shown: &Output) -> Vec<String> {
    let text = String::from_utf8(shown.stdout.clone()).unwrap();
    let is_note = |line: &&str| line.contains("delete");
    text.lines().filter(is_note).map(String::from).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_is_only_called_unused_once_nothing_here_needs_it() {
    let Some(net) = Net::open().await else { return };
    let (kept, dropped) = (lane_model(), second_model());
    let options = net.options(Some(vec![kept, dropped]));
    assert_eq!(serves(&options).await, [kept, dropped]);
    std::fs::remove_file(options.data_dir.join("chosen-models.json")).unwrap();

    let undecided = run(&net, "models", &[]).await;
    assert!(undecided.status.success(), "{undecided:?}");
    assert!(told_to_delete(&undecided).is_empty(), "{undecided:?}");

    let decided = run(&net, "models", &["--choose", &kept.to_string()]).await;
    let file = options.data_dir.join(format!("models/{dropped}.nllm"));
    assert!(file.is_file());
    assert_eq!(
        told_to_delete(&decided),
        [format!(
            "    not chosen, and its file still takes room: delete {} to free it",
            file.display()
        )]
    );
    std::fs::write(options.data_dir.join("operator.json"), "{}").unwrap();
    let shared_with_a_following_node = run(&net, "models", &[]).await;
    assert!(shared_with_a_following_node.status.success());
    assert!(told_to_delete(&shared_with_a_following_node).is_empty());
}
