#![cfg(feature = "cuda")]

mod made_up;

use made_up::made_up_model;
use neuron_llm_core::{host::llama2c::Shape, layout::Model};
use neuron_llm_engine::{
    check::{compare_by, specs},
    gpu, Engine,
};

fn first_cuda_card() -> Option<usize> {
    let cards = gpu::cards();
    let usable = gpu::usable(&cards);
    let found = usable
        .first()
        .copied()
        .filter(|&card| cards[card].driver.starts_with("CUDA"));
    if found.is_none() {
        eprintln!("no CUDA card the engine can use; skipped");
    }
    found
}

fn writes_the_step_paths_bytes(name: &str, blob: &[u8]) {
    let Some(card) = first_cuda_card() else {
        return;
    };
    let model = Model::parse(blob).unwrap();
    let checked = compare_by(&model, &specs(&model, 1), |opts| {
        Engine::new_card(&model, opts, card).unwrap()
    })
    .unwrap_or_else(|m| panic!("{name} on CUDA: {m:?}"));
    eprintln!("{name} on CUDA: {checked:?}");
    assert!(checked.tokens > 0);
}

#[test]
fn every_card_on_a_machine_with_cuda_is_reached_through_cuda_once() {
    if first_cuda_card().is_none() {
        return;
    }
    let cards = gpu::cards();
    assert!(
        cards.iter().all(|c| c.driver.starts_with("CUDA")),
        "{cards:?}"
    );
    assert!(cards.iter().all(|c| !c.bus.is_empty()), "{cards:?}");
    let mut buses: Vec<&str> = cards.iter().map(|c| c.bus.as_str()).collect();
    buses.dedup();
    assert_eq!(buses.len(), cards.len(), "{cards:?}");
    assert!(
        cards.iter().all(|c| c
            .memory
            .is_some_and(|m| m.free.is_some_and(|f| f <= m.total))),
        "{cards:?}"
    );
}

#[test]
fn an_engine_asked_for_the_systems_card_runs_on_the_first_cuda_card() {
    let Some(card) = first_cuda_card() else {
        return;
    };
    let blob = made_up_model(
        Shape {
            dim: 64,
            hidden: 128,
            n_layers: 1,
            n_heads: 4,
            n_kv_heads: 2,
            vocab: 300,
            seq_len: 32,
            head_dim: 0,
        },
        false,
    );
    let model = Model::parse(&blob).unwrap();
    let engine = Engine::new_gpu(&model, Default::default()).unwrap();
    assert_eq!(engine.device(), Some(gpu::cards()[card].name.as_str()));
}

#[test]
fn a_model_wide_enough_to_split_its_products_writes_the_step_paths_bytes() {
    let blob = made_up_model(
        Shape {
            dim: 1024,
            hidden: 2816,
            n_layers: 2,
            n_heads: 8,
            n_kv_heads: 2,
            vocab: 999,
            seq_len: 128,
            head_dim: 128,
        },
        true,
    );
    writes_the_step_paths_bytes("a wide model with head norms", &blob);
}

#[test]
fn a_model_with_more_heads_than_a_row_has_threads_writes_the_step_paths_bytes() {
    let blob = made_up_model(
        Shape {
            dim: 512,
            hidden: 1024,
            n_layers: 1,
            n_heads: 64,
            n_kv_heads: 8,
            vocab: 301,
            seq_len: 64,
            head_dim: 16,
        },
        false,
    );
    writes_the_step_paths_bytes("72 heads of 16", &blob);
}
