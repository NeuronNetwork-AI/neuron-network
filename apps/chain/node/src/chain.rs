//! The rollup plus what the RPC needs to answer about it: block headers and a
//! signature index. Every state change goes through `produce`, which is also what
//! replay re-runs.
//!
//! Memory: block headers (144 bytes each, for getBlockTime, getBlocks and the settlement
//! poster), landed transactions and the address index over them (getSignaturesForAddress:
//! 16 bytes per account key of each landed transaction) are kept for `tx_history_slots`
//! (all of them by default); statuses of rejected transactions for 150 slots. Where the model
//! lane's answers are proven from (`answer_proof`), headers are kept for `proof_slots`.
//!
//! A chain can also start from a snapshot (`Chain::restore`) instead of genesis; its recent
//! history then comes back from the block log (`index_history`), without re-executing.

use {
    crate::{
        config::GenesisConfig,
        difference::{in_words, root_in, Difference, Told},
        fault::Fault,
        genesis::Genesis,
        lane::{
            check_answers, claimed, named, runs, summary, Answers, Held, Pending, Runner, Share,
        },
        models::{self, ModelFile, ModelNeeded},
        proof::{AnswerProof, Asked, AskedBefore},
        snapshot::Snapshot,
        store::{for_each_block_after, BlockRecord},
        util::parse_hex32,
    },
    anyhow::{anyhow, bail, Result},
    log::{info, warn},
    neuron_sequencer::{
        added::ModelRecord,
        lane::{lane_root, Conversation, LaneWork, ModelTerms, Refused},
        transactions_root, Block, Rollup, TxOutcome, WeightsPiece, MAX_RECENT_BLOCKHASHES,
    },
    solana_account::ReadableAccount,
    solana_clock::Slot,
    solana_hash::Hash,
    solana_pubkey::Pubkey,
    solana_signature::Signature,
    solana_transaction::Transaction,
    solana_transaction_error::TransactionError,
    std::str::FromStr,
    std::{
        collections::{BTreeSet, HashMap, HashSet, VecDeque},
        fmt,
        path::{Path, PathBuf},
        sync::Arc,
    },
};

/// A rejected transaction's status is reported for this many slots (after that its
/// blockhash has expired, so it can't land and nobody is waiting on it).
pub const REJECTED_RETENTION_SLOTS: u64 = MAX_RECENT_BLOCKHASHES as u64;
/// For how many slots a chain with the model lane can prove an answer, unless
/// [`Chain::set_proof_slots`] says otherwise: a day of 400 ms blocks. That takes their headers,
/// 31 MB, and up to 64 MB of questions (`AskedBefore`).
pub const PROOF_SLOTS: u64 = 216_000;
/// At most this many rejected statuses are kept, however recent.
pub const MAX_REJECTED: usize = 100_000;

#[derive(Debug, Clone)]
pub struct Header {
    pub slot: Slot,
    pub unix_timestamp: i64,
    pub parent_blockhash: Hash,
    pub blockhash: Hash,
    pub state_root: [u8; 32],
    /// Merkle root over the block's landed transactions (all zeros when there are none).
    pub transactions_root: [u8; 32],
    /// Merkle root over the model lane's work in the block (all zeros when there is none, and
    /// on a chain without the lane).
    pub lane_root: [u8; 32],
}

/// A transaction that landed in a block.
#[derive(Debug, Clone)]
pub struct IndexedTx {
    pub slot: Slot,
    pub block_time: i64,
    pub tx: Transaction,
    pub outcome: TxOutcome,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TxStatus {
    pub slot: Slot,
    pub err: Option<TransactionError>,
}

/// Keep the state root's leaves every `every` slots (the slots the settlement
/// poster checkpoints), the last `keep` of them, so accounts can be proven against
/// posted state roots (`getAccountProof`, the bridge's withdrawals).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProofSnapshotOptions {
    pub every: u64,
    pub keep: usize,
}

/// Every live account's leaf at one slot, in tree order (pubkey order).
#[derive(Debug)]
pub struct ProofSnapshot {
    pub slot: Slot,
    pub state_root: [u8; 32],
    pub leaves: Vec<(Pubkey, [u8; 32])>,
}

/// An account's place in a snapshot's state root.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AccountProof {
    pub slot: Slot,
    pub state_root: [u8; 32],
    pub leaf: [u8; 32],
    pub leaf_index: u32,
    pub leaf_count: u32,
    pub proof: Vec<[u8; 32]>,
}

impl ProofSnapshot {
    /// `None` if the account wasn't live at this slot.
    pub fn prove(&self, pubkey: &Pubkey) -> Option<AccountProof> {
        let index = self.leaves.binary_search_by(|(k, _)| k.cmp(pubkey)).ok()?;
        let hashes: Vec<[u8; 32]> = self.leaves.iter().map(|(_, leaf)| *leaf).collect();
        Some(AccountProof {
            slot: self.slot,
            state_root: self.state_root,
            leaf: hashes[index],
            leaf_index: index as u32,
            leaf_count: hashes.len() as u32,
            proof: neuron_sequencer::state_root::merkle_proof(&hashes, index),
        })
    }
}

pub struct Chain {
    pub rollup: Rollup,
    pub genesis: Genesis,
    data_dir: PathBuf,
    genesis_header: Header,
    /// Every slot's header from `headers_start` to the tip, in order (pruned with
    /// `tx_history_slots`, except those an answer in `asked` is proven with, and after a
    /// restore only as far back as the log allowed).
    headers: VecDeque<Header>,
    headers_start: Slot,
    /// Each genesis account's state-root leaf: a snapshot holds only accounts that differ.
    genesis_leaves: HashMap<Pubkey, [u8; 32]>,
    landed: HashMap<Signature, Arc<IndexedTx>>,
    /// Landed signatures by slot, in block order, oldest slot first (slots without
    /// landed transactions have no entry). Pruned with `tx_history_slots`.
    landed_by_slot: VecDeque<(Slot, Vec<Signature>)>,
    /// Every account key of every landed transaction → where those transactions are,
    /// as (slot, position in the block's landed transactions), oldest first. Pruned
    /// with `landed_by_slot`.
    by_address: HashMap<Pubkey, VecDeque<(Slot, u32)>>,
    tx_history_slots: Option<u64>,
    /// Rejected before execution (never landed). Reported by getSignatureStatuses so
    /// clients that skipped preflight fail fast instead of waiting for expiry.
    rejected: HashMap<Signature, TxStatus>,
    rejected_order: VecDeque<(Slot, Signature)>,
    transaction_count: u64,
    proof_options: Option<ProofSnapshotOptions>,
    /// Oldest first.
    proof_snapshots: VecDeque<Arc<ProofSnapshot>>,
    /// The model lane's work by slot, oldest first (slots without any have no entry). Pruned
    /// with `headers`.
    lane_by_slot: VecDeque<(Slot, Arc<LaneWork>)>,
    /// The questions those answers are to, proven in the state before each block: those of the
    /// blocks run since the chain was opened, for `proof_slots` (or `tx_history_slots`, when
    /// that is longer), and at most so many bytes of them.
    asked: AskedBefore,
    proof_slots: u64,
    /// On a chain with the model lane: what replaying a block does with its recorded answers.
    answers: Option<Answers>,
    /// Answers run again by this chain since it was opened, and the positions they read and wrote.
    answers_run: AnswersRun,
    lag: u64,
    pending: Pending,
    fault: Option<Fault>,
    credit_after: Slot,
    credit_cap: u64,
}

/// What `Chain` has run again of the answers it replayed.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct AnswersRun {
    /// Answers of the models this machine runs again, whether it ran them or not.
    pub seen: u64,
    /// Answers of the models it takes as recorded for want of room (`Runner::has_room_to_check`).
    pub taken: u64,
    pub answers: u64,
    pub positions: u64,
    pub credited: u64,
}

/// The file of a model the chain has isn't in the data dir (or isn't that model): nothing can be
/// restored until it is, from this snapshot or any other.
#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct NoModelFile(pub String);

/// A block whose re-execution doesn't match what was recorded.
#[derive(Debug, Clone)]
pub struct Mismatch {
    pub slot: Slot,
    pub details: Vec<Difference>,
}

#[derive(Debug, Clone, thiserror::Error)]
pub enum NotReplayed {
    #[error(transparent)]
    Differs(#[from] Mismatch),
    #[error(transparent)]
    Fault(#[from] Fault),
    #[error(transparent)]
    Weights(#[from] WeightsNeeded),
}

impl NotReplayed {
    fn reason(self) -> anyhow::Error {
        match self {
            NotReplayed::Differs(mismatch) => mismatch.into(),
            NotReplayed::Fault(fault) => fault.into(),
            NotReplayed::Weights(needed) => needed.into(),
        }
    }
}

/// A block's transactions read pieces of an added model's weights that this node has no bytes
/// of: it doesn't have the model's file, and nothing handed them over (`Chain::lend_weights`).
/// The block can't be run until then, which says nothing about whether it is right.
#[derive(Debug, Clone, thiserror::Error)]
#[error(
    "block {slot} has a transaction that reads {} of model {}'s weights, and {}. Its file goes at {}",
    pieces.len(), pieces[0].0.model, pieces[0].1, path.display()
)]
pub struct WeightsNeeded {
    pub slot: Slot,
    pub pieces: Vec<(WeightsPiece, String)>,
    pub path: PathBuf,
}

impl fmt::Display for Mismatch {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(
            f,
            "mismatch at slot {}: {}",
            self.slot,
            in_words(&self.details)
        )
    }
}

impl std::error::Error for Mismatch {}

impl Chain {
    pub fn new(genesis: Genesis, data_dir: &Path) -> Result<Chain> {
        let mut rollup = genesis.rollup(data_dir)?;
        // Added models' weights are read from their files, when a transaction reads them.
        rollup.set_weights_source(Arc::new(models::FileWeights(data_dir.to_path_buf())));
        let header = Header {
            slot: 0,
            unix_timestamp: genesis.genesis_time,
            parent_blockhash: Hash::default(),
            blockhash: rollup.latest_blockhash(),
            state_root: rollup.state_root(),
            transactions_root: [0; 32],
            lane_root: [0; 32],
        };
        // Answers are run again unless the node is told otherwise (`set_answers`): on the
        // processor, with the engine's defaults, the model read the first time one needs it.
        let answers = match genesis.upgrades.model_lane {
            Some(_) => Some(Answers::Run(Arc::new(Runner::new(
                &genesis,
                data_dir,
                Default::default(),
            )?))),
            None => None,
        };
        let genesis_leaves = rollup.state_leaves().into_iter().collect();
        Ok(Chain {
            rollup,
            genesis,
            data_dir: data_dir.to_path_buf(),
            genesis_header: header,
            headers: VecDeque::new(),
            headers_start: 1,
            genesis_leaves,
            landed: HashMap::new(),
            landed_by_slot: VecDeque::new(),
            by_address: HashMap::new(),
            tx_history_slots: None,
            rejected: HashMap::new(),
            rejected_order: VecDeque::new(),
            transaction_count: 0,
            proof_options: None,
            proof_snapshots: VecDeque::new(),
            lane_by_slot: VecDeque::new(),
            asked: AskedBefore::default(),
            proof_slots: PROOF_SLOTS,
            answers,
            answers_run: AnswersRun::default(),
            lag: 0,
            pending: Pending::default(),
            fault: None,
            credit_after: 0,
            credit_cap: u64::MAX,
        })
    }

    /// What replaying a block does with its recorded answers (a chain with the model lane).
    pub fn set_answers(&mut self, answers: Answers) {
        if self.answers.is_some() {
            self.answers = Some(answers);
        }
    }

    /// Whether this node runs `model`'s answers again, and so keeps its file: not one it takes
    /// every answer of as recorded (`trust_answers`, or not among `--models`). It keeps only the
    /// outline of any other.
    pub fn runs(&self, model: &Pubkey) -> bool {
        match &self.answers {
            Some(Answers::Run(runner) | Answers::Pick { runner, .. }) => runner.runs(model),
            Some(Answers::Trust) => false,
            None => true,
        }
    }

    /// Whether replayed answers are run again (`false` without the lane, or when trusted).
    pub fn checks_answers(&self) -> bool {
        match &self.answers {
            Some(Answers::Run(_)) => true,
            Some(Answers::Pick { share, .. }) => *share != Share::None,
            _ => false,
        }
    }

    pub fn pending_answers(&self) -> usize {
        self.pending.len()
    }

    pub fn fault(&self) -> Option<&Fault> {
        self.fault.as_ref()
    }

    pub fn pending_bytes(&self) -> usize {
        self.pending.bytes()
    }

    pub fn pending_held(&self) -> Vec<Held> {
        self.pending.held()
    }

    pub fn set_held_cap(&mut self, bytes: usize) {
        self.pending = Pending::with_cap(bytes);
    }

    pub fn hold_again(&mut self, held: Vec<Held>) -> Result<(), Mismatch> {
        if !matches!(self.answers, Some(Answers::Pick { .. })) {
            return Ok(());
        }
        let now = self.tip().unix_timestamp;
        let early = held
            .into_iter()
            .flat_map(|h| self.pending.add(now, h))
            .collect();
        self.check_held(early)
    }

    pub fn credit_only_after(&mut self, slot: Slot) {
        self.credit_after = slot;
    }

    pub fn set_credit_cap(&mut self, cap: u64) {
        self.credit_cap = cap;
    }

    pub fn check_due(&mut self, now: i64) -> Result<(), Mismatch> {
        self.check_due_and(now, Vec::new())
    }

    fn check_due_and(&mut self, now: i64, mut held: Vec<Held>) -> Result<(), Mismatch> {
        let picker = match &self.answers {
            Some(Answers::Pick { picker, .. }) => picker.clone(),
            _ => return Ok(()),
        };
        held.extend(self.pending.take_due(now, &|key| picker.delay(key)));
        self.check_held(held)
    }

    fn credit<'a>(&self, answers: impl Iterator<Item = (&'a Pubkey, Slot)>) -> u64 {
        let mut by_conversation: HashMap<&Pubkey, u64> = HashMap::new();
        for (conversation, _) in answers.filter(|(_, slot)| *slot > self.credit_after) {
            *by_conversation.entry(conversation).or_default() += 1;
        }
        by_conversation
            .values()
            .map(|&n| n.min(self.credit_cap))
            .sum()
    }

    pub fn check_pending(&mut self) -> Result<(), Mismatch> {
        let all = self.pending.take_all();
        self.check_held(all)
    }

    fn check_held(&mut self, held: Vec<Held>) -> Result<(), Mismatch> {
        let runner = match &self.answers {
            Some(Answers::Pick { runner, .. }) if !held.is_empty() => runner.clone(),
            _ => return Ok(()),
        };
        let held = held
            .into_iter()
            .filter(|h| runner.has_room_to_check(&h.request.state.model))
            .collect();
        let (passes, unreadable) = runs(held);
        let at = self.slot();
        let not_an_answer = |h: &Held| Told::NotAnAnswer {
            answer: named(None, &h.answer),
        };
        let who = |h: &Held| {
            format!(
                "answer ({} at slot {}, held in block {})",
                h.answer.conversation, h.answer.request_slot, h.slot
            )
        };
        let mut wrong: Vec<(Slot, Difference)> = unreadable
            .iter()
            .map(|h| {
                (
                    h.slot,
                    Difference::new(
                        not_an_answer(h),
                        format!("{}: it ended in a way no answer does", who(h)),
                    ),
                )
            })
            .collect();
        let mut read = Vec::new();
        let mut unchecked = Vec::new();
        for (pass, readings) in passes.iter().zip(runner.read_runs(&passes)) {
            for (h, reading) in pass.held.iter().zip(readings) {
                match reading {
                    Ok(reading) => {
                        let model = h.request.state.model;
                        self.fault.take_if(|fault| fault.model == model);
                        read.push((&h.answer.conversation, h.slot));
                        self.answers_run.answers += 1;
                        self.answers_run.positions += u64::from(h.answer.positions_read)
                            + u64::from(h.answer.positions_written);
                        if let Some(differs) = reading.differs {
                            let said =
                                format!("{}: recorded {}; {differs}", who(h), summary(&h.answer));
                            let told = Told::Answer {
                                answer: named(None, &h.answer),
                                words: differs.words_part(),
                            };
                            wrong.push((h.slot, Difference::new(told, said)));
                        }
                    }
                    Err(e) => match Fault::of(at, h.request.state.model, &e) {
                        Some(fault) => {
                            unchecked.push(h.clone());
                            self.fault = Some(fault);
                        }
                        None => {
                            let said = format!("{}: can't run it: {e}", who(h));
                            wrong.push((h.slot, Difference::new(not_an_answer(h), said)));
                        }
                    },
                }
            }
        }
        let now = self.tip().unix_timestamp;
        for held in unchecked {
            self.pending.add(now, held);
        }
        let credited = self.credit(read.into_iter());
        self.answers_run.credited += credited;
        let Some(slot) = wrong.iter().map(|(slot, _)| *slot).min() else {
            return Ok(());
        };
        let details = wrong
            .into_iter()
            .filter(|(at, _)| *at == slot)
            .map(|(_, said)| said)
            .collect();
        Err(Mismatch { slot, details })
    }

    pub fn set_lag(&mut self, slots: u64) {
        self.lag = slots;
    }

    /// Whether the chain has the model lane at its tip.
    pub fn has_lane(&self) -> bool {
        self.rollup.model_lane_active_at(self.slot())
    }

    /// Whether the chain has the model lane, or a slot it starts at.
    pub fn expects_lane(&self) -> bool {
        self.answers.is_some()
    }

    /// The answers this chain has run again since it was opened, in blocks that matched.
    pub fn answers_run(&self) -> AnswersRun {
        self.answers_run
    }

    /// The models whose answers this machine takes as recorded, for want of room to run them.
    pub fn taken_as_recorded(&self) -> Vec<Pubkey> {
        match &self.answers {
            Some(Answers::Run(runner) | Answers::Pick { runner, .. }) => runner.taken_as_recorded(),
            _ => Vec::new(),
        }
    }

    pub fn leave_out_unrun(&self) {
        let Some(Answers::Run(runner) | Answers::Pick { runner, .. }) = &self.answers else {
            return;
        };
        let mut models = Vec::new();
        self.rollup.scan_accounts(|key, account| {
            if let Some(terms) = ModelTerms::at(key, account.owner(), account.data()) {
                models.push(terms.model);
            }
        });
        runner.leave_out_unrun(&models);
    }

    /// The memory this machine has free, as its runner of answers is told.
    #[cfg(feature = "test-hooks")]
    pub fn fake_free_memory(&self, bytes: u64) {
        if let Some(Answers::Run(runner) | Answers::Pick { runner, .. }) = &self.answers {
            runner.fake_free_memory(bytes);
        }
    }

    #[cfg(feature = "test-hooks")]
    pub fn fake_engine_error(&self, why: Option<String>) {
        if let Some(Answers::Run(runner) | Answers::Pick { runner, .. }) = &self.answers {
            runner.fake_engine_error(why);
        }
    }

    /// The model lane's work in `slot`'s block, while held (`None` for a block without any).
    pub fn block_lane(&self, slot: Slot) -> Option<Arc<LaneWork>> {
        let i = self
            .lane_by_slot
            .binary_search_by_key(&slot, |(s, _)| *s)
            .ok()?;
        Some(self.lane_by_slot[i].1.clone())
    }

    /// Switch post-quantum keys on from this chain's next block, for a chain that has been
    /// running without them, and record that slot in the data dir's `genesis.json`: every
    /// later start, restore and replay then applies them from the same block. Returns the
    /// slot. Nothing about the blocks so far changes, the genesis hash included.
    ///
    /// The slot is on disk before this chain applies it, so no block is ever produced under
    /// a rule that isn't recorded. If the node stops in between, the next start finds the
    /// slot recorded and the tip still before it.
    pub fn start_post_quantum_keys(&mut self, data_dir: &Path) -> Result<Slot> {
        let slot = self.slot() + 1;
        let genesis = self.genesis.with_post_quantum_keys_from(data_dir, slot)?;
        self.rollup
            .schedule_post_quantum(slot)
            .map_err(|e| anyhow!(e))?;
        self.genesis = genesis;
        Ok(slot)
    }

    /// Bring in the model lane from the block at `slot` (the next one when unset), for a chain
    /// that has been running without it, and record that with the lane's rules and the prices of
    /// the genesis models (`config.lane`, `config.models`) in the data dir's `genesis.json`.
    /// Returns the slot. As with post-quantum keys, nothing about the blocks so far changes, the
    /// genesis hash included, and the slot is on disk before any block is under the new rule.
    pub fn start_model_lane(
        &mut self,
        data_dir: &Path,
        slot: Option<Slot>,
        config: &GenesisConfig,
    ) -> Result<Slot> {
        let slot = slot.unwrap_or(self.slot() + 1);
        if slot <= self.slot() {
            bail!("the model lane can't start at slot {slot}: the chain is at slot {} already. Set [upgrades] model_lane_from to a later one", self.slot());
        }
        let genesis = self.genesis.with_model_lane_from(data_dir, slot, config)?;
        let (rules, terms) = genesis.lane_start(data_dir)?.expect("just given the lane");
        self.rollup
            .schedule_model_lane(slot, &rules, &terms)
            .map_err(|e| anyhow!(e))?;
        self.answers = Some(Answers::Run(Arc::new(Runner::new(
            &genesis,
            data_dir,
            Default::default(),
        )?)));
        self.genesis = genesis;
        Ok(slot)
    }

    /// Bring in answer levels from the block at `slot` (the next one when unset), for a chain
    /// that has the model lane by then, and record that in the data dir's `genesis.json`.
    /// Returns the slot. Nothing about the blocks so far changes.
    pub fn start_answer_levels(&mut self, data_dir: &Path, slot: Option<Slot>) -> Result<Slot> {
        let slot = slot.unwrap_or(self.slot() + 1);
        if slot <= self.slot() {
            bail!("answer levels can't start at slot {slot}: the chain is at slot {} already. Set [upgrades] answer_levels_from to a later one", self.slot());
        }
        let genesis = self.genesis.with_answer_levels_from(data_dir, slot)?;
        self.rollup
            .schedule_answer_levels(slot)
            .map_err(|e| anyhow!(e))?;
        self.genesis = genesis;
        Ok(slot)
    }

    pub fn start_bigger_models(&mut self, data_dir: &Path, slot: Option<Slot>) -> Result<Slot> {
        let slot = slot.unwrap_or(self.slot() + 1);
        if slot <= self.slot() {
            bail!("bigger models can't start at slot {slot}: the chain is at slot {} already. Set [upgrades] bigger_models_from to a later one", self.slot());
        }
        let genesis = self.genesis.with_bigger_models_from(data_dir, slot)?;
        self.rollup
            .schedule_bigger_models(slot)
            .map_err(|e| anyhow!(e))?;
        self.genesis = genesis;
        Ok(slot)
    }

    // ----- models added after genesis -----

    /// The files of the models `record`'s block adds that this chain doesn't hold yet: the
    /// block can't be run without them.
    pub fn models_needed(&self, record: &BlockRecord) -> Vec<ModelFile> {
        // A model the chain never announced has no file to get: the block will be refused.
        let announced = |m: &Pubkey| {
            self.rollup
                .get_account(m)
                .as_ref()
                .and_then(ModelRecord::of)
                .filter(|r| !r.live)
        };
        // Each once, however often the record names it (the block will be refused for that).
        let added: BTreeSet<Pubkey> = record
            .added_models()
            .unwrap_or_default()
            .into_iter()
            .collect();
        added
            .iter()
            .filter(|m| !self.rollup.holds_model(m))
            .filter_map(announced)
            .map(|r| ModelFile::of(&r))
            .collect()
    }

    /// Read those files from the data dir and hold them, before `replay`: the file of a model
    /// this node runs, the outline of any other.
    pub fn hold_models(&mut self, record: &BlockRecord) -> Result<(), ModelNeeded> {
        for file in self.models_needed(record) {
            let runs = self.runs(&file.model);
            let prepared =
                models::ready(&self.data_dir, &file, runs).map_err(|why| ModelNeeded {
                    slot: record.slot,
                    file,
                    path: match runs {
                        true => models::path(&self.data_dir, &file.model),
                        false => models::outline_path(&self.data_dir, &file.model),
                    },
                    why,
                })?;
            self.rollup.provide_model(prepared);
        }
        Ok(())
    }

    /// Start keeping proof snapshots (from the next block; set it before replay).
    pub fn set_proof_snapshots(&mut self, options: Option<ProofSnapshotOptions>) {
        self.proof_options = options.filter(|o| o.every > 0 && o.keep > 0);
    }

    /// The snapshot at `slot`, if one is kept.
    pub fn proof_snapshot(&self, slot: Slot) -> Option<Arc<ProofSnapshot>> {
        self.proof_snapshots
            .iter()
            .find(|s| s.slot == slot)
            .cloned()
    }

    /// The newest snapshot.
    pub fn latest_proof_snapshot(&self) -> Option<Arc<ProofSnapshot>> {
        self.proof_snapshots.back().cloned()
    }

    /// Slots with a snapshot, oldest first.
    pub fn proof_snapshot_slots(&self) -> Vec<Slot> {
        self.proof_snapshots.iter().map(|s| s.slot).collect()
    }

    fn snapshot_if_due(&mut self, slot: Slot, state_root: [u8; 32]) {
        let Some(options) = self.proof_options else {
            return;
        };
        if slot % options.every != 0 {
            return;
        }
        let leaves = self.rollup.state_leaves();
        debug_assert_eq!(
            neuron_sequencer::state_root::merkle_root(leaves.iter().map(|(_, l)| *l).collect()),
            state_root
        );
        self.proof_snapshots.push_back(Arc::new(ProofSnapshot {
            slot,
            state_root,
            leaves,
        }));
        while self.proof_snapshots.len() > options.keep {
            self.proof_snapshots.pop_front();
        }
    }

    /// Keep landed transactions for only this many slots (`None`: all).
    pub fn set_tx_history_slots(&mut self, slots: Option<u64>) {
        self.tx_history_slots = slots;
        self.prune_landed();
    }

    /// Keep what proves an answer (`answer_proof`) for this many slots, `PROOF_SLOTS` unless set.
    pub fn set_proof_slots(&mut self, slots: u64) {
        self.proof_slots = slots;
        self.prune_landed();
    }

    pub fn slot(&self) -> Slot {
        self.rollup.slot()
    }

    pub fn genesis_hash(&self) -> Hash {
        self.genesis_header.blockhash
    }

    /// The header of `slot`, while it's held (genesis always is).
    pub fn header(&self, slot: Slot) -> Option<&Header> {
        if slot == 0 {
            return Some(&self.genesis_header);
        }
        self.headers
            .get(slot.checked_sub(self.headers_start)? as usize)
    }

    /// The oldest block whose header is still held. That can be well before
    /// `first_available_slot`, when an answer is still proven from there.
    pub fn first_header_slot(&self) -> Slot {
        self.headers_start.max(1)
    }

    pub fn tip(&self) -> &Header {
        self.headers.back().unwrap_or(&self.genesis_header)
    }

    pub fn transaction_count(&self) -> u64 {
        self.transaction_count
    }

    pub fn get_transaction(&self, signature: &Signature) -> Option<Arc<IndexedTx>> {
        self.landed.get(signature).cloned()
    }

    /// The oldest slot whose block (header and transactions) is still held: 0 unless
    /// `tx_history_slots` prunes them or the chain was restored from a snapshot. Every slot
    /// from here to the tip has a block.
    pub fn first_available_slot(&self) -> Slot {
        let held = if self.headers_start <= 1 {
            0
        } else {
            self.headers_start
        };
        match self.tx_history_slots {
            Some(keep) => self.slot().saturating_sub(keep).max(held),
            None => held,
        }
    }

    /// The transactions that landed in `slot`, in block order (empty for an empty
    /// block, or a slot older than `first_available_slot`).
    pub fn block_transactions(&self, slot: Slot) -> Vec<Arc<IndexedTx>> {
        match self.landed_by_slot.binary_search_by_key(&slot, |(s, _)| *s) {
            Ok(i) => self.landed_by_slot[i]
                .1
                .iter()
                .filter_map(|sig| self.landed.get(sig).cloned())
                .collect(),
            Err(_) => Vec::new(),
        }
    }

    /// The record of a held block, as the block log has it: `None` for genesis, a slot past
    /// the tip or one older than `first_available_slot`.
    pub fn record(&self, slot: Slot) -> Option<BlockRecord> {
        if slot == 0 || slot < self.first_available_slot() {
            return None;
        }
        let header = self.header(slot)?;
        let lane = self.block_lane(slot);
        Some(BlockRecord {
            slot,
            unix_timestamp: header.unix_timestamp,
            parent_blockhash: header.parent_blockhash.to_string(),
            blockhash: header.blockhash.to_string(),
            state_root: hex::encode(header.state_root),
            transactions: self
                .block_transactions(slot)
                .iter()
                .map(|t| crate::store::TxRecord::new(&t.tx, &t.outcome))
                .collect(),
            added: lane
                .iter()
                .flat_map(|w| w.added.iter().map(Pubkey::to_string))
                .collect(),
            expired: lane
                .iter()
                .flat_map(|w| w.expired.iter().map(crate::store::ExpiredRecord::new))
                .collect(),
            answers: lane
                .iter()
                .flat_map(|w| w.answers.iter().map(crate::store::AnswerRecord::new))
                .collect(),
        })
    }

    /// Where a held landed transaction sits: (slot, position among the block's landed
    /// transactions).
    fn position(&self, signature: &Signature) -> Option<(Slot, u32)> {
        let slot = self.landed.get(signature)?.slot;
        let i = self
            .landed_by_slot
            .binary_search_by_key(&slot, |(s, _)| *s)
            .ok()?;
        let index = self.landed_by_slot[i]
            .1
            .iter()
            .position(|s| s == signature)?;
        Some((slot, index as u32))
    }

    fn at_position(&self, (slot, index): (Slot, u32)) -> Option<Arc<IndexedTx>> {
        let i = self
            .landed_by_slot
            .binary_search_by_key(&slot, |(s, _)| *s)
            .ok()?;
        let signature = self.landed_by_slot[i].1.get(index as usize)?;
        self.landed.get(signature).cloned()
    }

    /// Landed transactions that include `address` as an account key, newest first
    /// (later slot first, then later in the block), at most `limit`. `before`: only
    /// transactions older than that one (nothing if it isn't held). `until`: stop at
    /// that one, excluding it (ignored if it isn't held). Both are positions, so they
    /// may be transactions that don't involve `address`.
    pub fn signatures_for_address(
        &self,
        address: &Pubkey,
        limit: usize,
        before: Option<&Signature>,
        until: Option<&Signature>,
    ) -> Vec<Arc<IndexedTx>> {
        let Some(list) = self.by_address.get(address) else {
            return Vec::new();
        };
        let end = match before {
            None => list.len(),
            Some(sig) => match self.position(sig) {
                Some(pos) => list.partition_point(|e| *e < pos),
                None => return Vec::new(),
            },
        };
        let start = match until.and_then(|sig| self.position(sig)) {
            Some(pos) => list.partition_point(|e| *e <= pos),
            None => 0,
        };
        (start..end)
            .rev()
            .take(limit)
            .filter_map(|i| self.at_position(list[i]))
            .collect()
    }

    /// Number of addresses in the getSignaturesForAddress index.
    pub fn indexed_address_count(&self) -> usize {
        self.by_address.len()
    }

    pub fn status(&self, signature: &Signature) -> Option<TxStatus> {
        if let Some(t) = self.landed.get(signature) {
            return Some(TxStatus {
                slot: t.slot,
                err: t.outcome.status.clone().err(),
            });
        }
        self.rejected.get(signature).cloned()
    }

    /// Number of rejected statuses held (bounded; see `REJECTED_RETENTION_SLOTS`).
    pub fn rejected_count(&self) -> usize {
        self.rejected.len()
    }

    /// The bytes of a piece of an added model's weights for the next block, from a node that has
    /// its file, for a block `replay` says needs them. They must be the ones the chain's leaf says.
    pub fn lend_weights(&mut self, account: &Pubkey, bytes: &[u8]) -> Result<(), String> {
        self.rollup.lend_weights(account, bytes)
    }

    /// `txs`, without any that reads pieces of an added model's weights this node can't read
    /// (it doesn't have the file): a block of it couldn't be run. For the node that makes blocks.
    pub fn readable(&mut self, txs: Vec<Transaction>) -> Vec<Transaction> {
        if self.rollup.gather_weights(&txs).is_ok() {
            return txs;
        }
        let rollup = &mut self.rollup;
        txs.into_iter()
            .filter(|tx| match rollup.gather_weights(std::slice::from_ref(tx)) {
                Ok(()) => true,
                Err(missing) => {
                    warn!(
                        "transaction {} is left out: it reads model {}'s weights, and {}",
                        tx.signatures[0], missing[0].0.model, missing[0].1
                    );
                    false
                }
            })
            .collect()
    }

    /// Execute the next block and index it. Returns the block and its log record.
    pub fn produce(&mut self, txs: Vec<Transaction>, unix_timestamp: i64) -> (Block, BlockRecord) {
        let (block, record, _) = self.produce_with_lane(txs, unix_timestamp, LaneWork::default());
        (block, record)
    }

    /// `produce`, with the model lane's work after the transactions: what of it applies is in
    /// the block, and the rest is returned with the reason.
    pub fn produce_with_lane(
        &mut self,
        txs: Vec<Transaction>,
        unix_timestamp: i64,
        work: LaneWork,
    ) -> (Block, BlockRecord, Vec<Refused>) {
        // What an answer's question was has to be proven before the answer is in.
        let asked = (!work.answers.is_empty()).then(|| Asked::before(&self.rollup, &work));
        let (block, refused) =
            self.rollup
                .produce_block_with_lane(txs.clone(), unix_timestamp, work);
        let record = BlockRecord::new(&block, &txs);
        if let Some(asked) = asked.filter(|_| !block.lane.answers.is_empty()) {
            self.asked.push(block.slot, asked);
        }
        self.index(&block, txs);
        (block, record, refused)
    }

    /// The proof of an answer of `conversation`'s: the one in the block at `slot`, or to the
    /// question in that block, or the newest. `None` when no held block has it, and the slot of its
    /// block as the error when one does and its proof isn't kept.
    pub fn answer_proof(
        &self,
        conversation: &Pubkey,
        slot: Option<Slot>,
    ) -> Result<Option<AnswerProof>, Slot> {
        let wanted = |at: Slot, work: &LaneWork| {
            work.answers.iter().any(|a| {
                a.conversation == *conversation
                    && slot.is_none_or(|s| s == at || s == a.request_slot)
            })
        };
        let Some((at, work)) = self
            .lane_by_slot
            .iter()
            .rev()
            .find(|(at, work)| wanted(*at, work))
        else {
            return Ok(None);
        };
        self.asked
            .get(*at)
            .and_then(|asked| asked.proof(*at, work, conversation))
            .map(Some)
            .ok_or(*at)
    }

    fn index(&mut self, block: &Block, txs: Vec<Transaction>) {
        self.push_header(Header {
            slot: block.slot,
            unix_timestamp: block.unix_timestamp,
            parent_blockhash: block.parent_blockhash,
            blockhash: block.blockhash,
            state_root: block.state_root,
            transactions_root: block.transactions_root,
            lane_root: block.lane_root,
        });
        if !block.lane.is_empty() {
            self.lane_by_slot
                .push_back((block.slot, Arc::new(block.lane.clone())));
        }
        self.snapshot_if_due(block.slot, block.state_root);
        self.index_transactions(
            block.slot,
            block.unix_timestamp,
            txs,
            &block.transactions,
            true,
        );
        self.prune_rejected(block.slot);
        self.prune_landed();
    }

    fn push_header(&mut self, header: Header) {
        if self.headers.is_empty() {
            self.headers_start = header.slot;
        }
        debug_assert_eq!(header.slot, self.headers_start + self.headers.len() as u64);
        self.headers.push_back(header);
    }

    /// Index a block's transactions: landed ones for lookups (counted when `count`), and
    /// statuses of rejected ones.
    fn index_transactions(
        &mut self,
        slot: Slot,
        block_time: i64,
        txs: Vec<Transaction>,
        outcomes: &[TxOutcome],
        count: bool,
    ) {
        let mut landed = Vec::new();
        for (tx, outcome) in txs.into_iter().zip(outcomes) {
            let signature = outcome.signature;
            if outcome.processed {
                if count {
                    self.transaction_count += 1;
                }
                self.rejected.remove(&signature);
                let position = (slot, landed.len() as u32);
                for key in unique_keys(&tx) {
                    self.by_address.entry(key).or_default().push_back(position);
                }
                self.landed.insert(
                    signature,
                    Arc::new(IndexedTx {
                        slot,
                        block_time,
                        tx,
                        outcome: outcome.clone(),
                    }),
                );
                landed.push(signature);
            } else if !self.landed.contains_key(&signature) {
                // A duplicate of a landed transaction must not shadow its real status.
                self.rejected.insert(
                    signature,
                    TxStatus {
                        slot,
                        err: outcome.status.clone().err(),
                    },
                );
                self.rejected_order.push_back((slot, signature));
            }
        }
        if !landed.is_empty() {
            self.landed_by_slot.push_back((slot, landed));
        }
    }

    // ----- snapshots -----

    /// The chain at its tip, for `Snapshot::write`: what the rollup is besides its accounts,
    /// and the accounts that differ from genesis.
    pub fn snapshot(&self) -> Snapshot {
        let leaves = self.rollup.state_leaves();
        let live: HashSet<Pubkey> = leaves.iter().map(|(k, _)| *k).collect();
        // The weights of a model added since are in its file.
        let added = self.rollup.added_models();
        let weights: HashSet<&(Pubkey, [u8; 32])> = added.values().flatten().collect();
        let models = added.keys().map(|m| {
            let record = self
                .rollup
                .get_account(m)
                .as_ref()
                .and_then(ModelRecord::of);
            ModelFile::of(&record.expect("a live model has its record"))
        });
        let models = models.collect();
        let changed = leaves
            .iter()
            .filter(|(k, leaf)| self.genesis_leaves.get(k) != Some(leaf))
            .filter(|leaf| !weights.contains(leaf))
            .map(|(k, _)| (*k, self.rollup.get_account(k).expect("a live account")))
            .collect();
        let mut deleted: Vec<Pubkey> = self
            .genesis_leaves
            .keys()
            .filter(|k| !live.contains(k))
            .copied()
            .collect();
        deleted.sort();
        Snapshot {
            genesis_blockhash: self.genesis_hash(),
            meta: self.rollup.meta(),
            tip: self.tip().clone(),
            transaction_count: self.transaction_count,
            models,
            changed,
            deleted,
        }
    }

    /// The chain as it was when `snapshot` was taken: genesis rebuilt from the data dir,
    /// with the snapshot's accounts and state on top, checked against its state root. Its
    /// history starts at the snapshot's slot; `index_history` brings back recent blocks.
    pub fn restore(genesis: Genesis, data_dir: &Path, snapshot: Snapshot) -> Result<Chain> {
        Chain::restore_with(genesis, data_dir, snapshot, None)
    }

    /// `restore`, with recorded answers handled as `answers` says (`None`: the default). That
    /// also says which models' files it needs: the outline does for one it doesn't run.
    pub fn restore_with(
        genesis: Genesis,
        data_dir: &Path,
        snapshot: Snapshot,
        answers: Option<Answers>,
    ) -> Result<Chain> {
        let mut chain = Chain::new(genesis, data_dir)?;
        if let Some(a) = answers {
            chain.set_answers(a);
        }
        if snapshot.genesis_blockhash != chain.genesis_hash() {
            bail!(
                "the snapshot belongs to the chain with genesis {}, not {}",
                snapshot.genesis_blockhash,
                chain.genesis_hash()
            );
        }
        if snapshot.tip.slot != snapshot.meta.slot
            || snapshot.tip.blockhash != snapshot.meta.blockhash
        {
            bail!("the snapshot's tip header isn't its block");
        }
        let Snapshot {
            meta,
            tip,
            transaction_count,
            models,
            changed,
            deleted,
            ..
        } = snapshot;
        for file in &models {
            let runs = chain.runs(&file.model);
            let prepared = models::ready(data_dir, file, runs).map_err(|why| NoModelFile(format!(
                "the chain has the model {} since before slot {}, and {why}. Its file (sha256 {}) goes at {}{}",
                file.model,
                meta.slot,
                hex::encode(file.sha256),
                models::path(data_dir, &file.model).display(),
                match runs {
                    true => String::new(),
                    false => format!(
                        ", or its outline at {}",
                        models::outline_path(data_dir, &file.model).display()
                    ),
                }
            )))?;
            chain.rollup.provide_model(prepared);
        }
        let added: Vec<Pubkey> = models.iter().map(|m| m.model).collect();
        chain
            .rollup
            .restore(meta, changed, &deleted, &added)
            .map_err(|e| anyhow!("restoring the snapshot: {e}"))?;
        chain.headers_start = tip.slot;
        chain.headers.push_back(tip);
        chain.transaction_count = transaction_count;
        Ok(chain)
    }

    /// Bring back what lookups need about the blocks before the snapshot this chain was
    /// restored from (`History`, filled from their records): headers, landed transactions,
    /// the address index. Returns how many blocks came back (0 if the records don't join up
    /// with the snapshot's block).
    pub fn index_history(&mut self, history: History) -> usize {
        let tip = self.tip().clone();
        if self.headers.len() != 1
            || self.headers_start != tip.slot
            || history.tip.blockhash != tip.blockhash
        {
            warn!("history is only for a chain just restored from the same snapshot");
            return 0;
        }
        let History {
            headers,
            blocks,
            lane,
            ..
        } = history;
        let joins = headers.back().is_some_and(|h| {
            h.slot == tip.slot && h.blockhash == tip.blockhash && h.state_root == tip.state_root
        });
        if !joins {
            if !headers.is_empty() {
                warn!("the block log's records don't end at the snapshot's block {}: no history before it", tip.slot);
            }
            return 0;
        }
        let n = headers.len();
        self.headers_start = headers.front().expect("at least the tip").slot;
        self.headers = headers;
        for (slot, block_time, txs, outcomes) in blocks {
            self.index_transactions(slot, block_time, txs, &outcomes, false);
        }
        self.lane_by_slot = lane;
        self.prune_landed();
        n
    }

    fn prune_rejected(&mut self, slot: Slot) {
        while let Some(&(at, signature)) = self.rejected_order.front() {
            let expired = at + REJECTED_RETENTION_SLOTS < slot;
            if !expired && self.rejected_order.len() <= MAX_REJECTED {
                break;
            }
            self.rejected_order.pop_front();
            // Only if it wasn't rejected again (or landed) later.
            if self.rejected.get(&signature).is_some_and(|s| s.slot == at) {
                self.rejected.remove(&signature);
            }
        }
    }

    fn prune_landed(&mut self) {
        let Some(keep) = self.tx_history_slots else {
            return;
        };
        let oldest = self.slot().saturating_sub(keep);
        // An answer can be proven for longer than its block is held. That takes every header
        // from the block before the answer's on.
        self.asked
            .drop_to(self.slot().saturating_sub(keep.max(self.proof_slots)));
        let proven = self
            .asked
            .oldest()
            .map_or(oldest, |slot| oldest.min(slot - 1));
        // Otherwise headers go with their blocks' transactions (genesis is kept apart, always).
        while self.headers.len() > 1 && self.headers_start < proven {
            self.headers.pop_front();
            self.headers_start += 1;
        }
        while self
            .lane_by_slot
            .front()
            .is_some_and(|(slot, _)| *slot < proven)
        {
            self.lane_by_slot.pop_front();
        }
        while let Some((slot, _)) = self.landed_by_slot.front() {
            if *slot >= oldest {
                break;
            }
            let (_, signatures) = self.landed_by_slot.pop_front().unwrap();
            for signature in signatures {
                let Some(t) = self.landed.remove(&signature) else {
                    continue;
                };
                // This slot is the oldest held, so its entries are at the front.
                for key in unique_keys(&t.tx) {
                    if let Some(list) = self.by_address.get_mut(&key) {
                        while list.front().is_some_and(|(s, _)| *s < oldest) {
                            list.pop_front();
                        }
                        if list.is_empty() {
                            self.by_address.remove(&key);
                        }
                    }
                }
            }
        }
    }

    /// Re-execute a recorded block and compare it with the record.
    pub fn replay(&mut self, record: &BlockRecord) -> Result<Block, NotReplayed> {
        self.replay_recorded(record).map(|(block, _)| block)
    }

    /// `replay`, also giving this node's own record of the block: what a node that follows
    /// another writes to its log, so its data dir holds what it computed, not what it was told.
    /// After a mismatch the chain has run the block its own way and is no longer the one the
    /// record belongs to: the caller stops there.
    pub fn replay_recorded(
        &mut self,
        record: &BlockRecord,
    ) -> Result<(Block, BlockRecord), NotReplayed> {
        let mismatch = |details: Vec<Difference>| Mismatch {
            slot: record.slot,
            details,
        };
        let one = |told: Told, said: String| mismatch(vec![Difference::new(told, said)]);
        let txs = record
            .decode_transactions()
            .map_err(|e| one(Told::Unreadable, e.to_string()))?;
        let work = record
            .lane_work()
            .map_err(|e| one(Told::Unreadable, format!("{e:#}")))?;
        if record.slot != self.slot() + 1 {
            let said = format!("recorded slot {} follows slot {}", record.slot, self.slot());
            return Err(one(Told::Order, said).into());
        }
        // The bytes of the weights the transactions read, from the files here or handed over.
        self.rollup
            .gather_weights(&txs)
            .map_err(|pieces| WeightsNeeded {
                slot: record.slot,
                path: models::path(&self.data_dir, &pieces[0].0.model),
                pieces,
            })?;
        // Each answer is run again before the block, from its conversation as it waits: the
        // block's transactions can't change what it asks (see `crate::lane`).
        let mut ran = AnswersRun::default();
        let mut early = Vec::new();
        if !work.answers.is_empty() {
            let rollup = &self.rollup;
            let mut later = Vec::new();
            let runner = match &self.answers {
                Some(Answers::Run(runner)) => Some(runner.clone()),
                Some(Answers::Pick {
                    runner,
                    picker,
                    share,
                }) => {
                    let fraction = share.fraction(self.lag);
                    if fraction.n >= fraction.d {
                        Some(runner.clone())
                    } else {
                        let (asked, details) = claimed(&work.answers, |key| {
                            rollup.get_account(key).as_ref().and_then(Conversation::of)
                        });
                        if !details.is_empty() {
                            return Err(mismatch(details).into());
                        }
                        let (asked, taken): (Vec<_>, Vec<_>) =
                            asked.into_iter().partition(|(_, request, _)| {
                                runner.has_room_to_check(&request.state.model)
                            });
                        ran.taken = taken.len() as u64;
                        let picked = asked
                            .into_iter()
                            .filter(|(_, _, a)| picker.picks(&a.conversation, fraction));
                        later = picked
                            .map(|(_, request, answer)| Held {
                                slot: record.slot,
                                request,
                                answer: answer.clone(),
                            })
                            .collect();
                        None
                    }
                }
                _ => None,
            };
            if let Some(runner) = runner {
                let checked = check_answers(&runner, &work.answers, |key| {
                    rollup.get_account(key).as_ref().and_then(Conversation::of)
                });
                if !checked.details.is_empty() {
                    return Err(mismatch(checked.details).into());
                }
                let fault = checked
                    .fault
                    .and_then(|(model, e)| Fault::of(record.slot, model, &e));
                if let Some(fault) = fault {
                    self.fault = Some(fault.clone());
                    return Err(fault.into());
                }
                self.fault.take_if(|fault| fault.slot == record.slot);
                ran.taken = checked.taken;
                ran.answers = checked.run.len() as u64;
                ran.credited =
                    self.credit(checked.run.iter().map(|a| (&a.conversation, record.slot)));
                ran.positions = checked
                    .run
                    .iter()
                    .map(|a| u64::from(a.positions_read) + u64::from(a.positions_written))
                    .sum();
            }
            // The answers of a model taken as recorded are counted apart, not as seen.
            ran.seen = work.answers.len() as u64 - ran.taken;
            for held in later {
                early.extend(self.pending.add(record.unix_timestamp, held));
            }
        }
        let (block, own, refused) = self.produce_with_lane(txs, record.unix_timestamp, work);

        let mut details: Vec<Difference> = refused
            .iter()
            .map(|r| {
                Difference::new(
                    Told::Work,
                    format!("the lane's work for {} doesn't apply: {}", r.what, r.reason),
                )
            })
            .collect();
        let root = Told::StateRoot {
            recorded: root_in(&record.state_root),
            ran: hex::encode(block.state_root),
        };
        let mut check = |told: Told, field: &str, recorded: String, replayed: String| {
            if recorded != replayed {
                let said = format!("{field}: recorded {recorded}, replayed {replayed}");
                details.push(Difference::new(told, said));
            }
        };
        check(
            Told::Time,
            "unix_timestamp",
            record.unix_timestamp.to_string(),
            block.unix_timestamp.to_string(),
        );
        check(
            Told::ParentBlockhash,
            "parent_blockhash",
            record.parent_blockhash.clone(),
            block.parent_blockhash.to_string(),
        );
        check(
            root,
            "state_root",
            record.state_root.clone(),
            hex::encode(block.state_root),
        );
        check(
            Told::Blockhash,
            "blockhash",
            record.blockhash.clone(),
            block.blockhash.to_string(),
        );
        for (i, (rec, out)) in record
            .transactions
            .iter()
            .zip(&block.transactions)
            .enumerate()
        {
            let replayed_err = out.status.clone().err();
            if rec.err != replayed_err || rec.fee != out.fee || rec.processed != out.processed {
                let said = format!(
                    "tx {i} ({}): recorded err {:?} fee {}, replayed err {:?} fee {}{}",
                    rec.signature,
                    rec.err,
                    rec.fee,
                    replayed_err,
                    out.fee,
                    if out.processed {
                        ""
                    } else {
                        " (rejected before execution)"
                    }
                );
                details.push(Difference::new(Told::Transaction { index: i }, said));
            }
        }
        if details.is_empty() {
            self.answers_run.seen += ran.seen;
            self.answers_run.taken += ran.taken;
            self.answers_run.answers += ran.answers;
            self.answers_run.positions += ran.positions;
            self.answers_run.credited += ran.credited;
            self.check_due_and(record.unix_timestamp, early)?;
            Ok((block, own))
        } else {
            Err(mismatch(details).into())
        }
    }
}

/// The blocks before a snapshot, read back from their records for `Chain::index_history`
/// (nothing is re-executed: each record was checked when its block was made). Takes records
/// oldest first and keeps only an unbroken run ending at the snapshot's block, at most
/// `tx_history_slots` long.
pub struct History {
    tip: Header,
    keep: Option<u64>,
    headers: VecDeque<Header>,
    blocks: VecDeque<(Slot, i64, Vec<Transaction>, Vec<TxOutcome>)>,
    lane: VecDeque<(Slot, Arc<LaneWork>)>,
}

impl History {
    /// For `chain`, just restored from a snapshot.
    pub fn new(chain: &Chain) -> Self {
        History {
            tip: chain.tip().clone(),
            keep: chain.tx_history_slots,
            headers: VecDeque::new(),
            blocks: VecDeque::new(),
            lane: VecDeque::new(),
        }
    }

    /// The first slot worth reading.
    pub fn from_slot(&self) -> Slot {
        match self.keep {
            Some(keep) => self.tip.slot.saturating_sub(keep).max(1),
            None => 1,
        }
    }

    pub fn push(&mut self, record: BlockRecord) -> Result<()> {
        if record.slot > self.tip.slot || record.slot < self.from_slot() {
            return Ok(());
        }
        if self
            .headers
            .back()
            .is_some_and(|h| h.slot + 1 != record.slot)
        {
            // A gap: only what follows it can join up with the tip.
            self.headers.clear();
            self.blocks.clear();
            self.lane.clear();
        }
        let outcomes = record
            .transactions
            .iter()
            .map(|t| t.outcome())
            .collect::<Result<Vec<_>>>()?;
        let lane = record.lane_work()?;
        self.headers.push_back(Header {
            slot: record.slot,
            unix_timestamp: record.unix_timestamp,
            parent_blockhash: Hash::from_str(&record.parent_blockhash)?,
            blockhash: Hash::from_str(&record.blockhash)?,
            state_root: parse_hex32(&record.state_root)?,
            transactions_root: transactions_root(&outcomes),
            lane_root: lane_root(&lane),
        });
        if !lane.is_empty() {
            self.lane.push_back((record.slot, Arc::new(lane)));
        }
        self.blocks.push_back((
            record.slot,
            record.unix_timestamp,
            record.decode_transactions()?,
            outcomes,
        ));
        Ok(())
    }
}

/// A transaction's account keys, each once (sanitized messages have no duplicates;
/// this doesn't rely on it).
fn unique_keys(tx: &Transaction) -> Vec<Pubkey> {
    let mut keys: Vec<Pubkey> = Vec::with_capacity(tx.message.account_keys.len());
    for key in &tx.message.account_keys {
        if !keys.contains(key) {
            keys.push(*key);
        }
    }
    keys
}

pub struct Replayed {
    pub chain: Chain,
    /// Byte length of the active log's well-formed prefix.
    pub valid_len: u64,
    pub torn_tail: Option<String>,
    /// Blocks re-executed.
    pub blocks: usize,
    /// The snapshot it started from (`None`: genesis).
    pub from_snapshot: Option<Slot>,
    /// Blocks before that snapshot brought back for lookups (`Chain::index_history`).
    pub history: usize,
    /// The first and last slot in the active log (`blocks.jsonl`), if it has any blocks.
    pub active_first: Option<Slot>,
    pub active_last: Option<Slot>,
}

/// Rebuild a data dir's chain from genesis by re-executing every recorded block,
/// stopping at the first block that doesn't match. The log is streamed, one block
/// in memory at a time.
pub fn replay_data_dir(data_dir: &Path, on_block: impl FnMut(&Block)) -> Result<Replayed> {
    replay_data_dir_with(data_dir, None, on_block)
}

/// `replay_data_dir`, keeping landed transactions for only `tx_history_slots`.
pub fn replay_data_dir_with(
    data_dir: &Path,
    tx_history_slots: Option<u64>,
    on_block: impl FnMut(&Block),
) -> Result<Replayed> {
    replay_data_dir_opts(data_dir, tx_history_slots, None, on_block)
}

/// `replay_data_dir_with`, also rebuilding proof snapshots as blocks replay.
pub fn replay_data_dir_opts(
    data_dir: &Path,
    tx_history_slots: Option<u64>,
    proof_snapshots: Option<ProofSnapshotOptions>,
    on_block: impl FnMut(&Block),
) -> Result<Replayed> {
    replay_data_dir_checking(data_dir, tx_history_slots, proof_snapshots, None, on_block)
}

/// Replay the data dir's blocks on `chain`, which the caller has set up.
pub fn replay_chain(chain: Chain, data_dir: &Path) -> Result<Replayed> {
    replay_after(chain, data_dir, None, None, false, |_| {})
}

/// `replay_data_dir_opts`, with recorded answers handled as `answers` says (`None`: run
/// again on the processor, the default).
pub fn replay_data_dir_checking(
    data_dir: &Path,
    tx_history_slots: Option<u64>,
    proof_snapshots: Option<ProofSnapshotOptions>,
    answers: Option<Answers>,
    on_block: impl FnMut(&Block),
) -> Result<Replayed> {
    let genesis = load_genesis(data_dir)?;
    let mut chain = Chain::new(genesis, data_dir)?;
    if let Some(a) = answers {
        chain.set_answers(a);
    }
    replay_after(
        chain,
        data_dir,
        tx_history_slots,
        proof_snapshots,
        false,
        on_block,
    )
}

/// Rebuild from the newest snapshot that restores (its accounts hash to its state root),
/// bring back the history before it and re-execute every block recorded after it. A
/// snapshot that can't be read or restored is skipped for an older one, then genesis. A
/// block that doesn't re-execute to its record is an error, whichever the start.
pub fn restore_data_dir(
    data_dir: &Path,
    tx_history_slots: Option<u64>,
    proof_snapshots: Option<ProofSnapshotOptions>,
    on_block: impl FnMut(&Block),
) -> Result<Replayed> {
    restore_data_dir_checking(data_dir, tx_history_slots, proof_snapshots, None, on_block)
}

/// `restore_data_dir`, with recorded answers handled as `answers` says (`None`: the default).
pub fn restore_data_dir_checking(
    data_dir: &Path,
    tx_history_slots: Option<u64>,
    proof_snapshots: Option<ProofSnapshotOptions>,
    answers: Option<Answers>,
    on_block: impl FnMut(&Block),
) -> Result<Replayed> {
    for (slot, path) in crate::snapshot::list(data_dir)?.into_iter().rev() {
        let started = std::time::Instant::now();
        let restored = Snapshot::read(&path).and_then(|s| {
            Chain::restore_with(load_genesis(data_dir)?, data_dir, s, answers.clone())
        });
        match restored {
            Ok(mut chain) => {
                info!(
                    "restored the snapshot at slot {slot} in {:.1?}",
                    started.elapsed()
                );
                chain.hold_again(crate::snapshot::read_held(data_dir, slot))?;
                return replay_after(
                    chain,
                    data_dir,
                    tx_history_slots,
                    proof_snapshots,
                    true,
                    on_block,
                );
            }
            Err(e) if e.downcast_ref::<NoModelFile>().is_some() => return Err(e),
            Err(e) => warn!("skipping the snapshot at slot {slot}: {e:#}"),
        }
    }
    replay_data_dir_checking(
        data_dir,
        tx_history_slots,
        proof_snapshots,
        answers,
        on_block,
    )
}

/// Rebuild from `snapshot` (restored and checked against its state root) and re-execute every
/// block recorded after it.
pub fn replay_data_dir_from(
    data_dir: &Path,
    snapshot: Snapshot,
    on_block: impl FnMut(&Block),
) -> Result<Replayed> {
    replay_data_dir_from_checking(data_dir, snapshot, None, on_block)
}

/// `replay_data_dir_from`, with recorded answers handled as `answers` says (`None`: the
/// default).
pub fn replay_data_dir_from_checking(
    data_dir: &Path,
    snapshot: Snapshot,
    answers: Option<Answers>,
    on_block: impl FnMut(&Block),
) -> Result<Replayed> {
    let chain = Chain::restore_with(load_genesis(data_dir)?, data_dir, snapshot, answers)?;
    replay_after(chain, data_dir, None, None, false, on_block)
}

fn load_genesis(data_dir: &Path) -> Result<Genesis> {
    Genesis::load(data_dir)?.ok_or_else(|| anyhow!("{} has no genesis.json", data_dir.display()))
}

/// Re-execute the blocks recorded after `chain`'s tip (genesis, or a snapshot, whose
/// history is brought back first when `with_history`).
fn replay_after(
    mut chain: Chain,
    data_dir: &Path,
    tx_history_slots: Option<u64>,
    proof_snapshots: Option<ProofSnapshotOptions>,
    with_history: bool,
    mut on_block: impl FnMut(&Block),
) -> Result<Replayed> {
    chain.set_tx_history_slots(tx_history_slots);
    chain.set_proof_snapshots(proof_snapshots);
    let after = chain.slot();
    let mut history = (after > 0 && with_history).then(|| History::new(&chain));
    let read_after = history.as_ref().map_or(after, |h| h.from_slot() - 1);
    let (mut blocks, mut history_blocks) = (0usize, 0usize);
    let scanned = for_each_block_after(data_dir, read_after, |record| {
        if record.slot <= after {
            if let Some(h) = history.as_mut() {
                h.push(record)?;
            }
            return Ok(());
        }
        if let Some(h) = history.take() {
            history_blocks = chain.index_history(h);
        }
        if blocks == 0 && record.slot != after + 1 {
            bail!(
                "the block log has no blocks {}..{} (pruned, or lost){}",
                after + 1,
                record.slot - 1,
                if after == 0 {
                    ", and no snapshot could be restored to start after them"
                } else {
                    ""
                }
            );
        }
        chain.hold_models(&record)?;
        let block = chain.replay(&record).map_err(NotReplayed::reason)?;
        blocks += 1;
        on_block(&block);
        Ok(())
    })?;
    if let Some(h) = history.take() {
        history_blocks = chain.index_history(h);
    }
    Ok(Replayed {
        chain,
        valid_len: scanned.valid_len,
        torn_tail: scanned.torn_tail,
        blocks,
        from_snapshot: (after > 0).then_some(after),
        history: history_blocks,
        active_first: scanned.active_first,
        active_last: scanned.active_last,
    })
}
