mod block_files;
mod scratch;

use {
    block_files::{appended, block, line, slots},
    neuron_node::store::{blocks_path, for_each_block_after, last_slot, read_blocks, BlockLog},
    scratch::Scratch,
    std::path::Path,
};

fn write_log(data_dir: &Path, text: &str) {
    std::fs::write(blocks_path(data_dir), text).unwrap();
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
