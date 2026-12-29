use {
    common::*,
    neuron_node::{
        config::{GenesisLane, LaneConfig, OutsideConfig},
        lane::card_reference,
        write::{AnswersFrom, WriteOptions, Writer},
        Node, NodeOptions,
    },
    scratch::Scratch,
    solana_signer::Signer,
    std::{path::PathBuf, sync::Arc},
};

mod common;
mod scratch;

struct Net {
    dir: Scratch,
    options: WriteOptions,
}

impl Net {
    async fn open() -> Option<Net> {
        let blob = stories260k()?;
        let dir = Scratch::new();
        let path = dir.path().to_path_buf();
        let key = keypair(40);
        let config = lane_genesis_config(&path, &blob, GenesisLane::default());
        let outside: OutsideConfig =
            toml::from_str(&format!("keys = [\"{}\"]", key.pubkey())).unwrap();
        let node_options = NodeOptions {
            upgrades: LANE,
            lane: LaneConfig {
                outside: Some(outside),
                ..Default::default()
            },
            ..options(&path)
        };
        let node = Arc::new(Node::open(node_options, Some(&config), Some(faucet())).unwrap());
        let url = format!("http://{}", serve(node).await);
        let key_file = path.join("writer-key.json");
        solana_keypair::write_keypair_file(&key, &key_file).unwrap();
        let options = WriteOptions {
            from: url,
            token: None,
            data_dir: path.join("writer"),
            key: Some(key_file),
            max_download_bytes: 1 << 30,
            lane: LaneConfig {
                cards: Some("processor".into()),
                ..Default::default()
            },
            models: Some(vec![lane_model()]),
            fake_free_memory: None,
            fake_cards_memory: None,
            fake_disk: None,
            fake_card: None,
        };
        Some(Net { dir, options })
    }

    fn node_file(&self) -> PathBuf {
        card_reference::path(&self.dir.path().join("data"), &lane_model())
    }

    fn writer_file(&self) -> PathBuf {
        card_reference::path(&self.options.data_dir, &lane_model())
    }
}

fn leave_cut_short(file: PathBuf) {
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, b"{\"model\":").unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_writer_whose_kept_answers_are_cut_short_gets_them_from_the_node_again() {
    let Some(net) = Net::open().await else { return };
    leave_cut_short(net.writer_file());

    let writer = Writer::open(&net.options).await.unwrap();

    assert_eq!(writer.answers_from(&lane_model()), Some(AnswersFrom::Node));
    assert_eq!(
        std::fs::read(net.writer_file()).unwrap(),
        std::fs::read(net.node_file()).unwrap()
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_writer_served_answers_cut_short_works_them_out_itself() {
    let Some(net) = Net::open().await else { return };
    leave_cut_short(net.node_file());

    let writer = Writer::open(&net.options).await.unwrap();

    assert_eq!(writer.answers_from(&lane_model()), Some(AnswersFrom::Here));
    assert_eq!(writer.models(), &[lane_model()][..]);
}
