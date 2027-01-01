mod common;
mod model_chain;

use {
    common::*,
    model_chain::*,
    neuron_node::{date, facts::Facts, models},
    serde_json::{json, Value},
    sha2::{Digest, Sha256},
    solana_pubkey::Pubkey,
    solana_signature::Signature,
    std::{
        path::{Path, PathBuf},
        process::Output,
        str::FromStr,
    },
};

const PRICES: [&str; 4] = ["--read-price", "11", "--write-price", "22"];

fn facts_of(file: &Path) -> String {
    printed(&model(&[Path::new("show"), file, Path::new("--json")]))
}

fn facts_file(name: &str, text: &str) -> PathBuf {
    let path = temp_dir(name).join("facts.json");
    std::fs::write(&path, text).unwrap();
    path
}

fn own_classifier_facts(name: &str) -> Value {
    let (file, _) = own_classifier_model(name);
    serde_json::from_str(&facts_of(&file)).unwrap()
}

fn sent(chain: &Chain, said: &str) -> (Pubkey, Vec<Pubkey>, Vec<u8>) {
    let line = said
        .lines()
        .find(|line| line.starts_with("signature"))
        .unwrap();
    let signature = Signature::from_str(line.split_whitespace().last().unwrap()).unwrap();
    let landed = chain.node.chain().get_transaction(&signature).unwrap();
    let message = &landed.tx.message;
    let [instruction] = &message.instructions[..] else {
        panic!("{:?}", message.instructions)
    };
    let key = |index: u8| message.account_keys[index as usize];
    let accounts = instruction.accounts.iter().map(|&i| key(i)).collect();
    (
        key(instruction.program_id_index),
        accounts,
        instruction.data.clone(),
    )
}

fn without_signature(said: &str) -> Vec<&str> {
    said.lines()
        .filter(|line| !line.starts_with("signature"))
        .collect()
}

fn announce_facts(name: &str, text: &str) -> Output {
    let path = facts_file(name, text);
    let key = path.with_file_name("key.json");
    solana_keypair::write_keypair_file(&alice(), &key).unwrap();
    let key = key.to_str().unwrap();
    model(&[
        "announce",
        "--facts",
        path.to_str().unwrap(),
        "--authority",
        key,
    ])
}

fn refused_facts(name: &str, facts: &Value) -> Output {
    announce_facts(name, &facts.to_string())
}

#[test]
fn a_model_s_facts_are_what_its_file_says_of_itself() {
    let (file, address) = own_classifier_model("facts-shown");
    let blob = std::fs::read(&file).unwrap();

    let facts: Value = serde_json::from_str(&facts_of(&file)).unwrap();

    let text_bytes: usize = (0..300).map(|token| format!("<{token}>").len()).sum();
    let expected = json!({
        "address": address.to_string(),
        "sha256": hex::encode(Sha256::digest(&blob)),
        "length": blob.len(),
        "parts": { "weights": blob.len() - text_bytes, "vocabulary": text_bytes },
        "vocab": 300,
        "context": 64,
        "bigger_models": true,
    });
    assert_eq!(facts, expected);
}

#[test]
fn a_model_the_chain_s_rules_take_needs_no_bigger_models() {
    let Some((file, ..)) = small_model("facts-small") else {
        return;
    };

    let facts: Value = serde_json::from_str(&facts_of(&file)).unwrap();

    assert_eq!(facts["bigger_models"], json!(false));
}

#[test]
fn facts_read_back_are_the_facts_of_the_file() {
    let (file, _) = own_classifier_model("facts-read-back");
    let (model_file, seen, blob) = models::read(&file).unwrap();
    let of_file = Facts::of(model_file, &seen, &blob).unwrap();

    let read_back = Facts::from_json(&of_file.to_json());

    assert_eq!(read_back, Ok(of_file));
}

#[tokio::test(flavor = "multi_thread")]
async fn an_announcement_from_facts_is_the_one_from_the_file_byte_for_byte() {
    let (file, address) = own_classifier_model("facts-same-file");
    let facts = facts_file("facts-same", &facts_of(&file));
    let chain = Chain::run_by_alice("facts-same").await;
    let (file, facts) = (file.to_str().unwrap(), facts.to_str().unwrap());
    let slot = ["--from-slot", "5000"];

    let from_file = [&["announce", file][..], &slot, &PRICES].concat();
    let said_from_file = printed(&chain.send(&alice(), &from_file).await);
    let sent_from_file = sent(&chain, &said_from_file);
    printed(
        &chain
            .send(&alice(), &["retract", &address.to_string()])
            .await,
    );
    let from_facts = [&["announce", "--facts", facts][..], &slot, &PRICES].concat();
    let said_from_facts = printed(&chain.send(&alice(), &from_facts).await);

    assert_eq!(sent(&chain, &said_from_facts), sent_from_file);
    assert_eq!(
        without_signature(&said_from_facts),
        without_signature(&said_from_file)
    );
    assert!(said_from_facts.contains("warning     this file needs the rules for bigger models"));
    assert_eq!(chain.record(&address).unwrap().from_slot, 5_000);
}

#[tokio::test(flavor = "multi_thread")]
async fn from_facts_without_a_slot_it_picks_one_and_warns_before_it_sends() {
    let (file, address) = own_classifier_model("facts-picked-file");
    let facts = facts_file("facts-picked", &facts_of(&file));
    let chain = Chain::run_by_alice("facts-picked").await.every(2).made(100);

    let args = ["announce", "--facts", facts.to_str().unwrap()];
    let said = printed(&chain.send(&alice(), &args).await);

    let record = chain.record(&address).unwrap();
    let read_at = record.from_slot - 1_800;
    let mut at = date::utc(GENESIS + 1 + 2 * read_at as i64 + 3_600);
    at.truncate(16);
    let picked = format!(
        "goes live   from slot {}, about {at} UTC: 1 h 00 min from now at 0.50 slots a second\n",
        record.from_slot
    );
    let warned = format!("warning     this file needs the rules for bigger models, and that chain doesn't have them: it refuses the file at slot {}", record.from_slot);
    assert!(said.contains(&picked), "{said}");
    assert!(said.find(&picked) < said.find(&warned), "{said}");
    assert!(said.find(&warned) < said.find("signature"), "{said}");
}

#[test]
fn facts_that_are_not_json_are_refused() {
    let out = announce_facts("facts-not-json", "address 7x sha256 e201");

    let why = "facts.json: not a model's facts as `neuron-node model show --json` prints them";
    assert_refused(&out, why);
    assert!(out.stdout.is_empty());
}

#[test]
fn facts_missing_a_field_are_refused() {
    let mut facts = own_classifier_facts("facts-missing-file");
    facts.as_object_mut().unwrap().remove("context");

    let out = refused_facts("facts-missing", &facts);

    assert_refused(&out, "not a model's facts");
    assert_refused(&out, "missing field `context`");
}

#[test]
fn facts_with_a_field_nobody_writes_are_refused() {
    let mut facts = own_classifier_facts("facts-unknown-file");
    facts["from_slot"] = json!(5_000);

    let out = refused_facts("facts-unknown", &facts);

    assert_refused(&out, "unknown field `from_slot`");
}

#[test]
fn a_sha256_that_is_not_64_hex_digits_is_refused() {
    let mut facts = own_classifier_facts("facts-short-sha-file");
    let sha256 = facts["sha256"].as_str().unwrap().to_owned();
    facts["sha256"] = json!(&sha256[..62]);

    let out = refused_facts("facts-short-sha", &facts);

    assert_refused(&out, "and a SHA-256 is 64 hex digits");
}

#[test]
fn an_address_that_is_not_the_one_its_sha256_gives_is_refused() {
    let mut facts = own_classifier_facts("facts-address-file");
    let given = facts["address"].as_str().unwrap().to_owned();
    facts["sha256"] = json!(hex::encode([7u8; 32]));

    let out = refused_facts("facts-address", &facts);

    assert_refused(
        &out,
        &format!("its address is {given}, and its sha256 gives"),
    );
}

#[test]
fn parts_that_do_not_add_up_to_the_length_are_refused() {
    let mut facts = own_classifier_facts("facts-sizes-file");
    let length = facts["length"].as_u64().unwrap();
    facts["length"] = json!(length + 1);

    let out = refused_facts("facts-sizes", &facts);

    let why = format!("don't add up to its length of {} bytes", length + 1);
    assert_refused(&out, &why);
}

#[test]
fn a_length_past_the_longest_file_a_chain_takes_is_refused() {
    let mut facts = own_classifier_facts("facts-too-long-file");
    let weights = (64u64 << 30) - facts["parts"]["vocabulary"].as_u64().unwrap() + 1;
    facts["parts"]["weights"] = json!(weights);
    facts["length"] = json!((64u64 << 30) + 1);

    let out = refused_facts("facts-too-long", &facts);

    assert_refused(
        &out,
        "more than the longest file a chain takes, 68719476736",
    );
}

#[test]
fn a_model_is_announced_from_its_file_or_its_facts_and_not_both() {
    let (file, _) = own_classifier_model("facts-both-file");
    let facts = facts_file("facts-both", &facts_of(&file));
    let (file, facts) = (file.to_str().unwrap(), facts.to_str().unwrap());

    let both = model(&[
        "announce",
        file,
        "--facts",
        facts,
        "--authority",
        "key.json",
    ]);
    let neither = model(&["announce", "--authority", "key.json"]);

    assert_eq!(both.status.code(), Some(2), "{}", complaint(&both));
    assert!(
        complaint(&both).contains("cannot be used with"),
        "{}",
        complaint(&both)
    );
    assert_eq!(neither.status.code(), Some(2), "{}", complaint(&neither));
    let missing = "the following required arguments were not provided";
    assert!(
        complaint(&neither).contains(missing),
        "{}",
        complaint(&neither)
    );
    assert!(
        complaint(&neither).contains("--facts"),
        "{}",
        complaint(&neither)
    );
}
