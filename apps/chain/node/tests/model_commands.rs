mod common;
mod model_chain;

use {
    common::*,
    model_chain::*,
    neuron_node::{date, genesis::Genesis, models},
    sha2::{Digest, Sha256},
    solana_signer::Signer,
    std::path::Path,
};

#[tokio::test(flavor = "multi_thread")]
async fn a_model_is_announced_with_its_prices_and_slot_and_can_be_taken_back() {
    let Some((file, _, address)) = small_model("announce-file") else {
        return;
    };
    let chain = Chain::run_by_alice("announce").await;
    let file = file.to_str().unwrap();
    let prices = ["--read-price", "11", "--write-price", "22"];

    let args = [&["announce", file, "--from-slot", "5000"][..], &prices].concat();
    let said = printed(&chain.send(&alice(), &args).await);

    let last = "announced   from slot 5000, at 11 lamports a word read and 22 a word written\n";
    assert!(said.ends_with(last), "{said}");
    let record = chain.record(&address).unwrap();
    let kept = (
        record.live,
        record.from_slot,
        record.read_price,
        record.write_price,
    );
    assert_eq!(kept, (false, 5_000, 11, 22));

    let args = ["retract", &address.to_string()];
    let said = printed(&chain.send(&alice(), &args).await);

    assert!(
        said.ends_with(&format!("taken back  {address}\n")),
        "{said}"
    );
    assert!(chain.record(&address).is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_key_that_does_not_add_models_is_told_which_one_does() {
    let Some((file, _, address)) = small_model("announce-wrong-key-file") else {
        return;
    };
    let chain = Chain::run_by_alice("announce-wrong-key").await;

    let out = chain.announce(&faucet(), &file).await;

    let (adds, given) = (alice().pubkey(), faucet().pubkey());
    let why =
        format!("the key that adds models to that chain is {adds}, and --authority is {given}");
    assert_refused(&out, &why);
    assert!(chain.record(&address).is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chain_that_takes_no_models_is_said_to_take_none() {
    let Some((file, ..)) = small_model("announce-no-models-file") else {
        return;
    };
    let laneless = Chain::with("announce-no-lane", None).await;
    let closed = Chain::with("announce-no-key", Some(rules(None, 4_096))).await;

    let without_lane = laneless.announce(&alice(), &file).await;
    let without_key = closed.announce(&alice(), &file).await;

    assert_refused(&without_lane, "that chain doesn't have the model lane yet");
    assert_refused(&without_key, "no key can add models to that chain");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_model_that_could_never_go_live_is_not_announced() {
    let Some((file, _, address)) = small_model("announce-too-long-file") else {
        return;
    };
    let chain = Chain::with("announce-too-long", Some(rules(Some(alice()), 100))).await;

    let out = chain.announce(&alice(), &file).await;

    let why =
        "its context of 512 tokens is more than one block's answers may hold on that chain (100)";
    assert_refused(&out, why);
    assert!(chain.record(&address).is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn without_a_slot_it_picks_one_an_hour_ahead_at_the_chain_s_pace_and_says_when() {
    let Some((file, _, address)) = small_model("announce-picked-file") else {
        return;
    };
    let chain = Chain::run_by_alice("announce-picked")
        .await
        .every(2)
        .made(100);
    let before = chain.slot();

    let said = printed(
        &chain
            .send(&alice(), &["announce", file.to_str().unwrap()])
            .await,
    );

    let record = chain.record(&address).unwrap();
    let read_at = record.from_slot - 1_800;
    assert!(
        (before..=record.announced_slot).contains(&read_at),
        "picked {} with the tip between {before} and {}",
        record.from_slot,
        record.announced_slot
    );
    let mut at = date::utc(GENESIS + 1 + 2 * read_at as i64 + 3_600);
    at.truncate(16);
    let picked = format!(
        "goes live   from slot {}, about {at} UTC: 1 h 00 min from now at 0.50 slots a second\n",
        record.from_slot
    );
    let announced = format!("announced   from slot {}, ", record.from_slot);
    assert!(said.contains(&picked), "{said}");
    assert!(said.find(&picked) < said.find("signature"), "{said}");
    assert!(said.contains(&announced), "{said}");
}

#[tokio::test(flavor = "multi_thread")]
async fn without_a_slot_a_chain_whose_pace_cannot_be_told_is_refused() {
    let Some((file, _, address)) = small_model("announce-no-pace-file") else {
        return;
    };
    let chain = Chain::run_by_alice("announce-no-pace").await.made(20);

    let out = chain
        .send(&alice(), &["announce", file.to_str().unwrap()])
        .await;

    assert_refused(
        &out,
        "can't tell how fast that chain makes blocks, so no slot was picked: its blocks from slot",
    );
    assert_refused(&out, "too short a time to tell. Give one with --from-slot");
    assert!(chain.record(&address).is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_slot_given_is_used_as_it_is_without_the_chain_s_pace() {
    let Some((file, _, address)) = small_model("announce-given-file") else {
        return;
    };
    let chain = Chain::run_by_alice("announce-given").await.made(20);

    let said = printed(&chain.announce(&alice(), &file).await);

    assert_eq!(chain.record(&address).unwrap().from_slot, FROM_SLOT);
    assert!(!said.contains("goes live"), "{said}");
    assert!(!said.contains("warning"), "{said}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_the_chain_refuses_at_its_slot_is_announced_with_a_warning_first() {
    let (file, address) = own_classifier_model("announce-ahead-of-rules-file");
    let without = Chain::run_by_alice("announce-ahead-of-rules").await;
    let later = Chain::taking_bigger_models("announce-before-rules", Some(9_000)).await;

    let said_without = printed(&without.announce(&alice(), &file).await);
    let said_later = printed(&later.announce(&alice(), &file).await);

    let needs = "warning     this file needs the rules for bigger models, and that chain";
    let without_them = format!("{needs} doesn't have them: it refuses the file at slot 5000, and the model waits until the chain takes them on ([upgrades] bigger_models)\n");
    let before_them = format!("{needs} takes them on at slot 9000: it refuses the file at slot 5000, so the model goes live from slot 9000 at the earliest\n");
    assert!(said_without.contains(&without_them), "{said_without}");
    assert!(said_later.contains(&before_them), "{said_later}");
    for said in [&said_without, &said_later] {
        assert!(said.find(needs) < said.find("signature"), "{said}");
    }
    assert_eq!(without.record(&address).unwrap().from_slot, FROM_SLOT);
    assert_eq!(later.record(&address).unwrap().from_slot, FROM_SLOT);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_the_chain_takes_at_its_slot_gets_no_warning() {
    let (file, address) = own_classifier_model("announce-within-rules-file");
    let chain = Chain::taking_bigger_models("announce-within-rules", None).await;

    let said = printed(&chain.announce(&alice(), &file).await);

    assert!(!said.contains("warning"), "{said}");
    assert_eq!(chain.record(&address).unwrap().from_slot, FROM_SLOT);
}

#[test]
fn taking_back_something_that_is_no_address_is_refused() {
    let dir = temp_dir("retract-no-address");
    let key = dir.join("key.json");
    solana_keypair::write_keypair_file(&alice(), &key).unwrap();

    let out = model(&["retract", "stories", "--authority", key.to_str().unwrap()]);

    assert_refused(&out, "stories isn't an address");
}

#[test]
fn a_model_file_is_shown_with_its_address_hash_and_shape() {
    let Some((file, blob, address)) = small_model("show") else {
        return;
    };

    let said = printed(&model(&[Path::new("show"), &file]));

    let sha256 = hex::encode(Sha256::digest(&blob));
    let expected = format!(
        "address     {address}\nsha256      {sha256}\nsize        313751 bytes (0.3 MB)\n\
         vocabulary  512 tokens\ncontext     512 tokens\n"
    );
    assert_eq!(said, expected);
}

#[test]
fn a_file_that_is_no_model_is_named_and_refused() {
    let file = temp_dir("show-no-model").join("letter.nllm");
    std::fs::write(&file, b"dear reader").unwrap();

    let out = model(&[Path::new("show"), &file]);

    assert_refused(&out, "letter.nllm");
    assert!(out.stdout.is_empty());
}

#[test]
fn a_model_is_placed_whole_where_a_node_with_that_data_dir_looks() {
    let Some((file, blob, address)) = small_model("place-file") else {
        return;
    };
    let dir = temp_dir("place");
    drop(open_node(&dir));
    let data_dir = dir.join("data");

    let args = [
        Path::new("place"),
        &file,
        Path::new("--data-dir"),
        &data_dir,
    ];
    let said = printed(&model(&args));

    let at = models::path(&data_dir, &address);
    assert!(
        said.ends_with(&format!("placed at   {}\n", at.display())),
        "{said}"
    );
    assert_eq!(std::fs::read(&at).unwrap(), blob);
}

#[test]
fn a_model_is_not_placed_in_a_folder_that_holds_no_chain() {
    let Some((file, ..)) = small_model("place-nowhere-file") else {
        return;
    };
    let folder = temp_dir("place-nowhere");
    assert!(!Genesis::path(&folder).exists());

    let args = [Path::new("place"), &file, Path::new("--data-dir"), &folder];
    let out = model(&args);

    assert_refused(&out, "isn't a chain's data dir: it has no genesis.json");
    assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 0);
}
