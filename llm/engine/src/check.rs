//! The engine against the Step path. The same sessions run both ways: one unit at a time
//! through `forward::step` (what the program runs on chain, here with `matmul::Reference`, the
//! loop the rollup's syscalls run natively), and through the engine, all together, each on its
//! own, and with rounds of different sizes. After every turn each session's bytes must be the
//! same: its tokens, sampling generator, place, residual and every byte of its key/value cache.
//! So must the tokens each run wrote.

use crate::{Engine, EngineError, Options, Pool, Stats};
use neuron_llm_core::{
    forward::{step, Scratch, Step},
    layout::{Model, Sampling, Session, SessionLayout, SessionShape},
    matmul::Reference,
};

/// A session and the turns that follow its first.
#[derive(Debug, Clone)]
pub struct Spec {
    pub prompt: Vec<u32>,
    pub max_seq: usize,
    pub max_new: usize,
    pub sampling: Sampling,
    pub repeat_q16: u32,
    pub repeat_window: usize,
    pub turns: Vec<Turn>,
}

/// What happens to a session after a turn has run.
#[derive(Debug, Clone)]
pub enum Turn {
    /// `Session::append(tokens, max_new)`.
    Append(Vec<u32>, usize),
    /// `Session::rewind(n)`, then `Session::append(tokens, max_new)`.
    RewindAppend(usize, Vec<u32>, usize),
}

/// A new session for `spec`, in one buffer.
pub fn new_session(model: &Model, spec: &Spec) -> Vec<u8> {
    let lay = SessionLayout::new(&model.cfg, spec.max_seq).expect("max_seq fits the model");
    let mut buf = vec![0u8; lay.len];
    let shape = SessionShape { max_seq: spec.max_seq, part_layers: 0, max_new: spec.max_new, repeat_q16: spec.repeat_q16, repeat_window: spec.repeat_window };
    Session::init_with(model.cfg, &mut buf, shape, &spec.prompt, spec.sampling, &[7; 32]).expect("valid prompt");
    buf
}

/// Runs a session one unit at a time until it stops, as the program does. Returns the tokens.
pub fn step_run(model: &Model, buf: &mut [u8]) -> Vec<u32> {
    let mut ss = Session::open(model.cfg, buf).expect("a session");
    let (ni, nb) = Scratch::sizes(&model.cfg, ss.max_seq());
    let (mut i32s, mut i8s) = (vec![0i32; ni], vec![0i8; nb]);
    let mut s = Scratch::new(&model.cfg, ss.max_seq(), &mut i32s, &mut i8s);
    let mut out = vec![];
    loop {
        match step(model, &mut ss, &mut s, &mut Reference) {
            Step::Done => return out,
            Step::Token(t) => out.push(t),
            _ => {}
        }
    }
}

/// Applies turn `t` of each spec that has one. A turn the session can't take (it ended full,
/// say) is skipped, and the same happens on both sides.
fn apply_turn(model: &Model, specs: &[Spec], bufs: &mut [Vec<u8>], t: usize) -> Vec<bool> {
    specs
        .iter()
        .zip(bufs.iter_mut())
        .map(|(spec, buf)| {
            let Some(turn) = spec.turns.get(t) else { return false };
            let mut ss = Session::open(model.cfg, buf).expect("a session");
            match turn {
                Turn::Append(tokens, max_new) => ss.append(tokens, *max_new).is_ok(),
                Turn::RewindAppend(n, tokens, max_new) => ss.rewind(*n).is_ok() && ss.append(tokens, *max_new).is_ok(),
            }
        })
        .collect()
}

/// What one way of running produced: each session's bytes after each turn, and the tokens
/// each turn wrote.
struct Run {
    bufs: Vec<Vec<Vec<u8>>>,
    tokens: Vec<Vec<Vec<u32>>>,
}

fn turns(specs: &[Spec]) -> usize {
    1 + specs.iter().map(|s| s.turns.len()).max().unwrap_or(0)
}

fn by_steps(model: &Model, specs: &[Spec]) -> Run {
    let mut bufs: Vec<Vec<u8>> = specs.iter().map(|s| new_session(model, s)).collect();
    let mut run = Run { bufs: vec![], tokens: vec![] };
    for t in 0..turns(specs) {
        let live = if t == 0 { vec![true; specs.len()] } else { apply_turn(model, specs, &mut bufs, t - 1) };
        let tokens = bufs.iter_mut().zip(&live).map(|(b, &l)| if l { step_run(model, b) } else { vec![] }).collect();
        run.tokens.push(tokens);
        run.bufs.push(bufs.clone());
    }
    run
}

/// `groups` lists which sessions run together in one call of the engine.
fn by_engine(engine: &Engine, specs: &[Spec], groups: &[Vec<usize>]) -> Run {
    by_calls(engine.model(), specs, groups, |slices, on_token| engine.run_with(slices, on_token))
}

type OnToken<'t> = &'t mut (dyn FnMut(usize, u32) + Send);

/// Runs `specs` with `call`, once for each of `groups`.
fn by_calls(model: &Model, specs: &[Spec], groups: &[Vec<usize>], call: impl Fn(&mut [&mut [u8]], OnToken) -> Result<Stats, EngineError>) -> Run {
    let mut bufs: Vec<Vec<u8>> = specs.iter().map(|s| new_session(model, s)).collect();
    let mut run = Run { bufs: vec![], tokens: vec![] };
    for t in 0..turns(specs) {
        let live = if t == 0 { vec![true; specs.len()] } else { apply_turn(model, specs, &mut bufs, t - 1) };
        let mut tokens: Vec<Vec<u32>> = vec![vec![]; specs.len()];
        for g in groups {
            let ids: Vec<usize> = g.iter().copied().filter(|&i| live[i]).collect();
            let mut slices: Vec<&mut [u8]> = Vec::new();
            // Borrow the group's buffers one by one, in the group's order.
            let mut rest: Vec<Option<&mut Vec<u8>>> = bufs.iter_mut().map(Some).collect();
            for &i in &ids {
                slices.push(rest[i].take().expect("a session is in one group").as_mut_slice());
            }
            call(&mut slices, &mut |s, tok| tokens[ids[s]].push(tok)).expect("the engine runs these sessions");
        }
        run.tokens.push(tokens);
        run.bufs.push(bufs.clone());
    }
    run
}

/// A difference between the engine and the Step path.
#[derive(Debug)]
pub struct Mismatch {
    pub how: String,
    pub session: usize,
    pub turn: usize,
    /// The first byte of the session that differs, or `None` when only the tokens differ.
    pub byte: Option<usize>,
}

/// What `compare` checked.
#[derive(Debug, Default)]
pub struct Checked {
    pub sessions: usize,
    pub turns: usize,
    pub ways: usize,
    pub tokens: usize,
    pub bytes: usize,
}

/// Runs `specs` by the Step path and by the engine in several ways (all together with rounds
/// of 256, 7 and 1 positions, and each session on its own), and compares them.
pub fn compare(model: &Model, specs: &[Spec]) -> Result<Checked, Mismatch> {
    compare_by(model, specs, |opts| Engine::new(model, opts).expect("the model's weights are here"))
}

/// [`compare`] with the engines `make` builds for each way, such as the GPU engine.
pub fn compare_by<'a>(model: &'a Model<'a>, specs: &[Spec], make: impl Fn(Options) -> Engine<'a>) -> Result<Checked, Mismatch> {
    let want = by_steps(model, specs);
    let all: Vec<usize> = (0..specs.len()).collect();
    let alone: Vec<Vec<usize>> = all.iter().map(|&i| vec![i]).collect();
    let reversed = vec![all.iter().rev().copied().collect::<Vec<_>>()];
    let ways: Vec<(String, usize, Vec<Vec<usize>>)> = vec![
        ("together, rounds of 256".into(), 256, vec![all.clone()]),
        ("together in reverse order, rounds of 7".into(), 7, reversed),
        ("together, rounds of 1".into(), 1, vec![all.clone()]),
        ("each alone".into(), 256, alone),
    ];
    let mut checked = Checked { sessions: specs.len(), turns: turns(specs), ways: ways.len(), ..Default::default() };
    for (name, max_rows, groups) in &ways {
        let engine = make(Options { max_rows: *max_rows });
        let got = by_engine(&engine, specs, groups);
        compare_runs(&want, &got, name)?;
    }
    checked.tokens = want.tokens.iter().flatten().map(Vec::len).sum();
    checked.bytes = want.bufs.iter().flatten().map(Vec::len).sum();
    Ok(checked)
}

/// [`compare`] with an engine already loaded, for a model too big to load twice: the sessions
/// all together, then each on its own.
pub fn compare_with(engine: &Engine, specs: &[Spec]) -> Result<Checked, Mismatch> {
    let model = engine.model();
    let want = by_steps(model, specs);
    let all: Vec<usize> = (0..specs.len()).collect();
    let alone: Vec<Vec<usize>> = all.iter().map(|&i| vec![i]).collect();
    compare_runs(&want, &by_engine(engine, specs, &[all]), "together")?;
    compare_runs(&want, &by_engine(engine, specs, &alone), "each alone")?;
    Ok(Checked {
        sessions: specs.len(),
        turns: turns(specs),
        ways: 2,
        tokens: want.tokens.iter().flatten().map(Vec::len).sum(),
        bytes: want.bufs.iter().flatten().map(Vec::len).sum(),
    })
}

/// [`compare_with`] for every engine of a pool, then the sessions spread over all of them. The
/// Step path runs once, and is what each is held to. Every card of a rig has to pass on its own:
/// one that adds wrong, whatever its make, would put an answer in a block that nobody else gets.
pub fn compare_pool(pool: &Pool, specs: &[Spec]) -> Result<Checked, Mismatch> {
    let model = pool.engines()[0].model();
    let want = by_steps(model, specs);
    let all: Vec<usize> = (0..specs.len()).collect();
    let alone: Vec<Vec<usize>> = all.iter().map(|&i| vec![i]).collect();
    let failed = pool.lost();
    for (i, engine) in pool.engines().iter().enumerate().filter(|(i, _)| !failed.iter().any(|(f, _)| f == i)) {
        let name = format!("engine {i} ({})", engine.device().unwrap_or("the processor"));
        compare_runs(&want, &by_engine(engine, specs, std::slice::from_ref(&all)), &format!("{name}, together"))?;
        compare_runs(&want, &by_engine(engine, specs, &alone), &format!("{name}, each alone"))?;
    }
    let spread = by_calls(model, specs, &[all], |slices, on_token| pool.run_with(slices, on_token));
    compare_runs(&want, &spread, "spread over the engines")?;
    Ok(Checked {
        sessions: specs.len(),
        turns: turns(specs),
        ways: 2 * pool.working() + 1,
        tokens: want.tokens.iter().flatten().map(Vec::len).sum(),
        bytes: want.bufs.iter().flatten().map(Vec::len).sum(),
    })
}

fn compare_runs(want: &Run, got: &Run, name: &str) -> Result<(), Mismatch> {
    for (t, (wb, gb)) in want.bufs.iter().zip(&got.bufs).enumerate() {
        for (s, (w, g)) in wb.iter().zip(gb).enumerate() {
            if want.tokens[t][s] != got.tokens[t][s] {
                return Err(Mismatch { how: format!("{name}: tokens {:?} against {:?}", got.tokens[t][s], want.tokens[t][s]), session: s, turn: t, byte: None });
            }
            if let Some(i) = w.iter().zip(g).position(|(a, b)| a != b) {
                return Err(Mismatch { how: format!("{name}: session bytes differ"), session: s, turn: t, byte: Some(i) });
            }
        }
    }
    Ok(())
}

/// A deterministic spread of sessions for `model`: greedy and sampled, with and without the
/// repetition penalty and a token limit, a question of one token, one long enough to be read
/// over several rounds, one that fills its context, and turns appended and rewound.
pub fn specs(model: &Model, scale: usize) -> Vec<Spec> {
    let c = model.cfg;
    let mut seed = 0x5EED_u64 ^ c.vocab as u64;
    let mut word = move || loop {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        let t = ((seed >> 33) % c.vocab as u64) as u32;
        if !c.ends(t) {
            return t;
        }
    };
    let mut text = |n: usize| -> Vec<u32> { (0..n).map(|_| word()).collect() };
    let with_bos = |mut t: Vec<u32>| {
        t.insert(0, c.bos);
        t
    };
    let ctx = c.seq_len.min(64 * scale.max(1)).max(16);
    let sampled = Sampling { temp_q16: 52429, min_p_q16: 3277, seed: 7 };
    vec![
        // Greedy with a token limit, then a turn appended and one rewound.
        Spec {
            prompt: with_bos(text(5)),
            max_seq: ctx,
            max_new: 6,
            sampling: Sampling::GREEDY,
            repeat_q16: 0,
            repeat_window: 0,
            turns: vec![Turn::Append(text(3), 5), Turn::RewindAppend(4, text(2), 4)],
        },
        // Sampled, with the repetition penalty, to the end of its turn or its limit.
        Spec { prompt: with_bos(text(9)), max_seq: ctx, max_new: 3 * scale.max(1), sampling: sampled, repeat_q16: 81920, repeat_window: 64, turns: vec![Turn::Append(text(4), 4)] },
        // A question of one token.
        Spec { prompt: vec![c.bos], max_seq: ctx, max_new: 4, sampling: Sampling { seed: 99, ..sampled }, repeat_q16: 0, repeat_window: 0, turns: vec![] },
        // A question longer than a round of 7, and long questions appended after it, in a context
        // of an odd length, so that the cache's rows don't start on whole words.
        Spec {
            prompt: with_bos(text(ctx / 2)),
            max_seq: ctx - 1,
            max_new: 2,
            sampling: Sampling::GREEDY,
            repeat_q16: 72090,
            repeat_window: 16,
            turns: vec![Turn::Append(text(ctx / 8), 2), Turn::Append(text(ctx / 8), 2)],
        },
        // No limit in a small context: it stops at the end of its turn or when it's full.
        Spec { prompt: with_bos(text(3)), max_seq: 15, max_new: 0, sampling: Sampling { seed: 3, ..sampled }, repeat_q16: 0, repeat_window: 0, turns: vec![Turn::Append(text(2), 0)] },
    ]
}
