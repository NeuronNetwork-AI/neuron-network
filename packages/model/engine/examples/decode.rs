//! One long reply through the engine, for profiling:
//! `cargo run --release -p neuron-llm-engine --example decode -- FILE.nllm [tokens] [sessions]`.
use neuron_llm_core::layout::{Model, Rules, Sampling, Session, SessionLayout, SessionShape};
use neuron_llm_engine::{Engine, Options};
use std::time::Instant;

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let blob = std::fs::read(&a[0]).unwrap();
    let new: usize = a.get(1).map_or(400, |s| s.parse().unwrap());
    let sessions: usize = a.get(2).map_or(1, |s| s.parse().unwrap());
    let model = Model::parse_for(&blob, Rules::Machine).unwrap();
    let c = model.cfg;
    let engine = Engine::new(&model, Options::default()).unwrap();
    let max_seq = (new + 32).min(c.seq_len);
    let mut bufs: Vec<Vec<u8>> = (0..sessions)
        .map(|i| {
            let mut buf = vec![0u8; SessionLayout::new(&c, max_seq).unwrap().len];
            let prompt: Vec<u32> = std::iter::once(c.bos)
                .chain((1..16).map(|j| ((j * 7919 + i * 104729) % c.vocab) as u32))
                .filter(|&t| t == c.bos || !c.ends(t))
                .collect();
            let shape = SessionShape {
                max_seq,
                part_layers: 0,
                max_new: new,
                repeat_q16: 0,
                repeat_window: 0,
            };
            Session::init_with(
                c,
                &mut buf,
                shape,
                &prompt,
                Sampling {
                    temp_q16: 1 << 16,
                    min_p_q16: 0,
                    seed: 1 + i as u64,
                },
                &[0; 32],
            )
            .unwrap();
            buf
        })
        .collect();
    let mut slices: Vec<&mut [u8]> = bufs.iter_mut().map(|b| b.as_mut_slice()).collect();
    let t = Instant::now();
    let stats = engine.run(&mut slices).unwrap();
    let s = t.elapsed().as_secs_f64();
    println!(
        "{} tokens written in {s:.2} s: {:.1} tokens/s ({:?})",
        stats.written,
        stats.written as f64 / s,
        stats
    );
}
