use {
    neuron_node::proof::{linked, BlockHeader},
    solana_hash::Hash,
};

fn header(slot: u64, previous: Hash) -> BlockHeader {
    BlockHeader {
        slot,
        block_time: 0,
        previous_blockhash: previous,
        state_root: [1; 32],
        transactions_root: [2; 32],
        lane_root: None,
    }
}

#[test]
fn no_headers_give_no_hashes() {
    let hashes = linked(&[]).unwrap();

    assert!(hashes.is_empty());
}

#[test]
fn one_header_needs_nothing_before_it() {
    let only = header(9, Hash::new_from_array([7; 32]));

    let hashes = linked(std::slice::from_ref(&only)).unwrap();

    assert_eq!(hashes, [only.blockhash()]);
}

#[test]
fn a_next_slot_built_on_another_block_is_refused() {
    let first = header(9, Hash::default());
    let other = header(10, Hash::new_from_array([7; 32]));

    let err = linked(&[first, other]).unwrap_err().to_string();

    assert_eq!(err, "block 10 doesn't follow the block 9 given with it");
}

#[test]
fn a_header_with_a_slot_skipped_is_refused() {
    let first = header(9, Hash::default());
    let later = header(11, first.blockhash());

    let err = linked(&[first, later]).unwrap_err().to_string();

    assert_eq!(err, "the header of block 9 is followed by that of block 11");
}
