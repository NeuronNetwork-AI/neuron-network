#![cfg(unix)]

mod common;

use {
    common::*,
    neuron_node::{config::StorageConfig, store, Node, NodeOptions},
    std::{
        fs::File,
        path::{Path, PathBuf},
        process::Command,
        sync::mpsc::{channel, RecvTimeoutError},
        time::Duration,
    },
};

const EVERY: u64 = 4;
const STILL_CLOSING: Duration = Duration::from_millis(500);
const CLOSES_WITHIN: Duration = Duration::from_secs(20);

fn settled(dir: &PathBuf) -> Node {
    let storage = StorageConfig {
        snapshot_every_slots: EVERY,
        snapshots_keep: 2,
        archive_max_bytes: 0,
    };
    let options = NodeOptions {
        storage: Some(storage),
        ..options(dir)
    };
    let node = Node::open(options, Some(&genesis_config(dir)), Some(faucet())).unwrap();
    node.wait_for_upkeep();
    node
}

fn grow_to_next_snapshot(node: &Node) {
    for _ in 0..EVERY {
        let slot = node.chain().slot() as i64;
        node.produce_block(GENESIS + 1 + slot);
    }
}

fn archive_of_block_zero(dir: &Path) -> PathBuf {
    let blocks = dir.join("data").join("blocks");
    std::fs::create_dir_all(&blocks).unwrap();
    blocks.join("blocks-000000000000-000000000000.jsonl")
}

fn pipe_at(path: &Path) {
    assert!(Command::new("mkfifo").arg(path).status().unwrap().success());
}

fn wait_until_read(pipe: &Path) -> File {
    File::options().write(true).open(pipe).unwrap()
}

fn archives(dir: &Path) -> Vec<(u64, u64, bool)> {
    store::list_archives(&dir.join("data"))
        .unwrap()
        .iter()
        .map(|a| (a.first, a.last, a.compressed))
        .collect()
}

#[test]
fn every_archive_made_during_one_long_pass_is_compressed() {
    let dir = temp_dir("upkeep-several");
    let node = settled(&dir);
    let slow = archive_of_block_zero(&dir);
    pipe_at(&slow);

    grow_to_next_snapshot(&node);
    let held = wait_until_read(&slow);
    grow_to_next_snapshot(&node);
    grow_to_next_snapshot(&node);
    grow_to_next_snapshot(&node);
    drop(held);
    node.wait_for_upkeep();

    assert_eq!(
        archives(&dir),
        [
            (0, 0, true),
            (1, 4, true),
            (5, 8, true),
            (9, 12, true),
            (13, 16, true)
        ]
    );
}

#[test]
fn closing_a_node_waits_for_the_archive_being_compressed() {
    let dir = temp_dir("upkeep-close");
    let node = settled(&dir);
    let slow = archive_of_block_zero(&dir);
    pipe_at(&slow);
    grow_to_next_snapshot(&node);
    let held = wait_until_read(&slow);

    let (closed, on_close) = channel();
    let closing = std::thread::spawn(move || {
        drop(node);
        closed.send(()).unwrap();
    });

    assert_eq!(
        on_close.recv_timeout(STILL_CLOSING),
        Err(RecvTimeoutError::Timeout),
        "the node closed with an archive half compressed"
    );
    drop(held);
    assert_eq!(on_close.recv_timeout(CLOSES_WITHIN), Ok(()));
    closing.join().unwrap();
    assert_eq!(archives(&dir), [(0, 0, true), (1, 4, true)]);
}

#[test]
fn a_node_whose_upkeep_failed_still_closes() {
    let dir = temp_dir("upkeep-failed-close");
    let node = settled(&dir);
    std::fs::create_dir(archive_of_block_zero(&dir)).unwrap();
    grow_to_next_snapshot(&node);

    let (closed, on_close) = channel();
    std::thread::spawn(move || {
        drop(node);
        closed.send(()).unwrap();
    });

    assert_eq!(on_close.recv_timeout(CLOSES_WITHIN), Ok(()));
    assert_eq!(archives(&dir), [(0, 0, false), (1, 4, false)]);
}

#[test]
fn archives_a_failed_pass_left_are_compressed_by_the_next() {
    let dir = temp_dir("upkeep-failed-next");
    let node = settled(&dir);
    let unreadable = archive_of_block_zero(&dir);
    std::fs::create_dir(&unreadable).unwrap();
    grow_to_next_snapshot(&node);
    node.wait_for_upkeep();
    assert_eq!(archives(&dir), [(0, 0, false), (1, 4, false)]);

    std::fs::remove_dir(&unreadable).unwrap();
    grow_to_next_snapshot(&node);
    node.wait_for_upkeep();

    assert_eq!(archives(&dir), [(1, 4, true), (5, 8, true)]);
}
