//! Operators' machines that write answers for this node (docs/outside-cards.md): the node's end.
//!
//! `neuron-node write` on another machine (`crate::write`) asks this node for requests, writes
//! their answers on its own cards and sends them back. Here is who may do that, what each key
//! has done, and the routes such a machine calls. The queue the requests come from is
//! `crate::lane`.
//!
//! Nothing a machine sends is believed. An answer waits until one of this node's own cards has
//! read it again in one pass and found it the model's, to the byte, and only then is it ready for
//! a block. A wrong one counts against its key, which gets no more work once it has sent
//! `[lane.outside] chances` of them, and its request goes to another card. So does the request of
//! a machine that runs out of time. A request goes to one key once.
//!
//! `POST` routes on the RPC address, behind the same token as the RPC when one is set. They sit
//! under `/sync` with the rest of what another machine asks a chain's node for, and the story's
//! driver passes them on as they are (apps/api/operators/sync). The body is the text the machine's key
//! signed: a heading that says what it is, then a line of JSON ([`Signed`]). The key goes in
//! `X-Neuron-Key` (base58) and the signature in `X-Neuron-Signature` (base64). They are looked at
//! in this order, each before anything more is read: the key has to be one this node lists, the
//! body small, the signature that key's over the body. Only then is the JSON read, and it has to
//! name this chain and a time near this node's clock.
//!
//! - `/sync/work/take` ([`Take`], answered with [`Given`]): requests to write, for a machine with
//!   room. It is held open until there are some, `waitMs` at most. A machine sends one of these at
//!   a time, with the requests it is still writing: one this node gave it that isn't among them
//!   was lost on the way, and comes again while the machine has room. Past that it goes back in
//!   the queue, so a machine that leaves sends a last one with no room and gives back what it had.
//! - `/sync/work/words` ([`Words`]): words of answers being written, which subscribers are sent
//!   as not on chain.
//! - `/sync/work/answers` ([`Answers`], answered with [`Received`]): finished answers, each the
//!   record a block holds.
//! - `/sync/work/invite` ([`Invite`], answered with [`Invited`]): keys to add to the list of
//!   those that may take work, and keys to take off it. Signed by `[lane.outside] invite_key` and
//!   no other key, which takes no work. The list is kept in the data dir ([`INVITED_FILE`]), and
//!   a key taken off it gets no more work and its requests go back in the queue. With
//!   `[lane.outside] open` the list isn't looked at ([`Outside::lists`]).
//!
//! A change to the list is taken only if its time is later than the last change taken, which is
//! kept with the list, so that a captured call can't be sent again to undo a later one.
//!
//! Any other signed call can be sent again by whoever saw it, within the few minutes its time
//! allows. What that shows them the chain shows already, and it puts nothing in a block: words that were
//! sent aren't sent twice, an answer is taken once, and a `take` gives the key's own requests
//! again. A `take` sent again can also bring the key new requests, which its machine learns of
//! with its next call, or give back ones it is writing, whose answers then aren't taken. Whoever
//! can see the calls can hold them up anyway: send them over HTTPS.

use {
    crate::{
        card_reports::{
            route as cards_route, CardReport, CardReports, Makes, Readers, Refused, Sender,
        },
        config::OutsideConfig,
        genesis::sync_dir,
        lane::{Call, Fate, Heard, Job, Lane, Operators, RequestKey, Taken},
        link_words::{self, WalletLink},
        node::Node,
        server::{authorized, unauthorized},
        store::AnswerRecord,
        sync::refuse,
        turned_away::turned_away,
        util::{b64, now_unix, unb64},
    },
    anyhow::{Context, Result},
    axum::{
        body::to_bytes,
        extract::{Request, State},
        http::{HeaderMap, StatusCode},
        response::{IntoResponse, Response},
        routing::post,
        Json, Router,
    },
    jiff::Timestamp,
    log::{info, warn},
    neuron_sequencer::lane::{conversation_len, Conversation},
    serde::{de::DeserializeOwned, Deserialize, Serialize},
    solana_clock::Slot,
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    solana_signature::Signature,
    solana_signer::Signer,
    std::{
        collections::{BTreeMap, BTreeSet},
        path::{Path, PathBuf},
        str::FromStr,
        sync::{Arc, Mutex, MutexGuard},
        time::Duration,
    },
};

/// The version of these routes and of what goes over them.
pub const VERSION: u32 = 1;
/// What each key has done, in the data dir.
pub const STANDING_FILE: &str = "lane-operators.json";
/// The keys that may take work, in the data dir. The settings' `keys` only start it.
pub const INVITED_FILE: &str = "lane-invited.json";
pub const KEY_HEADER: &str = "x-neuron-key";
pub use crate::upload::SIGNATURE_HEADER;
/// The first line of what is signed for each route, so a signature made for one is never one for
/// another, or for anything else the key signs.
pub const TAKE: &str = "Neuron Network: an operator's machine asks for work";
pub const WORDS: &str = "Neuron Network: words an operator's machine is writing";
pub const ANSWERS: &str = "Neuron Network: answers an operator's machine wrote";
pub const CHECKED: &str = "Neuron Network: answers an operator's machine read again";
pub const INVITE: &str = "Neuron Network: a change to the machines invited to write";
pub const JOIN: &str = "Neuron Network: a machine asks to be invited to write";
pub const REQUESTS: &str = "Neuron Network: the invite key asks who has asked to join";
pub const LINK: &str = "Neuron Network: a machine says it belongs to a wallet";
pub const UNBLOCK: &str = "Neuron Network: the invite key lets a blocked wallet lend again";
pub const TRIAL_ANSWERS: u64 = 100;
pub const TRIAL_SHARE_PCT: u64 = 25;
pub const BLOCK_AFTER: usize = 3;
pub const GATE_FILE: &str = "lane-gate.json";
pub const GATE: &str = "Neuron Network: the gate says which wallets may lend";
pub const LINKS_FILE: &str = "lane-links.json";
pub const GATE_FRESH_SECS: i64 = 300;
pub const MAX_LINKS: usize = 5_000;
pub const MAX_PER_WALLET: usize = 20;
/// How many graphics cards each key's machine last said it writes on, in the data dir.
pub const CARDS_FILE: &str = "lane-cards.json";
/// The most cards one machine is shown with.
pub const MAX_CARDS: usize = 64;
/// The most memory one machine's cards are shown with: past it, none is shown.
pub const MAX_CARD_BYTES: u64 = 1 << 46;
/// The machines that asked to join and aren't let in yet, in the data dir.
pub const REQUESTS_FILE: &str = "lane-requests.json";
/// The most requests to join that are kept, so that nobody can fill the list.
pub const MAX_REQUESTS: usize = 200;
/// How long a request to join is kept, in seconds.
pub const REQUEST_KEEP_SECS: i64 = 14 * 24 * 60 * 60;
/// How recently a machine must have asked for work to count as hosting its models, in seconds.
pub const HOSTS_WITHIN_SECS: i64 = 300;
/// How far a call's time may be from this node's clock, in seconds.
pub const MAX_CLOCK_SECS: i64 = 300;
/// The longest a call for work is held open.
pub const MAX_WAIT_MS: u64 = 20_000;
/// The most of a call that is read. A `take` names the models a machine holds and at most
/// `lane::MAX_HELD` requests; words and answers are a few bytes a token.
const MAX_TAKE_BYTES: usize = 64 << 10;
const MAX_WORK_BYTES: usize = 4 << 20;
const MAX_JOIN_BYTES: usize = 1 << 10;
const MAX_LINK_BYTES: usize = 2 << 10;
const MAX_GATE_BYTES: usize = 512 << 10;
const NOT_LISTED: &str = "This node gives work to the keys its operator lists, and the key in X-Neuron-Key isn't one of them.";
const TAKEN_OFF: &str = "This key was taken off the list while it waited here.";
/// How long a call's body may take to arrive.
const BODY_TIMEOUT: Duration = Duration::from_secs(30);

// ----- what goes over the routes -----

/// What a machine signs: the chain it means, when, and the call.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Signed<T> {
    pub v: u32,
    /// The chain: its genesis blockhash.
    pub genesis: String,
    /// Unix seconds.
    pub at: i64,
    pub call: T,
}

impl<T: Serialize> Signed<T> {
    pub fn new(genesis: &str, call: T) -> Signed<T> {
        Signed {
            v: VERSION,
            genesis: genesis.to_string(),
            at: now_unix(),
            call,
        }
    }

    /// The body to send, which is what `key` signs, and the signature (base64).
    pub fn sign(&self, heading: &str, key: &Keypair) -> (String, String) {
        let body = format!(
            "{heading}\n{}",
            serde_json::to_string(self).expect("a call serializes")
        );
        let signature = b64(key.sign_message(body.as_bytes()).as_ref());
        (body, signature)
    }
}

/// A request, by its conversation and the slot of its Ask.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Named {
    pub conversation: String,
    pub request_slot: Slot,
}

impl Named {
    pub fn of((conversation, request_slot): &RequestKey) -> Named {
        Named {
            conversation: conversation.to_string(),
            request_slot: *request_slot,
        }
    }

    pub fn key(&self) -> Option<RequestKey> {
        Some((address(&self.conversation)?, self.request_slot))
    }
}

/// `/sync/work/take`: a machine has room.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Take {
    /// The models it holds and can run, by address.
    pub models: Vec<String>,
    /// How many more requests it can write now.
    pub room: usize,
    /// The requests it is writing.
    pub holding: Vec<Named>,
    /// How long to hold the call open when there is nothing, `MAX_WAIT_MS` at most.
    pub wait_ms: u64,
    /// How many answers another machine wrote it can read again now (level 1, docs/checking-answers.md).
    /// A machine that doesn't send it is never asked to.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub checks: usize,
    /// How many graphics cards it writes on, as it says: shown on the Operators page, never
    /// believed for anything else. A machine that doesn't send it shows none.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub cards: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub card_bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub shared: bool,
}

fn is_zero(n: &usize) -> bool {
    *n == 0
}

fn is_false(b: &bool) -> bool {
    !*b
}

/// What a machine last said of its cards, as kept in `CARDS_FILE`: how many, and their memory
/// when it said, `shared` where they share the machine's.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaidCards {
    pub cards: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub card_bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub shared: bool,
}

impl SaidCards {
    /// What `take` says of the machine's cards, with the count held to `MAX_CARDS` and memory
    /// that is none or past `MAX_CARD_BYTES` left out.
    pub fn of(take: &Take) -> SaidCards {
        SaidCards {
            cards: take.cards,
            card_bytes: take.card_bytes,
            shared: take.shared,
        }
        .bounded()
    }

    fn bounded(self) -> SaidCards {
        let card_bytes = self
            .card_bytes
            .filter(|bytes| (1..=MAX_CARD_BYTES).contains(bytes));
        SaidCards {
            cards: self.cards.min(MAX_CARDS),
            card_bytes,
            shared: self.shared && card_bytes.is_some(),
        }
    }
}

#[derive(Deserialize)]
#[serde(untagged)]
enum KeptCards {
    Count(usize),
    Said(SaidCards),
}

impl KeptCards {
    fn said(self) -> SaidCards {
        match self {
            KeptCards::Count(cards) => SaidCards {
                cards,
                ..SaidCards::default()
            },
            KeptCards::Said(said) => said,
        }
        .bounded()
    }
}

/// What `/sync/work/take` answers.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Given {
    pub jobs: Vec<JobRecord>,
    /// Answers another machine wrote, for this one to read again.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub checks: Vec<CheckRecord>,
    pub standing: Standing,
    /// Wrong answers before a key gets no more work.
    pub chances: u64,
    /// How much of the full share of requests this key is given now, in percent.
    pub share_pct: u64,
}

/// A request for a machine to write: the conversation's account as it waits, and nothing else.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct JobRecord {
    pub conversation: String,
    pub request_slot: Slot,
    /// The account's data, base64 (`neuron_sequencer::lane::Conversation`).
    pub account: String,
    /// How long the machine has for it. After that it goes to another card.
    pub within_ms: u64,
}

impl JobRecord {
    pub fn new(job: &Job) -> JobRecord {
        let mut account = vec![0u8; conversation_len(job.state.capacity)];
        job.state.pack_into(&mut account);
        JobRecord {
            conversation: job.conversation.to_string(),
            request_slot: job.state.request_slot,
            account: b64(&account),
            within_ms: job.within.as_millis() as u64,
        }
    }

    /// The request, if the account is a conversation that waits on it.
    pub fn decode(&self) -> Option<(Pubkey, Conversation)> {
        let state = Conversation::unpack(&unb64(&self.account).ok()?)?;
        (state.waiting && state.request_slot == self.request_slot)
            .then_some((address(&self.conversation)?, state))
    }
}

/// An answer for a machine to read again: the conversation as it waits, and the answer to it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CheckRecord {
    pub job: JobRecord,
    pub answer: AnswerRecord,
}

/// `/sync/work/checked`: what a machine found when it read answers again.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Checked {
    pub checks: Vec<CheckedRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CheckedRecord {
    pub conversation: String,
    pub request_slot: Slot,
    /// Whether the answer is the model's, to the byte.
    pub right: bool,
}

/// What `/sync/work/checked` answers: for each, "taken" or "not yours".
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Seen {
    pub checks: Vec<String>,
}

/// `/sync/work/words`: words written so far, for the requests they belong to.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Words {
    pub words: Vec<WordsRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WordsRecord {
    pub conversation: String,
    pub request_slot: Slot,
    /// The place of the first of `tokens` in the answer.
    pub from: u32,
    pub tokens: Vec<u32>,
}

/// `/sync/work/answers`: finished answers.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Answers {
    pub answers: Vec<AnswerRecord>,
}

/// What `/sync/work/answers` answers.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Received {
    /// For each answer, in order: "taken" (it waits to be read again), "not yours" (the request
    /// isn't that machine's any more) or "wrong" (it can't be an answer to the request).
    pub answers: Vec<String>,
    pub standing: Standing,
}

/// What a key has done for this node.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Standing {
    /// Answers it sent that were the model's.
    pub written: u64,
    /// Requests it still had when their time was up.
    pub late: u64,
    /// Answers it sent that weren't the model's.
    pub wrong: u64,
    /// Answers in time it still has to send to make up for the requests it was late with.
    #[serde(default)]
    pub behind: u64,
}

impl Standing {
    fn is_proven(&self) -> bool {
        self.written >= TRIAL_ANSWERS && self.wrong == 0
    }
}

/// `/sync/work/invite`: keys to let in and keys to take out, taken out last.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Invite {
    pub add: Vec<String>,
    pub remove: Vec<String>,
}

/// What `/sync/work/invite` answers: the list as it is now.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Invited {
    pub keys: Vec<String>,
}

/// `/sync/work/join`: a machine whose key isn't listed asks to be let in. It says nothing else.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Join {}

/// What `/sync/work/join` answers: "waiting" until the team lets the key in, then "invited".
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Joined {
    pub state: String,
}

/// `/sync/work/requests`: the machines that asked to join. Signed by the invite key.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Requests {}

/// A machine that asked to join, and when (unix seconds) its first request came.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Asked {
    pub key: String,
    pub at: i64,
}

/// What `/sync/work/requests` answers, oldest first.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Requested {
    pub requests: Vec<Asked>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Link {
    pub words: String,
    pub signature: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
#[allow(dead_code)]
struct LinkBeforeWords {
    wallet: String,
    at: i64,
    signature: String,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum LinkCall {
    Now(Link),
    #[allow(dead_code)]
    Before(LinkBeforeWords),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Linked {
    pub wallet: String,
    pub state: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Gate {
    pub passing: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Gated {
    pub passing: usize,
}

/// `/sync/work/unblock`: wallets blocked for losing machines that may lend again. Signed by the
/// invite key.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Unblock {
    pub wallets: Vec<String>,
}

/// What `/sync/work/unblock` answers: how many machines got their chances back.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Unblocked {
    pub machines: usize,
}

/// What a request to join came to.
#[derive(Debug, PartialEq, Eq)]
pub enum Joining {
    /// The key is on the list already.
    Listed,
    /// The key is kept as waiting.
    Waiting,
    Paused,
}

/// Why a request to join wasn't kept.
#[derive(Debug)]
pub enum NotJoined {
    /// `MAX_REQUESTS` keys are waiting already.
    Full,
    /// The key that changes the list never takes work, so it never asks.
    InviteKey,
    /// The requests couldn't be kept.
    Disk(anyhow::Error),
}

/// The list as kept: the keys, and the time of the last change taken.
struct List {
    keys: BTreeSet<Pubkey>,
    at: i64,
}

/// What `INVITED_FILE` holds. A file that is only the keys, as the first version wrote it, has
/// no time yet.
#[derive(Serialize, Deserialize)]
#[serde(untagged)]
enum KeptList {
    Keys(Vec<String>),
    Kept {
        keys: Vec<String>,
        #[serde(rename = "lastChangeAt")]
        last_change_at: i64,
    },
}

fn read_invited(bytes: &[u8]) -> Result<List> {
    let (named, at) = match serde_json::from_slice(bytes)? {
        KeptList::Keys(keys) => (keys, 0),
        KeptList::Kept {
            keys,
            last_change_at,
        } => (keys, last_change_at),
    };
    let keys = named
        .iter()
        .map(|k| address(k).with_context(|| format!("{k:?} isn't a key")))
        .collect::<Result<_>>()?;
    Ok(List { keys, at })
}

/// Puts the list on disk so that a crash leaves the old one or the new one: the file is on disk
/// before it takes the old one's place, and the place is on disk after.
fn write_invited(path: &Path, list: &List) -> Result<()> {
    let kept = KeptList::Kept {
        keys: list.keys.iter().map(Pubkey::to_string).collect(),
        last_change_at: list.at,
    };
    put_on_disk(path, &serde_json::to_vec_pretty(&kept)?)
}

/// Puts `bytes` in the file at `path` so that a crash leaves the old file or the new one.
fn put_on_disk(path: &Path, bytes: &[u8]) -> Result<()> {
    use std::io::Write;
    let tmp = path.with_extension("json.tmp");
    let put = || -> std::io::Result<()> {
        let mut file = std::fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        std::fs::rename(&tmp, path)
    };
    put().with_context(|| format!("writing {}", path.display()))?;
    path.parent().map_or(Ok(()), sync_dir)
}

/// The requests to join a file holds. A file that can't be read is a loss of waiting machines
/// that ask again, so the node starts without them and says which file it left.
fn read_requests(path: &Path) -> BTreeMap<Pubkey, i64> {
    let read = || -> Result<BTreeMap<Pubkey, i64>> {
        let named: BTreeMap<String, i64> = serde_json::from_slice(&std::fs::read(path)?)?;
        named
            .into_iter()
            .map(|(key, at)| {
                Ok((
                    address(&key).with_context(|| format!("{key:?} isn't a key"))?,
                    at,
                ))
            })
            .collect()
    };
    match read() {
        Ok(requests) => requests,
        Err(e) if is_missing(&e) => BTreeMap::new(),
        Err(e) => {
            warn!(
                "lane: {} can't be read ({e:#}), so the node starts with no requests to join: machines that are waiting ask again",
                path.display()
            );
            BTreeMap::new()
        }
    }
}

fn is_missing(e: &anyhow::Error) -> bool {
    e.downcast_ref::<std::io::Error>()
        .is_some_and(|e| e.kind() == std::io::ErrorKind::NotFound)
}

/// Why a change to the list wasn't taken.
#[derive(Debug)]
pub enum NotInvited {
    /// Its time isn't later than the last change taken: it may be an old call sent again.
    Replayed,
    /// It would let the key that changes the list take work.
    OwnKey,
    /// The list couldn't be kept, so it is as it was.
    Disk(anyhow::Error),
}

/// An address spelled the one way it is written.
fn address(s: &str) -> Option<Pubkey> {
    Pubkey::from_str(s).ok().filter(|k| k.to_string() == s)
}

// ----- the keys -----

struct Book {
    standing: BTreeMap<Pubkey, Standing>,
    /// Changed since it was last put on disk.
    unsaved: bool,
}

/// The operators whose machines may write for this node, and what each key has done.
pub struct Outside {
    /// The chain's genesis blockhash, which every call has to name.
    genesis: String,
    keys: Mutex<List>,
    invite_key: Option<Pubkey>,
    gate_key: Option<Pubkey>,
    site: Option<String>,
    open: bool,
    invited_path: PathBuf,
    requests: Mutex<BTreeMap<Pubkey, i64>>,
    requests_path: PathBuf,
    links: Mutex<BTreeMap<Pubkey, LinkRow>>,
    links_path: PathBuf,
    gate: Mutex<GateWord>,
    gate_path: PathBuf,
    blocked: Mutex<BTreeSet<Pubkey>>,
    chances: u64,
    writes_here: bool,
    keep_owners: BTreeSet<Pubkey>,
    job: Duration,
    word: Duration,
    follow: Duration,
    late_cut_pct: u64,
    late_floor_pct: u64,
    late_recover: u64,
    path: PathBuf,
    book: Mutex<Book>,
    /// What each key last said it holds, and when it said it. Kept in memory only.
    asked: Mutex<BTreeMap<Pubkey, (i64, Vec<Pubkey>)>>,
    /// When each key last said it can read other machines' answers again. Kept in memory only.
    checking: Mutex<BTreeMap<Pubkey, i64>>,
    cards: Mutex<BTreeMap<Pubkey, SaidCards>>,
    cards_path: PathBuf,
    card_reports: CardReports,
    readers: Mutex<(i64, Arc<Readers>)>,
    /// Held while the file is written, so that an older state never lands after a newer one.
    saving: Mutex<()>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LinkRow {
    #[serde(with = "as_text")]
    wallet: Pubkey,
    at: i64,
    let_in: bool,
}

mod as_text {
    use {
        serde::{Deserialize, Deserializer, Serializer},
        solana_pubkey::Pubkey,
        std::str::FromStr,
    };

    pub fn serialize<S: Serializer>(key: &Pubkey, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&key.to_string())
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Pubkey, D::Error> {
        let text = String::deserialize(d)?;
        Pubkey::from_str(&text).map_err(serde::de::Error::custom)
    }
}

#[derive(Default)]
struct GateWord {
    passing: BTreeSet<Pubkey>,
    at: i64,
    heard: i64,
}

impl GateWord {
    fn passes(&self, wallet: &Pubkey, now: i64) -> bool {
        self.heard > 0 && now - self.heard <= GATE_FRESH_SECS && self.passing.contains(wallet)
    }
}

#[derive(Debug)]
pub enum NotLinked {
    Replayed,
    Full,
    WalletFull,
    Blocked,
    Out,
    Disk(anyhow::Error),
}

#[derive(Debug)]
pub enum NotGated {
    Replayed,
    Disk(anyhow::Error),
}

fn read_gate_at(path: &Path) -> i64 {
    #[derive(Deserialize)]
    struct Kept {
        at: i64,
    }
    let read = || -> Result<i64> {
        let bytes = std::fs::read(path)?;
        Ok(serde_json::from_slice::<Kept>(&bytes)?.at)
    };
    match read() {
        Ok(at) => at,
        Err(e) if is_missing(&e) => 0,
        Err(e) => {
            warn!(
                "lane: {} can't be read ({e:#}): linked machines stay paused until the gate speaks, and every word made before now is refused",
                path.display()
            );
            now_unix()
        }
    }
}

/// Only shown on a page, so a file that can't be read starts the counts again. A file an older
/// node kept holds only the counts.
fn read_cards(path: &Path) -> BTreeMap<Pubkey, SaidCards> {
    let read = || -> Result<BTreeMap<String, KeptCards>> {
        Ok(serde_json::from_slice(&std::fs::read(path)?)?)
    };
    match read() {
        Ok(named) => named
            .into_iter()
            .filter_map(|(key, kept)| Some((address(&key)?, kept.said())))
            .collect(),
        Err(e) if is_missing(&e) => BTreeMap::new(),
        Err(e) => {
            warn!("lane: {} can't be read ({e:#}): each machine's cards show again once it asks for work", path.display());
            BTreeMap::new()
        }
    }
}

fn read_links(path: &Path) -> Result<BTreeMap<Pubkey, LinkRow>> {
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(BTreeMap::new()),
        Err(e) => return Err(e).with_context(|| format!("reading {}", path.display())),
    };
    let named: BTreeMap<String, LinkRow> =
        serde_json::from_slice(&bytes).with_context(|| format!("reading {}", path.display()))?;
    named
        .into_iter()
        .map(|(key, row)| {
            Ok((
                address(&key)
                    .with_context(|| format!("{}: {key:?} isn't a key", path.display()))?,
                row,
            ))
        })
        .collect()
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Outside {
    /// For the chain with this genesis blockhash, whose data dir keeps what the keys have done.
    pub fn open(config: &OutsideConfig, data_dir: &Path, genesis: &str) -> Result<Outside> {
        let path = data_dir.join(STANDING_FILE);
        let kept: BTreeMap<String, Standing> = match std::fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .with_context(|| format!("reading {}", path.display()))?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => BTreeMap::new(),
            Err(e) => return Err(e).with_context(|| format!("reading {}", path.display())),
        };
        let mut standing = BTreeMap::new();
        for (key, s) in kept {
            let key = address(&key)
                .with_context(|| format!("{}: {key:?} isn't a key", path.display()))?;
            standing.insert(key, s);
        }
        let invited_path = data_dir.join(INVITED_FILE);
        let keys = match std::fs::read(&invited_path) {
            Ok(bytes) => {
                if !config.keys.is_empty() {
                    info!(
                        "lane: {} exists, so the {} keys of [lane.outside] keys are ignored: it holds the list now",
                        invited_path.display(),
                        config.keys.len()
                    );
                }
                read_invited(&bytes)
                    .with_context(|| format!("reading {}", invited_path.display()))?
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let first = List {
                    keys: config.keys()?.into_iter().collect(),
                    at: 0,
                };
                write_invited(&invited_path, &first)?;
                first
            }
            Err(e) => return Err(e).with_context(|| format!("reading {}", invited_path.display())),
        };
        let requests_path = data_dir.join(REQUESTS_FILE);
        let requests = read_requests(&requests_path);
        let links_path = data_dir.join(LINKS_FILE);
        let links = read_links(&links_path)?;
        let gate_path = data_dir.join(GATE_FILE);
        let last_word = read_gate_at(&gate_path);
        let cards_path = data_dir.join(CARDS_FILE);
        let cards = read_cards(&cards_path);
        let outside = Outside {
            cards: Mutex::new(cards),
            cards_path,
            card_reports: CardReports::open(data_dir),
            readers: Mutex::default(),
            links: Mutex::new(links),
            links_path,
            gate: Mutex::new(GateWord {
                at: last_word,
                ..GateWord::default()
            }),
            gate_path,
            blocked: Mutex::new(BTreeSet::new()),
            requests: Mutex::new(requests),
            requests_path,
            genesis: genesis.to_string(),
            keys: Mutex::new(keys),
            invite_key: config.invite_key()?,
            gate_key: config.gate_key()?,
            site: config.site.clone(),
            open: config.open,
            invited_path,
            chances: config.chances as u64,
            writes_here: config.write_here,
            keep_owners: config.keep_owners()?.into_iter().collect(),
            job: Duration::from_millis(config.job_ms),
            word: Duration::from_millis(config.word_ms),
            follow: Duration::from_millis(config.follow_ms),
            late_cut_pct: config.late_cut_pct,
            late_floor_pct: config.late_floor_pct,
            late_recover: config.late_recover,
            path,
            book: Mutex::new(Book {
                standing,
                unsaved: false,
            }),
            asked: Mutex::new(BTreeMap::new()),
            checking: Mutex::new(BTreeMap::new()),
            saving: Mutex::new(()),
        };
        outside.refresh_blocked();
        Ok(outside)
    }

    /// Whether `key` may take work: the one place the list is looked at. The key that changes
    /// the list never may.
    pub fn lists(&self, key: &Pubkey) -> bool {
        self.lists_at(key, now_unix())
    }

    pub fn lists_at(&self, key: &Pubkey, now: i64) -> bool {
        if self.is_invite_key(key) || self.is_gate_key(key) {
            return false;
        }
        if self.open {
            return true;
        }
        let listed = lock(&self.keys).keys.contains(key);
        listed && self.gate_passes(key, now) && !self.is_blocked_machine(key)
    }

    pub fn is_paused(&self, key: &Pubkey, now: i64) -> bool {
        if self.open || self.is_invite_key(key) || self.is_gate_key(key) {
            return false;
        }
        let listed = lock(&self.keys).keys.contains(key);
        listed && !self.is_blocked_machine(key) && !self.gate_passes(key, now)
    }

    fn gate_passes(&self, key: &Pubkey, now: i64) -> bool {
        let wallet = lock(&self.links).get(key).map(|row| row.wallet);
        let Some(wallet) = wallet else {
            return true;
        };
        lock(&self.gate).passes(&wallet, now)
    }

    pub fn is_invite_key(&self, key: &Pubkey) -> bool {
        self.invite_key.as_ref() == Some(key)
    }

    pub fn wallet_of(&self, machine: &Pubkey) -> Option<Pubkey> {
        lock(&self.links).get(machine).map(|row| row.wallet)
    }

    fn readers(&self, now: i64) -> Arc<Readers> {
        let mut kept = lock(&self.readers);
        if kept.0 != now {
            *kept = (now, Arc::new(self.readers_at(now)));
        }
        Arc::clone(&kept.1)
    }

    fn proven_makes(&self, key: &Pubkey) -> Option<Makes> {
        let is_proven = self.standing(key).is_proven();
        is_proven.then(|| self.card_reports.makes_of(key))?
    }

    fn readers_at(&self, now: i64) -> Readers {
        let checking = lock(&self.checking).clone();
        let asked = lock(&self.asked).clone();
        let mut readers = Readers::default();
        for (key, at) in checking {
            if now - at > HOSTS_WITHIN_SECS || !self.lists(&key) {
                continue;
            }
            if let (Some(makes), Some((_, models))) = (self.proven_makes(&key), asked.get(&key)) {
                readers.add(models, &makes);
            }
        }
        readers
    }

    fn owner_of(&self, machine: &Pubkey) -> Pubkey {
        self.wallet_of(machine).unwrap_or(*machine)
    }

    pub fn is_blocked(&self, wallet: &Pubkey) -> bool {
        lock(&self.blocked).contains(wallet)
    }

    pub fn is_blocked_machine(&self, machine: &Pubkey) -> bool {
        self.wallet_of(machine)
            .is_some_and(|wallet| self.is_blocked(&wallet))
    }

    fn blocked_wallets(&self) -> BTreeSet<Pubkey> {
        lock(&self.blocked).clone()
    }

    fn refresh_blocked(&self) {
        let now = self.compute_blocked();
        *lock(&self.blocked) = now;
    }

    fn compute_blocked(&self) -> BTreeSet<Pubkey> {
        let linked: Vec<(Pubkey, Pubkey)> = lock(&self.links)
            .iter()
            .map(|(key, row)| (*key, row.wallet))
            .collect();
        let book = lock(&self.book);
        let mut taken_out: BTreeMap<Pubkey, usize> = BTreeMap::new();
        for (key, wallet) in linked {
            let out = book
                .standing
                .get(&key)
                .is_some_and(|s| s.wrong >= self.chances);
            if out {
                *taken_out.entry(wallet).or_default() += 1;
            }
        }
        taken_out
            .into_iter()
            .filter(|(_, n)| *n >= BLOCK_AFTER)
            .map(|(wallet, _)| wallet)
            .collect()
    }

    pub fn unblock(&self, at: i64, wallets: &[Pubkey]) -> Result<usize, NotInvited> {
        let mut list = lock(&self.keys);
        if at <= list.at {
            return Err(NotInvited::Replayed);
        }
        let next = List {
            keys: list.keys.clone(),
            at,
        };
        write_invited(&self.invited_path, &next).map_err(NotInvited::Disk)?;
        *list = next;
        drop(list);
        let machines: Vec<Pubkey> = lock(&self.links)
            .iter()
            .filter(|(_, row)| wallets.contains(&row.wallet))
            .map(|(key, _)| *key)
            .collect();
        let mut freed = 0;
        {
            let mut book = lock(&self.book);
            for key in machines {
                if let Some(s) = book.standing.get_mut(&key) {
                    if s.wrong > 0 {
                        s.wrong = 0;
                        freed += 1;
                    }
                }
            }
            if freed > 0 {
                book.unsaved = true;
            }
        }
        self.save();
        self.refresh_blocked();
        Ok(freed)
    }

    pub fn is_gate_key(&self, key: &Pubkey) -> bool {
        self.gate_key.as_ref() == Some(key)
    }

    pub fn invited(&self) -> Vec<Pubkey> {
        lock(&self.keys).keys.iter().copied().collect()
    }

    /// Lets `add` in and takes `remove` out, in a change made at `at` (unix seconds), and keeps
    /// the list. Returns the keys that were listed and aren't now. The list stays as it was if
    /// the change isn't taken.
    pub fn invite(
        &self,
        at: i64,
        add: &[Pubkey],
        remove: &[Pubkey],
    ) -> Result<Vec<Pubkey>, NotInvited> {
        let mut list = lock(&self.keys);
        if at <= list.at {
            return Err(NotInvited::Replayed);
        }
        if add.iter().any(|k| self.is_invite_key(k)) {
            return Err(NotInvited::OwnKey);
        }
        let mut next = List {
            keys: list.keys.clone(),
            at,
        };
        next.keys.extend(add.iter().copied());
        let gone: Vec<Pubkey> = remove
            .iter()
            .filter(|k| next.keys.remove(k))
            .copied()
            .collect();
        write_invited(&self.invited_path, &next).map_err(NotInvited::Disk)?;
        *list = next;
        drop(list);
        let mut waiting = lock(&self.requests);
        if add.iter().any(|k| waiting.contains_key(k)) {
            let mut next = waiting.clone();
            for key in add {
                next.remove(key);
            }
            match self.keep_requests(&next) {
                Ok(()) => *waiting = next,
                Err(e) => warn!("lane: couldn't keep the requests to join: {e:#}"),
            }
        }
        drop(waiting);
        let mut asked = lock(&self.asked);
        for key in &gone {
            asked.remove(key);
        }
        drop(asked);
        self.mark_let_in(add);
        Ok(gone)
    }

    /// `key` asks to be let in, at `now` (unix seconds). One request is kept for each key, the
    /// first one's time stays, and no more than `MAX_REQUESTS` wait.
    pub fn ask_to_join(&self, key: &Pubkey, now: i64) -> Result<Joining, NotJoined> {
        if self.is_invite_key(key) || self.is_gate_key(key) {
            return Err(NotJoined::InviteKey);
        }
        if self.lists_at(key, now) {
            return Ok(Joining::Listed);
        }
        if self.is_paused(key, now) {
            return Ok(Joining::Paused);
        }
        let mut waiting = lock(&self.requests);
        let mut next = waiting.clone();
        next.retain(|_, at| now - *at <= REQUEST_KEEP_SECS);
        if !next.contains_key(key) {
            if next.len() >= MAX_REQUESTS {
                if next.len() != waiting.len() {
                    self.keep_requests(&next).map_err(NotJoined::Disk)?;
                    *waiting = next;
                }
                return Err(NotJoined::Full);
            }
            next.insert(*key, now);
        }
        if next != *waiting {
            self.keep_requests(&next).map_err(NotJoined::Disk)?;
            *waiting = next;
        }
        drop(waiting);
        if self.settle(now).contains(key) {
            return Ok(Joining::Listed);
        }
        Ok(Joining::Waiting)
    }

    pub fn link(
        &self,
        machine: &Pubkey,
        wallet: &Pubkey,
        at: i64,
        now: i64,
    ) -> Result<(), NotLinked> {
        if self.is_blocked(wallet) {
            return Err(NotLinked::Blocked);
        }
        let kept = lock(&self.links).get(machine).copied();
        if let Some(row) = kept {
            if self.standing(machine).wrong >= self.chances {
                return Err(NotLinked::Out);
            }
            if self.is_blocked(&row.wallet) {
                return Err(NotLinked::Blocked);
            }
        }
        let team_listed = lock(&self.keys).keys.contains(machine);
        let mut links = lock(&self.links);
        let before = links.get(machine).copied();
        match before {
            Some(row) if at <= row.at => return Err(NotLinked::Replayed),
            None if links.len() >= MAX_LINKS => return Err(NotLinked::Full),
            _ => {}
        }
        let held = links
            .iter()
            .filter(|(key, row)| row.wallet == *wallet && *key != machine)
            .count();
        if held >= MAX_PER_WALLET {
            return Err(NotLinked::WalletFull);
        }
        let mut next = links.clone();
        next.insert(
            *machine,
            LinkRow {
                wallet: *wallet,
                at,
                let_in: team_listed || before.is_some_and(|row| row.let_in),
            },
        );
        self.keep_links(&next).map_err(NotLinked::Disk)?;
        *links = next;
        drop(links);
        self.refresh_blocked();
        self.settle(now);
        Ok(())
    }

    fn keep_links(&self, links: &BTreeMap<Pubkey, LinkRow>) -> Result<()> {
        let named: BTreeMap<String, &LinkRow> = links
            .iter()
            .map(|(key, row)| (key.to_string(), row))
            .collect();
        put_on_disk(&self.links_path, &serde_json::to_vec_pretty(&named)?)
    }

    pub fn gate(
        &self,
        at: i64,
        passing: BTreeSet<Pubkey>,
        now: i64,
    ) -> Result<Vec<Pubkey>, NotGated> {
        let mut word = lock(&self.gate);
        if at <= word.at {
            return Err(NotGated::Replayed);
        }
        put_on_disk(&self.gate_path, format!("{{\"at\": {at}}}").as_bytes())
            .map_err(NotGated::Disk)?;
        let linked: Vec<(Pubkey, Pubkey)> = lock(&self.links)
            .iter()
            .map(|(key, row)| (*key, row.wallet))
            .collect();
        let listed = lock(&self.keys).keys.clone();
        let was: Vec<Pubkey> = linked
            .iter()
            .filter(|(key, wallet)| listed.contains(key) && word.passes(wallet, now))
            .map(|(key, _)| *key)
            .collect();
        *word = GateWord {
            passing,
            at,
            heard: now,
        };
        drop(word);
        self.settle(now);
        Ok(was
            .into_iter()
            .filter(|key| !self.lists_at(key, now))
            .collect())
    }

    pub fn settle(&self, now: i64) -> Vec<Pubkey> {
        let passing: BTreeSet<Pubkey> = {
            let word = lock(&self.gate);
            word.passing
                .iter()
                .filter(|wallet| word.passes(wallet, now))
                .copied()
                .collect()
        };
        if passing.is_empty() {
            return Vec::new();
        }
        let blocked = self.blocked_wallets();
        let mut links = lock(&self.links);
        let mut waiting = lock(&self.requests);
        let ready: Vec<Pubkey> = links
            .iter()
            .filter(|(key, row)| {
                !row.let_in
                    && passing.contains(&row.wallet)
                    && !blocked.contains(&row.wallet)
                    && waiting
                        .get(key)
                        .is_some_and(|at| now - at <= REQUEST_KEEP_SECS)
            })
            .map(|(key, _)| *key)
            .collect();
        if ready.is_empty() {
            return ready;
        }
        let mut list = lock(&self.keys);
        let mut next_links = links.clone();
        let mut next_waiting = waiting.clone();
        let next_list = List {
            keys: list.keys.iter().chain(ready.iter()).copied().collect(),
            at: list.at,
        };
        for key in &ready {
            if let Some(row) = next_links.get_mut(key) {
                row.let_in = true;
            }
            next_waiting.remove(key);
        }
        let kept = write_invited(&self.invited_path, &next_list)
            .and_then(|()| self.keep_links(&next_links))
            .and_then(|()| self.keep_requests(&next_waiting));
        if let Err(e) = kept {
            warn!("lane: couldn't let in the machines whose wallets pass: {e:#}");
            return Vec::new();
        }
        *list = next_list;
        *links = next_links;
        *waiting = next_waiting;
        info!(
            "lane: {} linked machines were let in, their wallets pass the gate",
            ready.len()
        );
        ready
    }

    fn mark_let_in(&self, keys: &[Pubkey]) {
        let mut links = lock(&self.links);
        if !keys
            .iter()
            .any(|key| links.get(key).is_some_and(|row| !row.let_in))
        {
            return;
        }
        let mut next = links.clone();
        for key in keys {
            if let Some(row) = next.get_mut(key) {
                row.let_in = true;
            }
        }
        match self.keep_links(&next) {
            Ok(()) => *links = next,
            Err(e) => warn!("lane: couldn't keep the links: {e:#}"),
        }
    }

    fn keep_requests(&self, requests: &BTreeMap<Pubkey, i64>) -> Result<()> {
        let named: BTreeMap<String, i64> = requests
            .iter()
            .map(|(key, at)| (key.to_string(), *at))
            .collect();
        put_on_disk(&self.requests_path, &serde_json::to_vec_pretty(&named)?)
    }

    /// The keys that asked to join and aren't let in, oldest first, with the time of each.
    pub fn requests(&self, now: i64) -> Vec<(Pubkey, i64)> {
        let mut all: Vec<(Pubkey, i64)> = lock(&self.requests)
            .iter()
            .map(|(k, at)| (*k, *at))
            .filter(|(_, at)| now - at <= REQUEST_KEEP_SECS)
            .collect();
        all.sort_by_key(|(key, at)| (*at, *key));
        all
    }

    pub fn chances(&self) -> u64 {
        self.chances
    }

    pub fn standing(&self, key: &Pubkey) -> Standing {
        lock(&self.book)
            .standing
            .get(key)
            .copied()
            .unwrap_or_default()
    }

    fn count(&self, key: &Pubkey, what: impl FnOnce(&mut Standing)) -> Standing {
        let mut book = lock(&self.book);
        let standing = book.standing.entry(*key).or_default();
        what(standing);
        let now = *standing;
        book.unsaved = true;
        now
    }
}

impl Operators for Outside {
    /// Whether this node's own cards write answers too, or only read operators' again.
    fn writes_here(&self) -> bool {
        self.writes_here
    }

    /// The key has sent as many wrong answers as it had chances, and gets no more work.
    fn is_out(&self, key: &Pubkey) -> bool {
        self.standing(key).wrong >= self.chances
    }

    /// How long a machine has for the request `c` waits on: every word of the conversation may
    /// have to be read, and the answer may take all the words it is allowed.
    fn time_for(&self, c: &Conversation) -> Duration {
        let room = (c.capacity as usize).saturating_sub(c.tokens.len());
        let writes = match c.max_new {
            0 => room,
            most => room.min(most as usize),
        };
        self.job + self.word * (c.tokens.len() + writes) as u32
    }

    fn follow(&self) -> Duration {
        self.follow
    }

    /// The part of the full share this key is given: each late request it hasn't made up for
    /// takes `late_cut_pct` off, to `late_floor_pct` at the least.
    fn share_pct(&self, key: &Pubkey) -> u64 {
        let owed = self.standing(key).behind.div_ceil(self.late_recover);
        let cut = self.late_cut_pct.saturating_mul(owed);
        let pct = 100u64.saturating_sub(cut).max(self.late_floor_pct);
        let linked = lock(&self.links).contains_key(key);
        if linked && self.standing(key).written < TRIAL_ANSWERS {
            return pct.min(TRIAL_SHARE_PCT);
        }
        pct
    }

    fn count_right(&self, key: &Pubkey) {
        let recovered = |s: &mut Standing| {
            s.written += 1;
            s.behind = s.behind.saturating_sub(1);
        };
        self.count(key, recovered);
    }

    fn count_late(&self, key: &Pubkey) {
        let recover = self.late_recover;
        self.count(key, |s| {
            s.late += 1;
            s.behind += recover;
        });
    }

    fn count_wrong(&self, key: &Pubkey) {
        let now = self.count(key, |s| s.wrong += 1);
        if now.wrong == self.chances {
            self.refresh_blocked();
            warn!(
                "lane: operator {key} has sent {} wrong answers and gets no more work",
                now.wrong
            );
        }
    }

    /// A conversation of one of `keep_owners`, such as the live story, which this node's own
    /// cards write and never hand to a machine.
    fn keeps(&self, question: &Conversation) -> bool {
        self.writes_here && self.keep_owners.contains(&question.owner)
    }

    /// Every other conversation waits up to `follow` for a machine that hosts its model before
    /// this node's own cards write it.
    fn lends_first(&self, question: &Conversation) -> bool {
        if self.keeps(question) {
            return false;
        }
        let now = now_unix();
        let asked = lock(&self.asked).clone();
        asked.iter().any(|(key, (at, models))| {
            now - at <= HOSTS_WITHIN_SECS
                && models.contains(&question.model)
                && self.lists(key)
                && !self.is_out(key)
        })
    }

    fn have_one_owner(&self, one: &Pubkey, other: &Pubkey) -> bool {
        self.owner_of(one) == self.owner_of(other)
    }

    fn leaves_to_another(&self, reader: &Pubkey, writer: &Pubkey, model: &Pubkey) -> bool {
        let Some(writers) = self.card_reports.makes_of(writer) else {
            return false;
        };
        let readers = self.proven_makes(reader);
        let is_another_make = readers.is_some_and(|makes| makes.is_disjoint(&writers));
        !is_another_make && self.readers(now_unix()).has_another_make(model, &writers)
    }

    fn has_checker(&self, besides: Option<&Pubkey>) -> bool {
        let now = now_unix();
        let checking = lock(&self.checking).clone();
        checking.iter().any(|(key, at)| {
            besides.is_none_or(|writer| !self.have_one_owner(key, writer))
                && now - at <= HOSTS_WITHIN_SECS
                && self.lists(key)
                && !self.is_out(key)
        })
    }

    /// Puts what the keys have done on disk, if it has changed.
    fn note_answer(&self, key: &Pubkey, request: &RequestKey, answer: Fate) {
        self.card_reports
            .note_answer(key, request, answer, now_unix());
    }

    fn save(&self) {
        let _one = lock(&self.saving);
        self.card_reports.save_answers();
        let text = {
            let mut book = lock(&self.book);
            if !book.unsaved {
                return;
            }
            book.unsaved = false;
            let named: BTreeMap<String, Standing> = book
                .standing
                .iter()
                .map(|(key, s)| (key.to_string(), *s))
                .collect();
            serde_json::to_vec_pretty(&named).expect("counts serialize")
        };
        let tmp = self.path.with_extension("json.tmp");
        let written = std::fs::write(&tmp, text).and_then(|()| std::fs::rename(&tmp, &self.path));
        if let Err(e) = written {
            warn!("lane: couldn't write {}: {e}", self.path.display());
            lock(&self.book).unsaved = true;
        }
    }
}

impl Outside {
    /// `key`'s machine asked for work at `at` (unix seconds) and said it holds `models`.
    pub fn note_take(&self, key: &Pubkey, models: &[Pubkey], at: i64) {
        let mut models = models.to_vec();
        models.sort();
        models.dedup();
        lock(&self.asked).insert(*key, (at, models));
    }

    /// `key`'s machine said `said` of its cards. A call that says no cards keeps the last. Put on
    /// disk when it changes.
    pub fn note_cards(&self, key: &Pubkey, said: SaidCards) {
        let mut all = lock(&self.cards);
        if said.cards == 0 || all.get(key) == Some(&said) {
            return;
        }
        all.insert(*key, said);
        let named: BTreeMap<String, SaidCards> =
            all.iter().map(|(k, said)| (k.to_string(), *said)).collect();
        let kept = serde_json::to_vec_pretty(&named)
            .map_err(anyhow::Error::from)
            .and_then(|bytes| put_on_disk(&self.cards_path, &bytes));
        if let Err(e) = kept {
            warn!("lane: couldn't keep how many cards {key} has: {e:#}");
        }
    }

    /// What `key`'s machine last said of its cards, no cards if it never said.
    pub fn cards(&self, key: &Pubkey) -> SaidCards {
        lock(&self.cards).get(key).copied().unwrap_or_default()
    }

    pub(crate) fn hear_cards(&self, key: &Pubkey, report: CardReport, now: i64) -> Result<Refused> {
        self.card_reports
            .hear(key, report, now, |key| self.sender_of(key))
    }

    fn sender_of(&self, key: &Pubkey) -> Option<Sender> {
        let is_let_in = lock(&self.keys).keys.contains(key) && !self.is_blocked_machine(key);
        let standing = self.standing(key);
        is_let_in.then(|| Sender {
            owner: self.wallet_of(key).unwrap_or(*key),
            is_proven: standing.is_proven(),
        })
    }

    /// `key`'s machine said at `at` (unix seconds) that it can read answers again.
    pub fn note_checking(&self, key: &Pubkey, at: i64) {
        lock(&self.checking).insert(*key, at);
    }

    /// For each model, how many machines asked for work for it within `HOSTS_WITHIN_SECS` of `now`.
    pub fn hosts(&self, now: i64) -> BTreeMap<Pubkey, usize> {
        let mut hosts = BTreeMap::new();
        for (at, models) in lock(&self.asked).values() {
            if now - at <= HOSTS_WITHIN_SECS {
                for model in models {
                    *hosts.entry(*model).or_insert(0) += 1;
                }
            }
        }
        hosts
    }
}

// ----- the routes -----

pub fn routes() -> Router<Arc<Node>> {
    Router::new()
        .route("/sync/work/take", post(take))
        .route("/sync/work/words", post(words))
        .route("/sync/work/answers", post(answers))
        .route("/sync/work/checked", post(checked))
        .route("/sync/work/invite", post(invite))
        .route("/sync/work/join", post(join))
        .route("/sync/work/requests", post(requests))
        .route("/sync/work/link", post(link))
        .route("/sync/work/gate", post(gate))
        .route("/sync/work/unblock", post(unblock))
        .route(cards_route::PATH, post(cards_route::cards))
}

/// Who a signed call has to come from.
#[derive(Clone, Copy)]
pub(crate) enum Who {
    /// A key the list lets in.
    Writer,
    /// The key that changes the list.
    InviteKey,
    /// Any key but the one that changes the list: it asks to join, so it need not be listed.
    Asking,
    GateKey,
}

pub(crate) async fn signed<'n, T: DeserializeOwned>(
    node: &'n Node,
    request: Request,
    heading: &str,
    max: usize,
    from: Who,
) -> Result<(&'n Lane, &'n Outside, Pubkey, T, i64), Response> {
    let (head, body) = request.into_parts();
    if !authorized(node, &head.headers, &head.uri) {
        return Err(unauthorized());
    }
    let Some((lane, outside)) = node
        .lane()
        .and_then(|lane| Some((&**lane, &**node.outside()?)))
    else {
        return Err(refuse(
            StatusCode::NOT_FOUND,
            "none",
            "This node gives no work to other machines.",
        ));
    };
    let text = |headers: &HeaderMap, name: &str| {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default()
            .to_string()
    };
    let named = address(&text(&head.headers, KEY_HEADER));
    let key = named.filter(|key| match from {
        Who::Writer => true,
        Who::InviteKey => outside.is_invite_key(key),
        Who::Asking => !outside.is_invite_key(key) && !outside.is_gate_key(key),
        Who::GateKey => outside.is_gate_key(key),
    });
    let Some(key) = key else {
        return Err(refuse(
            StatusCode::FORBIDDEN,
            "key",
            match from {
                Who::Writer => NOT_LISTED,
                Who::InviteKey => "Only the key this node names for changing its list may make this call, and the key in X-Neuron-Key isn't it.",
                Who::Asking => "The key in X-Neuron-Key is not a machine's key: it changes this node's list or says what the gate says, and never takes work.",
                Who::GateKey => "Only the key this node names for the gate may make this call, and the key in X-Neuron-Key isn't it.",
            },
        ));
    };
    let refused_later = match from {
        Who::Writer if !outside.lists(&key) => Some(why_no_work(outside, &key, NOT_LISTED)),
        _ => None,
    };
    let body = match tokio::time::timeout(BODY_TIMEOUT, to_bytes(body, max)).await {
        Ok(Ok(body)) => body,
        _ => {
            return Err(refuse(
                StatusCode::PAYLOAD_TOO_LARGE,
                "size",
                format!("A call is {max} bytes at most, and arrives within {BODY_TIMEOUT:?}."),
            ))
        }
    };
    let signature = unb64(&text(&head.headers, SIGNATURE_HEADER))
        .ok()
        .and_then(|bytes| Signature::try_from(bytes.as_slice()).ok());
    if !signature.is_some_and(|s| s.verify(key.as_ref(), &body)) {
        return Err(refuse(
            StatusCode::FORBIDDEN,
            "signature",
            "The call isn't signed by the key it names.",
        ));
    }
    if let Some(refused) = refused_later {
        return Err(refused);
    }
    let call = std::str::from_utf8(&body)
        .ok()
        .and_then(|body| body.strip_prefix(heading)?.strip_prefix('\n'))
        .and_then(|json| serde_json::from_str::<Signed<T>>(json).ok());
    let Some(call) = call.filter(|call| call.v == VERSION) else {
        return Err(refuse(
            StatusCode::BAD_REQUEST,
            "call",
            format!("This isn't a call this route takes (version {VERSION})."),
        ));
    };
    if call.genesis != outside.genesis {
        return Err(refuse(
            StatusCode::CONFLICT,
            "chain",
            format!(
                "The call is for chain {}, and this is chain {}.",
                call.genesis, outside.genesis
            ),
        ));
    }
    let now = now_unix();
    if (now - call.at).abs() > MAX_CLOCK_SECS {
        return Err(refuse(
            StatusCode::CONFLICT,
            "clock",
            format!(
                "The call says it was made at {} and this node's clock says {now}: more than {MAX_CLOCK_SECS} seconds apart.",
                call.at
            ),
        ));
    }
    Ok((lane, outside, key, call.call, call.at))
}

fn paused() -> Response {
    refuse(
        StatusCode::FORBIDDEN,
        "paused",
        "This machine is paused: the wallet it is linked to doesn't pass the site's gate for lending right now. It carries on by itself when the wallet passes again.",
    )
}

fn blocked() -> Response {
    refuse(
        StatusCode::FORBIDDEN,
        "blocked",
        "This machine's wallet is blocked: three of its machines were taken out for wrong answers, so none of them gets work and it can't link new ones. The team can let it lend again.",
    )
}

fn why_no_work(outside: &Outside, key: &Pubkey, otherwise: &str) -> Response {
    if outside.is_blocked_machine(key) {
        return blocked();
    }
    if outside.is_paused(key, now_unix()) {
        return paused();
    }
    refuse(StatusCode::FORBIDDEN, "key", otherwise)
}

fn not_a_request() -> Response {
    refuse(
        StatusCode::BAD_REQUEST,
        "call",
        "The call names something that isn't an address.",
    )
}

async fn take(State(node): State<Arc<Node>>, request: Request) -> Response {
    if let Some(refused) = turned_away(&node, request.headers()) {
        return refused;
    }
    let (lane, outside, key, call, _) =
        match signed::<Take>(&node, request, TAKE, MAX_TAKE_BYTES, Who::Writer).await {
            Ok(call) => call,
            Err(refused) => return refused,
        };
    let models: Option<Vec<Pubkey>> = call.models.iter().map(|m| address(m)).collect();
    let holding: Option<Vec<RequestKey>> = call.holding.iter().map(Named::key).collect();
    let (Some(models), Some(holding)) = (models, holding) else {
        return not_a_request();
    };
    outside.note_take(&key, &models, now_unix());
    outside.note_cards(&key, SaidCards::of(&call));
    if call.checks > 0 {
        outside.note_checking(&key, now_unix());
    }
    let until = tokio::time::Instant::now() + Duration::from_millis(call.wait_ms.min(MAX_WAIT_MS));
    let _waiting = lane.caller();
    // What it holds is as it said when it called: only then is a request it doesn't name one
    // that was lost. Later looks give it new requests only.
    let mut holding = Some(holding);
    loop {
        if !outside.lists(&key) {
            return why_no_work(outside, &key, TAKEN_OFF);
        }
        // Also when its last chance went while it waited here.
        if outside.is_out(&key) {
            return refuse(
                StatusCode::FORBIDDEN,
                "out",
                format!(
                    "This key has sent {} wrong answers, and gets no more work.",
                    outside.standing(&key).wrong
                ),
            );
        }
        let asked = lane.asked();
        tokio::pin!(asked);
        asked.as_mut().enable();
        let room = Call {
            models: &models,
            room: call.room,
            holding: holding.as_deref(),
        };
        let jobs = lane.hand_out(&key, &room);
        let checks = lane.hand_checks(&key, call.checks);
        if !outside.lists(&key) {
            lane.take_back(&key);
            return why_no_work(outside, &key, TAKEN_OFF);
        }
        holding = None;
        let wait = jobs.is_empty()
            && checks.is_empty()
            && (call.room > 0 || call.checks > 0)
            && !lane.is_closed();
        if !wait || tokio::time::Instant::now() >= until {
            return Json(Given {
                jobs: jobs.iter().map(JobRecord::new).collect(),
                checks: checks
                    .iter()
                    .map(|check| CheckRecord {
                        job: JobRecord::new(&Job {
                            conversation: check.conversation,
                            state: check.job.state.clone(),
                            within: check.job.within,
                        }),
                        answer: AnswerRecord::new(&check.job.answer),
                    })
                    .collect(),
                standing: outside.standing(&key),
                chances: outside.chances(),
                share_pct: outside.share_pct(&key),
            })
            .into_response();
        }
        let follow = tokio::time::Instant::now() + outside.follow();
        let recheck = if outside.follow().is_zero() {
            until
        } else {
            until.min(follow)
        };
        let _ = tokio::time::timeout_at(recheck, asked).await;
    }
}

async fn words(State(node): State<Arc<Node>>, request: Request) -> Response {
    let (lane, _, key, call, _) =
        match signed::<Words>(&node, request, WORDS, MAX_WORK_BYTES, Who::Writer).await {
            Ok(call) => call,
            Err(refused) => return refused,
        };
    let named: Option<Vec<Pubkey>> = call
        .words
        .iter()
        .map(|w| address(&w.conversation))
        .collect();
    let Some(named) = named else {
        return not_a_request();
    };
    for (w, conversation) in call.words.iter().zip(named) {
        let heard = Heard {
            request: (conversation, w.request_slot),
            from: w.from,
            tokens: &w.tokens,
        };
        lane.hear(&key, &heard);
    }
    StatusCode::NO_CONTENT.into_response()
}

async fn answers(State(node): State<Arc<Node>>, request: Request) -> Response {
    let (lane, outside, key, call, _) =
        match signed::<Answers>(&node, request, ANSWERS, MAX_WORK_BYTES, Who::Writer).await {
            Ok(call) => call,
            Err(refused) => return refused,
        };
    let sent: Result<Vec<_>, _> = call.answers.iter().map(AnswerRecord::decode).collect();
    let Ok(sent) = sent else {
        return not_a_request();
    };
    let took = sent.into_iter().map(|answer| {
        match lane.take_answer(&key, answer) {
            Taken::Yes => "taken",
            Taken::NotYours => "not yours",
            Taken::Wrong => "wrong",
        }
        .to_string()
    });
    Json(Received {
        answers: took.collect(),
        standing: outside.standing(&key),
    })
    .into_response()
}

async fn invite(State(node): State<Arc<Node>>, request: Request) -> Response {
    let (lane, outside, _, call, at) =
        match signed::<Invite>(&node, request, INVITE, MAX_TAKE_BYTES, Who::InviteKey).await {
            Ok(call) => call,
            Err(refused) => return refused,
        };
    let add: Option<Vec<Pubkey>> = call.add.iter().map(|k| address(k)).collect();
    let remove: Option<Vec<Pubkey>> = call.remove.iter().map(|k| address(k)).collect();
    let (Some(add), Some(remove)) = (add, remove) else {
        return not_a_request();
    };
    let gone =
        match outside.invite(at, &add, &remove) {
            Ok(gone) => gone,
            Err(NotInvited::Replayed) => return refuse(
                StatusCode::CONFLICT,
                "replay",
                "A change to the list has to be made later than the last one taken. Make it again.",
            ),
            Err(NotInvited::OwnKey) => {
                return refuse(
                    StatusCode::BAD_REQUEST,
                    "own key",
                    "The key that changes the list can't be on it.",
                )
            }
            Err(NotInvited::Disk(e)) => {
                warn!("lane: couldn't keep the list of invited keys: {e:#}");
                return refuse(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "disk",
                    "The list couldn't be kept, so it is as it was.",
                );
            }
        };
    for key in &gone {
        lane.take_back(key);
    }
    Json(Invited {
        keys: outside.invited().iter().map(Pubkey::to_string).collect(),
    })
    .into_response()
}

async fn join(State(node): State<Arc<Node>>, request: Request) -> Response {
    if let Some(refused) = turned_away(&node, request.headers()) {
        return refused;
    }
    let (_, outside, key, _, _) =
        match signed::<Join>(&node, request, JOIN, MAX_JOIN_BYTES, Who::Asking).await {
            Ok(call) => call,
            Err(refused) => return refused,
        };
    let state = match outside.ask_to_join(&key, now_unix()) {
        Ok(Joining::Listed) => "invited",
        Ok(Joining::Waiting) => "waiting",
        Ok(Joining::Paused) => "paused",
        Err(NotJoined::Full) => {
            return refuse(
                StatusCode::SERVICE_UNAVAILABLE,
                "full",
                "This node keeps no more requests to join right now. Ask again later.",
            )
        }
        Err(NotJoined::InviteKey) => {
            return refuse(
                StatusCode::FORBIDDEN,
                "key",
                "The key that changes the list never takes work, so it never asks to join.",
            )
        }
        Err(NotJoined::Disk(e)) => {
            warn!("lane: couldn't keep a request to join: {e:#}");
            return refuse(
                StatusCode::INTERNAL_SERVER_ERROR,
                "disk",
                "The request couldn't be kept. Ask again later.",
            );
        }
    };
    Json(Joined {
        state: state.to_string(),
    })
    .into_response()
}

async fn requests(State(node): State<Arc<Node>>, request: Request) -> Response {
    let (_, outside, _, _, _) =
        match signed::<Requests>(&node, request, REQUESTS, MAX_JOIN_BYTES, Who::InviteKey).await {
            Ok(call) => call,
            Err(refused) => return refused,
        };
    Json(Requested {
        requests: outside
            .requests(now_unix())
            .into_iter()
            .map(|(key, at)| Asked {
                key: key.to_string(),
                at,
            })
            .collect(),
    })
    .into_response()
}

async fn checked(State(node): State<Arc<Node>>, request: Request) -> Response {
    let (lane, _, key, call, _) =
        match signed::<Checked>(&node, request, CHECKED, MAX_WORK_BYTES, Who::Writer).await {
            Ok(call) => call,
            Err(refused) => return refused,
        };
    let named: Option<Vec<Pubkey>> = call
        .checks
        .iter()
        .map(|c| address(&c.conversation))
        .collect();
    let Some(named) = named else {
        return not_a_request();
    };
    let said: Vec<(RequestKey, bool)> = call
        .checks
        .iter()
        .zip(named)
        .map(|(c, conversation)| ((conversation, c.request_slot), c.right))
        .collect();
    let checks = lane.take_checks(&key, &said);
    Json(Seen {
        checks: checks.into_iter().map(String::from).collect(),
    })
    .into_response()
}

fn wallet_link(
    call: LinkCall,
    outside: &Outside,
    machine: &Pubkey,
) -> Result<WalletLink, link_words::Refused> {
    let link = match call {
        LinkCall::Now(link) => link,
        LinkCall::Before(_) => return Err(link_words::Refused::OldProgram),
    };
    let asked = link_words::Asked {
        site: outside.site.as_deref(),
        chain: &outside.genesis,
        machine,
    };
    link_words::check(&link, &asked, Timestamp::now())
}

async fn link(State(node): State<Arc<Node>>, request: Request) -> Response {
    let (_, outside, machine, call, _) =
        match signed::<LinkCall>(&node, request, LINK, MAX_LINK_BYTES, Who::Asking).await {
            Ok(call) => call,
            Err(refused) => return refused,
        };
    let WalletLink { wallet, at } = match wallet_link(call, outside, &machine) {
        Ok(link) => link,
        Err(refused) => return refuse(refused.status(), refused.code(), refused.to_string()),
    };
    let now = now_unix();
    match outside.link(&machine, &wallet, at, now) {
        Ok(()) => {}
        Err(NotLinked::Replayed) => {
            return refuse(
                StatusCode::CONFLICT,
                "replay",
                "A link has to be signed later than the one this machine has now. Sign it again.",
            )
        }
        Err(NotLinked::Blocked) => return blocked(),
        Err(NotLinked::Out) => {
            return refuse(
                StatusCode::FORBIDDEN,
                "out",
                "This machine was taken out for wrong answers, so it can't be linked to another wallet. The team can let it back in.",
            )
        }
        Err(NotLinked::Full) => {
            return refuse(
                StatusCode::SERVICE_UNAVAILABLE,
                "full",
                "This node keeps no more links right now. Try again later.",
            )
        }
        Err(NotLinked::WalletFull) => {
            return refuse(
                StatusCode::CONFLICT,
                "wallet full",
                format!("A wallet links {MAX_PER_WALLET} machines at most."),
            )
        }
        Err(NotLinked::Disk(e)) => {
            warn!("lane: couldn't keep a link: {e:#}");
            return refuse(
                StatusCode::INTERNAL_SERVER_ERROR,
                "disk",
                "The link couldn't be kept. Try again later.",
            );
        }
    }
    let state = if outside.lists_at(&machine, now) {
        "invited"
    } else if outside.is_paused(&machine, now) {
        "paused"
    } else if outside.requests(now).iter().any(|(key, _)| *key == machine) {
        "waiting"
    } else {
        "linked"
    };
    Json(Linked {
        wallet: wallet.to_string(),
        state: state.to_string(),
    })
    .into_response()
}

async fn gate(State(node): State<Arc<Node>>, request: Request) -> Response {
    let (lane, outside, _, call, at) =
        match signed::<Gate>(&node, request, GATE, MAX_GATE_BYTES, Who::GateKey).await {
            Ok(call) => call,
            Err(refused) => return refused,
        };
    let passing: Option<BTreeSet<Pubkey>> = call.passing.iter().map(|w| address(w)).collect();
    let Some(passing) = passing else {
        return not_a_request();
    };
    let count = passing.len();
    match outside.gate(at, passing, now_unix()) {
        Ok(paused) => {
            for key in &paused {
                lane.take_back(key);
            }
        }
        Err(NotGated::Disk(e)) => {
            warn!("lane: couldn't keep the gate's last word: {e:#}");
            return refuse(
                StatusCode::INTERNAL_SERVER_ERROR,
                "disk",
                "The gate's word couldn't be kept, so it was not taken.",
            );
        }
        Err(NotGated::Replayed) => {
            return refuse(
                StatusCode::CONFLICT,
                "replay",
                "The gate's word has to be made later than the last one taken. Say it again.",
            )
        }
    }
    Json(Gated { passing: count }).into_response()
}

async fn unblock(State(node): State<Arc<Node>>, request: Request) -> Response {
    let (_, outside, _, call, at) =
        match signed::<Unblock>(&node, request, UNBLOCK, MAX_TAKE_BYTES, Who::InviteKey).await {
            Ok(call) => call,
            Err(refused) => return refused,
        };
    let wallets: Option<Vec<Pubkey>> = call.wallets.iter().map(|w| address(w)).collect();
    let Some(wallets) = wallets else {
        return not_a_request();
    };
    match outside.unblock(at, &wallets) {
        Ok(machines) => Json(Unblocked { machines }).into_response(),
        Err(NotInvited::Replayed) => refuse(
            StatusCode::CONFLICT,
            "replay",
            "A change has to be made later than the last one taken. Make it again.",
        ),
        Err(_) => refuse(
            StatusCode::INTERNAL_SERVER_ERROR,
            "disk",
            "The change couldn't be kept, so it is as it was.",
        ),
    }
}
