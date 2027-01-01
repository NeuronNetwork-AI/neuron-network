//! Solana-compatible JSON-RPC over the node, shaped for `@solana/web3.js` 1.x,
//! Anchor and `solana-rpc-client`.
//!
//! One sequencer means one view: every commitment level resolves to the latest
//! block, and an included transaction is reported as `finalized`. Block height is
//! the slot, and a blockhash is valid for 150 blocks, as on Solana.
//!
//! Making a block takes the chain lock to write. A request holds that lock only to pick up
//! what it answers with: anything large is encoded after it is released.

use {
    crate::{
        chain::{Chain, IndexedTx},
        lane::{ended_name, fingerprint_start},
        node::{AirdropError, Node, SubmitError},
        proof::BlockHeader,
        util::{b58, b64, now_unix, unb64},
    },
    neuron_sequencer::{
        added::ModelRecord,
        lane::{self, Answer, Conversation, Expired, ModelTerms, Rules},
        reserved_account_keys, sanitize_transaction, Rejection, Simulation, MAX_RECENT_BLOCKHASHES,
        MAX_TRANSACTION_SIZE,
    },
    serde_json::{json, Value},
    solana_account::{AccountSharedData, ReadableAccount},
    solana_hash::Hash,
    solana_message::{inner_instruction::InnerInstructionsList, Message, VersionedMessage},
    solana_pubkey::Pubkey,
    solana_signature::Signature,
    solana_transaction::{versioned::VersionedTransaction, Transaction},
    solana_transaction_error::TransactionError,
    std::{collections::HashMap, str::FromStr},
};

/// The node is built on Agave 4.4.2 but runs 3.0.13's runtime features (see
/// `neuron_sequencer::features`), so it tells clients it is 3.0.13: that is the behaviour
/// they get.
pub const SOLANA_CORE_VERSION: &str = "3.0.13";
/// Feature-set id reported by the Agave v3.0.13 CLI.
pub const FEATURE_SET: u32 = 3_604_001_754;
pub const SLOTS_PER_EPOCH: u64 = 432_000;

pub const TOKEN_PROGRAM: Pubkey =
    Pubkey::from_str_const("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const TOKEN_2022_PROGRAM: Pubkey =
    Pubkey::from_str_const("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

// JSON-RPC error codes (the Solana-specific ones match agave's rpc custom_error).
pub const PARSE_ERROR: i64 = -32700;
pub const INVALID_REQUEST: i64 = -32600;
pub const METHOD_NOT_FOUND: i64 = -32601;
pub const INVALID_PARAMS: i64 = -32602;
pub const INTERNAL_ERROR: i64 = -32603;
pub const BLOCK_CLEANED_UP: i64 = -32001;
pub const SEND_TRANSACTION_PREFLIGHT_FAILURE: i64 = -32002;
pub const TRANSACTION_SIGNATURE_VERIFICATION_FAILURE: i64 = -32003;
pub const BLOCK_NOT_AVAILABLE: i64 = -32004;
pub const NODE_UNHEALTHY: i64 = -32005;
/// Agave's "slot was skipped, or missing" (never returned: this chain has a block at
/// every slot up to the tip; later slots get BLOCK_NOT_AVAILABLE).
pub const SLOT_SKIPPED: i64 = -32007;
pub const SCAN_ERROR: i64 = -32012;
pub const TRANSACTION_SIGNATURE_LEN_MISMATCH: i64 = -32013;

/// Encoded transaction limits, checked before decoding. base58 decoding is
/// quadratic, so it is limited to a Solana-sized (1,232-byte) transaction, as
/// Agave does; larger rollup transactions must use base64.
pub const MAX_BASE58_SIZE: usize = 1683;
pub const MAX_BASE64_SIZE: usize = MAX_TRANSACTION_SIZE.div_ceil(3) * 4;
/// Account data is given in base58 only up to this many bytes (Agave's `MAX_BASE58_BYTES`):
/// encoding base58 takes time with the square of the length. More is read in base64.
pub const MAX_BASE58_ACCOUNT_BYTES: usize = 128;
/// The most bytes a memcmp filter compares, and the longest base58 and base64 text that can
/// hold them (Agave's limits), checked before decoding.
pub const MAX_MEMCMP_BYTES: usize = 128;
const MAX_MEMCMP_BASE58_LEN: usize = 175;
const MAX_MEMCMP_BASE64_LEN: usize = 172;
/// The most base58 one response is given, counted as the square of each piece's length (what
/// encoding it costs). Instruction data is shown in base58, as Solana shows it, and here an
/// instruction can be as large as a transaction: this is eight of the largest, a second or two
/// of one core. Blocks of ordinary transactions are nowhere near it.
pub const MAX_BASE58_WORK: u64 = 8 * (MAX_TRANSACTION_SIZE as u64).pow(2);
/// Largest data length getMinimumBalanceForRentExemption answers for (10 MiB, the
/// largest account).
pub const MAX_ACCOUNT_DATA_LEN: u64 = 10 * 1024 * 1024;
/// Counted per account against `max_response_bytes`, besides its data.
const ACCOUNT_RESPONSE_OVERHEAD: usize = 128;
/// getBlocks / getBlocksWithLimit range cap (Agave's MAX_GET_CONFIRMED_BLOCKS_RANGE).
pub const MAX_BLOCKS_RANGE: u64 = 500_000;
/// getSignaturesForAddress default and maximum `limit` (Agave's).
pub const MAX_SIGNATURES_FOR_ADDRESS: u64 = 1_000;
/// The most headers one getBlockHeaders gives.
pub const MAX_HEADERS: u64 = 1_000;
/// Counted per transaction against `max_response_bytes` in getBlock, besides its
/// wire bytes and logs.
const TX_RESPONSE_OVERHEAD: usize = 512;

#[derive(Debug, Clone, PartialEq)]
pub struct RpcError {
    pub code: i64,
    pub message: String,
    pub data: Option<Value>,
}

impl RpcError {
    pub fn new(code: i64, message: impl Into<String>) -> Self {
        RpcError {
            code,
            message: message.into(),
            data: None,
        }
    }
    pub fn invalid_params(message: impl Into<String>) -> Self {
        Self::new(INVALID_PARAMS, message)
    }
    fn to_json(&self) -> Value {
        let mut e = json!({"code": self.code, "message": self.message});
        if let Some(data) = &self.data {
            e["data"] = data.clone();
        }
        e
    }
}

type RpcResult = Result<Value, RpcError>;

// ---------- request handling ----------

/// Handle an HTTP body: a single request or a batch (of at most `max_batch`).
pub fn handle_body(node: &Node, body: &[u8]) -> Value {
    match serde_json::from_slice::<Value>(body) {
        Ok(Value::Array(requests)) if requests.len() > node.options.rpc.max_batch => {
            error_response(
                Value::Null,
                &RpcError::new(
                    INVALID_REQUEST,
                    format!(
                        "Batch of {} requests exceeds the limit of {}",
                        requests.len(),
                        node.options.rpc.max_batch
                    ),
                ),
            )
        }
        Ok(Value::Array(requests)) if !requests.is_empty() => Value::Array(
            requests
                .into_iter()
                .map(|r| handle_request_catching(node, r))
                .collect(),
        ),
        Ok(Value::Array(_)) => invalid_request(Value::Null),
        Ok(request) => handle_request_catching(node, request),
        Err(_) => error_response(Value::Null, &RpcError::new(PARSE_ERROR, "Parse error")),
    }
}

/// `handle_request`, with a panic in a handler answered as a JSON-RPC internal error
/// (the panic itself is logged by the panic hook).
pub fn handle_request_catching(node: &Node, request: Value) -> Value {
    let id = request.get("id").cloned().unwrap_or(Value::Null);
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        handle_request(node, request)
    }))
    .unwrap_or_else(|_| error_response(id, &RpcError::new(INTERNAL_ERROR, "Internal error")))
}

pub fn handle_request(node: &Node, request: Value) -> Value {
    let id = request.get("id").cloned().unwrap_or(Value::Null);
    let Some(method) = request.get("method").and_then(Value::as_str) else {
        return invalid_request(id);
    };
    let params = request.get("params").cloned().unwrap_or(Value::Null);
    match call(node, method, &params) {
        Ok(result) => json!({"jsonrpc": "2.0", "result": result, "id": id}),
        Err(e) => error_response(id, &e),
    }
}

pub fn invalid_request(id: Value) -> Value {
    error_response(id, &RpcError::new(INVALID_REQUEST, "Invalid request"))
}

pub fn error_response(id: Value, e: &RpcError) -> Value {
    json!({"jsonrpc": "2.0", "error": e.to_json(), "id": id})
}

pub fn call(node: &Node, method: &str, params: &Value) -> RpcResult {
    let p = Params(params);
    match method {
        // chain info
        "getHealth" => match node.health() {
            Ok(()) => Ok(json!("ok")),
            Err(age) => Err(RpcError {
                code: NODE_UNHEALTHY,
                message: format!(
                    "Node is unhealthy: no block produced for {:.1}s",
                    age.as_secs_f64()
                ),
                data: Some(json!({"numSlotsBehind": null})),
            }),
        },
        "getVersion" => Ok(json!({"solana-core": SOLANA_CORE_VERSION, "feature-set": FEATURE_SET})),
        "getGenesisHash" => Ok(json!(node.chain().genesis_hash().to_string())),
        "getSlot" | "getBlockHeight" => Ok(json!(node.chain().slot())),
        "getEpochInfo" => get_epoch_info(&node.chain()),
        "getLatestBlockhash" => get_latest_blockhash(&node.chain()),
        "isBlockhashValid" => is_blockhash_valid(&node.chain(), p),
        "getMinimumBalanceForRentExemption" => {
            let size = p.u64_at(0)?;
            if size > MAX_ACCOUNT_DATA_LEN {
                return Err(RpcError::invalid_params(format!(
                    "Invalid param: data length {size} exceeds the maximum account size {MAX_ACCOUNT_DATA_LEN}"
                )));
            }
            Ok(json!(
                neuron_sequencer::chain_rent().minimum_balance(size as usize)
            ))
        }
        "getFeeForMessage" => get_fee_for_message(&node.chain(), p),
        "getRecentPrioritizationFees" => Ok(json!([])),
        "getTransactionCount" => Ok(json!(node.chain().transaction_count())),
        "getFirstAvailableBlock" | "minimumLedgerSlot" => {
            Ok(json!(node.chain().first_available_slot()))
        }
        "getBlockTime" => {
            let slot = p.u64_at(0)?;
            let chain = node.chain();
            match chain.header(slot) {
                Some(h) => Ok(json!(h.unix_timestamp)),
                None => Err(RpcError::new(
                    BLOCK_NOT_AVAILABLE,
                    format!("Block not available for slot {slot}"),
                )),
            }
        }
        "getIdentity" => {
            Ok(json!({"identity": node.faucet_pubkey().unwrap_or_default().to_string()}))
        }

        // blocks (what a block explorer needs)
        "getBlock" => get_block(node, p),
        "getBlocks" => get_blocks(node, p, false),
        "getBlocksWithLimit" => get_blocks(node, p, true),
        "getSignaturesForAddress" => get_signatures_for_address(&node.chain(), p),

        // accounts
        "getBalance" => {
            let pubkey = p.pubkey_at(0)?;
            let chain = node.chain();
            Ok(with_context(&chain, json!(chain.rollup.balance(&pubkey))))
        }
        "getAccountInfo" => get_account_info(node, p),
        "getMultipleAccounts" => get_multiple_accounts(node, p),
        "getProgramAccounts" => get_program_accounts(node, p),
        "getTokenAccountBalance" => get_token_account_balance(&node.chain(), p),
        "getTokenSupply" => get_token_supply(&node.chain(), p),
        "getTokenAccountsByOwner" => get_token_accounts_by_owner(node, p),

        // transactions
        "sendTransaction" => send_transaction(node, p),
        "simulateTransaction" => simulate_transaction(node, p),
        "getSignatureStatuses" => get_signature_statuses(&node.chain(), p),
        "getTransaction" => get_transaction(node, p),
        "requestAirdrop" => request_airdrop(node, p),

        // state proofs (non-standard): accounts against posted state roots
        "getProofSnapshots" => {
            let chain = node.chain();
            let snapshots: Vec<Value> = chain
                .proof_snapshot_slots()
                .into_iter()
                .filter_map(|slot| chain.proof_snapshot(slot))
                .map(|s| json!({"slot": s.slot, "stateRoot": hex::encode(s.state_root)}))
                .collect();
            Ok(json!(snapshots))
        }
        "getAccountProof" => get_account_proof(node, p),
        "getBlockHeaders" => get_block_headers(&node.chain(), p),

        // the model lane (non-standard): conversations, the queue, and answers' work
        "getConversation" => get_conversation(node, p),
        "getLaneQueue" => get_lane_queue(node),
        "getLaneModels" => get_lane_models(node),
        "getLaneHosts" => get_lane_hosts(node),
        "getAnswerTrace" => get_answer_trace(node, p),
        "getAnswerProof" => get_answer_proof(node, p),

        _ => Err(RpcError::new(
            METHOD_NOT_FOUND,
            format!("Method not found: {method}"),
        )),
    }
}

// ---------- params ----------

#[derive(Clone, Copy)]
struct Params<'a>(&'a Value);

impl<'a> Params<'a> {
    fn at(&self, i: usize) -> Option<&'a Value> {
        self.0.as_array().and_then(|a| a.get(i))
    }
    fn str_at(&self, i: usize) -> Result<&'a str, RpcError> {
        self.at(i).and_then(Value::as_str).ok_or_else(|| {
            RpcError::invalid_params(format!("Invalid params: expected a string at position {i}"))
        })
    }
    fn u64_at(&self, i: usize) -> Result<u64, RpcError> {
        self.at(i).and_then(Value::as_u64).ok_or_else(|| {
            RpcError::invalid_params(format!(
                "Invalid params: expected an integer at position {i}"
            ))
        })
    }
    fn array_at(&self, i: usize) -> Result<&'a Vec<Value>, RpcError> {
        self.at(i).and_then(Value::as_array).ok_or_else(|| {
            RpcError::invalid_params(format!("Invalid params: expected an array at position {i}"))
        })
    }
    fn pubkey_at(&self, i: usize) -> Result<Pubkey, RpcError> {
        let s = self.str_at(i)?;
        Pubkey::from_str(s).map_err(|_| {
            RpcError::invalid_params(format!("Invalid param: {s} is not a valid pubkey"))
        })
    }
    /// The config object at position `i` (an empty object if absent).
    fn config(&self, i: usize) -> Config<'a> {
        Config(self.at(i).filter(|v| v.is_object()))
    }
}

#[derive(Clone, Copy)]
struct Config<'a>(Option<&'a Value>);

impl<'a> Config<'a> {
    fn get(&self, key: &str) -> Option<&'a Value> {
        self.0.and_then(|v| v.get(key)).filter(|v| !v.is_null())
    }
    fn str(&self, key: &str) -> Option<&'a str> {
        self.get(key).and_then(Value::as_str)
    }
    fn bool(&self, key: &str) -> bool {
        self.get(key).and_then(Value::as_bool).unwrap_or(false)
    }
}

fn parse_pubkey(v: &Value) -> Result<Pubkey, RpcError> {
    let s = v
        .as_str()
        .ok_or_else(|| RpcError::invalid_params("Invalid param: expected a pubkey string"))?;
    Pubkey::from_str(s)
        .map_err(|_| RpcError::invalid_params(format!("Invalid param: {s} is not a valid pubkey")))
}

fn parse_signature(v: &Value) -> Result<Signature, RpcError> {
    let s = v
        .as_str()
        .ok_or_else(|| RpcError::invalid_params("Invalid param: expected a signature string"))?;
    Signature::from_str(s).map_err(|_| {
        RpcError::invalid_params(format!("Invalid param: {s} is not a valid signature"))
    })
}

fn context(chain: &Chain) -> Value {
    json!({"apiVersion": SOLANA_CORE_VERSION, "slot": chain.slot()})
}

fn with_context(chain: &Chain, value: Value) -> Value {
    in_context(context(chain), value)
}

/// `value` in a `context` taken earlier, for answers finished after the chain lock is released.
fn in_context(context: Value, value: Value) -> Value {
    json!({"context": context, "value": value})
}

/// Solana's serde JSON for a transaction error, e.g. `{"InstructionError":[0,{"Custom":1}]}`.
pub fn error_json(err: &TransactionError) -> Value {
    serde_json::to_value(err).unwrap_or_else(|_| json!(err.to_string()))
}

fn err_value(status: &Result<(), TransactionError>) -> Value {
    match status {
        Ok(()) => Value::Null,
        Err(e) => error_json(e),
    }
}

fn status_value(status: &Result<(), TransactionError>) -> Value {
    match status {
        Ok(()) => json!({"Ok": null}),
        Err(e) => json!({"Err": error_json(e)}),
    }
}

// ---------- chain info ----------

fn get_epoch_info(chain: &Chain) -> RpcResult {
    let slot = chain.slot();
    Ok(json!({
        "absoluteSlot": slot,
        "blockHeight": slot,
        "epoch": slot / SLOTS_PER_EPOCH,
        "slotIndex": slot % SLOTS_PER_EPOCH,
        "slotsInEpoch": SLOTS_PER_EPOCH,
        "transactionCount": chain.transaction_count(),
    }))
}

pub fn last_valid_block_height(slot: u64) -> u64 {
    slot + MAX_RECENT_BLOCKHASHES as u64
}

fn get_latest_blockhash(chain: &Chain) -> RpcResult {
    Ok(with_context(
        chain,
        json!({
            "blockhash": chain.rollup.latest_blockhash().to_string(),
            "lastValidBlockHeight": last_valid_block_height(chain.slot()),
        }),
    ))
}

fn is_blockhash_valid(chain: &Chain, p: Params) -> RpcResult {
    let s = p.str_at(0)?;
    let hash = Hash::from_str(s)
        .map_err(|_| RpcError::invalid_params(format!("Invalid param: {s} is not a valid hash")))?;
    Ok(with_context(
        chain,
        json!(chain.rollup.is_blockhash_valid(&hash)),
    ))
}

fn get_fee_for_message(chain: &Chain, p: Params) -> RpcResult {
    let bytes = unb64(p.str_at(0)?)
        .map_err(|e| RpcError::invalid_params(format!("invalid message: {e}")))?;
    let message: VersionedMessage = bincode::deserialize(&bytes)
        .map_err(|e| RpcError::invalid_params(format!("invalid message: {e}")))?;
    let fee = match message {
        VersionedMessage::Legacy(m) => chain.rollup.fee_for_message(&m).ok(),
        VersionedMessage::V0(_) | VersionedMessage::V1(_) => None,
    };
    Ok(with_context(chain, json!(fee)))
}

// ---------- accounts ----------
//
// An account picked up under the chain lock shares its data, so nothing is copied there.

#[derive(Clone, Copy, PartialEq)]
enum DataEncoding {
    Base58,
    Base64,
}

struct AccountEncoding {
    data: DataEncoding,
    slice: Option<(usize, usize)>,
}

impl AccountEncoding {
    fn from_config(config: Config) -> Result<Self, RpcError> {
        // jsonParsed (and base64+zstd, which needs no compression to be valid) are
        // answered in base64: clients accept raw data in place of parsed data.
        let data = match config.str("encoding").unwrap_or("base64") {
            "base58" => DataEncoding::Base58,
            "base64" | "base64+zstd" | "jsonParsed" | "binary" => DataEncoding::Base64,
            other => {
                return Err(RpcError::invalid_params(format!(
                    "Invalid encoding: {other}"
                )))
            }
        };
        let slice = config.get("dataSlice").map(|s| {
            (
                usize::try_from(s.get("offset").and_then(Value::as_u64).unwrap_or(0))
                    .unwrap_or(usize::MAX),
                usize::try_from(s.get("length").and_then(Value::as_u64).unwrap_or(0))
                    .unwrap_or(usize::MAX),
            )
        });
        Ok(AccountEncoding { data, slice })
    }

    /// The account data this encoding returns.
    fn slice<'a>(&self, full: &'a [u8]) -> &'a [u8] {
        match self.slice {
            Some((offset, length)) => {
                let start = offset.min(full.len());
                &full[start..start.saturating_add(length).min(full.len())]
            }
            None => full,
        }
    }

    fn data_len(&self, account: &AccountSharedData) -> usize {
        self.slice(account.data()).len()
    }
}

/// Bounds the account data in one response (`max_response_bytes`).
struct ResponseBudget {
    left: usize,
    limit: usize,
}

impl ResponseBudget {
    fn new(node: &Node) -> Self {
        let limit = node.options.rpc.max_response_bytes;
        ResponseBudget { left: limit, limit }
    }

    fn charge(&mut self, data_len: usize) -> Result<(), RpcError> {
        let cost = data_len.saturating_add(ACCOUNT_RESPONSE_OVERHEAD);
        if cost > self.left {
            return Err(RpcError::new(
                SCAN_ERROR,
                format!(
                    "Scan aborted: the response would exceed {} bytes of account data; narrow it with filters or dataSlice",
                    self.limit
                ),
            ));
        }
        self.left -= cost;
        Ok(())
    }
}

/// The account as Solana's RPC shows it. More than `MAX_BASE58_ACCOUNT_BYTES` of data is refused
/// in base58, with Agave's error.
fn encode_account(account: &AccountSharedData, enc: &AccountEncoding) -> RpcResult {
    let full = account.data();
    let data = enc.slice(full);
    let data = match enc.data {
        DataEncoding::Base58 if data.len() > MAX_BASE58_ACCOUNT_BYTES => {
            return Err(RpcError::new(
                INVALID_REQUEST,
                format!(
                    "Encoded binary (base 58) data should be less than {MAX_BASE58_ACCOUNT_BYTES} bytes, please use Base64 encoding."
                ),
            ))
        }
        DataEncoding::Base58 => json!([b58(data), "base58"]),
        DataEncoding::Base64 => json!([b64(data), "base64"]),
    };
    Ok(json!({
        "data": data,
        "executable": account.executable(),
        "lamports": account.lamports(),
        "owner": account.owner().to_string(),
        "rentEpoch": account.rent_epoch(),
        "space": full.len(),
    }))
}

/// `accounts` in `enc`, null where there is none, within the response budget.
fn encode_accounts(
    node: &Node,
    accounts: &[Option<AccountSharedData>],
    enc: &AccountEncoding,
) -> RpcResult {
    let mut budget = ResponseBudget::new(node);
    let values = accounts.iter().map(|account| match account {
        Some(a) => {
            budget.charge(enc.data_len(a))?;
            encode_account(a, enc)
        }
        None => Ok(Value::Null),
    });
    values.collect::<Result<_, _>>().map(Value::Array)
}

/// A scan's accounts as `[{pubkey, account}]`.
fn encode_keyed_accounts(
    accounts: &[(Pubkey, AccountSharedData)],
    enc: &AccountEncoding,
) -> RpcResult {
    let values = accounts.iter().map(|(pubkey, account)| {
        Ok(json!({"pubkey": pubkey.to_string(), "account": encode_account(account, enc)?}))
    });
    values.collect::<Result<_, _>>().map(Value::Array)
}

/// The account at `pubkey`, a piece of an added model's weights among them: that one is read from
/// the model's file, which a node that doesn't run the model may not have.
fn account_at(chain: &Chain, pubkey: &Pubkey) -> Result<Option<AccountSharedData>, RpcError> {
    match chain.rollup.get_account(pubkey) {
        Some(account) => Ok(Some(account)),
        None => chain
            .rollup
            .read_weights(pubkey)
            .transpose()
            .map_err(|why| {
                RpcError::new(
                    INTERNAL_ERROR,
                    format!("{pubkey} is a piece of a model's weights, and {why}"),
                )
            }),
    }
}

fn get_account_info(node: &Node, p: Params) -> RpcResult {
    let pubkey = p.pubkey_at(0)?;
    let enc = AccountEncoding::from_config(p.config(1))?;
    let (account, context) = {
        let chain = node.chain();
        (account_at(&chain, &pubkey)?, context(&chain))
    };
    let value = match account {
        Some(a) => encode_account(&a, &enc)?,
        None => Value::Null,
    };
    Ok(in_context(context, value))
}

fn get_multiple_accounts(node: &Node, p: Params) -> RpcResult {
    let keys = p.array_at(0)?;
    let enc = AccountEncoding::from_config(p.config(1))?;
    if keys.len() > 100 {
        return Err(RpcError::invalid_params(
            "Too many inputs provided; max 100",
        ));
    }
    let pubkeys = keys
        .iter()
        .map(parse_pubkey)
        .collect::<Result<Vec<_>, _>>()?;
    let (accounts, context) = {
        let chain = node.chain();
        let accounts = pubkeys
            .iter()
            .map(|pubkey| account_at(&chain, pubkey))
            .collect::<Result<Vec<_>, _>>()?;
        (accounts, context(&chain))
    };
    Ok(in_context(context, encode_accounts(node, &accounts, &enc)?))
}

enum Filter {
    DataSize(usize),
    Memcmp { offset: usize, bytes: Vec<u8> },
}

impl Filter {
    fn parse(v: &Value) -> Result<Self, RpcError> {
        if let Some(size) = v.get("dataSize") {
            let size = size
                .as_u64()
                .ok_or_else(|| RpcError::invalid_params("Invalid dataSize filter"))?;
            return Ok(Filter::DataSize(
                usize::try_from(size).unwrap_or(usize::MAX),
            ));
        }
        if let Some(m) = v.get("memcmp") {
            let offset = usize::try_from(m.get("offset").and_then(Value::as_u64).unwrap_or(0))
                .unwrap_or(usize::MAX);
            let raw = m
                .get("bytes")
                .and_then(Value::as_str)
                .ok_or_else(|| RpcError::invalid_params("Invalid memcmp filter: missing bytes"))?;
            let too_long = || {
                RpcError::invalid_params(format!(
                    "Invalid memcmp filter: at most {MAX_MEMCMP_BYTES} bytes can be compared"
                ))
            };
            let bytes = match m
                .get("encoding")
                .and_then(Value::as_str)
                .unwrap_or("base58")
            {
                "base58" if raw.len() > MAX_MEMCMP_BASE58_LEN => return Err(too_long()),
                "base58" => bs58::decode(raw)
                    .into_vec()
                    .map_err(|e| RpcError::invalid_params(format!("Invalid memcmp bytes: {e}")))?,
                "base64" if raw.len() > MAX_MEMCMP_BASE64_LEN => return Err(too_long()),
                "base64" => unb64(raw)
                    .map_err(|e| RpcError::invalid_params(format!("Invalid memcmp bytes: {e}")))?,
                other => {
                    return Err(RpcError::invalid_params(format!(
                        "Invalid memcmp encoding: {other}"
                    )))
                }
            };
            if bytes.len() > MAX_MEMCMP_BYTES {
                return Err(too_long());
            }
            return Ok(Filter::Memcmp { offset, bytes });
        }
        Err(RpcError::invalid_params(format!("Invalid filter: {v}")))
    }

    fn matches(&self, data: &[u8]) -> bool {
        match self {
            Filter::DataSize(size) => data.len() == *size,
            Filter::Memcmp { offset, bytes } => {
                data.get(*offset..offset.saturating_add(bytes.len())) == Some(bytes.as_slice())
            }
        }
    }
}

/// Full scans: bounded concurrency (`heavy_permit`) and response size (`ResponseBudget`).
fn get_program_accounts(node: &Node, p: Params) -> RpcResult {
    let program = p.pubkey_at(0)?;
    let config = p.config(1);
    let enc = AccountEncoding::from_config(config)?;
    let filters = match config.get("filters") {
        Some(Value::Array(fs)) if fs.len() > 4 => {
            return Err(RpcError::invalid_params("Too many filters provided; max 4"))
        }
        Some(Value::Array(fs)) => fs
            .iter()
            .map(Filter::parse)
            .collect::<Result<Vec<_>, _>>()?,
        Some(_) => {
            return Err(RpcError::invalid_params(
                "Invalid filters: expected an array",
            ))
        }
        None => Vec::new(),
    };
    let _permit = node.heavy_permit().map_err(busy)?;
    let (found, context) = {
        let chain = node.chain();
        let mut budget = ResponseBudget::new(node);
        let mut found = Vec::new();
        let mut result = Ok(());
        chain.rollup.scan_accounts_while(|pubkey, account| {
            if account.owner() == &program && filters.iter().all(|f| f.matches(account.data())) {
                if let Err(e) = budget.charge(enc.data_len(account)) {
                    result = Err(e);
                    return false;
                }
                found.push((*pubkey, account.clone()));
            }
            true
        });
        result?;
        (found, context(&chain))
    };
    let value = encode_keyed_accounts(&found, &enc)?;
    Ok(if config.bool("withContext") {
        in_context(context, value)
    } else {
        value
    })
}

/// `getAccountProof(pubkey, {slot?})`: the account's leaf, position and sibling
/// path in the state root of a snapshot slot (the newest if `slot` is omitted),
/// plus the account itself. The account is today's, and only returned if it is
/// unchanged since that slot (its leaf still matches): otherwise use a later slot.
/// What `neuron_bridge`'s `finalize_withdrawal` checks on Solana.
fn get_account_proof(node: &Node, p: Params) -> RpcResult {
    let pubkey = p.pubkey_at(0)?;
    let slot = p
        .config(1)
        .get("slot")
        .map(|v| {
            v.as_u64()
                .ok_or_else(|| RpcError::invalid_params("Invalid slot"))
        })
        .transpose()?;
    let _permit = node.heavy_permit().map_err(busy)?;
    // Take what we need under the chain lock, then build the proof (O(accounts)
    // hashing) without holding it, so block production never waits on a proof.
    let (snapshot, current) = {
        let chain = node.chain();
        let snapshot = match slot {
            Some(slot) => chain.proof_snapshot(slot),
            None => chain.latest_proof_snapshot(),
        };
        let Some(snapshot) = snapshot else {
            let kept = chain.proof_snapshot_slots();
            let message = match slot {
                Some(slot) => format!("No proof snapshot for slot {slot}; snapshots are kept for slots {kept:?}"),
                None => "No proof snapshots: the node keeps them at settlement checkpoint slots ([settlement] in its config)".into(),
            };
            return Err(RpcError::new(BLOCK_NOT_AVAILABLE, message));
        };
        (snapshot, account_at(&chain, &pubkey)?)
    };
    let Some(proof) = snapshot.prove(&pubkey) else {
        return Err(RpcError::invalid_params(format!(
            "Account {pubkey} is not in the state at slot {}",
            snapshot.slot
        )));
    };
    let unchanged = current
        .as_ref()
        .is_some_and(|a| neuron_sequencer::state_root::account_hash(&pubkey, a) == proof.leaf);
    let Some(account) = current.filter(|_| unchanged) else {
        return Err(RpcError::invalid_params(format!(
            "Account {pubkey} changed after slot {}; prove it against a later snapshot",
            snapshot.slot
        )));
    };
    // No config: base64, whole account.
    let enc = AccountEncoding::from_config(Config(None))?;
    Ok(json!({
        "slot": proof.slot,
        "stateRoot": hex::encode(proof.state_root),
        "leaf": hex::encode(proof.leaf),
        "leafIndex": proof.leaf_index,
        "leafCount": proof.leaf_count,
        "proof": proof.proof.iter().map(hex::encode).collect::<Vec<_>>(),
        "account": encode_account(&account, &enc)?,
    }))
}

/// `getBlockHeaders(slot, {limit?})`: the headers of the block at `slot` and those after it, in
/// order, at most `limit` (`MAX_HEADERS`, the default). Each holds everything its blockhash is made
/// from (`neuron_sequencer::block_hash`), so a run of them shows that one block leads to another.
fn get_block_headers(chain: &Chain, p: Params) -> RpcResult {
    let slot = p.u64_at(0)?;
    let limit = match p.config(1).get("limit") {
        None => MAX_HEADERS,
        Some(v) => v
            .as_u64()
            .filter(|n| (1..=MAX_HEADERS).contains(n))
            .ok_or_else(|| {
                RpcError::invalid_params(format!("Invalid limit; 1 to {MAX_HEADERS}"))
            })?,
    };
    if slot == 0 {
        return Err(RpcError::invalid_params(
            "Genesis has no header: its hash is made from the genesis time and state root",
        ));
    }
    let first = chain.first_header_slot();
    if slot < first {
        return Err(block_cleaned_up(slot, first));
    }
    let lane_from = chain.genesis.upgrades.model_lane;
    let headers = (slot..slot.saturating_add(limit))
        .map_while(|slot| chain.header(slot))
        .map(|h| BlockHeader {
            slot: h.slot,
            block_time: h.unix_timestamp,
            previous_blockhash: h.parent_blockhash,
            state_root: h.state_root,
            transactions_root: h.transactions_root,
            lane_root: lane_from
                .filter(|from| h.slot >= *from)
                .map(|_| h.lane_root),
        });
    Ok(json!(headers.collect::<Vec<_>>()))
}

fn busy(e: crate::node::Busy) -> RpcError {
    RpcError::new(INTERNAL_ERROR, e.to_string())
}

fn is_token_program(owner: &Pubkey) -> bool {
    owner == &TOKEN_PROGRAM || owner == &TOKEN_2022_PROGRAM
}

/// `amount` in base units → Solana's ui amount (number and trimmed string).
fn ui_token_amount(amount: u64, decimals: u8) -> Value {
    let s = if decimals == 0 {
        amount.to_string()
    } else {
        let digits = format!("{:0>width$}", amount, width = decimals as usize + 1);
        let (int, frac) = digits.split_at(digits.len() - decimals as usize);
        let frac = frac.trim_end_matches('0');
        if frac.is_empty() {
            int.to_string()
        } else {
            format!("{int}.{frac}")
        }
    };
    json!({
        "amount": amount.to_string(),
        "decimals": decimals,
        "uiAmount": amount as f64 / 10f64.powi(decimals as i32),
        "uiAmountString": s,
    })
}

fn mint_decimals(chain: &Chain, mint: &Pubkey) -> Result<u8, RpcError> {
    let account = chain
        .rollup
        .get_account(mint)
        .filter(|a| is_token_program(a.owner()) && a.data().len() >= 82)
        .ok_or_else(|| RpcError::invalid_params("Invalid param: could not find mint"))?;
    Ok(account.data()[44])
}

fn get_token_account_balance(chain: &Chain, p: Params) -> RpcResult {
    let pubkey = p.pubkey_at(0)?;
    let account = chain
        .rollup
        .get_account(&pubkey)
        .filter(|a| is_token_program(a.owner()) && a.data().len() >= 165)
        .ok_or_else(|| RpcError::invalid_params("Invalid param: not a Token account"))?;
    let data = account.data();
    let mint = Pubkey::try_from(&data[0..32]).unwrap();
    let amount = u64::from_le_bytes(data[64..72].try_into().unwrap());
    Ok(with_context(
        chain,
        ui_token_amount(amount, mint_decimals(chain, &mint)?),
    ))
}

fn get_token_supply(chain: &Chain, p: Params) -> RpcResult {
    let mint = p.pubkey_at(0)?;
    let account = chain
        .rollup
        .get_account(&mint)
        .filter(|a| is_token_program(a.owner()) && a.data().len() >= 82)
        .ok_or_else(|| RpcError::invalid_params("Invalid param: not a Token mint"))?;
    let data = account.data();
    let supply = u64::from_le_bytes(data[36..44].try_into().unwrap());
    Ok(with_context(chain, ui_token_amount(supply, data[44])))
}

fn get_token_accounts_by_owner(node: &Node, p: Params) -> RpcResult {
    let owner = p.pubkey_at(0)?;
    let filter = p
        .at(1)
        .ok_or_else(|| RpcError::invalid_params("Invalid params: missing mint or programId"))?;
    let mint = filter.get("mint").map(parse_pubkey).transpose()?;
    let program = filter.get("programId").map(parse_pubkey).transpose()?;
    if mint.is_none() && program.is_none() {
        return Err(RpcError::invalid_params(
            "Invalid params: expected mint or programId",
        ));
    }
    let enc = AccountEncoding::from_config(p.config(2))?;
    let _permit = node.heavy_permit().map_err(busy)?;
    let (found, context) = {
        let chain = node.chain();
        let mut budget = ResponseBudget::new(node);
        let mut found = Vec::new();
        let mut result = Ok(());
        chain.rollup.scan_accounts_while(|pubkey, account| {
            let data = account.data();
            if !is_token_program(account.owner())
                || data.len() < 165
                || data[32..64] != owner.to_bytes()
            {
                return true;
            }
            if program.is_some_and(|p| &p != account.owner())
                || mint.is_some_and(|m| data[0..32] != m.to_bytes())
            {
                return true;
            }
            // Mints and multisigs are not 165+ bytes with an owner at 32..64 and state at 108.
            if data[108] == 0 {
                return true;
            }
            if let Err(e) = budget.charge(enc.data_len(account)) {
                result = Err(e);
                return false;
            }
            found.push((*pubkey, account.clone()));
            true
        });
        result?;
        (found, context(&chain))
    };
    Ok(in_context(context, encode_keyed_accounts(&found, &enc)?))
}

// ---------- transactions ----------

/// Decode a wire transaction. Sizes are checked before decoding: the encoded length,
/// then the decoded length (`MAX_TRANSACTION_SIZE`).
fn decode_transaction(encoded: &str, encoding: &str) -> Result<Transaction, RpcError> {
    let too_large = |what: &str, len: usize, max: usize| {
        RpcError::invalid_params(format!(
            "{what} transaction too large: {len} bytes (max: {what} {max} bytes)"
        ))
    };
    let bytes = match encoding {
        "base58" if encoded.len() > MAX_BASE58_SIZE => {
            return Err(RpcError::invalid_params(format!(
                "base58 encoded transaction too large: {} bytes (max: encoded/raw {MAX_BASE58_SIZE}/1232); use base64 for larger transactions",
                encoded.len()
            )))
        }
        "base58" => bs58::decode(encoded)
            .into_vec()
            .map_err(|e| RpcError::invalid_params(format!("invalid base58 encoding: {e}")))?,
        "base64" if encoded.len() > MAX_BASE64_SIZE => return Err(too_large("base64 encoded", encoded.len(), MAX_BASE64_SIZE)),
        "base64" => unb64(encoded).map_err(|e| RpcError::invalid_params(format!("invalid base64 encoding: {e}")))?,
        other => return Err(RpcError::invalid_params(format!("unsupported encoding: {other}. Supported encodings: base58, base64"))),
    };
    if bytes.len() > MAX_TRANSACTION_SIZE {
        return Err(too_large("decoded", bytes.len(), MAX_TRANSACTION_SIZE));
    }
    let versioned: VersionedTransaction = bincode::deserialize(&bytes).map_err(|e| {
        RpcError::invalid_params(format!("failed to deserialize VersionedTransaction: {e}"))
    })?;
    versioned
        .into_legacy_transaction()
        .ok_or_else(|| RpcError::invalid_params("Transaction version (0) is not supported: the Neuron rollup accepts legacy transactions"))
}

fn return_data_json(sim: &Simulation) -> Value {
    match &sim.outcome.return_data {
        Some(r) => json!({"programId": r.program_id.to_string(), "data": [b64(&r.data), "base64"]}),
        None => Value::Null,
    }
}

fn simulation_json(sim: &Simulation, accounts: Value, replacement: Value, inner: Value) -> Value {
    let o = &sim.outcome;
    json!({
        "err": err_value(&o.status),
        "logs": o.logs,
        "accounts": accounts,
        "unitsConsumed": o.compute_units,
        "returnData": return_data_json(sim),
        "innerInstructions": inner,
        "replacementBlockhash": replacement,
        "fee": if o.processed { json!(o.fee) } else { Value::Null },
        "preBalances": o.pre_balances,
        "postBalances": o.post_balances,
    })
}

/// A signature that is wrong or missing: Agave's code and message, then the rollup's reason
/// when it has one (a post-quantum attestation the signer's key requires, say).
fn signature_failure(detail: Option<&str>) -> RpcError {
    let message = "Transaction signature verification failure";
    match detail {
        Some(detail) => RpcError::new(
            TRANSACTION_SIGNATURE_VERIFICATION_FAILURE,
            format!("{message}: {detail}"),
        ),
        None => RpcError::new(TRANSACTION_SIGNATURE_VERIFICATION_FAILURE, message),
    }
}

/// The reason a simulated transaction was refused before execution, when the rollup gave
/// one: it is such an outcome's one log line.
fn refusal_detail(logs: &[String]) -> Option<&str> {
    logs.first()
        .and_then(|line| line.strip_prefix("Transaction rejected: "))
}

/// A transaction refused by the admission checks, as Agave reports each kind: bad
/// signatures -32003, malformed -32602, anything else -32002 with simulation-shaped data.
fn rejection_error(r: &Rejection) -> RpcError {
    match &r.error {
        TransactionError::SignatureFailure => signature_failure(r.detail.as_deref()),
        TransactionError::SanitizeFailure => {
            RpcError::invalid_params(format!("invalid transaction: {r}"))
        }
        e => RpcError {
            code: SEND_TRANSACTION_PREFLIGHT_FAILURE,
            message: format!("Transaction rejected: {r}"),
            data: Some(json!({
                "err": error_json(e),
                "logs": r.detail.iter().map(|d| format!("Transaction rejected: {d}")).collect::<Vec<_>>(),
                "accounts": null,
                "unitsConsumed": 0,
                "returnData": null,
                "innerInstructions": null,
                "replacementBlockhash": null,
            })),
        },
    }
}

/// sendTransaction. Whatever `skipPreflight` says, the transaction passes the same
/// admission checks a block applies before it is queued (`Node::submit`); preflight
/// additionally simulates it.
fn send_transaction(node: &Node, p: Params) -> RpcResult {
    let config = p.config(1);
    let tx = decode_transaction(p.str_at(0)?, config.str("encoding").unwrap_or("base58"))?;
    if tx.signatures.len() != tx.message.header.num_required_signatures as usize {
        return Err(RpcError::new(
            TRANSACTION_SIGNATURE_LEN_MISMATCH,
            "Transaction signature length mismatch",
        ));
    }
    sanitize_transaction(&tx).map_err(|r| rejection_error(&r))?;
    if !config.bool("skipPreflight") {
        let sim = node.simulate(&tx, true).map_err(busy)?;
        match &sim.outcome.status {
            Ok(()) => {}
            Err(TransactionError::SignatureFailure) => {
                return Err(signature_failure(refusal_detail(&sim.outcome.logs)))
            }
            Err(e) => {
                return Err(RpcError {
                    code: SEND_TRANSACTION_PREFLIGHT_FAILURE,
                    message: format!("Transaction simulation failed: {e}"),
                    data: Some(json!({
                        "err": error_json(e),
                        "logs": sim.outcome.logs,
                        "accounts": null,
                        "unitsConsumed": sim.outcome.compute_units,
                        "returnData": null,
                        "innerInstructions": null,
                        "replacementBlockhash": null,
                    })),
                })
            }
        }
    }
    let signature = node.submit(tx).map_err(|e| match e {
        SubmitError::Rejected(r) => rejection_error(&r),
        e @ SubmitError::MempoolFull => RpcError::new(INTERNAL_ERROR, e.to_string()),
        e @ SubmitError::Follower => RpcError::new(INVALID_REQUEST, e.to_string()),
    })?;
    Ok(json!(signature.to_string()))
}

fn simulate_transaction(node: &Node, p: Params) -> RpcResult {
    let config = p.config(1);
    let mut tx = decode_transaction(p.str_at(0)?, config.str("encoding").unwrap_or("base58"))?;
    let sig_verify = config.bool("sigVerify");
    let replace = config.bool("replaceRecentBlockhash");
    if sig_verify && replace {
        return Err(RpcError::invalid_params(
            "sigVerify may not be used with replaceRecentBlockhash",
        ));
    }
    let account_addrs = match config.get("accounts") {
        Some(a) => {
            let addrs = a
                .get("addresses")
                .and_then(Value::as_array)
                .ok_or_else(|| {
                    RpcError::invalid_params("Invalid accounts config: expected addresses")
                })?
                .iter()
                .map(parse_pubkey)
                .collect::<Result<Vec<_>, _>>()?;
            // Agave's two rules for the accounts a simulation returns.
            let enc = AccountEncoding::from_config(Config(Some(a)))?;
            if enc.data == DataEncoding::Base58 {
                return Err(RpcError::invalid_params("base58 encoding not supported"));
            }
            let max = tx.message.account_keys.len();
            if addrs.len() > max {
                return Err(RpcError::invalid_params(format!(
                    "Too many accounts provided; max {max}"
                )));
            }
            Some((addrs, enc))
        }
        None => None,
    };

    let _permit = node.heavy_permit().map_err(busy)?;
    // The chain is locked to simulate and to pick up the accounts asked for, not to encode them.
    let (sim, accounts, replacement, context) = {
        let chain = node.chain();
        let replacement = if replace {
            tx.message.recent_blockhash = chain.rollup.latest_blockhash();
            json!({"blockhash": tx.message.recent_blockhash.to_string(), "lastValidBlockHeight": last_valid_block_height(chain.slot())})
        } else {
            Value::Null
        };
        let sim = chain.rollup.simulate(&tx, sig_verify);
        if sig_verify && sim.outcome.status == Err(TransactionError::SignatureFailure) {
            return Err(signature_failure(refusal_detail(&sim.outcome.logs)));
        }
        let accounts = account_addrs.map(|(addrs, enc)| {
            let after = |addr| match sim.post_accounts.iter().find(|(k, _)| k == addr) {
                Some((_, a)) => a.clone(),
                None => chain.rollup.get_account(addr),
            };
            (addrs.iter().map(after).collect::<Vec<_>>(), enc)
        });
        (sim, accounts, replacement, context(&chain))
    };
    let accounts = match accounts {
        Some((accounts, enc)) => encode_accounts(node, &accounts, &enc)?,
        None => Value::Null,
    };
    let inner = if config.bool("innerInstructions") {
        let inner = &sim.outcome.inner_instructions;
        if inner_base58_work(inner) > MAX_BASE58_WORK {
            return Err(RpcError::new(
                SCAN_ERROR,
                "The simulation's inner instructions hold more data than one response gives in \
                 base58; simulate without innerInstructions",
            ));
        }
        inner_instructions_json(inner, &tx.message, false)
    } else {
        Value::Null
    };
    Ok(in_context(
        context,
        simulation_json(&sim, accounts, replacement, inner),
    ))
}

fn get_signature_statuses(chain: &Chain, p: Params) -> RpcResult {
    let sigs = p.array_at(0)?;
    if sigs.len() > 256 {
        return Err(RpcError::invalid_params(
            "Too many inputs provided; max 256",
        ));
    }
    let mut values = Vec::with_capacity(sigs.len());
    for s in sigs {
        let signature = parse_signature(s)?;
        values.push(match chain.status(&signature) {
            Some(st) => {
                let status: Result<(), TransactionError> = st.err.clone().map_or(Ok(()), Err);
                json!({
                    "slot": st.slot,
                    "confirmations": null,
                    "err": err_value(&status),
                    "status": status_value(&status),
                    "confirmationStatus": "finalized",
                })
            }
            None => Value::Null,
        });
    }
    Ok(with_context(chain, Value::Array(values)))
}

fn get_transaction(node: &Node, p: Params) -> RpcResult {
    let signature = parse_signature(p.at(0).unwrap_or(&Value::Null))?;
    // The second param may be a config object or (deprecated) an encoding string.
    let encoding = match p.at(1) {
        Some(Value::String(s)) => s.as_str(),
        _ => p.config(1).str("encoding").unwrap_or("json"),
    };
    // The chain is locked for this statement only: the transaction is encoded after.
    let found = node.chain().get_transaction(&signature);
    match found {
        // Only inner instructions can add up to this: one transaction's own data can't.
        Some(t) if base58_work(&t, encoding) > MAX_BASE58_WORK => Err(RpcError::new(
            SCAN_ERROR,
            format!(
                "Transaction {signature} holds more instruction data than one response gives in base58"
            ),
        )),
        Some(t) => transaction_json(&t, encoding),
        None => Ok(Value::Null),
    }
}

/// What showing `t` in `encoding` costs in base58, the square of each piece's length: the data
/// of its instructions (the inner ones in every encoding), or all of it when asked for in
/// base58.
fn base58_work(t: &IndexedTx, encoding: &str) -> u64 {
    let square = |len: usize| (len as u64).pow(2);
    let shown = match encoding {
        "base64" => 0,
        "base58" => square(bincode::serialized_size(&t.tx).unwrap_or(0) as usize),
        _ => {
            let instructions = &t.tx.message.instructions;
            instructions.iter().map(|ix| square(ix.data.len())).sum()
        }
    };
    shown + inner_base58_work(&t.outcome.inner_instructions)
}

fn inner_base58_work(list: &InnerInstructionsList) -> u64 {
    let data = list.iter().flatten().map(|inner| &inner.instruction.data);
    data.map(|data| (data.len() as u64).pow(2)).sum()
}

/// `getTransaction` shape (what web3.js's `GetTransactionRpcResult` expects).
pub fn transaction_json(t: &IndexedTx, encoding: &str) -> RpcResult {
    let mut v = transaction_with_meta_json(t, encoding)?;
    v["slot"] = json!(t.slot);
    v["blockTime"] = json!(t.block_time);
    Ok(v)
}

/// One transaction as getTransaction and getBlock show it: `{transaction, meta, version}`.
pub fn transaction_with_meta_json(t: &IndexedTx, encoding: &str) -> RpcResult {
    let o = &t.outcome;
    let message = &t.tx.message;
    let inner = inner_instructions_json(&o.inner_instructions, message, encoding == "jsonParsed");
    let transaction = match encoding {
        "json" => json!({
            "signatures": t.tx.signatures.iter().map(|s| s.to_string()).collect::<Vec<_>>(),
            "message": message_json(message),
        }),
        "jsonParsed" => json!({
            "signatures": t.tx.signatures.iter().map(|s| s.to_string()).collect::<Vec<_>>(),
            "message": parsed_message_json(message),
        }),
        "base64" => json!([b64(&bincode::serialize(&t.tx).unwrap()), "base64"]),
        "base58" => json!([b58(&bincode::serialize(&t.tx).unwrap()), "base58"]),
        other => {
            return Err(RpcError::invalid_params(format!(
                "Invalid encoding: {other}"
            )))
        }
    };
    let mut meta = json!({
        "err": err_value(&o.status),
        "status": status_value(&o.status),
        "fee": o.fee,
        "preBalances": o.pre_balances,
        "postBalances": o.post_balances,
        "innerInstructions": inner,
        "logMessages": o.logs,
        "preTokenBalances": [],
        "postTokenBalances": [],
        "rewards": [],
        "loadedAddresses": {"writable": [], "readonly": []},
        "computeUnitsConsumed": o.compute_units,
    });
    if let Some(r) = &o.return_data {
        meta["returnData"] =
            json!({"programId": r.program_id.to_string(), "data": [b64(&r.data), "base64"]});
    }
    Ok(json!({
        "version": "legacy",
        "transaction": transaction,
        "meta": meta,
    }))
}

/// Solana's `meta.innerInstructions`: one entry per top-level instruction that made
/// CPIs, `[{index, instructions: [{programIdIndex, accounts, data, stackHeight}]}]`
/// (or, for jsonParsed, partially decoded with pubkeys).
pub fn inner_instructions_json(list: &InnerInstructionsList, m: &Message, parsed: bool) -> Value {
    let key = |i: u8| {
        m.account_keys
            .get(i as usize)
            .map(|k| k.to_string())
            .unwrap_or_default()
    };
    Value::Array(
        list.iter()
            .enumerate()
            .filter(|(_, ixs)| !ixs.is_empty())
            .map(|(index, ixs)| {
                let instructions: Vec<Value> = ixs
                    .iter()
                    .map(|inner| {
                        let ix = &inner.instruction;
                        let data = b58(&ix.data);
                        if parsed {
                            json!({
                                "programId": key(ix.program_id_index),
                                "accounts": ix.accounts.iter().map(|&a| key(a)).collect::<Vec<_>>(),
                                "data": data,
                                "stackHeight": inner.stack_height,
                            })
                        } else {
                            json!({
                                "programIdIndex": ix.program_id_index,
                                "accounts": ix.accounts,
                                "data": data,
                                "stackHeight": inner.stack_height,
                            })
                        }
                    })
                    .collect();
                json!({"index": index, "instructions": instructions})
            })
            .collect(),
    )
}

fn message_json(m: &Message) -> Value {
    json!({
        "accountKeys": m.account_keys.iter().map(|k| k.to_string()).collect::<Vec<_>>(),
        "header": {
            "numRequiredSignatures": m.header.num_required_signatures,
            "numReadonlySignedAccounts": m.header.num_readonly_signed_accounts,
            "numReadonlyUnsignedAccounts": m.header.num_readonly_unsigned_accounts,
        },
        "instructions": m.instructions.iter().map(|ix| json!({
            "programIdIndex": ix.program_id_index,
            "accounts": ix.accounts,
            "data": b58(&ix.data),
            "stackHeight": null,
        })).collect::<Vec<_>>(),
        "recentBlockhash": m.recent_blockhash.to_string(),
    })
}

/// `[{pubkey, signer, writable, source}]`, as jsonParsed and getBlock's accounts mode show keys.
fn annotated_account_keys(m: &Message) -> Value {
    Value::Array(
        m.account_keys
            .iter()
            .enumerate()
            .map(|(i, k)| {
                json!({
                    "pubkey": k.to_string(),
                    "signer": m.is_signer(i),
                    "writable": m.is_maybe_writable_with_reserved_addresses(i, Some(reserved_account_keys())),
                    "source": "transaction",
                })
            })
            .collect(),
    )
}

/// jsonParsed without program-specific parsers: every instruction partially decoded.
fn parsed_message_json(m: &Message) -> Value {
    json!({
        "accountKeys": annotated_account_keys(m),
        "instructions": m.instructions.iter().map(|ix| json!({
            "programId": m.account_keys[ix.program_id_index as usize].to_string(),
            "accounts": ix.accounts.iter().map(|&a| m.account_keys[a as usize].to_string()).collect::<Vec<_>>(),
            "data": b58(&ix.data),
            "stackHeight": null,
        })).collect::<Vec<_>>(),
        "recentBlockhash": m.recent_blockhash.to_string(),
    })
}

// ---------- blocks ----------

#[derive(Clone, Copy, PartialEq)]
enum TransactionDetails {
    Full,
    Accounts,
    Signatures,
    None,
}

fn block_cleaned_up(slot: u64, first_available: u64) -> RpcError {
    RpcError::new(
        BLOCK_CLEANED_UP,
        format!("Block {slot} cleaned up, does not exist on node. First available block: {first_available}"),
    )
}

/// getBlock, shaped like Agave's (and what web3.js's getBlock / getParsedBlock /
/// getBlockSignatures parse), plus `neuron: {stateRoot, txRoot}` (hex): with them the
/// blockhash can be recomputed as sha256("neuron-block-v2" || previousBlockhash ||
/// slot LE || blockTime LE || stateRoot || txRoot). Every slot from genesis to the tip
/// is a block, empty heartbeat blocks included.
fn get_block(node: &Node, p: Params) -> RpcResult {
    let slot = p.u64_at(0)?;
    // A config object, or (deprecated) an encoding string.
    let (encoding, config) = match p.at(1) {
        Some(Value::String(s)) => (s.as_str(), Config(None)),
        _ => {
            let c = p.config(1);
            (c.str("encoding").unwrap_or("json"), c)
        }
    };
    if !matches!(encoding, "json" | "jsonParsed" | "base64" | "base58") {
        return Err(RpcError::invalid_params(format!(
            "Invalid encoding: {encoding}. Supported: json, jsonParsed, base58, base64"
        )));
    }
    let details = match config.str("transactionDetails").unwrap_or("full") {
        "full" => TransactionDetails::Full,
        "accounts" => TransactionDetails::Accounts,
        "signatures" => TransactionDetails::Signatures,
        "none" => TransactionDetails::None,
        other => {
            return Err(RpcError::invalid_params(format!(
                "Invalid transactionDetails: {other}. Supported: full, accounts, signatures, none"
            )))
        }
    };
    let rewards = config
        .get("rewards")
        .and_then(Value::as_bool)
        .unwrap_or(true);

    // Take what's needed under the chain lock; encode after releasing it.
    let (header, txs, lane) = {
        let chain = node.chain();
        if slot > chain.slot() {
            return Err(RpcError::new(
                BLOCK_NOT_AVAILABLE,
                format!("Block not available for slot {slot}"),
            ));
        }
        let first = chain.first_available_slot();
        if slot < first {
            return Err(block_cleaned_up(slot, first));
        }
        let header = chain
            .header(slot)
            .cloned()
            .expect("a header for every slot up to the tip");
        let txs = if details == TransactionDetails::None {
            Vec::new()
        } else {
            chain.block_transactions(slot)
        };
        let lane = chain.rollup.model_lane_active_at(slot).then(|| {
            chain
                .block_lane(slot)
                .map(|w| (*w).clone())
                .unwrap_or_default()
        });
        (header, txs, lane)
    };

    let mut block = json!({
        "blockhash": header.blockhash.to_string(),
        "previousBlockhash": header.parent_blockhash.to_string(),
        "parentSlot": slot.saturating_sub(1),
        "blockHeight": slot,
        "blockTime": header.unix_timestamp,
        "neuron": {
            "stateRoot": hex::encode(header.state_root),
            "txRoot": hex::encode(header.transactions_root),
        },
    });
    if let Some(work) = lane {
        // A chain with the model lane: what the block's hash commits to besides its transactions.
        block["neuron"]["laneRoot"] = json!(hex::encode(header.lane_root));
        block["neuron"]["added"] = work.added.iter().map(|m| m.to_string()).collect();
        block["neuron"]["expired"] = Value::Array(work.expired.iter().map(expired_json).collect());
        block["neuron"]["answers"] =
            Value::Array(work.answers.iter().map(|a| answer_json(node, a)).collect());
    }
    match details {
        TransactionDetails::Full => {
            // A block can hold 2,000 transactions of up to 64 KiB each: bound the response.
            let limit = node.options.rpc.max_response_bytes;
            let size: usize = txs
                .iter()
                .map(|t| {
                    let wire = bincode::serialized_size(&t.tx).unwrap_or(0) as usize;
                    let logs: usize = t.outcome.logs.iter().map(String::len).sum();
                    wire + logs + TX_RESPONSE_OVERHEAD
                })
                .sum();
            if size > limit {
                return Err(RpcError::new(
                    SCAN_ERROR,
                    format!(
                        "Block {slot} is too large to return with transactionDetails \"full\" (over {limit} bytes); \
                         use \"signatures\" and getTransaction"
                    ),
                ));
            }
            let work: u64 = txs.iter().map(|t| base58_work(t, encoding)).sum();
            if work > MAX_BASE58_WORK {
                return Err(RpcError::new(
                    SCAN_ERROR,
                    format!(
                        "Block {slot} holds more instruction data than one response gives in base58; \
                         use encoding \"base64\", or \"signatures\" and getTransaction"
                    ),
                ));
            }
            let transactions = txs
                .iter()
                .map(|t| transaction_with_meta_json(t, encoding))
                .collect::<Result<Vec<_>, _>>()?;
            block["transactions"] = Value::Array(transactions);
        }
        TransactionDetails::Accounts => {
            block["transactions"] =
                Value::Array(txs.iter().map(|t| accounts_mode_json(t)).collect());
        }
        TransactionDetails::Signatures => {
            block["signatures"] = json!(txs
                .iter()
                .map(|t| t.outcome.signature.to_string())
                .collect::<Vec<_>>());
        }
        TransactionDetails::None => {}
    }
    if rewards {
        block["rewards"] = json!([]);
    }
    Ok(block)
}

/// getBlock's `transactionDetails: "accounts"`: keys and balances, no instructions.
fn accounts_mode_json(t: &IndexedTx) -> Value {
    let o = &t.outcome;
    json!({
        "transaction": {
            "accountKeys": annotated_account_keys(&t.tx.message),
            "signatures": t.tx.signatures.iter().map(|s| s.to_string()).collect::<Vec<_>>(),
        },
        "meta": {
            "err": err_value(&o.status),
            "status": status_value(&o.status),
            "fee": o.fee,
            "preBalances": o.pre_balances,
            "postBalances": o.post_balances,
            "preTokenBalances": [],
            "postTokenBalances": [],
        },
        "version": "legacy",
    })
}

/// getBlocks(start, end?) and getBlocksWithLimit(start, limit): the slots with a block,
/// which here is every slot from `first_available_slot` to the tip.
fn get_blocks(node: &Node, p: Params, with_limit: bool) -> RpcResult {
    let start = p.u64_at(0)?;
    let end = if with_limit {
        BlocksEnd::Limit(p.u64_at(1)?)
    } else {
        // The second param is the end slot, or the config object when it's omitted.
        match p.at(1) {
            Some(v) if v.is_number() => BlocksEnd::Slot(Some(v.as_u64().ok_or_else(|| {
                RpcError::invalid_params("Invalid params: expected an integer at position 1")
            })?)),
            _ => BlocksEnd::Slot(None),
        }
    };
    let (tip, first) = {
        let chain = node.chain();
        (chain.slot(), chain.first_available_slot())
    };
    Ok(match block_range(start, end, tip, first)? {
        Some((first, last)) => json!((first..=last).collect::<Vec<u64>>()),
        None => json!([]),
    })
}

#[derive(Clone, Copy, Debug)]
pub enum BlocksEnd {
    /// getBlocks' end slot (inclusive); `None`: start + 500,000.
    Slot(Option<u64>),
    /// getBlocksWithLimit's limit.
    Limit(u64),
}

/// The inclusive slot range getBlocks / getBlocksWithLimit return (`None`: empty), with
/// Agave's checks: `end` is clamped to the tip *before* the 500,000-slot range check,
/// and a limit over 500,000 is refused. Slots before `first` (pruned) are left out.
pub fn block_range(
    start: u64,
    end: BlocksEnd,
    tip: u64,
    first: u64,
) -> Result<Option<(u64, u64)>, RpcError> {
    let end = match end {
        BlocksEnd::Limit(limit) => {
            if limit > MAX_BLOCKS_RANGE {
                return Err(RpcError::invalid_params(format!(
                    "Limit too large; max {MAX_BLOCKS_RANGE}"
                )));
            }
            if limit == 0 {
                return Ok(None);
            }
            start.max(first).saturating_add(limit - 1).min(tip)
        }
        BlocksEnd::Slot(end) => {
            let end = end
                .unwrap_or_else(|| start.saturating_add(MAX_BLOCKS_RANGE))
                .min(tip);
            if end < start {
                return Ok(None);
            }
            if end - start > MAX_BLOCKS_RANGE {
                return Err(RpcError::invalid_params(format!(
                    "Slot range too large; max {MAX_BLOCKS_RANGE}"
                )));
            }
            end
        }
    };
    let start = start.max(first);
    Ok((start <= end).then_some((start, end)))
}

/// getSignaturesForAddress: landed transactions with `address` among their account
/// keys, newest first. `memo` is always null (memo program instructions aren't parsed).
fn get_signatures_for_address(chain: &Chain, p: Params) -> RpcResult {
    let address = p.pubkey_at(0)?;
    let config = p.config(1);
    let limit = match config.get("limit") {
        None => MAX_SIGNATURES_FOR_ADDRESS,
        Some(v) => v.as_u64().ok_or_else(|| {
            RpcError::invalid_params(format!("Invalid limit; max {MAX_SIGNATURES_FOR_ADDRESS}"))
        })?,
    };
    if limit == 0 || limit > MAX_SIGNATURES_FOR_ADDRESS {
        return Err(RpcError::invalid_params(format!(
            "Invalid limit; max {MAX_SIGNATURES_FOR_ADDRESS}"
        )));
    }
    let before = config.get("before").map(parse_signature).transpose()?;
    let until = config.get("until").map(parse_signature).transpose()?;
    let txs =
        chain.signatures_for_address(&address, limit as usize, before.as_ref(), until.as_ref());
    Ok(Value::Array(
        txs.iter()
            .map(|t| {
                json!({
                    "signature": t.outcome.signature.to_string(),
                    "slot": t.slot,
                    "err": err_value(&t.outcome.status),
                    "memo": null,
                    "blockTime": t.block_time,
                    "confirmationStatus": "finalized",
                })
            })
            .collect(),
    ))
}

fn request_airdrop(node: &Node, p: Params) -> RpcResult {
    let to = p.pubkey_at(0)?;
    let lamports = p.u64_at(1)?;
    match node.request_airdrop(&to, lamports) {
        Ok(signature) => Ok(json!(signature.to_string())),
        Err(e @ AirdropError::TooLarge { .. }) => Err(RpcError::invalid_params(e.to_string())),
        Err(e @ (AirdropError::Failed(..) | AirdropError::Busy)) => {
            Err(RpcError::new(INTERNAL_ERROR, e.to_string()))
        }
        Err(e) => Err(RpcError::new(INVALID_REQUEST, e.to_string())),
    }
}

// ---------- the model lane ----------

fn no_lane() -> RpcError {
    RpcError::new(METHOD_NOT_FOUND, "this chain has no model lane")
}

fn expired_json(e: &Expired) -> Value {
    json!({"conversation": e.conversation.to_string(), "requestSlot": e.request_slot})
}

fn answer_json(node: &Node, a: &Answer) -> Value {
    json!({
        "conversation": a.conversation.to_string(),
        "requestSlot": a.request_slot,
        "tokens": a.tokens,
        "ended": ended_name(a.ended),
        "rng": a.rng.to_string(),
        "fingerprint": hex::encode(a.fingerprint),
        "positionsRead": a.positions_read,
        "positionsWritten": a.positions_written,
        "text": node.chain().rollup.get_account(&a.conversation).as_ref().and_then(Conversation::of).and_then(|c| decode(node, &c.model, &a.tokens)),
    })
}

/// The text of `tokens`, once this node's engine has read the model.
fn decode(node: &Node, model: &Pubkey, tokens: &[u32]) -> Option<String> {
    node.lane_runner()?.decode(model, tokens)
}

/// `getConversation(address)`: the conversation, decoded, or null.
fn get_conversation(node: &Node, p: Params) -> RpcResult {
    let key = p.pubkey_at(0)?;
    let (account, context) = {
        let chain = node.chain();
        if chain.genesis.upgrades.model_lane.is_none() {
            return Err(no_lane());
        }
        (chain.rollup.get_account(&key), context(&chain))
    };
    let value = match account
        .as_ref()
        .and_then(|a| Conversation::of(a).map(|c| (c, a.lamports(), a.data().len())))
    {
        None => Value::Null,
        Some((c, lamports, len)) => json!({
            "owner": c.owner.to_string(),
            "model": c.model.to_string(),
            "id": c.id,
            "capacity": c.capacity,
            "tokens": c.tokens,
            "answered": c.answered,
            "text": decode(node, &c.model, &c.tokens),
            "status": if c.waiting { "waiting" } else { "idle" },
            "request": c.waiting.then(|| json!({"slot": c.request_slot, "maxNew": c.max_new, "read": c.read, "held": c.held})),
            "sampling": {"tempQ16": c.temp_q16, "minPQ16": c.min_p_q16, "repeatQ16": c.repeat_q16, "repeatWindow": c.repeat_window},
            "rng": c.rng.to_string(),
            "lastEnded": ended_name(c.last_ended),
            "lastAnswerSlot": c.last_answer_slot,
            "lastFingerprint": hex::encode(c.last_fingerprint),
            "lamports": lamports,
            "balance": c.balance(lamports, len),
        }),
    };
    Ok(json!({"context": context, "value": value}))
}

/// `getLaneQueue`: the requests waiting, in the order they run and land, and how many answers
/// this node's cards wrote were read again on another card (`secondLook`).
fn get_lane_queue(node: &Node) -> RpcResult {
    let lane = node.lane().ok_or_else(|| {
        RpcError::new(
            METHOD_NOT_FOUND,
            "this node makes no blocks with the model lane",
        )
    })?;
    let entries: Vec<Value> = lane
        .entries()
        .into_iter()
        .enumerate()
        .map(|(place, e)| {
            json!({"conversation": e.conversation.to_string(), "requestSlot": e.request_slot, "status": e.status, "positions": e.positions, "place": place})
        })
        .collect();
    let rules = lane.rules();
    let look = lane.look_status();
    Ok(json!({
        "context": context(&node.chain()),
        "value": entries,
        "rules": {"expirySlots": rules.expiry_slots, "maxPositions": rules.max_positions},
        "secondLook": {
            "hasSecondCard": look.has_second_card,
            "note": look.note,
            "read": look.numbers.read,
            "wrong": look.numbers.wrong,
            "cardsOut": look.numbers.out,
        },
        "levelOne": {
            "hasSecondCard": look.has_second_card,
            "note": look.level_one_note,
            "waitMs": look.check_wait.as_millis() as u64,
            "checkedByMachines": look.checks.by_machines,
            "checkedByNode": look.checks.by_node,
            "readOnWritersCard": look.checks.on_writers_card,
            "readByNodeAfterWaiting": look.checks.lapsed,
        },
    }))
}

/// `getLaneHosts`: for each model, how many operators' machines asked for work for it lately,
/// and how lately that is. Never which machines.
fn get_lane_hosts(node: &Node) -> RpcResult {
    let hosts: serde_json::Map<String, Value> = node
        .outside()
        .map(|outside| outside.hosts(now_unix()))
        .unwrap_or_default()
        .into_iter()
        .map(|(model, count)| (model.to_string(), json!(count)))
        .collect();
    Ok(json!({
        "context": context(&node.chain()),
        "value": hosts,
        "withinSecs": crate::outside::HOSTS_WITHIN_SECS,
    }))
}

/// `getLaneModels`: the models on the lane, which a conversation can be opened with, and those
/// announced and not live yet; with the key that may add models (null: none can be added).
fn get_lane_models(node: &Node) -> RpcResult {
    let _permit = node
        .heavy_permit()
        .map_err(|_| RpcError::new(INTERNAL_ERROR, "server busy; retry"))?;
    let upcoming = node.upcoming().map(|u| u.list()).unwrap_or_default();
    let chain = node.chain();
    let Some(from) = chain.genesis.upgrades.model_lane else {
        return Err(no_lane());
    };
    // Every account of the lane's is small; a model's weights belong to the model's address. The
    // accounts are locked while they are scanned, so nothing else of them is read until after.
    let (mut terms, mut records, mut rules) = (Vec::new(), HashMap::new(), None);
    chain.rollup.scan_accounts(|key, account| {
        if *account.owner() != lane::PROGRAM_ID {
            return;
        }
        if let Some(t) = ModelTerms::at(key, account.owner(), account.data()) {
            terms.push(t);
        } else if let Some(r) = ModelRecord::unpack(account.data()) {
            records.insert(*key, r);
        } else if *key == lane::rules_address() {
            rules = Rules::unpack(account.data());
        }
    });
    let live = terms.iter().map(|t| {
        let added = records.get(&t.model);
        json!({
            "model": t.model.to_string(),
            "readPrice": t.read_price,
            "writePrice": t.write_price,
            "vocab": t.vocab,
            "bos": t.bos,
            "context": t.context,
            "liveSlot": added.map_or(from, |r| r.live_slot),
            // A model placed at genesis has its file's hash in the genesis file.
            "sha256": added.map(|r| hex::encode(r.sha256)),
            "length": added.map(|r| r.length),
        })
    });
    let live: Vec<Value> = live.collect();
    let announced = records.iter().filter(|(_, r)| !r.live).map(|(key, r)| {
        json!({
            "model": key.to_string(),
            "sha256": hex::encode(r.sha256),
            "length": r.length,
            "readPrice": r.read_price,
            "writePrice": r.write_price,
            "fromSlot": r.from_slot,
            "announcedSlot": r.announced_slot,
            "here": upcoming.iter().find(|u| u.file.model == *key).map(|u| u.status),
        })
    });
    let announced: Vec<Value> = announced.collect();
    Ok(json!({
        "context": context(&chain),
        "value": {
            "fromSlot": from,
            "live": live,
            "announced": announced,
            "authority": rules.and_then(|r| r.authority).map(|a| a.to_string()),
        },
    }))
}

/// `getAnswerTrace(conversation, requestSlot)`: each pick of a recent answer this node wrote,
/// with the work fingerprint after it, or null.
fn get_answer_trace(node: &Node, p: Params) -> RpcResult {
    let key = p.pubkey_at(0)?;
    let request_slot = p.u64_at(1)?;
    let lane = node.lane().ok_or_else(|| {
        RpcError::new(
            METHOD_NOT_FOUND,
            "this node makes no blocks with the model lane",
        )
    })?;
    Ok(match lane.trace(&(key, request_slot)) {
        None => Value::Null,
        Some(trace) => {
            let start = fingerprint_start(&key, request_slot);
            json!({
                "start": hex::encode(start),
                "steps": trace
                    .iter()
                    .map(|s| json!({"pos": s.pos, "token": s.token, "written": s.written, "fingerprint": hex::encode(s.fingerprint)}))
                    .collect::<Vec<_>>(),
            })
        }
    })
}

/// `getAnswerProof(conversation, {slot?})`: an answer the chain recorded, with what shows that it
/// did (`crate::proof::AnswerProof`), or null. `slot` is the block of the answer or of its question;
/// without it, the conversation's newest answer.
fn get_answer_proof(node: &Node, p: Params) -> RpcResult {
    let key = p.pubkey_at(0)?;
    let slot = p
        .config(1)
        .get("slot")
        .map(|v| {
            v.as_u64()
                .ok_or_else(|| RpcError::invalid_params("Invalid slot"))
        })
        .transpose()?;
    let chain = node.chain();
    if chain.genesis.upgrades.model_lane.is_none() {
        return Err(no_lane());
    }
    match chain.answer_proof(&key, slot) {
        Ok(proof) => Ok(json!(proof)),
        Err(at) => Err(RpcError::new(
            BLOCK_NOT_AVAILABLE,
            format!("The answer in block {at} is from before what this node keeps proofs for: it is too long ago, or the node was started from a later block since"),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ui_amounts_are_trimmed_like_solana() {
        assert_eq!(ui_token_amount(1_500_000, 6)["uiAmountString"], "1.5");
        assert_eq!(ui_token_amount(1_000_000, 6)["uiAmountString"], "1");
        assert_eq!(ui_token_amount(5, 6)["uiAmountString"], "0.000005");
        assert_eq!(ui_token_amount(0, 2)["uiAmountString"], "0");
        assert_eq!(ui_token_amount(42, 0)["uiAmountString"], "42");
        assert_eq!(ui_token_amount(1_500_000, 6)["amount"], "1500000");
    }

    #[test]
    fn block_ranges_follow_agave() {
        let tip = 2_000_000;
        let range = |start, end| block_range(start, BlocksEnd::Slot(end), tip, 0);
        assert_eq!(range(10, Some(20)).unwrap(), Some((10, 20)));
        assert_eq!(range(10, Some(10)).unwrap(), Some((10, 10)));
        assert_eq!(range(20, Some(10)).unwrap(), None);
        // The cap: at most 500,000 slots past start (500,001 slots), else -32602.
        assert_eq!(range(0, Some(500_000)).unwrap(), Some((0, 500_000)));
        let err = range(0, Some(500_001)).unwrap_err();
        assert_eq!(
            (err.code, err.message.as_str()),
            (INVALID_PARAMS, "Slot range too large; max 500000")
        );
        // No end: start + 500,000.
        assert_eq!(range(7, None).unwrap(), Some((7, 500_007)));
        // `end` is clamped to the tip before the check, as Agave does.
        assert_eq!(
            block_range(0, BlocksEnd::Slot(Some(u64::MAX)), 100, 0).unwrap(),
            Some((0, 100))
        );
        assert_eq!(
            block_range(1_999_000, BlocksEnd::Slot(Some(5_000_000)), tip, 0).unwrap(),
            Some((1_999_000, tip))
        );
        assert!(block_range(0, BlocksEnd::Slot(Some(5_000_000)), tip, 0).is_err());
        assert_eq!(
            block_range(tip + 1, BlocksEnd::Slot(None), tip, 0).unwrap(),
            None
        );
        // Pruned slots are left out.
        assert_eq!(
            block_range(0, BlocksEnd::Slot(Some(50)), 100, 40).unwrap(),
            Some((40, 50))
        );
        assert_eq!(
            block_range(0, BlocksEnd::Slot(Some(30)), 100, 40).unwrap(),
            None
        );

        let limit = |start, limit| block_range(start, BlocksEnd::Limit(limit), tip, 0);
        assert_eq!(limit(5, 3).unwrap(), Some((5, 7)));
        assert_eq!(limit(5, 0).unwrap(), None);
        assert_eq!(limit(tip - 1, 10).unwrap(), Some((tip - 1, tip)));
        assert_eq!(limit(0, 500_000).unwrap(), Some((0, 499_999)));
        let err = limit(0, 500_001).unwrap_err();
        assert_eq!(
            (err.code, err.message.as_str()),
            (INVALID_PARAMS, "Limit too large; max 500000")
        );
        assert_eq!(
            block_range(0, BlocksEnd::Limit(5), 100, 40).unwrap(),
            Some((40, 44))
        );
    }

    #[test]
    fn transaction_errors_use_solana_json() {
        use solana_instruction_error::InstructionError;
        let e = TransactionError::InstructionError(0, InstructionError::Custom(6002));
        assert_eq!(
            error_json(&e),
            json!({"InstructionError": [0, {"Custom": 6002}]})
        );
        assert_eq!(
            error_json(&TransactionError::BlockhashNotFound),
            json!("BlockhashNotFound")
        );
        assert_eq!(
            e.to_string(),
            "Error processing Instruction 0: custom program error: 0x1772"
        );
    }
}
