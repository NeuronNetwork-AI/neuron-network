mod scratch;

use {
    neuron_node::store::{list_archives, read_blocks, tidy_archives},
    scratch::Scratch,
    std::path::{Path, PathBuf},
};

fn line(slot: u64) -> String {
    format!(
        "{{\"slot\":{slot},\"unix_timestamp\":1790000000,\"parent_blockhash\":\"p\",\"blockhash\":\"h\",\"state_root\":\"00\",\"transactions\":[]}}\n"
    )
}

fn put(data_dir: &Path, name: &str, text: &str) -> PathBuf {
    let folder = data_dir.join("blocks");
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join(name);
    std::fs::write(&path, text).unwrap();
    path
}

fn names(data_dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(data_dir.join("blocks"))
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

fn ranges(data_dir: &Path) -> Vec<(u64, u64)> {
    let archives = list_archives(data_dir).unwrap();
    archives.iter().map(|a| (a.first, a.last)).collect()
}

fn slots(data_dir: &Path) -> Vec<u64> {
    let loaded = read_blocks(data_dir).unwrap();
    loaded.blocks.iter().map(|b| b.slot).collect()
}

#[test]
fn archives_are_listed_oldest_first_and_stray_files_are_left_out() {
    let dir = Scratch::new();
    put(dir.path(), "blocks-3-4.jsonl", "");
    put(dir.path(), "blocks-1-2.jsonl.gz", "");
    put(dir.path(), "blocks-9-8.jsonl", "");
    put(dir.path(), "blocks-a-b.jsonl", "");
    put(dir.path(), "blocks-5-6.txt", "");
    put(dir.path(), "notes.jsonl", "");

    let listed = ranges(dir.path());

    assert_eq!(listed, [(1, 2), (3, 4)]);
}

#[test]
fn a_range_there_both_plain_and_gzipped_counts_once_as_gzipped() {
    let dir = Scratch::new();
    put(dir.path(), "blocks-1-2.jsonl", "");
    put(dir.path(), "blocks-1-2.jsonl.gz", "");

    let listed = list_archives(dir.path()).unwrap();

    assert_eq!(listed.len(), 1);
    assert!(listed[0].compressed);
}

#[test]
fn archives_that_hold_the_same_slot_are_refused() {
    let dir = Scratch::new();
    put(dir.path(), "blocks-1-5.jsonl", "");
    put(dir.path(), "blocks-5-9.jsonl", "");

    let err = list_archives(dir.path()).unwrap_err();

    assert!(err.to_string().contains("block archives overlap"), "{err}");
}

#[test]
fn a_gzipped_archive_holds_the_same_blocks_and_replaces_the_plain_one() {
    let dir = Scratch::new();
    put(
        dir.path(),
        "blocks-000000000001-000000000002.jsonl",
        &format!("{}{}", line(1), line(2)),
    );

    list_archives(dir.path()).unwrap()[0].compress().unwrap();

    assert_eq!(
        names(dir.path()),
        ["blocks-000000000001-000000000002.jsonl.gz"]
    );
    assert_eq!(slots(dir.path()), [1, 2]);
}

#[test]
fn gzipping_an_archive_that_is_gzipped_already_leaves_its_bytes() {
    let dir = Scratch::new();
    put(dir.path(), "blocks-1-1.jsonl", &line(1));
    let gz = list_archives(dir.path()).unwrap()[0].compress().unwrap();
    let before = std::fs::read(&gz.path).unwrap();

    let again = gz.compress().unwrap();

    assert_eq!(again, gz);
    assert_eq!(std::fs::read(&gz.path).unwrap(), before);
}

#[test]
fn a_half_written_line_in_an_archive_is_an_error() {
    let dir = Scratch::new();
    put(
        dir.path(),
        "blocks-1-2.jsonl",
        &format!("{}{}", line(1), line(2).trim_end()),
    );

    let err = read_blocks(dir.path()).err().expect("refused");

    assert!(
        format!("{err:#}").contains("line 2: not newline-terminated"),
        "{err:#}"
    );
}

#[test]
fn a_gzipped_archive_that_is_not_gzip_is_an_error() {
    let dir = Scratch::new();
    put(dir.path(), "blocks-1-1.jsonl.gz", &line(1));

    let err = read_blocks(dir.path()).err().expect("refused");

    assert!(
        format!("{err:#}").contains("invalid gzip header"),
        "{err:#}"
    );
}

#[test]
fn tidying_removes_unfinished_files_and_plain_copies_of_gzipped_ranges() {
    let dir = Scratch::new();
    put(dir.path(), "blocks-1-2.jsonl", "");
    put(dir.path(), "blocks-1-2.jsonl.gz", "");
    put(dir.path(), "blocks-3-4.jsonl.gz.tmp", "");
    put(dir.path(), "blocks-5-6.jsonl", "");

    tidy_archives(dir.path()).unwrap();

    assert_eq!(
        names(dir.path()),
        ["blocks-1-2.jsonl.gz", "blocks-5-6.jsonl"]
    );
}

#[test]
fn tidying_a_data_dir_without_archives_makes_nothing() {
    let dir = Scratch::new();

    tidy_archives(dir.path()).unwrap();

    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
}
