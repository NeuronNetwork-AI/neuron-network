//! Snapshots: the chain at one slot, so a node restarts from there instead of re-executing
//! every block since genesis.
//!
//! A snapshot holds what `Rollup::meta` returns, the tip's header, the transaction count, and
//! the accounts: only those that differ from genesis (a model placed at genesis is hundreds
//! of megabytes that never change), plus the genesis accounts that no longer exist. Restoring
//! rebuilds genesis from the data dir, applies them and recomputes the state root, which must
//! equal the saved one.
//!
//! Files are `data_dir/snapshots/snapshot-<slot>.bin`, written to a `.tmp` file, fsynced and
//! renamed, and end with the SHA-256 of everything before it, so a torn or damaged file is
//! never mistaken for a snapshot. The format, little-endian:
//!
//! ```text
//! "NSNP" u32 version
//! [32] genesis blockhash
//! u64 slot  i64 unix_timestamp  [32] blockhash  [32] state_root  [32] parent_blockhash
//! [32] transactions_root  ([32] lane_root, versions 2 and 3)  u64 transaction_count
//! (u32 n × ([32] model, [32] sha256, u64 length), version 3 only)  models added since genesis
//! u32 n × [32]                                   recent blockhashes, oldest first
//! u32 n × ([32] blockhash, u32 m × [64])          signatures seen, by blockhash
//! u32 n × [32]                                   genesis accounts deleted since
//! u32 n × ([32] pubkey, u64 lamports, [32] owner, u8 executable, u64 rent_epoch,
//!          u64 len, len bytes)                   accounts that differ from genesis
//! [32] sha256 of all of the above
//! ```
//!
//! Version 2 is version 1 with the tip's lane root (a chain with the model lane). It is written
//! only when that root isn't all zeros, so every other snapshot stays what it was.
//!
//! Version 3 is version 2 with the models added to the running chain (`neuron_sequencer::added`),
//! written only once there is one. Their weights are gigabytes that never change, so a snapshot
//! names each model's file instead of carrying them: restoring reads it from the data dir
//! (`crate::models`) and checks it against the hash.

use {
    crate::{
        chain::Header,
        genesis::sync_dir,
        lane::{Held, Request},
        models::ModelFile,
    },
    anyhow::{bail, Context, Result},
    log::warn,
    neuron_sequencer::{
        lane::{conversation_len, Answer, Conversation, CONVERSATION_HEADER},
        RollupMeta,
    },
    sha2::{Digest, Sha256},
    solana_account::{AccountSharedData, ReadableAccount, WritableAccount},
    solana_clock::Slot,
    solana_hash::Hash,
    solana_pubkey::Pubkey,
    solana_signature::Signature,
    std::{
        io::Write,
        path::{Path, PathBuf},
    },
};

pub const SNAPSHOT_DIR: &str = "snapshots";
const MAGIC: &[u8; 4] = b"NSNP";
const VERSION: u32 = 1;
/// Version 1 with the tip's lane root.
const VERSION_LANE: u32 = 2;
/// Version 2 with the models added since genesis.
const VERSION_MODELS: u32 = 3;
const HELD_MAGIC: &[u8; 4] = b"NHLD";
const HELD_VERSION: u32 = 1;

#[derive(Debug, Clone)]
pub struct Snapshot {
    /// The chain it belongs to.
    pub genesis_blockhash: Hash,
    pub meta: RollupMeta,
    /// The header of block `meta.slot`.
    pub tip: Header,
    pub transaction_count: u64,
    /// The models added since genesis, whose weights it leaves out.
    pub models: Vec<ModelFile>,
    /// Accounts that differ from genesis (but the weights of `models`), in pubkey order.
    pub changed: Vec<(Pubkey, AccountSharedData)>,
    /// Genesis accounts that no longer exist.
    pub deleted: Vec<Pubkey>,
}

impl Snapshot {
    pub fn slot(&self) -> Slot {
        self.meta.slot
    }

    /// Bytes of account data it carries.
    pub fn data_bytes(&self) -> usize {
        self.changed.iter().map(|(_, a)| a.data().len()).sum()
    }

    pub fn encode(&self) -> Vec<u8> {
        let mut b = Vec::with_capacity(1024 + self.data_bytes() + self.changed.len() * 128);
        let version = match (self.models.is_empty(), self.tip.lane_root == [0; 32]) {
            (false, _) => VERSION_MODELS,
            (true, false) => VERSION_LANE,
            (true, true) => VERSION,
        };
        b.extend_from_slice(MAGIC);
        b.extend_from_slice(&version.to_le_bytes());
        b.extend_from_slice(self.genesis_blockhash.as_ref());
        let m = &self.meta;
        b.extend_from_slice(&m.slot.to_le_bytes());
        b.extend_from_slice(&m.unix_timestamp.to_le_bytes());
        b.extend_from_slice(m.blockhash.as_ref());
        b.extend_from_slice(&m.state_root);
        b.extend_from_slice(self.tip.parent_blockhash.as_ref());
        b.extend_from_slice(&self.tip.transactions_root);
        if version >= VERSION_LANE {
            b.extend_from_slice(&self.tip.lane_root);
        }
        b.extend_from_slice(&self.transaction_count.to_le_bytes());
        if version >= VERSION_MODELS {
            b.extend_from_slice(&(self.models.len() as u32).to_le_bytes());
            for m in &self.models {
                b.extend_from_slice(m.model.as_ref());
                b.extend_from_slice(&m.sha256);
                b.extend_from_slice(&m.length.to_le_bytes());
            }
        }
        b.extend_from_slice(&(m.recent_blockhashes.len() as u32).to_le_bytes());
        for h in &m.recent_blockhashes {
            b.extend_from_slice(h.as_ref());
        }
        b.extend_from_slice(&(m.seen_signatures.len() as u32).to_le_bytes());
        for (h, sigs) in &m.seen_signatures {
            b.extend_from_slice(h.as_ref());
            b.extend_from_slice(&(sigs.len() as u32).to_le_bytes());
            for s in sigs {
                b.extend_from_slice(s.as_ref());
            }
        }
        b.extend_from_slice(&(self.deleted.len() as u32).to_le_bytes());
        for k in &self.deleted {
            b.extend_from_slice(k.as_ref());
        }
        b.extend_from_slice(&(self.changed.len() as u32).to_le_bytes());
        for (k, a) in &self.changed {
            b.extend_from_slice(k.as_ref());
            b.extend_from_slice(&a.lamports().to_le_bytes());
            b.extend_from_slice(a.owner().as_ref());
            b.push(a.executable() as u8);
            b.extend_from_slice(&a.rent_epoch().to_le_bytes());
            b.extend_from_slice(&(a.data().len() as u64).to_le_bytes());
            b.extend_from_slice(a.data());
        }
        let sum = Sha256::digest(&b);
        b.extend_from_slice(&sum);
        b
    }

    pub fn decode(bytes: &[u8]) -> Result<Snapshot> {
        if bytes.len() < MAGIC.len() + 4 + 32 || &bytes[..4] != MAGIC {
            bail!("not a snapshot");
        }
        let (body, sum) = bytes.split_at(bytes.len() - 32);
        if Sha256::digest(body).as_slice() != sum {
            bail!("checksum mismatch (a damaged or incomplete file)");
        }
        let mut r = Reader { b: body, at: 4 };
        let version = r.u32()?;
        if !(VERSION..=VERSION_MODELS).contains(&version) {
            bail!("snapshot version {version}, this node reads versions {VERSION} to {VERSION_MODELS}");
        }
        let genesis_blockhash = r.hash()?;
        let slot = r.u64()?;
        let unix_timestamp = r.u64()? as i64;
        let blockhash = r.hash()?;
        let state_root = r.array32()?;
        let parent_blockhash = r.hash()?;
        let transactions_root = r.array32()?;
        let lane_root = if version >= VERSION_LANE {
            r.array32()?
        } else {
            [0; 32]
        };
        let transaction_count = r.u64()?;
        let mut models = Vec::new();
        if version >= VERSION_MODELS {
            for _ in 0..r.u32()? {
                models.push(ModelFile {
                    model: Pubkey::new_from_array(r.array32()?),
                    sha256: r.array32()?,
                    length: r.u64()?,
                });
            }
        }
        let recent_blockhashes = (0..r.u32()?)
            .map(|_| r.hash())
            .collect::<Result<Vec<_>>>()?;
        let mut seen_signatures = Vec::new();
        for _ in 0..r.u32()? {
            let h = r.hash()?;
            let sigs = (0..r.u32()?)
                .map(|_| {
                    Ok(Signature::from(
                        <[u8; 64]>::try_from(r.take(64)?).expect("64 bytes"),
                    ))
                })
                .collect::<Result<Vec<_>>>()?;
            seen_signatures.push((h, sigs));
        }
        let deleted = (0..r.u32()?)
            .map(|_| Ok(Pubkey::new_from_array(r.array32()?)))
            .collect::<Result<Vec<_>>>()?;
        let mut changed = Vec::new();
        for _ in 0..r.u32()? {
            let key = Pubkey::new_from_array(r.array32()?);
            let lamports = r.u64()?;
            let owner = Pubkey::new_from_array(r.array32()?);
            let executable = r.take(1)?[0] != 0;
            let rent_epoch = r.u64()?;
            let len = r.u64()? as usize;
            let mut a = AccountSharedData::new_with_data(lamports, r.take(len)?.to_vec(), &owner);
            a.set_executable(executable);
            // Deprecated in solana-account 5.3 (programs always see u64::MAX now), but a
            // snapshot gives back exactly what it saved.
            #[allow(deprecated)]
            a.set_rent_epoch(rent_epoch);
            changed.push((key, a));
        }
        if r.at != body.len() {
            bail!("{} unread bytes at the end", body.len() - r.at);
        }
        let meta = RollupMeta {
            slot,
            unix_timestamp,
            blockhash,
            state_root,
            recent_blockhashes,
            seen_signatures,
        };
        let tip = Header {
            slot,
            unix_timestamp,
            parent_blockhash,
            blockhash,
            state_root,
            transactions_root,
            lane_root,
        };
        Ok(Snapshot {
            genesis_blockhash,
            meta,
            tip,
            transaction_count,
            models,
            changed,
            deleted,
        })
    }

    /// Write it to the data dir (atomically) and return its path.
    pub fn write(&self, data_dir: &Path) -> Result<PathBuf> {
        write_in(data_dir, &file_name(self.slot()), &self.encode())
    }

    pub fn read(path: &Path) -> Result<Snapshot> {
        let bytes = std::fs::read(path).with_context(|| format!("reading {}", path.display()))?;
        Snapshot::decode(&bytes).with_context(|| format!("{}", path.display()))
    }
}

fn write_in(data_dir: &Path, name: &str, bytes: &[u8]) -> Result<PathBuf> {
    let dir = snapshot_dir(data_dir);
    std::fs::create_dir_all(&dir).with_context(|| format!("creating {}", dir.display()))?;
    let path = dir.join(name);
    let tmp = path.with_extension("bin.tmp");
    {
        let mut f =
            std::fs::File::create(&tmp).with_context(|| format!("creating {}", tmp.display()))?;
        f.write_all(bytes)?;
        f.sync_all()
            .with_context(|| format!("syncing {}", tmp.display()))?;
    }
    std::fs::rename(&tmp, &path)?;
    sync_dir(&dir)?;
    Ok(path)
}

fn encode_held(held: &[Held]) -> Vec<u8> {
    let mut b = Vec::new();
    b.extend_from_slice(HELD_MAGIC);
    b.extend_from_slice(&HELD_VERSION.to_le_bytes());
    b.extend_from_slice(&(held.len() as u32).to_le_bytes());
    for h in held {
        let (state, answer) = (&h.request.state, &h.answer);
        let mut packed = vec![0; conversation_len(state.capacity)];
        state.pack_into(&mut packed);
        packed.truncate(CONVERSATION_HEADER + 4 * state.tokens.len());
        b.extend_from_slice(&h.slot.to_le_bytes());
        b.extend_from_slice(h.request.conversation.as_ref());
        b.extend_from_slice(&state.capacity.to_le_bytes());
        b.extend_from_slice(&(packed.len() as u32).to_le_bytes());
        b.extend_from_slice(&packed);
        b.extend_from_slice(&answer.request_slot.to_le_bytes());
        b.extend_from_slice(&(answer.tokens.len() as u32).to_le_bytes());
        for t in &answer.tokens {
            b.extend_from_slice(&t.to_le_bytes());
        }
        b.push(answer.ended);
        b.extend_from_slice(&answer.rng.to_le_bytes());
        b.extend_from_slice(&answer.fingerprint);
        b.extend_from_slice(&answer.positions_read.to_le_bytes());
        b.extend_from_slice(&answer.positions_written.to_le_bytes());
    }
    let sum = Sha256::digest(&b);
    b.extend_from_slice(&sum);
    b
}

fn decode_held(bytes: &[u8]) -> Result<Vec<Held>> {
    if bytes.len() < HELD_MAGIC.len() + 4 + 32 || &bytes[..4] != HELD_MAGIC {
        bail!("not a file of held answers");
    }
    let (body, sum) = bytes.split_at(bytes.len() - 32);
    if Sha256::digest(body).as_slice() != sum {
        bail!("checksum mismatch (a damaged or incomplete file)");
    }
    let mut r = Reader { b: body, at: 4 };
    let version = r.u32()?;
    if version != HELD_VERSION {
        bail!("version {version}, this node reads version {HELD_VERSION}");
    }
    let mut held = Vec::new();
    for _ in 0..r.u32()? {
        let slot = r.u64()?;
        let conversation = Pubkey::new_from_array(r.array32()?);
        let capacity = r.u32()?;
        let len = r.u32()? as usize;
        let mut packed = r.take(len)?.to_vec();
        packed.resize(conversation_len(capacity), 0);
        let state = Conversation::unpack(&packed).context("a conversation that isn't one")?;
        let request_slot = r.u64()?;
        let tokens = (0..r.u32()?).map(|_| r.u32()).collect::<Result<Vec<_>>>()?;
        let answer = Answer {
            conversation,
            request_slot,
            tokens,
            ended: r.take(1)?[0],
            rng: r.u64()?,
            fingerprint: r.array32()?,
            positions_read: r.u32()?,
            positions_written: r.u32()?,
        };
        held.push(Held {
            slot,
            request: Request {
                conversation,
                state,
            },
            answer,
        });
    }
    if r.at != body.len() {
        bail!("{} unread bytes at the end", body.len() - r.at);
    }
    Ok(held)
}

struct Reader<'a> {
    b: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8]> {
        let end = self.at.checked_add(n).filter(|&e| e <= self.b.len());
        let Some(end) = end else {
            bail!("truncated at byte {}", self.at)
        };
        let s = &self.b[self.at..end];
        self.at = end;
        Ok(s)
    }
    fn u32(&mut self) -> Result<u32> {
        Ok(u32::from_le_bytes(
            self.take(4)?.try_into().expect("4 bytes"),
        ))
    }
    fn u64(&mut self) -> Result<u64> {
        Ok(u64::from_le_bytes(
            self.take(8)?.try_into().expect("8 bytes"),
        ))
    }
    fn array32(&mut self) -> Result<[u8; 32]> {
        Ok(self.take(32)?.try_into().expect("32 bytes"))
    }
    fn hash(&mut self) -> Result<Hash> {
        Ok(Hash::new_from_array(self.array32()?))
    }
}

pub fn snapshot_dir(data_dir: &Path) -> PathBuf {
    data_dir.join(SNAPSHOT_DIR)
}

fn file_name(slot: Slot) -> String {
    format!("snapshot-{slot:012}.bin")
}

fn held_name(slot: Slot) -> String {
    format!("held-{slot:012}.bin")
}

pub fn write_held(data_dir: &Path, slot: Slot, held: &[Held]) -> Result<()> {
    if !held.is_empty() {
        write_in(data_dir, &held_name(slot), &encode_held(held))?;
    }
    Ok(())
}

pub fn read_held(data_dir: &Path, slot: Slot) -> Vec<Held> {
    let path = snapshot_dir(data_dir).join(held_name(slot));
    let read = match std::fs::read(&path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Vec::new(),
        read => read.map_err(anyhow::Error::from),
    };
    read.and_then(|bytes| decode_held(&bytes))
        .unwrap_or_else(|e| {
            warn!(
                "the answers held at slot {slot} aren't checked: {} can't be read ({e:#})",
                path.display()
            );
            Vec::new()
        })
}

/// Where the snapshot at `slot` is, or would be.
pub fn path(data_dir: &Path, slot: Slot) -> PathBuf {
    snapshot_dir(data_dir).join(file_name(slot))
}

/// The snapshots in the data dir, oldest first: (slot, path). Unfinished `.tmp` files
/// aren't snapshots.
pub fn list(data_dir: &Path) -> Result<Vec<(Slot, PathBuf)>> {
    files(data_dir, "snapshot-")
}

fn files(data_dir: &Path, prefix: &str) -> Result<Vec<(Slot, PathBuf)>> {
    let dir = snapshot_dir(data_dir);
    let entries = match std::fs::read_dir(&dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e).with_context(|| format!("reading {}", dir.display())),
    };
    let mut out = Vec::new();
    for entry in entries {
        let path = entry?.path();
        let slot = path.file_name().and_then(|n| n.to_str()).and_then(|n| {
            n.strip_prefix(prefix)?
                .strip_suffix(".bin")?
                .parse::<Slot>()
                .ok()
        });
        if let Some(slot) = slot {
            out.push((slot, path));
        }
    }
    out.sort();
    Ok(out)
}

/// Where a snapshot from another node is put until it has been checked (`crate::follow`).
pub fn incoming(data_dir: &Path) -> PathBuf {
    snapshot_dir(data_dir).join("incoming.tmp")
}

/// Remove what an interrupted write or download left behind (`.tmp` and `.part` files). Only
/// before the node starts writing snapshots: a `.tmp` may be one being written.
pub fn tidy(data_dir: &Path) -> Result<()> {
    if let Ok(entries) = std::fs::read_dir(snapshot_dir(data_dir)) {
        for entry in entries.flatten() {
            if entry
                .path()
                .extension()
                .is_some_and(|e| e == "tmp" || e == "part")
            {
                std::fs::remove_file(entry.path())?;
            }
        }
    }
    Ok(())
}

/// Keep the newest `keep` snapshots (at least one) and delete the rest. Returns the oldest
/// slot kept.
pub fn prune(data_dir: &Path, keep: usize) -> Result<Option<Slot>> {
    let all = list(data_dir)?;
    let drop = all.len().saturating_sub(keep.max(1));
    for (_, path) in &all[..drop] {
        std::fs::remove_file(path).with_context(|| format!("removing {}", path.display()))?;
    }
    let oldest = all.get(drop).map(|(slot, _)| *slot);
    for (slot, path) in files(data_dir, "held-")? {
        if oldest.is_some_and(|oldest| slot < oldest) {
            std::fs::remove_file(&path).with_context(|| format!("removing {}", path.display()))?;
        }
    }
    Ok(oldest)
}
