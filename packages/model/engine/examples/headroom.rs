use neuron_llm_core::forward::{step, Scratch, Step};
use neuron_llm_core::layout::{Model, Rules, Sampling, Session, SessionLayout};
use neuron_llm_core::matmul::Reference;

struct Seen {
    squares: i128,
    largest: i64,
}

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let file = std::fs::File::open(&a[0]).expect("the model file");
    let blob = unsafe { memmap2::Mmap::map(&file) }.expect("map the model");
    let positions: usize = a.get(1).map_or(24, |s| s.parse().unwrap());
    let model = Model::parse_for(&blob, Rules::Machine).expect("a model the engine takes");
    let c = model.cfg;
    let max_seq = (positions + 2).min(c.seq_len);
    let mut buf = vec![0u8; SessionLayout::new(&c, max_seq).unwrap().len];
    let mut ss = Session::init(c, &mut buf, max_seq, &[c.bos], Sampling::GREEDY, &[0; 32])
        .expect("a session");
    let (ni, nb) = Scratch::sizes(&c, max_seq);
    let (mut i32s, mut i8s) = (vec![0i32; ni], vec![0i8; nb]);
    let mut s = Scratch::new(&c, max_seq, &mut i32s, &mut i8s);
    let mut seen: Vec<Seen> = (0..c.n_layers)
        .map(|_| Seen {
            squares: 0,
            largest: 0,
        })
        .collect();
    let mut x = vec![0i32; c.dim];
    let (mut layer, mut written, mut saturated) = (0, 0, 0usize);
    while written < positions {
        match step(&model, &mut ss, &mut s, &mut Reference) {
            Step::Layer => {
                ss.load_x(&mut x);
                let squares: i128 = x.iter().map(|&v| (v as i128) * (v as i128)).sum();
                let largest = x.iter().map(|&v| (v as i64).abs()).max().unwrap_or(0);
                if squares > i64::MAX as i128 {
                    saturated += 1;
                }
                let at = &mut seen[layer];
                at.squares = at.squares.max(squares);
                at.largest = at.largest.max(largest);
                layer = (layer + 1) % c.n_layers;
            }
            Step::Token(_) | Step::Prompt => {
                written += 1;
                layer = 0;
            }
            Step::Done => break,
            Step::Logits => {}
        }
    }
    let room = |sq: i128| (i64::MAX as f64) / (sq.max(1) as f64);
    for (l, at) in seen.iter().enumerate() {
        println!(
            "after layer {l}: sum of squares {:.3e}, {:.1}x below where it saturates, largest value {:.1}",
            at.squares as f64,
            room(at.squares),
            at.largest as f64 / 65536.0
        );
    }
    let worst = seen.iter().map(|at| at.squares).max().unwrap_or(0);
    let largest = seen.iter().map(|at| at.largest).max().unwrap_or(0);
    println!(
        "{written} positions, {} wide: the largest sum of squares is {:.1}x below where it saturates, {saturated} saturated; the largest value is {:.1} of the 32768 a residual holds",
        c.dim,
        room(worst),
        largest as f64 / 65536.0
    );
}
