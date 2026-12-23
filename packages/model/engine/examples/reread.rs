//! Checks an answer in one pass with one layer of the model in memory at a time, and says how
//! long it took. The model's file is mapped, not read, so the memory this process takes is what
//! the check needs (`/usr/bin/time -l` on a Mac, `-v` on Linux, shows it):
//!
//! ```text
//! cargo run --release -p neuron-llm-engine --example reread -- write FILE.nllm READ WRITE TEXT
//! /usr/bin/time -l packages/model/target/release/examples/reread check FILE.nllm TEXT [ROUND]
//! ```
//!
//! `write` has the whole model write a greedy answer of up to WRITE words after READ made-up
//! ones, and keeps the text. `check` reads it again, then once more with one word changed, ROUND
//! words at a time (256).

use neuron_llm_core::layout::{Model, Sampling, DONE_LIMIT};
use neuron_llm_engine::{check, reread_by_layer, Claim, Engine, Options, Text};
use std::time::Instant;

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let file = std::fs::File::open(&a[1]).unwrap();
    // SAFETY: the file isn't changed while this runs.
    let blob = unsafe { memmap2::Mmap::map(&file).unwrap() };
    let model = Model::parse(&blob).unwrap();
    let c = model.cfg;
    if a[0] == "write" {
        let (read, write): (usize, usize) = (a[2].parse().unwrap(), a[3].parse().unwrap());
        let prompt: Vec<u32> = [c.bos]
            .into_iter()
            .chain(
                (1..)
                    .map(|i| ((i * 7919) % c.vocab) as u32)
                    .filter(|&t| !c.ends(t))
                    .take(read - 1),
            )
            .collect();
        let spec = check::Spec {
            prompt,
            max_seq: read + write,
            max_new: write,
            sampling: Sampling::GREEDY,
            repeat_q16: 0,
            repeat_window: 0,
            turns: vec![],
        };
        let text = check::answered(&Engine::new(&model, Options::default()).unwrap(), &[spec])
            .texts
            .remove(0);
        let claim = text.claims[0];
        let mut words = vec![
            read.to_string(),
            write.to_string(),
            claim.ended.to_string(),
            claim.rng.to_string(),
        ];
        words.extend(text.tokens.iter().map(|t| t.to_string()));
        std::fs::write(&a[4], words.join(",")).unwrap();
        println!(
            "{} words written after {read}{}",
            claim.len,
            if claim.ended == DONE_LIMIT {
                ""
            } else {
                " (it ended early)"
            }
        );
        return;
    }
    let saved = std::fs::read_to_string(&a[2]).unwrap();
    let n: Vec<u64> = saved.split(',').map(|t| t.parse().unwrap()).collect();
    let (from, tokens) = (
        n[0] as usize,
        n[4..].iter().map(|&t| t as u32).collect::<Vec<u32>>(),
    );
    let claim = Claim {
        from,
        len: tokens.len() - from,
        max_new: n[1] as usize,
        ended: n[2] as u32,
        rng: n[3],
        rng_after: n[3],
    };
    let mut text = Text {
        max_seq: from + n[1] as usize,
        tokens,
        temp_q16: 0,
        min_p_q16: 0,
        repeat_q16: 0,
        repeat_window: 0,
        claims: vec![claim],
    };
    let opts = Options {
        max_rows: a.get(3).map_or(256, |n| n.parse().unwrap()),
    };
    for what in ["as written", "with one word changed"] {
        let t = Instant::now();
        let found = reread_by_layer(&model, std::slice::from_ref(&text), opts, |_, _| {}).unwrap();
        println!(
            "{what}: {} words read and {} picks checked in {:.2} s: {:?}",
            found.positions,
            found.picks,
            t.elapsed().as_secs_f64(),
            found.claims[0][0]
        );
        text.tokens[from + claim.len / 2] ^= 1;
    }
}
