//! What shows which answer the chain recorded for a question, to someone without a copy of the
//! chain (docs/checking-answers.md, "Check one answer").
//!
//! * [`AnswerProof`]: the answer, with its place in the lane root of its block; and the question,
//!   which is the conversation's account as it waited, with its place in the state root of the
//!   block before. It has to be the account from before the answer: once the answer is in, the
//!   account no longer says how long it could be or where the sampling generator stood.
//! * For a model placed at genesis, the start of the model's account in that same state. It holds
//!   the fingerprint of the model's file. A model added since needs nothing: its address follows
//!   from its file's hash.
//! * [`BlockHeader`]s: each block's hash commits to its state root, its lane root and the block
//!   before it, so a run of them ties the answer to a later block whose hash is known from
//!   somewhere else, such as a checkpoint on Solana.
//!
//! The node makes these ([`Asked`], kept by [`crate::chain::Chain`]), and [`crate::check_answer`]
//! checks them. Everything here is what a node says until it has been checked.
//!
//! In JSON, numbers of 64 bits that can pass 2^53 are strings, because a proxy written in
//! JavaScript rounds them.

use {
    crate::lane::ENDED_NAMES,
    anyhow::{ensure, Context, Result},
    neuron_sequencer::{
        added::model_address,
        block_hash,
        lane::{answer_leaf, answer_proof, Answer, Conversation, LaneWork},
        models::{fingerprint, MODEL_HEADER},
        state_root::{account_hash_of, merkle_proofs, verify_proof},
        Rollup,
    },
    serde::{Deserialize, Serialize},
    sha2::{Digest, Sha256},
    solana_account::ReadableAccount,
    solana_clock::Slot,
    solana_hash::Hash,
    solana_pubkey::Pubkey,
    std::collections::{BTreeMap, VecDeque},
};

/// A leaf's place in a Merkle tree (`neuron_sequencer::state_root::verify_proof`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    pub leaf_index: u32,
    pub leaf_count: u32,
    /// The siblings on the way to the root, hex.
    #[serde(with = "as_hex_list")]
    pub proof: Vec<[u8; 32]>,
}

impl Place {
    fn holds(&self, leaf: &[u8; 32], root: &[u8; 32]) -> bool {
        verify_proof(leaf, self.leaf_index, self.leaf_count, &self.proof, root)
    }
}

/// An account, and its place in the state root after a block.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProvenAccount {
    #[serde(with = "as_text")]
    pub pubkey: Pubkey,
    #[serde(with = "as_text")]
    pub lamports: u64,
    #[serde(with = "as_text")]
    pub owner: Pubkey,
    pub executable: bool,
    /// How many bytes it holds.
    pub space: u64,
    /// Its bytes (base64): all of them for a conversation, and for a model's account those before
    /// its weights, which are in the model's file.
    #[serde(with = "as_base64")]
    pub data: Vec<u8>,
    #[serde(flatten)]
    pub place: Place,
}

impl ProvenAccount {
    /// Whether this account, `data` followed by `rest`, is in the state with this root.
    fn is_in(&self, rest: &[u8], state_root: &[u8; 32]) -> bool {
        let leaf = account_hash_of(
            &self.pubkey,
            self.lamports,
            &self.owner,
            self.executable,
            &[&self.data, rest],
        );
        self.data.len() as u64 + rest.len() as u64 == self.space
            && self.place.holds(&leaf, state_root)
    }
}

/// An answer as a block records it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordedAnswer {
    #[serde(with = "as_text")]
    pub conversation: Pubkey,
    pub request_slot: Slot,
    pub tokens: Vec<u32>,
    /// "turn", "full" or "limit", as in `getBlock`.
    pub ended: String,
    #[serde(with = "as_text")]
    pub rng: u64,
    #[serde(with = "as_hex")]
    pub fingerprint: [u8; 32],
    pub positions_read: u32,
    pub positions_written: u32,
}

impl RecordedAnswer {
    fn new(a: &Answer) -> RecordedAnswer {
        RecordedAnswer {
            conversation: a.conversation,
            request_slot: a.request_slot,
            tokens: a.tokens.clone(),
            ended: ENDED_NAMES
                .iter()
                .find(|(code, _)| *code == a.ended)
                .map_or("", |(_, name)| name)
                .to_string(),
            rng: a.rng,
            fingerprint: a.fingerprint,
            positions_read: a.positions_read,
            positions_written: a.positions_written,
        }
    }

    fn answer(&self) -> Result<Answer> {
        let ended = ENDED_NAMES
            .iter()
            .find(|(_, name)| *name == self.ended)
            .map(|(code, _)| *code);
        Ok(Answer {
            conversation: self.conversation,
            request_slot: self.request_slot,
            tokens: self.tokens.clone(),
            ended: ended.with_context(|| {
                format!(
                    "an answer ends \"turn\", \"full\" or \"limit\", not {:?}",
                    self.ended
                )
            })?,
            rng: self.rng,
            fingerprint: self.fingerprint,
            positions_read: self.positions_read,
            positions_written: self.positions_written,
        })
    }
}

/// A block's header (`getBlockHeaders`). Its blockhash is worked out, not read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockHeader {
    pub slot: Slot,
    pub block_time: i64,
    #[serde(with = "as_text")]
    pub previous_blockhash: Hash,
    #[serde(with = "as_hex")]
    pub state_root: [u8; 32],
    #[serde(with = "as_hex")]
    pub transactions_root: [u8; 32],
    /// Absent before the chain had the model lane.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        with = "as_hex_or_none"
    )]
    pub lane_root: Option<[u8; 32]>,
}

impl BlockHeader {
    pub fn blockhash(&self) -> Hash {
        block_hash(
            &self.previous_blockhash,
            self.slot,
            self.block_time,
            &self.state_root,
            &self.transactions_root,
            self.lane_root.as_ref(),
        )
    }
}

/// Checks that `headers` are one block after another, each with the hash of the one before it,
/// and gives each one's blockhash.
pub fn linked(headers: &[BlockHeader]) -> Result<Vec<Hash>> {
    let mut hashes: Vec<Hash> = Vec::with_capacity(headers.len());
    for (i, h) in headers.iter().enumerate() {
        if i > 0 {
            let before = &headers[i - 1];
            ensure!(
                h.slot == before.slot + 1,
                "the header of block {} is followed by that of block {}",
                before.slot,
                h.slot
            );
            ensure!(
                h.previous_blockhash == hashes[i - 1],
                "block {} doesn't follow the block {} given with it",
                h.slot,
                before.slot
            );
        }
        hashes.push(h.blockhash());
    }
    Ok(hashes)
}

/// What `getAnswerProof` gives.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerProof {
    /// The block that recorded the answer.
    pub slot: Slot,
    pub answer: RecordedAnswer,
    /// The answer's place in that block's lane root.
    pub answer_place: Place,
    /// The conversation as it waited for the answer, in the state after block `slot - 1`.
    pub conversation: ProvenAccount,
    /// The start of the model's account in the same state, for a model placed at genesis.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<ProvenAccount>,
}

/// A question and the answer the chain recorded for it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Recorded {
    pub question: Conversation,
    pub answer: Answer,
}

impl AnswerProof {
    /// Checks the proof against the headers of block `slot - 1` and block `slot`: that the chain
    /// with those blocks recorded this answer, for this question.
    pub fn verify(&self, before: &BlockHeader, block: &BlockHeader) -> Result<Recorded> {
        ensure!(
            self.slot > 0 && before.slot == self.slot - 1 && block.slot == self.slot,
            "the headers given aren't those of blocks {} and {}",
            self.slot.saturating_sub(1),
            self.slot
        );
        let answer = self.answer.answer()?;
        let lane_root = block.lane_root.with_context(|| {
            format!(
                "block {} is from before the chain had the model lane",
                self.slot
            )
        })?;
        ensure!(
            self.answer_place.holds(&answer_leaf(&answer), &lane_root),
            "block {} doesn't hold this answer",
            self.slot
        );
        ensure!(
            self.conversation.pubkey == answer.conversation
                && self.conversation.is_in(&[], &before.state_root),
            "the conversation given isn't in the chain's state after block {}",
            before.slot
        );
        let question = (self.conversation.owner == neuron_sequencer::lane::PROGRAM_ID)
            .then(|| Conversation::unpack(&self.conversation.data))
            .flatten();
        let question = question.context("the account given isn't a conversation")?;
        ensure!(
            question.waiting && question.request_slot == answer.request_slot,
            "the conversation wasn't waiting for this answer after block {}",
            before.slot
        );
        // What a block's rules say of every answer in it (`lane::apply_answer`), so far as the
        // check itself doesn't find it.
        ensure!(
            answer.positions_read == question.read && answer.positions_written as usize == answer.tokens.len(),
            "block {} counts {} words read and {} written; the question has {} to read and the answer {}",
            self.slot,
            answer.positions_read,
            answer.positions_written,
            question.read,
            answer.tokens.len()
        );
        Ok(Recorded { question, answer })
    }

    /// Checks that `file` holds the model the question was put to, against the state after block
    /// `slot - 1`. The proof has to have passed `verify`.
    pub fn names_model(
        &self,
        question: &Conversation,
        before: &BlockHeader,
        file: &[u8],
    ) -> std::result::Result<(), NotTheModel> {
        let Some(account) = &self.model else {
            // Added to the chain since it began: its address is made from its file's hash.
            return match model_address(&Sha256::digest(file).into()) == question.model {
                true => Ok(()),
                false => Err(NotTheModel::File(
                    "its SHA-256 isn't the one the model's address is made from".into(),
                )),
            };
        };
        // The account as `models::model_accounts` writes it: a header with the file's fingerprint,
        // the addresses of the parts after the first, then the first part.
        let d = &account.data;
        let no_account = |why: &str| {
            NotTheModel::Account(format!(
                "the account given for model {} {why}",
                question.model
            ))
        };
        if account.pubkey != question.model {
            return Err(no_account(&format!("is {}", account.pubkey)));
        }
        if !is_model(d) || d.len() != head_len(parts(d)) {
            return Err(no_account("isn't a finished model's"));
        }
        let length = u32::from_le_bytes(d[8..12].try_into().expect("4 bytes"));
        let first = account.space.saturating_sub(d.len() as u64);
        if length != file.len() as u32 || first > file.len() as u64 {
            return Err(NotTheModel::File(format!(
                "it is {} bytes, and the model's is {length}",
                file.len()
            )));
        }
        if fingerprint(file, parts(d))[..] != d[48..80] {
            return Err(NotTheModel::File(
                "its fingerprint isn't the one the chain has for the model".into(),
            ));
        }
        if !account.is_in(&file[..first as usize], &before.state_root) {
            return Err(no_account(&format!(
                "isn't in the chain's state after block {}",
                before.slot
            )));
        }
        Ok(())
    }
}

/// Why a file wasn't found to be a question's model.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NotTheModel {
    /// It is another file.
    File(String),
    /// What the node gave as the model's account isn't what the chain has there.
    Account(String),
}

/// Whether `data` is the start of a finished model's account (`neuron_sequencer::models`).
fn is_model(data: &[u8]) -> bool {
    data.len() >= MODEL_HEADER
        && data[0..4] == *b"NMDL"
        && data[4..8] == 1u32.to_le_bytes()
        && parts(data) > 0
}

fn parts(data: &[u8]) -> usize {
    u32::from_le_bytes(data[12..16].try_into().expect("4 bytes")) as usize
}

/// How much of a model's account comes before its weights.
fn head_len(parts: usize) -> usize {
    MODEL_HEADER + 32 * (parts - 1)
}

// ----- what the node keeps -----

/// The questions a block answered, proven in the state before it: what [`AnswerProof`]s of its
/// answers are made from.
#[derive(Debug, Clone, Default)]
pub struct Asked {
    conversations: BTreeMap<Pubkey, ProvenAccount>,
    models: BTreeMap<Pubkey, ProvenAccount>,
}

impl Asked {
    /// For the answers in `work`, from `rollup` as it is before the block that records them.
    /// Hashes the state's tree once, as the block does for its state root.
    pub fn before(rollup: &Rollup, work: &LaneWork) -> Asked {
        let mut asked = Asked::default();
        let mut wanted: BTreeMap<Pubkey, (bool, ProvenAccount)> = BTreeMap::new();
        for a in &work.answers {
            let Some(account) = rollup.get_account(&a.conversation) else {
                continue;
            };
            let Some(c) = Conversation::of(&account)
                .filter(|c| c.waiting && c.request_slot == a.request_slot)
            else {
                continue;
            };
            let held = |pubkey: Pubkey,
                        account: &solana_account::AccountSharedData,
                        upto: usize| ProvenAccount {
                pubkey,
                lamports: account.lamports(),
                owner: *account.owner(),
                executable: account.executable(),
                space: account.data().len() as u64,
                data: account.data()[..upto].to_vec(),
                place: Place {
                    leaf_index: 0,
                    leaf_count: 0,
                    proof: vec![],
                },
            };
            if let Some(model) = rollup
                .get_account(&c.model)
                .filter(|m| is_model(m.data()) && !wanted.contains_key(&c.model))
            {
                wanted.insert(
                    c.model,
                    (
                        true,
                        held(
                            c.model,
                            &model,
                            head_len(parts(model.data())).min(model.data().len()),
                        ),
                    ),
                );
            }
            wanted.insert(
                a.conversation,
                (false, held(a.conversation, &account, account.data().len())),
            );
        }
        if wanted.is_empty() {
            return asked;
        }
        let leaves = rollup.state_leaves();
        let places: Vec<usize> = wanted
            .keys()
            .map(|k| {
                leaves
                    .binary_search_by(|(key, _)| key.cmp(k))
                    .expect("a live account has a leaf")
            })
            .collect();
        let leaves: Vec<[u8; 32]> = leaves.into_iter().map(|(_, leaf)| leaf).collect();
        for (((key, (is_model, mut account)), index), proof) in wanted
            .into_iter()
            .zip(&places)
            .zip(merkle_proofs(&leaves, &places))
        {
            account.place = Place {
                leaf_index: *index as u32,
                leaf_count: leaves.len() as u32,
                proof,
            };
            if is_model {
                &mut asked.models
            } else {
                &mut asked.conversations
            }
            .insert(key, account);
        }
        asked
    }

    /// About how much memory it takes.
    fn bytes(&self) -> usize {
        self.conversations
            .values()
            .chain(self.models.values())
            .map(|a| a.data.len() + 32 * a.place.proof.len() + 256)
            .sum()
    }

    /// The proof of `conversation`'s answer in `work`, which is the block at `slot`.
    pub fn proof(&self, slot: Slot, work: &LaneWork, conversation: &Pubkey) -> Option<AnswerProof> {
        let asked = self.conversations.get(conversation)?;
        let i = work
            .answers
            .iter()
            .position(|a| a.conversation == *conversation)?;
        let (leaf_index, leaf_count, proof) = answer_proof(work, i);
        let model = Conversation::unpack(&asked.data)?.model;
        Some(AnswerProof {
            slot,
            answer: RecordedAnswer::new(&work.answers[i]),
            answer_place: Place {
                leaf_index,
                leaf_count,
                proof,
            },
            conversation: asked.clone(),
            model: self.models.get(&model).cloned(),
        })
    }
}

/// What a node keeps of the questions recent blocks answered, oldest first, in at most about
/// `limit` bytes: the oldest go first. A short conversation takes about a kilobyte.
#[derive(Debug)]
pub struct AskedBefore {
    blocks: VecDeque<(Slot, Asked)>,
    bytes: usize,
    limit: usize,
}

impl Default for AskedBefore {
    fn default() -> Self {
        AskedBefore {
            blocks: VecDeque::new(),
            bytes: 0,
            limit: 64 << 20,
        }
    }
}

impl AskedBefore {
    /// Keep what the block at `slot`, later than any so far, answered.
    pub fn push(&mut self, slot: Slot, asked: Asked) {
        self.bytes += asked.bytes();
        self.blocks.push_back((slot, asked));
        while self.bytes > self.limit {
            self.drop_oldest();
        }
    }

    pub fn get(&self, slot: Slot) -> Option<&Asked> {
        let i = self.blocks.binary_search_by_key(&slot, |(s, _)| *s).ok()?;
        Some(&self.blocks[i].1)
    }

    /// The oldest block kept.
    pub fn oldest(&self) -> Option<Slot> {
        self.blocks.front().map(|(slot, _)| *slot)
    }

    /// Drop those of every block up to `slot`.
    pub fn drop_to(&mut self, slot: Slot) {
        while self.blocks.front().is_some_and(|(s, _)| *s <= slot) {
            self.drop_oldest();
        }
    }

    fn drop_oldest(&mut self) {
        if let Some((_, asked)) = self.blocks.pop_front() {
            self.bytes -= asked.bytes();
        }
    }
}

// ----- JSON -----

mod as_text {
    use {
        serde::{de::Error, Deserialize, Deserializer, Serializer},
        std::{fmt::Display, str::FromStr},
    };

    pub fn serialize<T: Display, S: Serializer>(v: &T, s: S) -> Result<S::Ok, S::Error> {
        s.collect_str(v)
    }
    pub fn deserialize<'de, T: FromStr<Err: Display>, D: Deserializer<'de>>(
        d: D,
    ) -> Result<T, D::Error> {
        String::deserialize(d)?.parse().map_err(D::Error::custom)
    }
}

mod as_hex {
    use {
        crate::util::parse_hex32,
        serde::{de::Error, Deserialize, Deserializer, Serializer},
    };

    pub fn serialize<S: Serializer>(v: &[u8; 32], s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&hex::encode(v))
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<[u8; 32], D::Error> {
        parse_hex32(&String::deserialize(d)?).map_err(D::Error::custom)
    }
}

mod as_hex_or_none {
    use serde::{Deserialize, Deserializer, Serializer};

    pub fn serialize<S: Serializer>(v: &Option<[u8; 32]>, s: S) -> Result<S::Ok, S::Error> {
        match v {
            Some(v) => super::as_hex::serialize(v, s),
            None => s.serialize_none(),
        }
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Option<[u8; 32]>, D::Error> {
        use {crate::util::parse_hex32, serde::de::Error};
        Option::<String>::deserialize(d)?
            .map(|v| parse_hex32(&v).map_err(D::Error::custom))
            .transpose()
    }
}

mod as_hex_list {
    use {
        crate::util::parse_hex32,
        serde::{de::Error, Deserialize, Deserializer, Serializer},
    };

    pub fn serialize<S: Serializer>(v: &[[u8; 32]], s: S) -> Result<S::Ok, S::Error> {
        s.collect_seq(v.iter().map(hex::encode))
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<[u8; 32]>, D::Error> {
        Vec::<String>::deserialize(d)?
            .iter()
            .map(|v| parse_hex32(v).map_err(D::Error::custom))
            .collect()
    }
}

mod as_base64 {
    use {
        crate::util::{b64, unb64},
        serde::{de::Error, Deserialize, Deserializer, Serializer},
    };

    pub fn serialize<S: Serializer>(v: &[u8], s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&b64(v))
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<u8>, D::Error> {
        unb64(&String::deserialize(d)?).map_err(D::Error::custom)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asked(words: usize) -> Asked {
        let place = Place {
            leaf_index: 0,
            leaf_count: 1,
            proof: vec![[0; 32]; 4],
        };
        let account = ProvenAccount {
            pubkey: Pubkey::new_unique(),
            lamports: 1,
            owner: Pubkey::default(),
            executable: false,
            space: words as u64,
            data: vec![0; words],
            place,
        };
        Asked {
            conversations: BTreeMap::from([(account.pubkey, account)]),
            models: BTreeMap::new(),
        }
    }

    #[test]
    fn the_oldest_questions_go_first_once_they_take_too_much() {
        let one = asked(1_000).bytes();
        let mut kept = AskedBefore {
            limit: 3 * one,
            ..Default::default()
        };
        for slot in 1..=10 {
            kept.push(slot * 2, asked(1_000));
        }
        let held = |kept: &AskedBefore| {
            (1..=40)
                .filter(|s| kept.get(*s).is_some())
                .collect::<Vec<_>>()
        };
        assert_eq!((held(&kept), kept.bytes), (vec![16, 18, 20], 3 * one));
        kept.drop_to(17);
        assert_eq!((held(&kept), kept.bytes), (vec![18, 20], 2 * one));
        // One that is too big by itself isn't kept, and nothing is left counted.
        kept.push(30, asked(1_000_000));
        assert_eq!((held(&kept), kept.bytes), (vec![], 0));
        kept.push(32, asked(1_000));
        kept.drop_to(100);
        assert_eq!((held(&kept), kept.bytes), (vec![], 0));
    }
}
