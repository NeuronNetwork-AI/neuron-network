//! The runtime features the chain runs with.
//!
//! Until Agave 4.4 the rollup ran with Agave 3.0.13's `FeatureSet::all_enabled()`. Every block
//! already on a chain has to re-execute the same way, so the chain doesn't take 4.4's
//! `all_enabled()` (62 features newer than 3.0.13, among them rent, fee and program-input
//! changes). It runs with exactly the features 3.0.13 knew, by ID:
//! - Those 4.4 still knows are activated.
//! - Those 4.4 retired are always on in 4.4, as they were here.
//! - Seven 3.0.13 features were re-issued in 4.x under the same name and a new ID. They're
//!   activated too, since their behaviour was on here.
//! - 3.0.13's `stricter_abi_and_runtime_constraints` (SIMD-0219) was split in 4.x into
//!   SIMD-0459 (syscall parameter address restrictions) and SIMD-0460 (virtual address space
//!   adjustments), with direct mapping separate. The first two are activated. The account
//!   serialization they select is the same as 3.0.13's stricter ABI (see
//!   `serialize_parameters` in both versions).
//! - Account data direct mapping, which 3.0.13 never enabled, stays off.
//!
//! The VM config differs in one place: 3.0.13 always gave the stack frame gaps, and 4.4 drops
//! them under SIMD-0460. `infer::runtime_environment` keeps them.

use {
    agave_feature_set::{self as features, FeatureSet, FEATURE_NAMES},
    solana_pubkey::Pubkey,
};

/// The features this chain runs with (before any slot-activated feature): 3.0.13's set, as
/// described above.
pub fn chain_feature_set() -> FeatureSet {
    let mut set = FeatureSet::default();
    for (_, id) in AGAVE_3_0_13_FEATURES {
        let id = Pubkey::from_str_const(id);
        if FEATURE_NAMES.contains_key(&id) {
            set.activate(&id, 0);
        }
    }
    for id in REISSUED_AND_SPLIT {
        set.activate(&id, 0);
    }
    set
}

/// 3.0.13 features that 4.x re-issued under new IDs (same name), plus the two parts of 3.0.13's
/// stricter ABI that carry over.
const REISSUED_AND_SPLIT: [Pubkey; 9] = [
    features::enable_big_mod_exp_syscall::ID,
    features::enable_loader_v4::ID,
    features::enable_sbpf_v3_deployment_and_execution::ID,
    features::relax_intrabatch_account_locks::ID,
    features::enable_extend_program_checked::ID,
    features::alpenglow::ID,
    features::reenable_zk_elgamal_proof_program::ID,
    features::syscall_parameter_address_restrictions::ID,
    features::virtual_address_space_adjustments::ID,
];

#[cfg(test)]
mod tests {
    use super::*;

    /// Every 3.0.13 feature is either active or retired (always on), the 4.x-only features
    /// stay off, and direct mapping isn't on.
    #[test]
    fn the_chain_runs_3_0_13_features() {
        let set = chain_feature_set();
        let retired = AGAVE_3_0_13_FEATURES.iter().filter(|(_, id)| !FEATURE_NAMES.contains_key(&Pubkey::from_str_const(id))).count();
        assert_eq!(retired, 12);
        assert_eq!(set.active().len(), AGAVE_3_0_13_FEATURES.len() - retired + REISSUED_AND_SPLIT.len());
        let svm = set.runtime_features();
        assert!(svm.virtual_address_space_adjustments && svm.disable_sbpf_v0_execution && svm.reenable_sbpf_v0_execution && svm.raise_cpi_nesting_limit_to_8);
        assert!(!svm.account_data_direct_mapping && !svm.direct_account_pointers_in_program_input && !svm.relax_fee_payer_constraint && !svm.disable_sbpf_v0_v1_v2_deployment);
    }
}

/// The 235 features Agave 3.0.13 knew (its `FEATURE_NAMES`), by name and ID.
pub const AGAVE_3_0_13_FEATURES: &[(&str, &str)] = &[
    ("secp256k1_program_enabled", "E3PHP7w8kB7np3CTQ1qQ2tW3KCtjRSXBQgW9vM2mWv2Y"),
    ("deprecate_rewards_sysvar", "GaBtBJvmS4Arjj5W1NmFcyvPjsHN38UGYDq2MDwbs9Qu"),
    ("pico_inflation", "4RWNif6C2WCNiKVW7otP4G7dkmkHGyKQWRpuZ1pxKU5m"),
    ("spl_token_v2_multisig_fix", "E5JiFDQCwyC6QfT9REFyMpfK2mHcmv1GUDySU1Ue7TYv"),
    ("no_overflow_rent_distribution", "4kpdyrcj5jS47CZb2oJGfVxjYbsMm2Kx97gFyZrxxwXz"),
    ("filter_stake_delegation_accounts", "GE7fRxmW46K6EmCD9AMZSbnaJ2e3LfqCZzdHi9hmYAgi"),
    ("require_custodian_for_locked_stake_authorize", "D4jsDcXaqdW8tDAWn8H4R25Cdns2YwLneujSL1zvjW6R"),
    ("spl_token_v2_self_transfer_fix", "BL99GYhdjjcv6ys22C9wPgn2aTVERDbPHHo4NbS3hgp7"),
    ("warp_timestamp_again", "GvDsGDkH5gyzwpDhxNixx8vtx1kwYHH13RiNAPw27zXb"),
    ("check_init_vote_data", "3ccR6QpxGYsAbWyfevEtBNGfWV4xBffxRj2tD6A9i39F"),
    ("secp256k1_recover_syscall_enabled", "6RvdSWHh8oh72Dp7wMTS2DBkf3fRPtChfNrAo3cZZoXJ"),
    ("system_transfer_zero_check", "BrTR9hzw4WBGFP65AJMbpAo64DcA3U6jdPSga9fMV5cS"),
    ("blake3_syscall_enabled", "HTW2pSyErTj4BV6KBM9NZ9VBUJVxt7sacNWcf76wtzb3"),
    ("dedupe_config_program_signers", "8kEuAshXLsgkUEdcFVLqrjCGGHVWFW99ZZpxvAzzMtBp"),
    ("verify_tx_signatures_len", "EVW9B5xD9FFK7vw1SBARwMA4s5eRo5eKJdKpsBikzKBz"),
    ("vote_stake_checked_instructions", "BcWknVcgvonN8sL4HE4XFuEVgfcee5MwxWPAgP6ZV89X"),
    ("rent_for_sysvars", "BKCPBQQBZqggVnFso5nQ8rQ4RwwogYwjuUt9biBjxwNF"),
    ("libsecp256k1_0_5_upgrade_enabled", "DhsYfRjxfnh2g7HKJYSzT79r74Afa1wbHkAgHndrA1oy"),
    ("tx_wide_compute_cap", "5ekBxc8itEnPv4NzGJtr8BVVQLNMQuLMNQQj7pHoLNZ9"),
    ("spl_token_v2_set_authority_fix", "FToKNBYyiF4ky9s8WsmLBXHCht17Ek7RXaLZGHzzQhJ1"),
    ("merge_nonce_error_into_system_error", "21AWDosvp3pBamFW91KB35pNoaoZVTM7ess8nr2nt53B"),
    ("disable_fees_sysvar", "JAN1trEUEtZjgXYzNBYHU9DYd7GnThhXfFP7SzPXkPsG"),
    ("stake_merge_with_unmatched_credits_observed", "meRgp4ArRPhD3KtCY9c5yAf2med7mBLsjKTPeVUHqBL"),
    ("zk_token_sdk_enabled", "zk1snxsc6Fh3wsGNbbHAJNHiJoYgF29mMnTSusGx5EJ"),
    ("curve25519_syscall_enabled", "7rcw5UtqgDTBBv2EcynNfYckgdAaH1MAsCjKgXMkN7Ri"),
    ("versioned_tx_message_enabled", "3KZZ6Ks1885aGBQ45fwRcPXVBCtzUvxhUTkwKMR41Tca"),
    ("libsecp256k1_fail_on_bad_count", "8aXvSuopd1PUj7UhehfXJRg6619RHp8ZvwTyyJHdUYsj"),
    ("libsecp256k1_fail_on_bad_count2", "54KAoNiUERNoWWUhTWWwXgym94gzoXFVnHyQwPA18V9A"),
    ("instructions_sysvar_owned_by_sysvar", "H3kBSaKdeiUsyHmeHqjJYNc27jesXZ6zWj3zWkowQbkV"),
    ("stake_program_advance_activating_credits_observed", "SAdVFw3RZvzbo6DvySbSdBnHN4gkzSTH9dSxesyKKPj"),
    ("credits_auto_rewind", "BUS12ciZ5gCoFafUHWW8qaFMMtwFQGVxjsDheWLdqBE2"),
    ("demote_program_write_locks", "3E3jV7v9VcdJL8iYZUMax9DiDno8j7EWUVbhm9RtShj2"),
    ("ed25519_program_enabled", "6ppMXNYLhVd7GcsZ5uV11wQEW7spppiMVfqQv5SXhDpX"),
    ("return_data_syscall_enabled", "DwScAzPUjuv65TMbDnFY7AgwmotzWy3xpEJMXM3hZFaB"),
    ("reduce_required_deploy_balance", "EBeznQDjcPG8491sFsKZYBi5S5jTVXMpAKNDJMQPS2kq"),
    ("sol_log_data_syscall_enabled", "6uaHcKPGUy4J7emLBgUTeufhJdiwhngW6a1R9B7c2ob9"),
    ("stakes_remove_delegation_if_inactive", "HFpdDDNQjvcXnXKec697HDDsyk6tFoWS2o8fkxuhQZpL"),
    ("do_support_realloc", "75m6ysz33AfLA5DDEzWM1obBrnPQRSsdVQ2nRmc8Vuu1"),
    ("prevent_calling_precompiles_as_programs", "4ApgRX3ud6p7LNMJmsuaAcZY5HWctGPr5obAsjB3A54d"),
    ("optimize_epoch_boundary_updates", "265hPS8k8xJ37ot82KEgjRunsUp5w4n4Q4VwwiN9i9ps"),
    ("remove_native_loader", "HTTgmruMYRZEntyL3EdCDdnS6e4D5wRq1FA7kQsb66qq"),
    ("send_to_tpu_vote_port", "C5fh68nJ7uyKAuYZg2x9sEQ5YrVf3dkW6oojNBSc3Jvo"),
    ("requestable_heap_size", "CCu4boMmfLuqcmfTLPHQiUo22ZdUsXjgzPAURYaWt1Bw"),
    ("disable_fee_calculator", "2jXx2yDmGysmBKfKYNgLj2DQyAQv6mMk2BPh4eSbyB4H"),
    ("add_compute_budget_program", "4d5AKtxoh93Dwm1vHXUU3iRATuMndx1c431KgT2td52r"),
    ("nonce_must_be_writable", "BiCU7M5w8ZCMykVSyhZ7Q3m2SWoR2qrEQ86ERcDX77ME"),
    ("spl_token_v3_3_0_release", "Ftok2jhqAqxUWEiCVRrfRs9DPppWP8cgTB7NQNKL88mS"),
    ("leave_nonce_on_success", "E8MkiWZNNPGU6n55jkGzyj8ghUmjCHRmDFdYYFYHxWhQ"),
    ("reject_empty_instruction_without_program", "9kdtFSrXHQg3hKkbXkQ6trJ3Ja1xpJ22CTFSNAciEwmL"),
    ("fixed_memcpy_nonoverlapping_check", "36PRUK2Dz6HWYdG9SpjeAsF5F3KxnFCakA2BZMbtMhSb"),
    ("reject_non_rent_exempt_vote_withdraws", "7txXZZD6Um59YoLMF7XUNimbMjsqsWhc7g2EniiTrmp1"),
    ("evict_invalid_stakes_cache_entries", "EMX9Q7TVFAmQ9V1CggAkhMzhXSg8ECp7fHrWQX2G1chf"),
    ("allow_votes_to_directly_update_vote_state", "Ff8b1fBeB86q8cjq47ZhsQLgv5EkHu3G1C99zjUfAzrq"),
    ("max_tx_account_locks", "CBkDroRDqm8HwHe6ak9cguPjUomrASEkfmxEaZ5CNNxz"),
    ("require_rent_exempt_accounts", "BkFDxiJQWZXGTZaJQxH7wVEHkAmwCgSEVkrvswFfRJPD"),
    ("filter_votes_outside_slot_hashes", "3gtZPqvPpsbXZVCx6hceMfWxtsmrjMzmg8C7PLKSxS2d"),
    ("update_syscall_base_costs", "2h63t332mGCCsWK2nqqqHhN4U9ayyqhLVFvczznHDoTZ"),
    ("stake_deactivate_delinquent_instruction", "437r62HoAdUb63amq3D7ENnBLDhHT2xY8eFkLJYVKK4x"),
    ("vote_withdraw_authority_may_change_authorized_voter", "AVZS3ZsN4gi6Rkx2QUibYuSJG3S6QHib7xCYhG6vGJxU"),
    ("spl_associated_token_account_v1_0_4", "FaTa4SpiaSNH44PGC4z8bnGVTkSRYaWvrBs3KTu8XQQq"),
    ("reject_vote_account_close_unless_zero_credit_epoch", "ALBk3EWdeAg2WAGf6GPDUf1nynyNqCdEVmgouG7rpuCj"),
    ("add_get_processed_sibling_instruction_syscall", "CFK1hRCNy8JJuAAY8Pb2GjLFNdCThS2qwZNe3izzBMgn"),
    ("bank_transaction_count_fix", "Vo5siZ442SaZBKPXNocthiXysNviW4UYPwRFggmbgAp"),
    ("disable_bpf_deprecated_load_instructions", "3XgNukcZWf9o3HdA3fpJbm94XFc4qpvTXc8h1wxYwiPi"),
    ("disable_bpf_unresolved_symbols_at_runtime", "4yuaYAj2jGMGTh1sSmi4G2eFscsDq8qjugJXZoBN6YEa"),
    ("record_instruction_in_transaction_context_push", "3aJdcZqxoLpSBxgeYGjPwaYS1zzcByxUDqJkbzWAH1Zb"),
    ("syscall_saturated_math", "HyrbKftCdJ5CrUfEti6x26Cj7rZLNe32weugk7tLcWb8"),
    ("check_physical_overlapping", "nWBqjr3gpETbiaVj3CBJ3HFC5TMdnJDGt21hnvSTvVZ"),
    ("limit_secp256k1_recovery_id", "7g9EUwj4j7CS21Yx1wvgWLjSZeh5aPq8x9kpoPwXM8n8"),
    ("disable_deprecated_loader", "GTUMCZ8LTNxVfxdrw7ZsDFTxXb7TutYkzJnFwinpE6dg"),
    ("check_slice_translation_size", "GmC19j9qLn2RFk5NduX6QXaDhVpGncVVBzyM8e9WMz2F"),
    ("stake_split_uses_rent_sysvar", "FQnc7U4koHqWgRvFaBJjZnV8VPg6L6wWK33yJeDp4yvV"),
    ("add_get_minimum_delegation_instruction_to_stake_program", "St8k9dVXP97xT6faW24YmRSYConLbhsMJA4TJTBLmMT"),
    ("error_on_syscall_bpf_function_hash_collisions", "8199Q2gMD2kwgfopK5qqVWuDbegLgpuFUFHCcUJQDN8b"),
    ("reject_callx_r10", "3NKRSwpySNwD3TvP5pHnRmkAQRsdkXWRr1WaQh8p4PWX"),
    ("drop_redundant_turbine_path", "4Di3y24QFLt5QEUPZtbnjyfQKfm6ZMTfa6Dw1psfoMKU"),
    ("executables_incur_cpi_data_cost", "7GUcYgq4tVtaqNCKT3dho9r4665Qp5TxCZ27Qgjx3829"),
    ("fix_recent_blockhashes", "6iyggb5MTcsvdcugX7bEKbHV8c6jdLbpHwkncrgLMhfo"),
    ("update_rewards_from_cached_accounts", "28s7i3htzhahXQKqmS2ExzbEoUypg9krwvtK2M9UWXh9"),
    ("spl_token_v3_4_0", "Ftok4njE8b7tDffYkC5bAbCaQv5sL6jispYrprzatUwN"),
    ("spl_associated_token_account_v1_1_0", "FaTa17gVKoqbh38HcfiQonPsAaQViyDCCSg71AubYZw8"),
    ("default_units_per_instruction", "J2QdYx8crLbTVK8nur1jeLsmc3krDbfjoxoea2V1Uy5Q"),
    ("stake_allow_zero_undelegated_amount", "sTKz343FM8mqtyGvYWvbLpTThw3ixRM4Xk8QvZ985mw"),
    ("require_static_program_ids_in_transaction", "8FdwgyHFEjhAdjWfV2vfqk7wA1g9X3fQpKH7SBpEv3kC"),
    ("stake_minimum_delegation_for_rewards", "G6ANXD6ptCSyNd9znZm7j4dEczAJCfx7Cy43oBx3rKHJ"),
    ("add_set_compute_unit_price_ix", "98std1NSHqXi9WYvFShfVepRdCoq1qvsp8fsR2XZtG8g"),
    ("disable_deploy_of_alloc_free_syscall", "79HWsX9rpnnJBPcdNURVqygpMAfxdrAirzAGAVmf92im"),
    ("include_account_index_in_rent_error", "2R72wpcQ7qV7aTJWUumdn8u5wmmTyXbK7qzEy7YSAgyY"),
    ("add_shred_type_to_shred_seed", "Ds87KVeqhbv7Jw8W6avsS1mqz3Mw5J3pRTpPoDQ2QdiJ"),
    ("warp_timestamp_with_a_vengeance", "3BX6SBeEBibHaVQXywdkcgyUk6evfYZkHdztXiDtEpFS"),
    ("separate_nonce_from_blockhash", "Gea3ZkK2N4pHuVZVxWcnAtS6UEDdyumdYt4pFcKjA3ar"),
    ("enable_durable_nonce", "4EJQtF2pkRyawwcTVfQutzq4Sa5hRhibF6QAK1QXhtEX"),
    ("vote_state_update_credit_per_dequeue", "CveezY6FDLVBToHDcvJRmtMouqzsmj4UXYh5ths5G5Uv"),
    ("quick_bail_on_panic", "DpJREPyuMZ5nDfU6H3WTqSqUFSXAfw8u7xqmWtEwJDcP"),
    ("nonce_must_be_authorized", "HxrEu1gXuH7iD3Puua1ohd5n4iUKJyFNtNxk9DVJkvgr"),
    ("nonce_must_be_advanceable", "3u3Er5Vc2jVcwz4xr2GJeSAXT3fAj6ADHZ4BJMZiScFd"),
    ("vote_authorize_with_seed", "6tRxEYKuy2L5nnv5bgn7iT28MxUbYxp5h7F3Ncf1exrT"),
    ("preserve_rent_epoch_for_rent_exempt_accounts", "HH3MUYReL2BvqqA3oEcAa7txju5GY6G4nxJ51zvsEjEZ"),
    ("enable_bpf_loader_extend_program_ix", "8Zs9W7D9MpSEtUWSQdGniZk2cNmV22y6FLJwCx53asme"),
    ("skip_rent_rewrites", "CGB2jM8pwZkeeiXQ66kBMyBR6Np61mggL7XUsmLjVcrw"),
    ("enable_early_verification_of_account_modifications", "7Vced912WrRnfjaiKRiNBcbuFw7RrnLv3E3z95Y4GTNc"),
    ("disable_rehash_for_rent_epoch", "DTVTkmw3JSofd8CJVJte8PXEbxNQ2yZijvVr3pe2APPj"),
    ("account_hash_ignore_slot", "SVn36yVApPLYsa8koK3qUcy14zXDnqkNYWyUh1f4oK1"),
    ("set_exempt_rent_epoch_max", "5wAGiy15X1Jb2hkHnPDCM8oB9V42VNA9ftNVFK84dEgv"),
    ("on_load_preserve_rent_epoch_for_rent_exempt_accounts", "CpkdQmspsaZZ8FVAouQTtTWZkc8eeQ7V3uj7dWz543rZ"),
    ("prevent_crediting_accounts_that_end_rent_paying", "812kqX67odAp5NFwM8D2N24cku7WTm9CHUTFUXaDkWPn"),
    ("cap_bpf_program_instruction_accounts", "9k5ijzTbYPtjzu8wj2ErH9v45xecHzQ1x4PMYMMxFgdM"),
    ("loosen_cpi_size_restriction", "GDH5TVdbTPUpRnXaRyQqiKUa7uZAbZ28Q2N9bhbKoMLm"),
    ("use_default_units_in_fee_calculation", "8sKQrMQoUHtQSUP83SPG4ta2JDjSAiWs7t5aJ9uEd6To"),
    ("compact_vote_state_updates", "86HpNqzutEZwLcPxS6EHDcMNYWk6ikhteg9un7Y2PBKE"),
    ("incremental_snapshot_only_incremental_hash_calculation", "25vqsfjk7Nv1prsQJmA4Xu1bN61s8LXCBGUPp8Rfy1UF"),
    ("disable_cpi_setting_executable_and_rent_epoch", "B9cdB55u4jQsDNsdTK525yE9dmSc5Ga7YBaBrDFvEhM9"),
    ("relax_authority_signer_check_for_lookup_table_creation", "FKAcEvNgSY79RpqsPNUV5gDyumopH4cEHqUxyfm8b8Ap"),
    ("stop_sibling_instruction_search_at_parent", "EYVpEP7uzH1CoXzbD6PubGhYmnxRXPeq3PPsm1ba3gpo"),
    ("vote_state_update_root_fix", "G74BkWBzmsByZ1kxHy44H3wjwp5hp7JbrGRuDpco22tY"),
    ("cap_accounts_data_allocations_per_transaction", "9gxu85LYRAcZL38We8MYJ4A9AwgBBPtVBAqebMcT1241"),
    ("epoch_accounts_hash", "5GpmAKxaGsWWbPp4bNXFLJxZVvG92ctxf7jQnzTQjF3n"),
    ("remove_deprecated_request_unit_ix", "EfhYd3SafzGT472tYQDUc4dPd2xdEfKs5fwkowUgVt4W"),
    ("increase_tx_account_lock_limit", "9LZdXeKGeBV6hRLdxS1rHbHoEUsKqesCC2ZAPTPKJAbK"),
    ("limit_max_instruction_trace_length", "GQALDaC48fEhZGWRj9iL5Q889emJKcj3aCvHF7VCbbF4"),
    ("check_syscall_outputs_do_not_overlap", "3uRVPBpyEJRo1emLCrq38eLRFGcu6uKSpUXqGvU8T7SZ"),
    ("enable_bpf_loader_set_authority_checked_ix", "5x3825XS7M2A3Ekbn5VGGkvFoAg5qrRWkTrY4bARP1GL"),
    ("enable_alt_bn128_syscall", "A16q37opZdQMCbe5qJ6xpBB9usykfv8jZaMkxvZQi4GJ"),
    ("simplify_alt_bn128_syscall_error_codes", "JDn5q3GBeqzvUa7z67BbmVHVdE3EbUAjvFep3weR3jxX"),
    ("enable_program_redeployment_cooldown", "J4HFT8usBxpcF63y46t1upYobJgChmKyZPm5uTBRg25Z"),
    ("commission_updates_only_allowed_in_first_half_of_epoch", "noRuG2kzACwgaY7TVmLRnUNPLKNVQE1fb7X55YWBehp"),
    ("enable_turbine_fanout_experiments", "D31EFnLgdiysi84Woo3of4JMu7VmasUS3Z7j9HYXCeLY"),
    ("disable_turbine_fanout_experiments", "turbnbNRp22nwZCmgVVXFSshz7H7V23zMzQgA46YpmQ"),
    ("move_serialized_len_ptr_in_cpi", "74CoWuBmt3rUVUrCb2JiSTvh6nXyBWUsK4SaMj3CtE3T"),
    ("update_hashes_per_tick", "3uFHb9oKdGfgZGJK9EHaAXN4USvnQtAFC13Fh5gGFS5B"),
    ("enable_big_mod_exp_syscall", "EBq48m8irRKuE7ZnMTLvLg2UuGSqhe8s8oMqnmja1fJw"),
    ("disable_builtin_loader_ownership_chains", "4UDcAfQ6EcA6bdcadkeHpkarkhZGJ7Bpq7wTAiRMjkoi"),
    ("cap_transaction_accounts_data_size", "DdLwVYuvDz26JohmgSbA7mjpJFgX5zP2dkp8qsF2C33V"),
    ("remove_congestion_multiplier_from_fee_calculation", "A8xyMHZovGXFkorFqEmVH2PKGLiBip5JD7jt4zsUWo4H"),
    ("enable_request_heap_frame_ix", "Hr1nUA9b7NJ6eChS26o7Vi8gYYDDwWD3YeBfzJkTbU86"),
    ("prevent_rent_paying_rent_recipients", "Fab5oP3DmsLYCiQZXdjyqT3ukFFPrsmqhXU4WU1AWVVF"),
    ("delay_visibility_of_program_deployment", "GmuBvtFb2aHfSfMXpuFeWZGHyDeCLPS79s48fmCWCfM5"),
    ("apply_cost_tracker_during_replay", "2ry7ygxiYURULZCrypHhveanvP5tzZ4toRwVp89oCNSj"),
    ("add_set_tx_loaded_accounts_data_size_instruction", "G6vbf1UBok8MWb8m25ex86aoQHeKTzDKzuZADHkShqm6"),
    ("switch_to_new_elf_parser", "Cdkc8PPTeTNUPoZEfCY5AyetUrEdkZtNPMgz58nqyaHD"),
    ("round_up_heap_size", "CE2et8pqgyQMP2mQRg3CgvX8nJBKUArMu3wfiQiQKY1y"),
    ("remove_bpf_loader_incorrect_program_id", "2HmTkCj9tXuPE4ueHzdD7jPeMf9JGCoZh5AsyoATiWEe"),
    ("include_loaded_accounts_data_size_in_fee_calculation", "EaQpmC6GtRssaZ3PCUM5YksGqUdMLeZ46BQXYtHYakDS"),
    ("native_programs_consume_cu", "8pgXCMNXC8qyEFypuwpXyRxLXZdpM4Qo72gJ6k87A6wL"),
    ("simplify_writable_program_account_check", "5ZCcFAzJ1zsFKe1KSZa9K92jhx7gkcKj97ci2DBo1vwj"),
    ("stop_truncating_strings_in_syscalls", "16FMCmgLzCNNz6eTwGanbyN2ZxvTBSLuQ6DZhgeMshg"),
    ("clean_up_delegation_errors", "Bj2jmUsM2iRhfdLLDSTkhM5UQRQvQHm57HSmPibPtEyu"),
    ("vote_state_add_vote_latency", "7axKe5BTYBDD87ftzWbk5DfzWMGyRvqmWTduuo22Yaqy"),
    ("checked_arithmetic_in_fee_validation", "5Pecy6ie6XGm22pc9d4P9W5c31BugcFBuy6hsP2zkETv"),
    ("stricter_abi_and_runtime_constraints", "CxeBn9PVeeXbmjbNwLv6U4C6svNxnC4JX6mfkvgeMocM"),
    ("last_restart_slot_sysvar", "HooKD5NC9QNxk25QuzCssB8ecrEzGt6eXEPBUxWp1LaR"),
    ("reduce_stake_warmup_cooldown", "GwtDQBghCTBgmX2cpEGNPxTEBUTQRaDMGTr5qychdGMj"),
    ("revise_turbine_epoch_stakes", "BTWmtJC8U5ZLMbBUUA1k6As62sYjPEjAiNAT55xYGdJU"),
    ("enable_poseidon_syscall", "FL9RsQA6TVUoh5xJQ9d936RHSebA1NLQqe3Zv9sXZRpr"),
    ("timely_vote_credits", "tvcF6b1TRz353zKuhBjinZkKzjmihXmBAHJdjNYw1sQ"),
    ("remaining_compute_units_syscall_enabled", "5TuppMutoyzhUSfuYdhgzD47F92GL1g89KpCZQKqedxP"),
    ("enable_loader_v4", "2aQJYqER2aKyb3cZw22v4SL2xMX7vwXBRWfvS4pTrtED"),
    ("require_rent_exempt_split_destination", "D2aip4BBr8NPWtU9vLrwrBvbuaQ8w1zV38zFLxx4pfBV"),
    ("better_error_codes_for_tx_lamport_check", "Ffswd3egL3tccB6Rv3XY6oqfdzn913vUcjCSnpvCKpfx"),
    ("enable_alt_bn128_compression_syscall", "EJJewYSddEEtSZHiqugnvhQHiWyZKjkFDQASd7oKSagn"),
    ("update_hashes_per_tick2", "EWme9uFqfy1ikK1jhJs8fM5hxWnK336QJpbscNtizkTU"),
    ("update_hashes_per_tick3", "8C8MCtsab5SsfammbzvYz65HHauuUYdbY2DZ4sznH6h5"),
    ("update_hashes_per_tick4", "8We4E7DPwF2WfAN8tRTtWQNhi98B99Qpuj7JoZ3Aikgg"),
    ("update_hashes_per_tick5", "BsKLKAn1WM4HVhPRDsjosmqSg2J8Tq5xP2s2daDS6Ni4"),
    ("update_hashes_per_tick6", "FKu1qYwLQSiehz644H6Si65U5ZQ2cp9GxsyFUfYcuADv"),
    ("validate_fee_collector_account", "prpFrMtgNmzaNzkPJg9o753fVvbHKqNrNTm76foJ2wm"),
    ("disable_rent_fees_collection", "CJzY83ggJHqPGDq8VisV3U91jDJLuEaALZooBrXtnnLU"),
    ("enable_zk_transfer_with_fee", "zkNLP7EQALfC1TYeB3biDU7akDckj8iPkvh9y2Mt2K3"),
    ("drop_legacy_shreds", "GV49KKQdBNaiv2pgqhS2Dy3GWYJGXMTVYbYkdk91orRy"),
    ("allow_commission_decrease_at_any_time", "decoMktMcnmiq6t3u7g5BfgcQu91nKZr6RvMYf9z1Jb"),
    ("consume_blockstore_duplicate_proofs", "6YsBCejwK96GZCkJ6mkZ4b68oP63z2PLoQmWjC7ggTqZ"),
    ("add_new_reserved_account_keys", "8U4skmMVnF6k2kMvrWbQuRUT3qQSiTYpSjqmhmgfthZu"),
    ("index_erasure_conflict_duplicate_proofs", "dupPajaLy2SSn8ko42aZz4mHANDNrLe8Nw8VQgFecLa"),
    ("merkle_conflict_duplicate_proofs", "mrkPjRg79B2oK2ZLgd7S3AfEJaX9B6gAF3H9aEykRUS"),
    ("disable_bpf_loader_instructions", "7WeS1vfPRgeeoXArLh7879YcB9mgE9ktjPDtajXeWfXn"),
    ("enable_zk_proof_from_account", "zkiTNuzBKxrCLMKehzuQeKZyLtX2yvFcEKMML8nExU8"),
    ("curve25519_restrict_msm_length", "eca6zf6JJRjQsYYPkBHF3N32MTzur4n2WL4QiiacPCL"),
    ("cost_model_requested_write_lock_cost", "wLckV1a64ngtcKPRGU4S4grVTestXjmNjxBjaKZrAcn"),
    ("enable_gossip_duplicate_proof_ingestion", "FNKCMBzYUdjhHyPdsKG2LSmdzH8TCHXn3ytj8RNBS4nG"),
    ("enable_chained_merkle_shreds", "7uZBkJXJ1HkuP6R3MJfZs7mLwymBcDbKdqbF51ZWLier"),
    ("remove_rounding_in_fee_calculation", "BtVN7YjDzNE6Dk7kTT7YTDgMNUZTNgiSJgsdzAeTg2jF"),
    ("deprecate_unused_legacy_vote_plumbing", "6Uf8S75PVh91MYgPQSHnjRAPQq6an5BDv9vomrCwDqLe"),
    ("enable_tower_sync_ix", "tSynMCspg4xFiCj1v3TDb4c7crMR5tSBhLz4sF7rrNA"),
    ("chained_merkle_conflict_duplicate_proofs", "chaie9S2zVfuxJKNRGkyTDokLwWxx6kD2ZLsqQHaDD8"),
    ("reward_full_priority_fee", "3opE3EzAKnUftUDURkzMgwpNgimBAypW1mNDYH4x4Zg7"),
    ("abort_on_invalid_curve", "FuS3FPfJDKSNot99ECLXtp3rueq36hMNStJkPJwWodLh"),
    ("get_sysvar_syscall_enabled", "CLCoTADvV64PSrnR6QXty6Fwrt9Xc6EdxSJE4wLRePjq"),
    ("migrate_feature_gate_program_to_core_bpf", "4eohviozzEeivk1y9UbrnekbAFMDQyJz5JjA9Y6gyvky"),
    ("vote_only_full_fec_sets", "ffecLRhhakKSGhMuc6Fz2Lnfq4uT9q3iu9ZsNaPLxPc"),
    ("migrate_config_program_to_core_bpf", "2Fr57nzzkLYXW695UdDxDeR5fhnZWSttZeZYemrnpGFV"),
    ("enable_get_epoch_stake_syscall", "FKe75t4LXxGaQnVHdUKM6DSFifVVraGZ8LyNo7oPwy1Z"),
    ("migrate_address_lookup_table_program_to_core_bpf", "C97eKZygrkU4JxJsZdjgbUY7iQR7rKTr4NyDWo2E5pRm"),
    ("zk_elgamal_proof_program_enabled", "zkhiy5oLowR7HY4zogXjCjeMXyruLqBwSWH21qcFtnv"),
    ("verify_retransmitter_signature", "51VCKU5eV6mcTc9q9ArfWELU2CqDoi13hdAjr6fHMdtv"),
    ("move_stake_and_move_lamports_ixs", "7bTK6Jis8Xpfrs8ZoUfiMDPazTcdPcTWheZFJTA5Z6X4"),
    ("ed25519_precompile_verify_strict", "ed9tNscbWLYBooxWA7FE2B5KHWs8A6sxfY8EzezEcoo"),
    ("vote_only_retransmitter_signed_fec_sets", "RfEcA95xnhuwooVAhUUksEJLZBF7xKCLuqrJoqk4Zph"),
    ("move_precompile_verification_to_svm", "9ypxGLzkMxi89eDerRKXWDXe44UY2z4hBig4mDhNq5Dp"),
    ("enable_transaction_loading_failure_fees", "PaymEPK2oqwT9TXAVfadjztH2H6KfLEB9Hhd5Q5frvP"),
    ("enable_turbine_extended_fanout_experiments", "turbRpTzBzDU6PJmWvRTbcJXXGxUs19CvQamUrRD9bN"),
    ("deprecate_legacy_vote_ixs", "depVvnQ2UysGrhwdiwU42tCadZL8GcBb1i2GYhMopQv"),
    ("partitioned_epoch_rewards_superfeature", "PERzQrt5gBD1XEe2c9XdFWqwgHY3mr7cYWbm5V772V8"),
    ("disable_sbpf_v0_execution", "TestFeature11111111111111111111111111111111"),
    ("reenable_sbpf_v0_execution", "TestFeature21111111111111111111111111111111"),
    ("enable_sbpf_v1_deployment_and_execution", "JE86WkYvTrzW8HgNmrHY7dFYpCmSptUpKupbo2AdQ9cG"),
    ("enable_sbpf_v2_deployment_and_execution", "F6UVKh1ujTEFK3en2SyAL3cdVnqko1FVEXWhmdLRu6WP"),
    ("enable_sbpf_v3_deployment_and_execution", "BUwGLeF3Lxyfv1J1wY8biFHBB2hrk2QhbNftQf3VV3cC"),
    ("remove_accounts_executable_flag_checks", "FXs1zh47QbNnhXcnB6YiAQoJ4sGB91tKF3UFHLcKT7PM"),
    ("disable_account_loader_special_case", "EQUMpNFr7Nacb1sva56xn1aLfBxppEoSBH8RRVdkcD1x"),
    ("accounts_lt_hash", "LTHasHQX6661DaDD4S6A2TFi6QBuiwXKv66fB1obfHq"),
    ("snapshots_lt_hash", "LTsNAP8h1voEVVToMNBNqoiNQex4aqfUrbFhRH3mSQ2"),
    ("remove_accounts_delta_hash", "LTdLt9Ycbyoipz5fLysCi1NnDnASsZfmJLJXts5ZxZz"),
    ("enable_secp256r1_precompile", "srremy31J5Y25FrAApwVb9kZcfXbusYMMsvTK9aWv5q"),
    ("migrate_stake_program_to_core_bpf", "6M4oQ6eXneVhtLoiAr4yRYQY43eVLjrKbiDZDJc892yk"),
    ("deplete_cu_meter_on_vm_failure", "B7H2caeia4ZFcpE3QcgMqbiWiBtWrdBRBSJ1DY6Ktxbq"),
    ("reserve_minimal_cus_for_builtin_instructions", "C9oAhLxDBm3ssWtJx1yBGzPY55r2rArHmN1pbQn6HogH"),
    ("raise_block_limits_to_50m", "5oMCU3JPaFLr8Zr4ct7yFA7jdk6Mw1RmB8K4u9ZbS42z"),
    ("fix_alt_bn128_multiplication_input_length", "bn2puAyxUx6JUabAxYdKdJ5QHbNNmKw8dCGuGCyRrFN"),
    ("drop_unchained_merkle_shreds", "5KLGJSASDVxKPjLCDWNtnABLpZjsQSrYZ8HKwcEdAMC8"),
    ("relax_intrabatch_account_locks", "ENTRYnPAoT5Swwx73YDGzMp3XnNH1kxacyvLosRHza1i"),
    ("create_slashing_program", "sProgVaNWkYdP2eTRAy1CPrgb3b9p8yXCASrPEqo6VJ"),
    ("disable_partitioned_rent_collection", "2B2SBNbUcr438LtGXNcJNBP2GBSxjx81F945SdSkUSfC"),
    ("enable_vote_address_leader_schedule", "5JsG4NWH8Jbrqdd8uL6BNwnyZK3dQSoieRXG5vmofj9y"),
    ("require_static_nonce_account", "7VVhpg5oAjAmnmz1zCcSHb2Z9ecZB2FQqpnEwReka9Zm"),
    ("raise_block_limits_to_60m", "6oMCUgfY6BzZ6jwB681J6ju5Bh6CjVXbd7NeWYqiXBSu"),
    ("mask_out_rent_epoch_in_vm_serialization", "RENtePQcDLrAbxAsP3k8dwVcnNYQ466hi2uKvALjnXx"),
    ("enshrine_slashing_program", "sProgVaNWkYdP2eTRAy1CPrgb3b9p8yXCASrPEqo6VJ"),
    ("enable_extend_program_checked", "2oMRZEDWT2tqtYMofhmmfQ8SsjqUFzT6sYXppQDavxwz"),
    ("formalize_loaded_transaction_data_size", "DeS7sR48ZcFTUmt5FFEVDr1v1bh73aAbZiZq3SYr8Eh8"),
    ("alpenglow", "mustRekeyVm2QHYB3JPefBiU4BY3Z6JkW2k3Scw5GWP"),
    ("disable_zk_elgamal_proof_program", "zkdoVwnSFnSLtGJG7irJPEYUpmb4i7sGMGcnN6T9rnC"),
    ("reenable_zk_elgamal_proof_program", "zkesAyFB19sTkX8i9ReoKaMNDA4YNTPYJpZKPDt7FMW"),
    ("raise_block_limits_to_100m", "P1BCUMpAC7V2GRBRiJCNUgpMyWZhoqt3LKo712ePqsz"),
    ("raise_account_cu_limit", "htsptAwi2yRoZH83SKaUXykeZGtZHgxkS2QwW1pssR8"),
    ("raise_cpi_nesting_limit_to_8", "6TkHkRmP7JZy1fdM6fg5uXn76wChQBWGokHBJzrLB3mj"),
];
