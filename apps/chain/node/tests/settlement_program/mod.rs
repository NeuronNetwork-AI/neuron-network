#![allow(dead_code)]

mod rpc;

use {
    base64::{engine::general_purpose::STANDARD, Engine},
    neuron_node::settlement::account_discriminator,
    serde_json::{json, Value},
    solana_transaction::Transaction,
    std::{
        collections::VecDeque,
        sync::{Arc, Mutex, MutexGuard},
        time::Instant,
    },
};

pub const WRONG_PARENT: u32 = 6002;
const SLOT_NOT_INCREASING: u32 = 6001;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Checkpoint {
    pub slot: u64,
    pub blockhash: [u8; 32],
    pub state_root: [u8; 32],
    pub parent: [u8; 32],
}

pub enum Trouble {
    Refuses(u32),
    LosesTheReply,
}

#[derive(Default)]
pub struct Program {
    pub registered: bool,
    pub paused: bool,
    pub unreachable: bool,
    pub latest: (u64, [u8; 32]),
    pub troubles: VecDeque<Trouble>,
    pub reads: Vec<Instant>,
    pub sent: Vec<(Instant, Checkpoint)>,
    pub landed: Vec<Checkpoint>,
    sequencer: [u8; 32],
}

#[derive(Clone)]
pub struct Solana(Arc<Mutex<Program>>);

impl Solana {
    pub fn program(&self) -> MutexGuard<'_, Program> {
        self.0.lock().unwrap()
    }
}

impl Program {
    fn account(&self) -> Value {
        if !self.registered {
            return Value::Null;
        }
        let mut data = vec![0u8; 233];
        data[..8].copy_from_slice(&account_discriminator("RollupState"));
        data[40..72].copy_from_slice(&self.sequencer);
        data[112..120].copy_from_slice(&self.latest.0.to_le_bytes());
        data[120..152].copy_from_slice(&self.latest.1);
        data[232] = u8::from(self.paused);
        json!({
            "data": [STANDARD.encode(&data), "base64"], "executable": false, "lamports": 1,
            "owner": "11111111111111111111111111111111", "rentEpoch": 0, "space": data.len()
        })
    }

    fn take(&mut self, transaction: &Transaction) -> Result<Value, Value> {
        let checkpoint = checkpoint_in(transaction);
        self.sent.push((Instant::now(), checkpoint));
        let trouble = self.troubles.pop_front();
        if let Some(Trouble::Refuses(code)) = trouble {
            return Err(refused(code));
        }
        if checkpoint.slot <= self.latest.0 {
            return Err(refused(SLOT_NOT_INCREASING));
        }
        if checkpoint.parent != self.latest.1 {
            return Err(refused(WRONG_PARENT));
        }
        self.latest = (checkpoint.slot, checkpoint.blockhash);
        self.landed.push(checkpoint);
        match trouble {
            Some(Trouble::LosesTheReply) => Err(json!({"code": -32005, "message": "timed out"})),
            _ => Ok(json!(transaction.signatures[0].to_string())),
        }
    }
}

fn checkpoint_in(transaction: &Transaction) -> Checkpoint {
    let data = &transaction.message.instructions[0].data;
    let hash_at = |at: usize| data[at..at + 32].try_into().unwrap();
    Checkpoint {
        slot: u64::from_le_bytes(data[8..16].try_into().unwrap()),
        blockhash: hash_at(16),
        state_root: hash_at(48),
        parent: hash_at(80),
    }
}

fn refused(code: u32) -> Value {
    let err = json!({"InstructionError": [0, {"Custom": code}]});
    json!({"code": -32002, "message": "simulation failed", "data": {"err": err, "logs": []}})
}
