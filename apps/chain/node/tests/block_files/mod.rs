#![allow(dead_code)]

use {
    neuron_node::store::{read_blocks, BlockLog, BlockRecord},
    std::path::{Path, PathBuf},
};

pub fn line(slot: u64) -> String {
    format!(
        "{{\"slot\":{slot},\"unix_timestamp\":1790000000,\"parent_blockhash\":\"p\",\"blockhash\":\"h\",\"state_root\":\"00\",\"transactions\":[]}}\n"
    )
}

pub fn block(slot: u64) -> BlockRecord {
    serde_json::from_str(&line(slot)).unwrap()
}

pub fn slots(data_dir: &Path) -> Vec<u64> {
    let loaded = read_blocks(data_dir).unwrap();
    loaded.blocks.iter().map(|b| b.slot).collect()
}

pub fn appended(data_dir: &Path, which: &[u64]) -> BlockLog {
    let mut log = BlockLog::open(data_dir, 0, None, None).unwrap();
    for &slot in which {
        log.append(&block(slot)).unwrap();
    }
    log
}

pub fn put(data_dir: &Path, name: &str, text: &str) -> PathBuf {
    let folder = data_dir.join("blocks");
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join(name);
    std::fs::write(&path, text).unwrap();
    path
}

pub fn names(data_dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(data_dir.join("blocks"))
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}
