mod block_files;
mod scratch;

use {
    block_files::{appended, block, slots},
    neuron_node::store::{blocks_path, last_slot},
    scratch::Scratch,
};

#[test]
fn an_empty_log_is_not_rotated() {
    let dir = Scratch::new();
    let mut log = appended(dir.path(), &[]);

    let archive = log.rotate().unwrap();

    assert_eq!(archive, None);
    assert!(!dir.path().join("blocks").exists());
}

#[test]
fn rotating_moves_the_blocks_to_an_archive_named_for_their_slots() {
    let dir = Scratch::new();
    let mut log = appended(dir.path(), &[1, 2]);

    let archive = log.rotate().unwrap().unwrap();

    assert_eq!((archive.first, archive.last), (1, 2));
    assert_eq!(
        archive.path,
        dir.path()
            .join("blocks/blocks-000000000001-000000000002.jsonl")
    );
    assert_eq!(std::fs::read(blocks_path(dir.path())).unwrap(), b"");
}

#[test]
fn blocks_appended_after_a_rotation_are_read_after_the_archived_ones() {
    let dir = Scratch::new();
    let mut log = appended(dir.path(), &[1, 2]);

    log.rotate().unwrap();
    log.append(&block(3)).unwrap();

    assert_eq!(slots(dir.path()), [1, 2, 3]);
}

#[test]
fn rotating_twice_in_a_row_makes_one_archive() {
    let dir = Scratch::new();
    let mut log = appended(dir.path(), &[1]);
    log.rotate().unwrap();

    let second = log.rotate().unwrap();

    assert_eq!(second, None);
    assert_eq!(
        std::fs::read_dir(dir.path().join("blocks"))
            .unwrap()
            .count(),
        1
    );
}

#[test]
fn the_newest_slot_is_found_in_an_archive_when_the_log_is_empty() {
    let dir = Scratch::new();
    appended(dir.path(), &[1, 2]).rotate().unwrap();

    let slot = last_slot(dir.path()).unwrap();

    assert_eq!(slot, 2);
}

#[test]
fn the_newest_slot_is_the_snapshots_when_it_is_past_the_log() {
    let dir = Scratch::new();
    appended(dir.path(), &[1, 2]);
    std::fs::create_dir(dir.path().join("snapshots")).unwrap();
    std::fs::write(dir.path().join("snapshots/snapshot-000000000009.bin"), "").unwrap();

    let slot = last_slot(dir.path()).unwrap();

    assert_eq!(slot, 9);
}
