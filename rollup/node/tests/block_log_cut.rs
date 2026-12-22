mod block_files;
mod scratch;

use {
    block_files::{block, line},
    neuron_node::store::{blocks_path, read_blocks, BlockLog},
    scratch::Scratch,
    std::path::Path,
};

fn start(data_dir: &Path) -> (BlockLog, Vec<u64>) {
    let loaded = read_blocks(data_dir).unwrap();
    let slots: Vec<u64> = loaded.blocks.iter().map(|b| b.slot).collect();
    let (first, last) = (slots.first().copied(), slots.last().copied());
    let log = BlockLog::open(data_dir, loaded.valid_len, first, last).unwrap();
    (log, slots)
}

#[test]
fn a_log_cut_anywhere_inside_its_last_block_keeps_the_blocks_before_it_over_two_starts() {
    let kept = format!("{}{}", line(1), line(2));
    let last = line(3);
    for cut in 0..last.len() {
        let dir = Scratch::new();
        let torn = format!("{kept}{}", &last[..cut]);
        std::fs::write(blocks_path(dir.path()), torn).unwrap();

        let (_, first_start) = start(dir.path());
        let (mut log, second_start) = start(dir.path());
        log.append(&block(3)).unwrap();
        let after = start(dir.path()).1;

        assert_eq!(first_start, [1, 2], "cut at byte {cut}");
        assert_eq!(second_start, [1, 2], "cut at byte {cut}");
        assert_eq!(after, [1, 2, 3], "cut at byte {cut}");
    }
}
