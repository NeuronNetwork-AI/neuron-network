mod scratch;

use {
    neuron_node::snapshot::{incoming, list, prune, tidy},
    scratch::Scratch,
    std::path::Path,
};

fn put(data_dir: &Path, names: &[&str]) {
    let folder = data_dir.join("snapshots");
    std::fs::create_dir_all(&folder).unwrap();
    for name in names {
        std::fs::write(folder.join(name), "x").unwrap();
    }
}

fn names(data_dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(data_dir.join("snapshots"))
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

#[test]
fn a_data_dir_without_snapshots_lists_none() {
    let dir = Scratch::new();

    let listed = list(dir.path()).unwrap();

    assert!(listed.is_empty());
}

#[test]
fn snapshots_are_listed_by_slot_and_stray_files_are_left_out() {
    let dir = Scratch::new();
    put(
        dir.path(),
        &[
            "snapshot-10.bin",
            "snapshot-9.bin",
            "snapshot-.bin",
            "snapshot-abc.bin",
            "snapshot-11.bin.tmp",
            "held-12.bin",
            "incoming.tmp",
        ],
    );

    let slots: Vec<u64> = list(dir.path()).unwrap().iter().map(|(s, _)| *s).collect();

    assert_eq!(slots, [9, 10]);
}

#[test]
fn pruning_keeps_the_newest_and_the_held_answers_they_need() {
    let dir = Scratch::new();
    put(
        dir.path(),
        &[
            "snapshot-1.bin",
            "snapshot-2.bin",
            "snapshot-3.bin",
            "held-1.bin",
            "held-2.bin",
            "held-3.bin",
        ],
    );

    let oldest = prune(dir.path(), 2).unwrap();

    assert_eq!(oldest, Some(2));
    assert_eq!(
        names(dir.path()),
        [
            "held-2.bin",
            "held-3.bin",
            "snapshot-2.bin",
            "snapshot-3.bin"
        ]
    );
}

#[test]
fn pruning_told_to_keep_none_still_keeps_the_newest() {
    let dir = Scratch::new();
    put(dir.path(), &["snapshot-1.bin", "snapshot-2.bin"]);

    let oldest = prune(dir.path(), 0).unwrap();

    assert_eq!(oldest, Some(2));
    assert_eq!(names(dir.path()), ["snapshot-2.bin"]);
}

#[test]
fn pruning_with_no_snapshot_keeps_every_held_file() {
    let dir = Scratch::new();
    put(dir.path(), &["held-1.bin"]);

    let oldest = prune(dir.path(), 2).unwrap();

    assert_eq!(oldest, None);
    assert_eq!(names(dir.path()), ["held-1.bin"]);
}

#[test]
fn tidying_removes_unfinished_downloads_and_writes_only() {
    let dir = Scratch::new();
    put(
        dir.path(),
        &[
            "snapshot-1.bin",
            "snapshot-2.bin.tmp",
            "file.part",
            "incoming.tmp",
        ],
    );

    tidy(dir.path()).unwrap();

    assert_eq!(names(dir.path()), ["snapshot-1.bin"]);
    assert!(!incoming(dir.path()).exists());
}
