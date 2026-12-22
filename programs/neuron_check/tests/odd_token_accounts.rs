use anchor_lang::prelude::Pubkey;
use neuron_check::{constants::TOKEN_2022_PROGRAM, token::read};

fn extended(length: usize) -> Vec<u8> {
    let mut data = vec![0; length];
    data[108] = 1;
    data[165] = 2;
    data
}

#[test]
fn a_token_2022_account_the_size_of_a_multisig_is_not_a_token_account() {
    let owner: Pubkey = TOKEN_2022_PROGRAM;

    assert_eq!(read(&owner, &extended(355)), None);
    assert!(read(&owner, &extended(356)).is_some());
}
