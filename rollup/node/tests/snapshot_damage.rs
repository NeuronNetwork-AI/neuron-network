mod scratch;
mod waiting;

use {
    neuron_node::{
        chain::Header,
        lane::{Held, Request},
        snapshot::{read_held, write_held, Snapshot},
    },
    neuron_sequencer::{
        lane::Answer,
        RollupMeta,
    },
    scratch::Scratch,
    sha2::{Digest, Sha256},
    solana_account::AccountSharedData,
    solana_hash::Hash,
    solana_pubkey::Pubkey,
    std::path::Path,
    waiting::waiting,
};

fn snapshot() -> Vec<u8> {
    let zero = Hash::default();
    Snapshot {
        genesis_blockhash: zero,
        meta: RollupMeta {
            slot: 5,
            unix_timestamp: 0,
            blockhash: zero,
            state_root: [0; 32],
            recent_blockhashes: vec![zero],
            seen_signatures: Vec::new(),
        },
        tip: Header {
            slot: 5,
            unix_timestamp: 0,
            parent_blockhash: zero,
            blockhash: zero,
            state_root: [0; 32],
            transactions_root: [0; 32],
            lane_root: [0; 32],
        },
        transaction_count: 0,
        models: Vec::new(),
        changed: vec![(
            Pubkey::new_from_array([1; 32]),
            AccountSharedData::new_with_data(1, vec![0; 3], &Pubkey::default()),
        )],
        deleted: Vec::new(),
    }
    .encode()
}

fn resummed(mut body: Vec<u8>) -> Vec<u8> {
    let sum = Sha256::digest(&body);
    body.extend_from_slice(&sum);
    body
}

fn body() -> Vec<u8> {
    let mut bytes = snapshot();
    bytes.truncate(bytes.len() - 32);
    bytes
}

fn refusal(bytes: &[u8]) -> String {
    Snapshot::decode(bytes).expect_err("refused").to_string()
}

fn held() -> Held {
    let conversation = Pubkey::new_from_array([5; 32]);
    Held {
        slot: 7,
        request: Request {
            conversation,
            state: waiting(),
        },
        answer: Answer {
            conversation,
            request_slot: 6,
            tokens: vec![10, 11],
            ended: 3,
            rng: 12,
            fingerprint: [13; 32],
            positions_read: 1,
            positions_written: 2,
        },
    }
}

fn held_file(data_dir: &Path) -> std::path::PathBuf {
    write_held(data_dir, 7, &[held()]).unwrap();
    data_dir.join("snapshots/held-000000000007.bin")
}

#[test]
fn a_snapshot_cut_short_at_any_length_is_refused() {
    let bytes = snapshot();
    assert!(Snapshot::decode(&bytes).is_ok());

    for length in 0..bytes.len() {
        assert!(
            Snapshot::decode(&bytes[..length]).is_err(),
            "cut to {length} bytes"
        );
    }
}

#[test]
fn a_snapshot_with_one_changed_bit_fails_its_checksum() {
    let mut bytes = snapshot();
    bytes[50] ^= 1;

    let err = refusal(&bytes);

    assert!(err.contains("checksum mismatch"), "{err}");
}

#[test]
fn a_file_with_other_first_bytes_is_not_a_snapshot() {
    let mut bytes = snapshot();
    bytes[0] = b'X';

    let err = refusal(&bytes);

    assert_eq!(err, "not a snapshot");
}

#[test]
fn a_snapshot_of_a_later_version_is_refused_with_its_number() {
    let mut body = body();
    body[4] = 4;

    let err = refusal(&resummed(body));

    assert!(err.contains("snapshot version 4"), "{err}");
}

#[test]
fn a_snapshot_with_a_byte_left_over_is_refused_even_with_a_good_checksum() {
    let mut body = body();
    body.push(0);

    let err = refusal(&resummed(body));

    assert_eq!(err, "1 unread bytes at the end");
}

#[test]
fn a_snapshot_whose_body_ends_early_is_refused_even_with_a_good_checksum() {
    let mut body = body();
    body.pop();

    let err = refusal(&resummed(body));

    assert!(err.starts_with("truncated at byte"), "{err}");
}

#[test]
fn held_answers_are_read_back_as_they_were_written() {
    let dir = Scratch::new();
    held_file(dir.path());

    let read = read_held(dir.path(), 7);

    assert_eq!(read.len(), 1);
    assert_eq!(read[0].answer, held().answer);
    assert_eq!(read[0].request.state, held().request.state);
}

#[test]
fn a_slot_with_no_held_file_holds_nothing() {
    let dir = Scratch::new();
    held_file(dir.path());

    assert!(read_held(dir.path(), 8).is_empty());
}

#[test]
fn a_held_file_with_one_changed_bit_holds_nothing() {
    let dir = Scratch::new();
    let path = held_file(dir.path());
    let mut bytes = std::fs::read(&path).unwrap();
    bytes[20] ^= 1;
    std::fs::write(&path, bytes).unwrap();

    assert!(read_held(dir.path(), 7).is_empty());
}

#[test]
fn a_held_file_cut_short_holds_nothing() {
    let dir = Scratch::new();
    let path = held_file(dir.path());
    let bytes = std::fs::read(&path).unwrap();
    std::fs::write(&path, &bytes[..30]).unwrap();

    assert!(read_held(dir.path(), 7).is_empty());
}

#[test]
fn no_held_answers_write_no_file() {
    let dir = Scratch::new();

    write_held(dir.path(), 7, &[]).unwrap();

    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
}
