#![allow(dead_code)]

use {
    super::common::*,
    neuron_node::{
        config::{GenesisLane, UpgradesConfig},
        Node, NodeOptions,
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

pub const FROM_SLOT: u64 = 5_000;

pub struct Chain {
    pub node: Arc<Node>,
    rpc: String,
    dir: PathBuf,
    seconds_a_block: i64,
}

impl Chain {
    pub async fn with(name: &str, lane: Option<GenesisLane>) -> Chain {
        let upgrades = lane.as_ref().map_or_else(Default::default, |_| LANE);
        Chain::opened(temp_dir(name), lane, &[upgrades]).await
    }

    pub async fn opened(
        dir: PathBuf,
        lane: Option<GenesisLane>,
        starts: &[UpgradesConfig],
    ) -> Chain {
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

    pub async fn run_by_alice(name: &str) -> Chain {
        Chain::with(name, Some(rules(Some(alice()), 4_096))).await
    }

    pub async fn taking_bigger_models(name: &str, from: Option<u64>) -> Chain {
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

    pub fn every(self, seconds_a_block: i64) -> Chain {
        Chain {
            seconds_a_block,
            ..self
        }
    }

    pub fn block(&self) {
        let slot = self.node.chain().slot() as i64 + 1;
        self.node
            .produce_block(GENESIS + 1 + self.seconds_a_block * slot);
    }

    pub fn made(self, blocks: u64) -> Chain {
        for _ in 0..blocks {
            self.block();
        }
        self
    }

    pub fn slot(&self) -> u64 {
        self.node.chain().slot()
    }

    pub async fn send(&self, key: &Keypair, args: &[&str]) -> Output {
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

    pub async fn announce(&self, key: &Keypair, file: &Path) -> Output {
        let from_slot = FROM_SLOT.to_string();
        let file = file.to_str().unwrap();
        let args = ["announce", file, "--from-slot", &from_slot];
        self.send(key, &args).await
    }

    pub fn record(&self, model: &Pubkey) -> Option<ModelRecord> {
        let account = self.node.chain().rollup.get_account(model)?;
        ModelRecord::of(&account)
    }
}

pub fn rules(authority: Option<Keypair>, max_positions: u64) -> GenesisLane {
    GenesisLane {
        authority: authority.map(|key| key.pubkey().to_string()),
        max_positions,
        ..GenesisLane::default()
    }
}

pub fn model<S: AsRef<std::ffi::OsStr>>(args: &[S]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_neuron-node"))
        .arg("model")
        .args(args)
        .output()
        .unwrap()
}

pub fn printed(out: &Output) -> String {
    assert!(out.status.success(), "{}", complaint(out));
    String::from_utf8(out.stdout.clone()).unwrap()
}

pub fn complaint(out: &Output) -> String {
    String::from_utf8_lossy(&out.stderr).into_owned()
}

#[track_caller]
pub fn assert_refused(out: &Output, why: &str) {
    assert_eq!(out.status.code(), Some(1), "{}", complaint(out));
    assert!(complaint(out).contains(why), "{}", complaint(out));
}

pub fn small_model(name: &str) -> Option<(PathBuf, Vec<u8>, Pubkey)> {
    let blob = stories260k()?;
    let file = temp_dir(name).join("small.nllm");
    std::fs::write(&file, &blob).unwrap();
    let address = model_address(&Sha256::digest(&blob).into());
    Some((file, blob, address))
}

pub fn own_classifier_model(name: &str) -> (PathBuf, Pubkey) {
    let blob = with_its_own_classifier();
    let file = temp_dir(name).join("own.nllm");
    std::fs::write(&file, &blob).unwrap();
    (file, model_address(&Sha256::digest(&blob).into()))
}
