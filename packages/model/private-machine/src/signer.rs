use crate::{
    receipt::{label_for, Statement, Written},
    refusal::Refusal,
};
use ed25519_dalek::{Signer as _, SigningKey};

const JOIN_LABEL: &[u8] = b"neuron-private-machine-v1 join";
const CLOCKS_APART_SECONDS: u64 = 60;

pub struct Signer {
    key: SigningKey,
}

pub struct SignRequest {
    pub machines: [String; 2],
    pub at: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Signed {
    pub statement: Statement,
    pub signature: [u8; 64],
}

fn as_address(machine: &str) -> Option<[u8; 32]> {
    let mut address = [0; 32];
    hex::decode_to_slice(machine, &mut address).ok()?;
    Some(address)
}

fn in_order([one, other]: &[String; 2]) -> Option<[[u8; 32]; 2]> {
    let mut pair = [as_address(one)?, as_address(other)?];
    pair.sort();
    (pair[0] != pair[1]).then_some(pair)
}

impl Signer {
    pub fn from_secret(secret: &[u8; 32]) -> Signer {
        Signer {
            key: SigningKey::from_bytes(secret),
        }
    }

    pub fn machine(&self) -> String {
        hex::encode(self.key.verifying_key().to_bytes())
    }

    pub fn join(&self, site: &str, at: u64) -> [u8; 64] {
        let signed = [JOIN_LABEL, &at.to_le_bytes(), site.as_bytes()].concat();
        self.key.sign(&signed).to_bytes()
    }

    pub fn sign(
        &self,
        written: &Written,
        group: &[String],
        request: &SignRequest,
        now: u64,
    ) -> Result<Signed, Refusal> {
        if !request.machines.contains(&self.machine()) {
            return Err(Refusal::OutsideThePair);
        }
        if !request
            .machines
            .iter()
            .all(|machine| group.contains(machine))
        {
            return Err(Refusal::OutsideTheGroup);
        }
        if request.at.abs_diff(now) > CLOCKS_APART_SECONDS {
            return Err(Refusal::WrongTime);
        }
        let pair = in_order(&request.machines).ok_or(Refusal::OutsideThePair)?;
        let statement = written.statement(&pair, request.at);
        let signed = [label_for("signature"), statement.leaf().to_vec()].concat();
        Ok(Signed {
            statement,
            signature: self.key.sign(&signed).to_bytes(),
        })
    }
}
