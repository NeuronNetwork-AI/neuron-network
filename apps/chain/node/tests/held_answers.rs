mod scratch;
mod waiting;

use {
    neuron_node::{
        lane::{Held, Request},
        snapshot::{read_held, write_held},
    },
    neuron_sequencer::lane::Answer,
    scratch::Scratch,
    solana_pubkey::Pubkey,
    std::path::Path,
    waiting::waiting,
};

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
