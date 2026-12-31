//! The model lane's engine (docs/model-lane.md): a model's whole reply in one call, for
//! many sessions at once, on every core.
//!
//! It runs the integer maths of `neuron-llm-core`, the code the program runs on chain, and
//! leaves every session byte for byte where the Step path would. Two things make it faster.
//! A question is read in one pass: every word of it goes through a layer together, so each
//! weight is read once for all of them. And the sessions running at the same time share their
//! passes too. The int8 products are spread over the processor's cores (see `kernel`).
//!
//! An answer that is already written can be checked in one pass, on far less than it took to
//! write it (see `reread`).

pub mod card_check;
pub mod check;
mod engine;
#[cfg(feature = "gpu")]
pub mod gpu;
pub mod kernel;
pub mod pool;
pub mod reference;
pub mod reread;
mod work;

pub use engine::{Engine, EngineError, Options, Pick, Stats};
pub use pool::Pool;
pub use reread::{reread_by_layer, Claim, Next, Reread, Text, Wrong};
pub use work::fingerprint_step;

/// Runs the engine's work on `n` threads instead of one per core. Call it once, before the
/// first engine starts.
pub fn use_threads(n: usize) -> Result<(), String> {
    rayon::ThreadPoolBuilder::new()
        .num_threads(n)
        .build_global()
        .map_err(|e| e.to_string())
}
