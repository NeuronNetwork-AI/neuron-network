use {
    super::common::*,
    neuron_node::{config::GenesisLane, models, upload, Node, NodeOptions},
    neuron_sequencer::{
        added::{Announcement, ModelRecord},
        lane::instruction,
    },
    sha2::{Digest, Sha256},
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_transaction::Transaction,
    std::{net::SocketAddr, path::PathBuf, sync::Arc},
};

pub struct Announced {
    pub node: Arc<Node>,
    pub model: Pubkey,
    pub file: Vec<u8>,
    addr: SocketAddr,
}

impl Announced {
    pub async fn new(name: &str) -> Option<Announced> {
        let blob = stories260k()?;
        let dir: PathBuf = temp_dir(name);
        let rules = GenesisLane {
            authority: Some(alice().pubkey().to_string()),
            ..GenesisLane::default()
        };
        let config = lane_genesis_config(&dir, &blob, rules);
        let options = NodeOptions {
            upgrades: LANE,
            ..options(&dir)
        };
        let node = Arc::new(Node::open(options, Some(&config), Some(faucet())).unwrap());
        let mut file = blob;
        let middle = file.len() / 2;
        file[middle] ^= 4;
        let announcement = Announcement {
            sha256: Sha256::digest(&file).into(),
            length: file.len() as u64,
            read_price: READ_PRICE,
            write_price: WRITE_PRICE,
            from_slot: 10,
        };
        send(
            &node,
            &alice(),
            instruction::announce(&alice().pubkey(), &announcement),
        );
        let model = neuron_sequencer::added::model_address(&announcement.sha256);
        let account = node.chain().rollup.get_account(&model).unwrap();
        assert!(ModelRecord::of(&account).is_some());
        let addr = serve(node.clone()).await;
        Some(Announced {
            node,
            model,
            file,
            addr,
        })
    }

    pub fn partial(&self) -> PathBuf {
        upload::partial(self.node.data_dir(), &self.model)
    }

    #[allow(dead_code)]
    pub fn whole(&self) -> PathBuf {
        models::path(self.node.data_dir(), &self.model)
    }

    pub async fn send_piece(&self, from: usize, to: usize) -> (u16, serde_json::Value) {
        let bytes = self.file[from..to].to_vec();
        let sha256 = hex::encode(Sha256::digest(&bytes));
        let genesis = self.node.chain().genesis.genesis_blockhash.clone();
        let message = upload::message(&genesis, &self.model, from as u64, &sha256);
        let signature = base64::Engine::encode(
            &base64::engine::general_purpose::STANDARD,
            alice().sign_message(message.as_bytes()).as_ref(),
        );
        let url = format!("http://{}/sync/upload/{}?at={from}", self.addr, self.model);
        let sent = reqwest::Client::new()
            .post(url)
            .header(upload::SHA_HEADER, sha256)
            .header(upload::SIGNATURE_HEADER, signature)
            .body(bytes)
            .send()
            .await
            .unwrap();
        (sent.status().as_u16(), sent.json().await.unwrap())
    }
}

fn send(node: &Node, key: &Keypair, ix: solana_instruction::Instruction) {
    let blockhash = node.chain().rollup.latest_blockhash();
    let tx = Transaction::new_signed_with_payer(&[ix], Some(&key.pubkey()), &[key], blockhash);
    node.submit(tx).unwrap();
    let block = node.produce_block(GENESIS + 1);
    assert!(block.transactions[0].status.is_ok());
}
