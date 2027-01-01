mod common;

use {
    common::*,
    neuron_node::{
        config::{GenesisLane, UpgradesConfig},
        date,
        genesis::Genesis,
        models, Node, NodeOptions,
    },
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
    seconds_a_block: i64,
}

impl Chain {
    async fn with(name: &str, lane: Option<GenesisLane>) -> Chain {
        let upgrades = lane.as_ref().map_or_else(Default::default, |_| LANE);
        Chain::opened(temp_dir(name), lane, &[upgrades]).await
    }

    async fn opened(dir: PathBuf, lane: Option<GenesisLane>, starts: &[UpgradesConfig]) -> Chain {
        let mut genesis = genesis_config(&dir);
        genesis.lane = lane;
        let open = |upgrades: &UpgradesConfig| {
            let options = NodeOptions {
                upgrades: *upgrades,
                ..options(&dir)
            };
            Node::open(options, Some(&genesis), Some(faucet())).unwrap()
        };
        let (last, earlier) = starts.split_last().unwrap();
        for upgrades in earlier {
            open(upgrades).produce_block(GENESIS + 1);
        }
        let node = Arc::new(open(last));
        let rpc = format!("http://{}", serve(node.clone()).await);
        Chain {
            node,
            rpc,
            dir,
            seconds_a_block: 0,
        }
    }

    async fn run_by_alice(name: &str) -> Chain {
        Chain::with(name, Some(rules(Some(alice()), 4_096))).await
    }

    async fn taking_bigger_models(name: &str, from: Option<u64>) -> Chain {
        let bigger = UpgradesConfig {
            bigger_models: true,
            bigger_models_from: from,
            ..LANE
        };
        let starts = match from {
            Some(_) => vec![LANE, bigger],
            None => vec![bigger],
        };
        Chain::opened(temp_dir(name), Some(rules(Some(alice()), 4_096)), &starts).await
    }

    fn every(self, seconds_a_block: i64) -> Chain {
        Chain {
            seconds_a_block,
            ..self
        }
    }

    fn block(&self) {
        let slot = self.node.chain().slot() as i64 + 1;
        self.node
            .produce_block(GENESIS + 1 + self.seconds_a_block * slot);
    }

    fn made(self, blocks: u64) -> Chain {
        for _ in 0..blocks {
            self.block();
        }
        self
    }

    fn slot(&self) -> u64 {
        self.node.chain().slot()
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
                self.block();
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

fn own_classifier_model(name: &str) -> (PathBuf, Pubkey) {
    let blob = with_its_own_classifier();
    let file = temp_dir(name).join("own.nllm");
    std::fs::write(&file, &blob).unwrap();
    (file, model_address(&Sha256::digest(&blob).into()))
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
