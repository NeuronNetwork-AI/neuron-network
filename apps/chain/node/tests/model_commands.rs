mod common;

use {
    common::*,
    neuron_node::{config::GenesisLane, genesis::Genesis, models, Node, NodeOptions},
    neuron_sequencer::added::{model_address, ModelRecord},
    sha2::{Digest, Sha256},
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    std::{
        path::{Path, PathBuf},
        process::{Command, Output},
        sync::Arc,
        time::Duration,
    },
};

const FROM_SLOT: u64 = 5_000;

struct Chain {
    node: Arc<Node>,
    rpc: String,
    dir: PathBuf,
}

impl Chain {
    async fn with(name: &str, lane: Option<GenesisLane>) -> Chain {
        let dir = temp_dir(name);
        let mut genesis = genesis_config(&dir);
        let upgrades = lane.as_ref().map_or_else(Default::default, |_| LANE);
        genesis.lane = lane;
        let options = NodeOptions {
            upgrades,
            ..options(&dir)
        };
        let node = Arc::new(Node::open(options, Some(&genesis), Some(faucet())).unwrap());
        let rpc = format!("http://{}", serve(node.clone()).await);
        Chain { node, rpc, dir }
    }

    async fn run_by_alice(name: &str) -> Chain {
        Chain::with(name, Some(rules(Some(alice()), 4_096))).await
    }

    async fn send(&self, key: &Keypair, args: &[&str]) -> Output {
        let key_file = self.dir.join("key.json");
        solana_keypair::write_keypair_file(key, &key_file).unwrap();
        let mut args: Vec<String> = args.iter().map(|arg| arg.to_string()).collect();
        args.extend(["--authority".into(), key_file.display().to_string()]);
        args.extend(["--rpc".into(), self.rpc.clone()]);
        let command = tokio::task::spawn_blocking(move || model(&args));
        let blocks = async {
            loop {
                self.node.produce_block(GENESIS + 1);
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        };
        tokio::select! {
            out = command => out.unwrap(),
            () = blocks => unreachable!(),
        }
    }

    async fn announce(&self, key: &Keypair, file: &Path) -> Output {
        let from_slot = FROM_SLOT.to_string();
        let file = file.to_str().unwrap();
        let args = ["announce", file, "--from-slot", &from_slot];
        self.send(key, &args).await
    }

    fn record(&self, model: &Pubkey) -> Option<ModelRecord> {
        let account = self.node.chain().rollup.get_account(model)?;
        ModelRecord::of(&account)
    }
}

fn rules(authority: Option<Keypair>, max_positions: u64) -> GenesisLane {
    GenesisLane {
        authority: authority.map(|key| key.pubkey().to_string()),
        max_positions,
        ..GenesisLane::default()
    }
}

fn model<S: AsRef<std::ffi::OsStr>>(args: &[S]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_neuron-node"))
        .arg("model")
        .args(args)
        .output()
        .unwrap()
}

fn printed(out: &Output) -> String {
    assert!(out.status.success(), "{}", complaint(out));
    String::from_utf8(out.stdout.clone()).unwrap()
}

fn complaint(out: &Output) -> String {
    String::from_utf8_lossy(&out.stderr).into_owned()
}

#[track_caller]
fn assert_refused(out: &Output, why: &str) {
    assert_eq!(out.status.code(), Some(1), "{}", complaint(out));
    assert!(complaint(out).contains(why), "{}", complaint(out));
}

fn small_model(name: &str) -> Option<(PathBuf, Vec<u8>, Pubkey)> {
    let blob = stories260k()?;
    let file = temp_dir(name).join("small.nllm");
    std::fs::write(&file, &blob).unwrap();
    let address = model_address(&Sha256::digest(&blob).into());
    Some((file, blob, address))
}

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
