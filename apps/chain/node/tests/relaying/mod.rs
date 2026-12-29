#![allow(dead_code)]

use {
    crate::{bridge_on_solana::Solana, common::*},
    neuron_node::{
        bridge::{
            associated_token, rollup_bridge_pda, run_relayer, wrapped_mint_pda, RollupBridgeState,
            PROGRAM_ID,
        },
        config::{BridgeConfig, GenesisAccount, GenesisProgram, SettlementConfig},
        settlement::discriminator,
        Node,
    },
    solana_account::ReadableAccount,
    solana_instruction::{AccountMeta, Instruction},
    solana_keypair::Keypair,
    solana_loader_v3_interface::get_program_data_address,
    solana_pubkey::Pubkey,
    solana_signer::Signer,
    solana_transaction::Transaction,
    std::{
        sync::{atomic::AtomicBool, Arc},
        time::{Duration, Instant},
    },
};

const CHAIN_ID: u64 = 7;

pub struct Relaying {
    pub node: Arc<Node>,
    pub solana: Solana,
    stop: Arc<AtomicBool>,
}

impl Drop for Relaying {
    fn drop(&mut self) {
        self.stop.store(true, std::sync::atomic::Ordering::Relaxed);
    }
}

fn admin() -> Keypair {
    keypair(30)
}

pub fn relayer() -> Keypair {
    keypair(31)
}

pub async fn relaying_as(name: &str, signs: Keypair) -> Relaying {
    let dir = temp_dir(name);
    let mut genesis = genesis_config(&dir);
    genesis.programs.push(GenesisProgram {
        program_id: PROGRAM_ID.to_string(),
        path: rollup_dir().join("../../target/deploy/neuron_bridge.so"),
        upgrade_authority: Some(admin().pubkey().to_string()),
    });
    for owner in [admin(), relayer()] {
        genesis.accounts.push(GenesisAccount {
            pubkey: Some(owner.pubkey().to_string()),
            keypair: None,
            lamports: 100 * SOL,
        });
    }
    let node = Node::open(options(&dir), Some(&genesis), Some(faucet())).unwrap();
    let node = Arc::new(node);
    let (solana, url) = Solana::start(CHAIN_ID).await;
    let stop = Arc::new(AtomicBool::new(false));
    node.spawn_block_loop(stop.clone());
    let config = BridgeConfig {
        relayer_keypair: "unused.json".into(),
        poll_ms: 50,
    };
    let settlement = SettlementConfig::reading(&url, CHAIN_ID);
    tokio::spawn(run_relayer(settlement, config, signs, node.clone()));
    Relaying { node, solana, stop }
}

pub async fn relaying(name: &str) -> Relaying {
    let relaying = relaying_as(name, relayer()).await;
    relaying.sets_up_the_bridge().await;
    relaying
}

impl Relaying {
    pub async fn sets_up_the_bridge(&self) {
        let mut data = discriminator("rollup_initialize").to_vec();
        data.extend_from_slice(&CHAIN_ID.to_le_bytes());
        data.extend_from_slice(relayer().pubkey().as_ref());
        let accounts = vec![
            AccountMeta::new(admin().pubkey(), true),
            AccountMeta::new(rollup_bridge_pda(CHAIN_ID), false),
            AccountMeta::new_readonly(PROGRAM_ID, false),
            AccountMeta::new_readonly(get_program_data_address(&PROGRAM_ID), false),
            AccountMeta::new_readonly(solana_sdk_ids::system_program::id(), false),
        ];
        let initialize = Instruction::new_with_bytes(PROGRAM_ID, &data, accounts);
        self.until("the first block", |r| r.node.chain().slot() >= 1)
            .await;
        let blockhash = self.node.chain().rollup.latest_blockhash();
        let payer = admin().pubkey();
        let transaction =
            Transaction::new_signed_with_payer(&[initialize], Some(&payer), &[admin()], blockhash);
        self.node.submit(transaction).unwrap();
        self.until("the bridge is set up", |r| r.bridge().is_some())
            .await;
    }

    pub async fn until(&self, what: &str, is_so: impl Fn(&Self) -> bool) {
        let start = Instant::now();
        while !is_so(self) {
            assert!(start.elapsed() < Duration::from_secs(20), "never: {what}");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }

    pub async fn relayed(&self, count: u64) {
        self.until("the deposits were relayed", |r| r.next_deposit() >= count)
            .await;
    }

    pub async fn two_more_reads(&self) {
        let before = self.solana.bridge().reads;
        self.until("Solana was read twice more", |r| {
            r.solana.bridge().reads >= before + 2
        })
        .await;
    }

    fn bridge(&self) -> Option<RollupBridgeState> {
        let address = rollup_bridge_pda(CHAIN_ID);
        let account = self.node.chain().rollup.get_account(&address)?;
        Some(RollupBridgeState::parse(account.data()).unwrap())
    }

    pub fn next_deposit(&self) -> u64 {
        self.bridge().unwrap().next_deposit
    }

    pub fn balance(&self, owner: &Pubkey, mint: &Pubkey) -> u64 {
        let wrapped = wrapped_mint_pda(&rollup_bridge_pda(CHAIN_ID), mint);
        let address = associated_token(owner, &wrapped);
        let account = self.node.chain().rollup.get_account(&address);
        account.map_or(0, |a| {
            u64::from_le_bytes(a.data()[64..72].try_into().unwrap())
        })
    }
}
