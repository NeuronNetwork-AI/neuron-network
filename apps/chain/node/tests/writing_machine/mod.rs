#![allow(dead_code)]

use {
    super::{common::*, scratch::Scratch},
    neuron_node::{
        config::{GenesisLane, LaneConfig, OutsideConfig},
        models,
        write::{chain_models, WriteOptions, Writer},
        Node, NodeOptions,
    },
    neuron_sequencer::{
        added::{model_address, Announcement},
        lane::instruction,
    },
    sha2::{Digest, Sha256},
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_transaction::Transaction,
    std::{path::PathBuf, sync::Arc},
};

pub struct Net {
    pub dir: Scratch,
    pub url: String,
    pub blob: Vec<u8>,
    node: Arc<Node>,
}

pub fn second_model() -> Pubkey {
    keypair(60).pubkey()
}

impl Net {
    pub async fn open() -> Option<Net> {
        let blob = stories260k()?;
        Some(Net::open_with(blob.clone(), blob).await)
    }

    pub async fn open_with(blob: Vec<u8>, second: Vec<u8>) -> Net {
        let dir = Scratch::new();
        let path = dir.path().to_path_buf();
        let rules = GenesisLane {
            authority: Some(alice().pubkey().to_string()),
            ..GenesisLane::default()
        };
        let mut config = lane_genesis_config(&path, &blob, rules);
        let mut added = config.models[0].clone();
        added.path = path.join("second.nllm");
        added.address = second_model().to_string();
        std::fs::write(&added.path, second).unwrap();
        config.models.push(added);
        let outside: OutsideConfig = toml::from_str("open = true").unwrap();
        let node_options = NodeOptions {
            upgrades: LANE,
            lane: LaneConfig {
                outside: Some(outside),
                ..Default::default()
            },
            ..options(&path)
        };
        let node = Arc::new(Node::open(node_options, Some(&config), Some(faucet())).unwrap());
        node.produce_block(GENESIS + 1);
        let url = format!("http://{}", serve(node.clone()).await);
        Net {
            dir,
            url,
            blob,
            node,
        }
    }

    pub fn options(&self, models: Option<Vec<Pubkey>>) -> WriteOptions {
        WriteOptions {
            from: self.url.clone(),
            token: None,
            data_dir: self.dir.path().join("writer"),
            key: None,
            max_download_bytes: 1 << 30,
            lane: LaneConfig {
                cards: Some("processor".into()),
                ..Default::default()
            },
            models,
            fake_free_memory: None,
            fake_cards_memory: None,
            fake_disk: None,
            fake_card: None,
        }
    }

    pub fn leave_what_an_older_machine_downloaded(&self) {
        let (from, to) = (self.dir.path().join("data"), self.options(None).data_dir);
        std::fs::create_dir_all(to.join("models")).unwrap();
        std::fs::copy(from.join("genesis.json"), to.join("genesis.json")).unwrap();
        for file in std::fs::read_dir(from.join("models")).unwrap() {
            let file = file.unwrap();
            std::fs::copy(file.path(), to.join("models").join(file.file_name())).unwrap();
        }
    }

    pub async fn add_a_model(&self) -> Pubkey {
        let mut file = self.blob.clone();
        let middle = file.len() / 2;
        file[middle] ^= 4;
        let announcement = Announcement {
            sha256: Sha256::digest(&file).into(),
            length: file.len() as u64,
            read_price: READ_PRICE,
            write_price: WRITE_PRICE,
            from_slot: 3,
        };
        let model = model_address(&announcement.sha256);
        std::fs::write(models::path(self.node.data_dir(), &model), file).unwrap();
        let blockhash = self.node.chain().rollup.latest_blockhash();
        let announced = instruction::announce(&alice().pubkey(), &announcement);
        let tx = Transaction::new_signed_with_payer(
            &[announced],
            Some(&alice().pubkey()),
            &[&alice()],
            blockhash,
        );
        self.node.submit(tx).unwrap();
        self.until_live(model).await;
        model
    }

    async fn until_live(&self, model: Pubkey) {
        for second in 2..200 {
            self.node.produce_block(GENESIS + second);
            let live = chain_models(&self.options(None)).await.unwrap();
            if live.iter().any(|m| m.model == model) {
                return;
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        panic!("model {model} never went live");
    }

    pub async fn files_of(&self, options: &WriteOptions) -> Vec<Pubkey> {
        let live = chain_models(options).await.unwrap();
        let is_here =
            |path: &String| -> bool { PathBuf::from(&options.data_dir).join(path).exists() };
        live.iter()
            .filter(|m| is_here(&m.path))
            .map(|m| m.model)
            .collect()
    }
}

pub async fn serves(options: &WriteOptions) -> Vec<Pubkey> {
    Writer::open(options).await.unwrap().models().to_vec()
}

pub async fn refusal(options: &WriteOptions) -> String {
    format!(
        "{:#}",
        Writer::open(options).await.err().expect("it starts")
    )
}
