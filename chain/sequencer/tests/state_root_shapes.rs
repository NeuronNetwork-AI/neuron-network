use {
    neuron_sequencer::state_root::{
        merkle_proof, merkle_root, state_leaves, state_root, verify_proof,
    },
    solana_account::AccountSharedData,
    solana_pubkey::Pubkey,
    std::collections::BTreeMap,
};

fn accounts(which: &[(u8, u64)]) -> BTreeMap<Pubkey, AccountSharedData> {
    which
        .iter()
        .map(|&(n, lamports)| {
            (
                Pubkey::new_from_array([n; 32]),
                AccountSharedData::new_with_data(lamports, Vec::new(), &Pubkey::default()),
            )
        })
        .collect()
}

fn root(which: &[(u8, u64)]) -> String {
    hex::encode(state_root(&accounts(which)))
}

fn three_leaves() -> Vec<[u8; 32]> {
    state_leaves(&accounts(&[(1, 1), (2, 2), (3, 3)]))
        .into_iter()
        .map(|(_, leaf)| leaf)
        .collect()
}

#[test]
fn the_root_of_one_account_is_that_accounts_hash() {
    assert_eq!(
        root(&[(1, 1)]),
        "b717a797869474665ccfa022b67b2d590f6d38135d2ba23896049a461ea6b02f"
    );
}

#[test]
fn the_root_of_two_accounts_is_their_hashes_joined_under_the_node_prefix() {
    assert_eq!(
        root(&[(1, 1), (2, 2)]),
        "3b7b4c80861d80d8e708bd04acf7d24ebda83c841ce084fb95133452ea29f58c"
    );
}

#[test]
fn a_third_account_is_carried_up_unchanged_to_join_the_first_two() {
    assert_eq!(
        root(&[(1, 1), (2, 2), (3, 3)]),
        "0e8abf81768052539ceaebe0dc70bc80b93ad1a91c7d878d92db0445783625dd"
    );
}

#[test]
fn an_account_with_no_lamports_is_not_in_the_root() {
    assert_eq!(
        root(&[(1, 1), (2, 0)]),
        "b717a797869474665ccfa022b67b2d590f6d38135d2ba23896049a461ea6b02f"
    );
}

#[test]
fn a_proof_does_not_prove_a_leaf_that_is_not_there() {
    let leaves = three_leaves();
    let (root, proof) = (merkle_root(leaves.clone()), merkle_proof(&leaves, 0));
    assert!(verify_proof(&leaves[0], 0, 3, &proof, &root));

    assert!(!verify_proof(&[9; 32], 0, 3, &proof, &root));
    assert!(!verify_proof(&leaves[0], 1, 3, &proof, &root));
}

#[test]
fn a_proof_with_a_step_too_many_or_too_few_is_refused() {
    let leaves = three_leaves();
    let (root, proof) = (merkle_root(leaves.clone()), merkle_proof(&leaves, 0));
    let longer = [proof.clone(), vec![[0; 32]]].concat();

    assert!(!verify_proof(&leaves[0], 0, 3, &longer, &root));
    assert!(!verify_proof(&leaves[0], 0, 3, &proof[..1], &root));
}

#[test]
fn a_place_at_or_past_the_end_of_the_tree_proves_nothing() {
    let leaf = [4; 32];
    assert!(verify_proof(&leaf, 0, 1, &[], &leaf));

    assert!(!verify_proof(&leaf, 1, 1, &[], &leaf));
    assert!(!verify_proof(&leaf, 0, 0, &[], &leaf));
}
