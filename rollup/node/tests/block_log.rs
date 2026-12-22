mod scratch;

use {
    neuron_node::store::{
        blocks_path, for_each_block_after, last_slot, read_blocks, BlockLog, BlockRecord,
    },
    scratch::Scratch,
    std::path::Path,
};

fn block(slot: u64) -> BlockRecord {
    BlockRecord {
        slot,
        unix_timestamp: 1_790_000_000,
        parent_blockhash: "parent".into(),
        blockhash: "hash".into(),
        state_root: "00".into(),
        transactions: Vec::new(),
        added: Vec::new(),
        expired: Vec::new(),
        answers: Vec::new(),
    }
}

fn line(slot: u64) -> String {
    format!(
        "{{\"slot\":{slot},\"unix_timestamp\":1790000000,\"parent_blockhash\":\"p\",\"blockhash\":\"h\",\"state_root\":\"00\",\"transactions\":[]}}\n"
    )
}

fn write_log(data_dir: &Path, text: &str) {
    std::fs::write(blocks_path(data_dir), text).unwrap();
}

fn slots(data_dir: &Path) -> Vec<u64> {
    let loaded = read_blocks(data_dir).unwrap();
    loaded.blocks.iter().map(|b| b.slot).collect()
}

fn appended(data_dir: &Path, which: &[u64]) -> BlockLog {
    let mut log = BlockLog::open(data_dir, 0, None, None).unwrap();
    for &slot in which {
        log.append(&block(slot)).unwrap();
    }
    log
}

#[test]
fn a_data_dir_with_no_log_holds_no_blocks_and_ends_at_slot_zero() {
    let dir = Scratch::new();

    let loaded = read_blocks(dir.path()).unwrap();

    assert!(loaded.blocks.is_empty());
    assert_eq!((loaded.valid_len, loaded.torn_tail), (0, None));
    assert_eq!(last_slot(dir.path()).unwrap(), 0);
}

#[test]
fn appended_blocks_are_read_back_in_order() {
    let dir = Scratch::new();

    appended(dir.path(), &[1, 2, 3]);

    assert_eq!(slots(dir.path()), [1, 2, 3]);
    assert_eq!(last_slot(dir.path()).unwrap(), 3);
}

#[test]
fn a_half_written_last_line_is_left_out_and_reported() {
    let dir = Scratch::new();
    write_log(dir.path(), &format!("{}{{\"slot\":2,\"unix", line(1)));

    let loaded = read_blocks(dir.path()).unwrap();

    assert_eq!(loaded.blocks.len(), 1);
    assert_eq!(loaded.valid_len, line(1).len() as u64);
    assert!(loaded.torn_tail.is_some());
}

#[test]
fn a_whole_last_block_with_no_newline_is_not_taken_as_written() {
    let dir = Scratch::new();
    write_log(dir.path(), &format!("{}{}", line(1), line(2).trim_end()));

    let loaded = read_blocks(dir.path()).unwrap();

    assert_eq!(loaded.blocks.len(), 1);
    assert_eq!(
        loaded.torn_tail.as_deref(),
        Some("last line is not newline-terminated")
    );
}

#[test]
fn opening_for_appending_cuts_the_half_written_line_off() {
    let dir = Scratch::new();
    write_log(dir.path(), &format!("{}{{\"slot\":2,\"unix", line(1)));
    let valid = line(1).len() as u64;

    let mut log = BlockLog::open(dir.path(), valid, Some(1), Some(1)).unwrap();
    log.append(&block(2)).unwrap();

    assert_eq!(slots(dir.path()), [1, 2]);
}

#[test]
fn a_broken_line_in_the_middle_stops_the_read_and_names_the_line() {
    let dir = Scratch::new();
    write_log(dir.path(), &format!("{}not a block\n{}", line(1), line(3)));

    let err = read_blocks(dir.path()).err().expect("refused");

    assert!(
        format!("{err:#}").contains("blocks.jsonl line 2"),
        "{err:#}"
    );
}

#[test]
fn a_broken_last_line_that_ends_in_a_newline_is_an_error_not_a_torn_tail() {
    let dir = Scratch::new();
    write_log(dir.path(), &format!("{}{{\"slot\":2\n", line(1)));

    let err = read_blocks(dir.path()).err().expect("refused");

    assert!(format!("{err:#}").contains("line 2"), "{err:#}");
}

#[test]
fn reading_after_a_slot_hands_over_only_later_blocks() {
    let dir = Scratch::new();
    appended(dir.path(), &[1, 2, 3]);
    let mut seen = Vec::new();

    let scanned = for_each_block_after(dir.path(), 2, |b| {
        seen.push(b.slot);
        Ok(())
    })
    .unwrap();

    assert_eq!(seen, [3]);
    assert_eq!(
        (scanned.active_first, scanned.active_last),
        (Some(1), Some(3))
    );
}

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
