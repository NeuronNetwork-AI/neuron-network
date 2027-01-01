#![cfg(feature = "gpu")]

mod made_up;

use made_up::made_up_model;
use neuron_llm_core::{host::llama2c::Shape, layout::Model};
use neuron_llm_engine::{
    check::{compare_by, specs},
    gpu, Engine,
};

fn first_card() -> Option<usize> {
    let found = gpu::usable(&gpu::cards()).first().copied();
    if found.is_none() {
        eprintln!("no card the engine can use; skipped");
    }
    found
}

fn writes_the_step_paths_bytes(heads: usize, kv_heads: usize) {
    let Some(card) = first_card() else {
        return;
    };
    let blob = made_up_model(
        Shape {
            dim: 512,
            hidden: 1024,
            n_layers: 1,
            n_heads: heads,
            n_kv_heads: kv_heads,
            vocab: 301,
            seq_len: 64,
            head_dim: 16,
        },
        true,
    );
    let model = Model::parse(&blob).unwrap();
    let checked = compare_by(&model, &specs(&model, 1), |opts| {
        Engine::new_card(&model, opts, card).unwrap()
    })
    .unwrap_or_else(|m| panic!("{heads} heads and {kv_heads} kv heads: {m:?}"));
    eprintln!(
        "{heads} + {kv_heads} heads on {}: {checked:?}",
        gpu::cards()[card].name
    );
    assert!(checked.tokens > 0);
}

#[test]
fn heads_that_fill_a_row_exactly_write_the_step_paths_bytes() {
    writes_the_step_paths_bytes(56, 8);
}

#[test]
fn heads_past_a_rows_threads_write_the_step_paths_bytes() {
    writes_the_step_paths_bytes(64, 8);
}

#[test]
fn heads_past_a_rows_threads_twice_over_write_the_step_paths_bytes() {
    writes_the_step_paths_bytes(128, 8);
}
