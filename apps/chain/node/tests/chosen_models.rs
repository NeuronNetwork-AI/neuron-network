use {
    common::*,
    neuron_node::{
        disk::RESERVE,
        write::{NoneChosen, WriteOptions, Writer},
    },
    solana_signer::Signer,
    std::collections::BTreeSet,
    writing_machine::*,
};

mod common;
mod scratch;
mod writing_machine;

const CHOICE: &str = "chosen-models.json";

fn started_again(options: &WriteOptions) -> WriteOptions {
    WriteOptions {
        models: None,
        ..options.clone()
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_new_machine_with_no_choice_downloads_no_model_and_stops() {
    let Some(net) = Net::open().await else { return };
    let options = net.options(None);

    let stopped = Writer::open(&options).await.err().expect("it starts");

    assert!(stopped.is::<NoneChosen>(), "{stopped:#}");
    assert!(!options.data_dir.join("models").exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn only_the_chosen_models_are_downloaded_and_the_choice_is_kept_for_the_next_start() {
    let Some(net) = Net::open().await else { return };
    let options = net.options(Some(vec![second_model()]));

    assert_eq!(serves(&options).await, [second_model()]);
    assert_eq!(serves(&started_again(&options)).await, [second_model()]);

    assert_eq!(net.files_of(&options).await, [second_model()]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_from_before_choices_goes_on_with_the_models_it_holds() {
    let Some(net) = Net::open().await else { return };
    let options = net.options(None);
    net.leave_what_an_older_machine_downloaded();
    let both = [lane_model(), second_model()];

    assert_eq!(serves(&options).await, both);
    let later = net.add_a_model().await;
    net.leave_what_an_older_machine_downloaded();
    assert!(net.files_of(&options).await.contains(&later));

    assert_eq!(serves(&options).await, both);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_from_before_choices_started_with_a_list_keeps_that_list() {
    let Some(net) = Net::open().await else { return };
    net.leave_what_an_older_machine_downloaded();
    let options = net.options(Some(vec![lane_model()]));

    assert_eq!(serves(&options).await, [lane_model()]);
    assert_eq!(serves(&started_again(&options)).await, [lane_model()]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_from_before_choices_keeps_a_model_that_did_not_fit_on_that_one_start() {
    let (Some(small), Some(big)) = (stories260k(), stories15m()) else {
        return;
    };
    let too_little = big.len() as u64 / 2;
    let net = Net::open_with(small, big).await;
    net.leave_what_an_older_machine_downloaded();
    let cramped = WriteOptions {
        fake_free_memory: Some(too_little),
        ..net.options(None)
    };

    assert_eq!(serves(&cramped).await, [lane_model()]);
    assert_eq!(
        serves(&net.options(None)).await,
        [lane_model(), second_model()]
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_download_cut_off_before_takes_no_room_from_the_next_one() {
    let Some(net) = Net::open().await else { return };
    let size = net.blob.len() as u64;
    let options = WriteOptions {
        fake_disk: Some(RESERVE + size),
        ..net.options(Some(vec![lane_model()]))
    };
    let models = options.data_dir.join("models");
    std::fs::create_dir_all(&models).unwrap();
    for left in ["nllm.new.part", "nllm.new"] {
        let name = format!("{}.{left}", lane_model());
        std::fs::write(models.join(name), &net.blob[..1_000]).unwrap();
    }

    assert_eq!(serves(&options).await, [lane_model()]);

    assert_eq!(std::fs::read_dir(&models).unwrap().count(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_model_the_chain_adds_is_never_downloaded_until_it_is_chosen() {
    let Some(net) = Net::open().await else { return };
    let options = net.options(Some(vec![lane_model()]));
    assert_eq!(serves(&options).await, [lane_model()]);
    let later = net.add_a_model().await;

    for _ in 0..2 {
        let writer = Writer::open(&started_again(&options)).await.unwrap();
        let left_out: BTreeSet<_> = writer.left_out().iter().map(|m| m.model).collect();
        assert_eq!(writer.models(), [lane_model()]);
        assert_eq!(left_out, BTreeSet::from([second_model(), later]));
    }
    assert_eq!(net.files_of(&options).await, [lane_model()]);

    let chosen = net.options(Some(vec![lane_model(), later]));
    let served = BTreeSet::from_iter(serves(&chosen).await);
    assert_eq!(served, BTreeSet::from([lane_model(), later]));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_download_allowance_covers_all_chosen_models_together() {
    let Some(net) = Net::open().await else { return };
    let size = net.blob.len() as u64;
    let enough_for = |bytes: u64| WriteOptions {
        max_download_bytes: bytes,
        ..net.options(Some(vec![lane_model(), second_model()]))
    };

    assert_eq!(serves(&enough_for(2 * size - 1)).await, [lane_model()]);
    assert_eq!(serves(&enough_for(2 * size - 1)).await, [lane_model()]);
    assert_eq!(net.files_of(&net.options(None)).await, [lane_model()]);

    let both = [lane_model(), second_model()];
    assert_eq!(serves(&enough_for(2 * size)).await, both);
    assert_eq!(serves(&enough_for(1)).await, both);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_model_the_disk_has_no_room_for_is_left_out_and_the_others_are_served() {
    let Some(net) = Net::open().await else { return };
    let size = net.blob.len() as u64;
    let with_free = |bytes: u64| WriteOptions {
        fake_disk: Some(size + bytes),
        ..net.options(Some(vec![lane_model(), second_model()]))
    };
    assert_eq!(
        serves(&net.options(Some(vec![lane_model()]))).await,
        [lane_model()]
    );

    assert_eq!(serves(&with_free(RESERVE + size - 1)).await, [lane_model()]);
    assert_eq!(
        serves(&with_free(RESERVE + size)).await,
        [lane_model(), second_model()]
    );
}

#[cfg(unix)]
#[tokio::test(flavor = "multi_thread")]
async fn room_is_measured_on_the_disk_the_models_folder_is_on() {
    let Some(net) = Net::open().await else { return };
    let options = net.options(Some(vec![lane_model()]));
    let without_room = if cfg!(target_os = "macos") {
        "/dev"
    } else {
        "/sys"
    };
    std::fs::create_dir_all(&options.data_dir).unwrap();
    std::os::unix::fs::symlink(without_room, options.data_dir.join("models")).unwrap();

    let said = refusal(&options).await;

    assert!(said.contains("and the disk has 0.0 GB free"), "{said}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_that_can_serve_none_of_its_models_says_why_for_each() {
    let Some(net) = Net::open().await else { return };
    let options = WriteOptions {
        fake_disk: Some(RESERVE),
        ..net.options(Some(vec![second_model()]))
    };

    let said = refusal(&options).await;

    let name = format!("none of the models chosen for this machine runs on it: model {} isn't offered: its file is ", second_model());
    assert!(said.starts_with(&name), "{said}");
    assert!(
        said.ends_with("GB, and the disk has 2.1 GB free, of which 2.1 GB stay free"),
        "{said}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chosen_model_the_chain_no_longer_has_is_passed_over() {
    let Some(net) = Net::open().await else { return };
    let options = net.options(None);
    let gone = keypair(99).pubkey();
    let kept = format!(r#"{{"models":["{gone}","{}"]}}"#, lane_model());
    std::fs::create_dir_all(&options.data_dir).unwrap();
    std::fs::write(options.data_dir.join(CHOICE), &kept).unwrap();

    assert_eq!(serves(&options).await, [lane_model()]);

    let after = std::fs::read_to_string(options.data_dir.join(CHOICE)).unwrap();
    assert_eq!(after, kept);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_start_command_that_still_names_a_model_the_chain_dropped_serves_the_others() {
    let Some(net) = Net::open().await else { return };
    let gone = keypair(99).pubkey();
    let options = net.options(Some(vec![gone, lane_model()]));
    std::fs::create_dir_all(&options.data_dir).unwrap();
    let kept = format!(r#"{{"models":["{gone}","{}"]}}"#, lane_model());
    std::fs::write(options.data_dir.join(CHOICE), kept).unwrap();

    assert_eq!(serves(&options).await, [lane_model()]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_list_replaces_a_damaged_choice() {
    let Some(net) = Net::open().await else { return };
    let options = net.options(Some(vec![lane_model()]));
    std::fs::create_dir_all(&options.data_dir).unwrap();
    std::fs::write(options.data_dir.join(CHOICE), "{").unwrap();

    assert_eq!(serves(&options).await, [lane_model()]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_damaged_choice_stops_the_machine_and_names_the_file() {
    let Some(net) = Net::open().await else { return };
    let options = net.options(None);
    net.leave_what_an_older_machine_downloaded();
    for damaged in ["{\"models\":[", r#"{"models":["not a model"]}"#] {
        std::fs::write(options.data_dir.join(CHOICE), damaged).unwrap();
        let said = refusal(&options).await;
        assert!(said.contains(CHOICE), "{said}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_list_the_chain_does_not_have_changes_no_choice() {
    let Some(net) = Net::open().await else { return };
    let options = net.options(Some(vec![lane_model()]));
    assert_eq!(serves(&options).await, [lane_model()]);

    let nowhere = keypair(99).pubkey();
    let said = refusal(&net.options(Some(vec![second_model(), nowhere]))).await;

    assert!(
        said.starts_with(&format!("not models of this chain: {nowhere} ")),
        "{said}"
    );
    assert_eq!(serves(&started_again(&options)).await, [lane_model()]);
}
