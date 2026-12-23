use {
    neuron_node::{chain::Header, snapshot::Snapshot},
    neuron_sequencer::RollupMeta,
    sha2::{Digest, Sha256},
    solana_account::AccountSharedData,
    solana_hash::Hash,
    solana_pubkey::Pubkey,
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
