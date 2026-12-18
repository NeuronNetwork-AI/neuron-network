//! How fast the engine's int8 product runs at a model's sizes:
//! `cargo run --release -p neuron-llm-engine --example gemm -- [k n]` (default: Qwen3-4B's
//! feed-forward, 2,560 inputs and 2 × 9,728 outputs). Weight bytes read per second for one row,
//! multiply-adds per second for batches.
use neuron_llm_core::layout::MatView;
use neuron_llm_engine::kernel::{gemm, Mat};
use std::time::Instant;

fn main() {
    let a: Vec<usize> = std::env::args()
        .skip(1)
        .map(|s| s.parse().unwrap())
        .collect();
    let (k, n) = (*a.first().unwrap_or(&2560), *a.get(1).unwrap_or(&19456));
    let w: Vec<i8> = (0..k * n)
        .map(|i| (i * 2654435761usize >> 7) as i8)
        .collect();
    let m = vec![0u8; n * 4];
    let mat = Mat::from_views(&[MatView {
        w: &w,
        m: &m,
        s: &m,
        k,
        n,
    }]);
    for rows in [1usize, 2, 16, 64] {
        let x: Vec<i8> = (0..rows * k).map(|i| (i * 40503 >> 5) as i8).collect();
        let mut out = vec![0i32; rows * n];
        gemm(&x, rows, &mat, &mut out);
        let reps = (200 / rows).max(5);
        let t = Instant::now();
        for _ in 0..reps {
            gemm(&x, rows, &mat, &mut out);
        }
        let s = t.elapsed().as_secs_f64() / reps as f64;
        println!(
            "{k} × {n}, {rows:>2} rows: {:.2} ms, {:.0} GB/s of weights, {:.0} G multiply-adds/s",
            s * 1e3,
            (k * n) as f64 / s / 1e9,
            (rows * k * n) as f64 / s / 1e9
        );
    }
}
