mod card_reporting;
mod common;
mod scratch;

use {
    card_reporting::card,
    common::*,
    neuron_llm_core::layout::Model,
    neuron_llm_engine::{
        card_check::{OnClaimPick, OnPick, RunsModel},
        EngineError, Options, Pick, Reread, Stats, Text,
    },
    neuron_node::{
        card_reports::REPORTS_FILE,
        config::{GenesisLane, LaneConfig, OutsideConfig},
        lane::ModelCopy,
        write::{Pace, WriteOptions, Writer},
        Node, NodeOptions,
    },
    scratch::Scratch,
    serde_json::{json, Value},
    solana_signer::Signer,
    std::{sync::Arc, time::Duration},
    tokio::sync::watch,
};

struct Wrong(ModelCopy);

impl RunsModel for Wrong {
    fn model(&self) -> &Model<'_> {
        self.0.model()
    }

    fn options(&self) -> Options {
        self.0.options()
    }

    fn can_freeze(&self) -> bool {
        self.0.can_freeze()
    }

    fn run_picks(&self, sessions: &mut [&mut [u8]], on_pick: OnPick) -> Result<Stats, EngineError> {
        self.0.run_picks(sessions, &mut |pick| {
            let token = pick.token ^ 1;
            on_pick(Pick { token, ..pick })
        })
    }

    fn reread(&self, texts: &[Text], on_pick: OnClaimPick) -> Result<Reread, EngineError> {
        self.0.reread(texts, on_pick)
    }
}

struct Net {
    dir: Scratch,
    url: String,
}

impl Net {
    async fn open() -> Option<Net> {
        let blob = stories260k()?;
        let dir = Scratch::new();
        let path = dir.path().to_path_buf();
        let config = lane_genesis_config(&path, &blob, GenesisLane::default());
        let keys = [40, 41, 42].map(|n| keypair(n).pubkey().to_string());
        let outside: OutsideConfig = toml::from_str(&format!("keys = {keys:?}")).unwrap();
        let node_options = NodeOptions {
            upgrades: LANE,
            lane: LaneConfig {
                outside: Some(outside),
                ..Default::default()
            },
            ..options(&path)
        };
        let node = Node::open(node_options, Some(&config), Some(faucet())).unwrap();
        let url = format!("http://{}", serve(Arc::new(node)).await);
        Some(Net { dir, url })
    }

    fn machine(&self, n: u8) -> WriteOptions {
        let data_dir = self.dir.path().join(format!("writer-{n}"));
        std::fs::create_dir_all(&data_dir).unwrap();
        let key = data_dir.join("key.json");
        solana_keypair::write_keypair_file(&keypair(n), &key).unwrap();
        WriteOptions {
            from: self.url.clone(),
            token: None,
            data_dir,
            key: Some(key),
            max_download_bytes: 1 << 30,
            lane: LaneConfig {
                cards: Some("processor,processor".into()),
                ..Default::default()
            },
            models: Some(vec![lane_model()]),
            fake_free_memory: None,
            fake_cards_memory: None,
            fake_disk: None,
            fake_card: Some(card("RTX 3060", "570.1")),
        }
    }

    async fn fails_on(&self, n: u8) {
        let opened = Writer::open_with(&self.machine(n), Wrong).await;
        assert!(opened.is_err());
    }

    fn kept(&self) -> Option<Value> {
        let file = std::fs::read(self.dir.path().join("data").join(REPORTS_FILE)).ok()?;
        serde_json::from_slice(&file).ok()
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_whose_cards_all_fail_says_so_before_it_stops() {
    let Some(net) = Net::open().await else { return };

    net.fails_on(40).await;

    let kept = net.kept().unwrap();
    let row = &kept["machines"][keypair(40).pubkey().to_string()]["checks"][0];
    let said = json!([row["model"], row["cards"], row["copies"], row["found"]]);
    let card = json!([{ "name": "RTX 3060", "driver": "570.1" }]);
    assert_eq!(said, json!([lane_model().to_string(), card, 2, "differs"]));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_stops_once_two_owners_saw_its_card_fail_the_same_way() {
    let Some(net) = Net::open().await else { return };
    net.fails_on(40).await;
    net.fails_on(41).await;
    let writer = Writer::open(&net.machine(42)).await.unwrap();
    let (_pace, paced) = watch::channel(Pace::Write);

    let ended = tokio::time::timeout(Duration::from_secs(60), writer.run(paced)).await;

    let why = ended.expect("it stops by itself").unwrap_err().to_string();
    assert!(
        why.contains("doesn't use any of this machine's cards"),
        "{why}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_goes_on_writing_when_one_other_saw_its_card_fail() {
    let Some(net) = Net::open().await else { return };
    net.fails_on(40).await;
    let writer = Writer::open(&net.machine(42)).await.unwrap();
    let (pace, paced) = watch::channel(Pace::Write);
    let writing = tokio::spawn(async move { writer.run(paced).await });

    let its_report = keypair(42).pubkey().to_string();
    let was_heard = async {
        while net.kept().unwrap()["machines"][&its_report].is_null() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(60), was_heard)
        .await
        .unwrap();

    pace.send(Pace::Finish).unwrap();
    writing.await.unwrap().unwrap();
}
