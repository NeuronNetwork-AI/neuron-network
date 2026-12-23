use neuron_receipts::merkle::{hash_node, verify_proof};

fn deepest_tree() -> ([[u8; 32]; 32], [u8; 32]) {
    let siblings = [[2; 32]; 32];
    let root = siblings
        .iter()
        .fold([1; 32], |node, sibling| hash_node(&node, sibling));
    (siblings, root)
}

#[test]
fn the_first_leaf_of_the_largest_tree_verifies_with_thirty_two_siblings() {
    let (siblings, root) = deepest_tree();

    let verified = verify_proof(&[1; 32], 0, u32::MAX, &siblings, &root);

    assert!(verified);
}
