//! The engine against the Step path. The same sessions run both ways: one unit at a time
//! through `forward::step` (what the program runs on chain, here with `matmul::Reference`, the
//! loop the rollup's syscalls run natively), and through the engine, all together, each on its
//! own, and with rounds of different sizes. After every turn each session's bytes must be the
//! same: its tokens, sampling generator, place, residual and every byte of its key/value cache.
//! So must the tokens each run wrote.

use crate::{
    card_check::RunsModel, reference, Claim, Engine, EngineError, Next, Options, Pick, Pool,
    Reread, Stats, Text, Wrong,
};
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
    let shape = SessionShape {
        max_seq: spec.max_seq,
        part_layers: 0,
        max_new: spec.max_new,
        repeat_q16: spec.repeat_q16,
        repeat_window: spec.repeat_window,
    };
    Session::init_with(
        model.cfg,
        &mut buf,
        shape,
        &spec.prompt,
        spec.sampling,
        &[7; 32],
    )
    .expect("valid prompt");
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
            let Some(turn) = spec.turns.get(t) else {
                return false;
            };
            let mut ss = Session::open(model.cfg, buf).expect("a session");
            match turn {
                Turn::Append(tokens, max_new) => ss.append(tokens, *max_new).is_ok(),
                Turn::RewindAppend(n, tokens, max_new) => {
                    ss.rewind(*n).is_ok() && ss.append(tokens, *max_new).is_ok()
                }
            }
        })
        .collect()
}

pub(crate) struct Run {
    pub(crate) bufs: Vec<Vec<Vec<u8>>>,
    pub(crate) tokens: Vec<Vec<Vec<u32>>>,
}

pub(crate) fn turns(specs: &[Spec]) -> usize {
    1 + specs.iter().map(|s| s.turns.len()).max().unwrap_or(0)
}

pub(crate) fn by_steps(model: &Model, specs: &[Spec]) -> Run {
    let mut bufs: Vec<Vec<u8>> = specs.iter().map(|s| new_session(model, s)).collect();
    let mut run = Run {
        bufs: vec![],
        tokens: vec![],
    };
    for t in 0..turns(specs) {
        let live = if t == 0 {
            vec![true; specs.len()]
        } else {
            apply_turn(model, specs, &mut bufs, t - 1)
        };
        let tokens = bufs
            .iter_mut()
            .zip(&live)
            .map(|(b, &l)| if l { step_run(model, b) } else { vec![] })
            .collect();
        run.tokens.push(tokens);
        run.bufs.push(bufs.clone());
    }
    run
}

fn by_engine(engine: &impl RunsModel, specs: &[Spec], groups: &[Vec<usize>]) -> Run {
    by_calls(engine.model(), specs, groups, |slices, on_token| {
        engine.run_picks(slices, &mut |p| {
            if p.written {
                on_token(p.session, p.token)
            }
        })
    })
}

type OnToken<'t> = &'t mut (dyn FnMut(usize, u32) + Send);

/// Runs `specs` with `call`, once for each of `groups`.
fn by_calls(
    model: &Model,
    specs: &[Spec],
    groups: &[Vec<usize>],
    call: impl Fn(&mut [&mut [u8]], OnToken) -> Result<Stats, EngineError>,
) -> Run {
    let mut bufs: Vec<Vec<u8>> = specs.iter().map(|s| new_session(model, s)).collect();
    let mut run = Run {
        bufs: vec![],
        tokens: vec![],
    };
    for t in 0..turns(specs) {
        let live = if t == 0 {
            vec![true; specs.len()]
        } else {
            apply_turn(model, specs, &mut bufs, t - 1)
        };
        let mut tokens: Vec<Vec<u32>> = vec![vec![]; specs.len()];
        for g in groups {
            let ids: Vec<usize> = g.iter().copied().filter(|&i| live[i]).collect();
            let mut slices: Vec<&mut [u8]> = Vec::new();
            // Borrow the group's buffers one by one, in the group's order.
            let mut rest: Vec<Option<&mut Vec<u8>>> = bufs.iter_mut().map(Some).collect();
            for &i in &ids {
                slices.push(
                    rest[i]
                        .take()
                        .expect("a session is in one group")
                        .as_mut_slice(),
                );
            }
            call(&mut slices, &mut |s, tok| tokens[ids[s]].push(tok))
                .expect("the engine runs these sessions");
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
    /// Answers read again in one pass (`reread`) and found to be the model's, and altered ones
    /// found out.
    pub reread: usize,
    pub altered: usize,
}

/// Runs `specs` by the Step path and by the engine in several ways (all together with rounds
/// of 256, 7 and 1 positions, and each session on its own), and compares them.
pub fn compare(model: &Model, specs: &[Spec]) -> Result<Checked, Mismatch> {
    compare_by(model, specs, |opts| {
        Engine::new(model, opts).expect("the model's weights are here")
    })
}

/// [`compare`] with the engines `make` builds for each way, such as the GPU engine.
pub fn compare_by<'a>(
    model: &'a Model<'a>,
    specs: &[Spec],
    make: impl Fn(Options) -> Engine<'a>,
) -> Result<Checked, Mismatch> {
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
    let mut checked = Checked {
        sessions: specs.len(),
        turns: turns(specs),
        ways: ways.len(),
        ..Default::default()
    };
    for (i, (name, max_rows, groups)) in ways.iter().enumerate() {
        let engine = make(Options {
            max_rows: *max_rows,
        });
        let got = by_engine(&engine, specs, groups);
        compare_runs(&want, &got, name)?;
        compare_reread(&engine, specs, i == 0, &mut checked).map_err(|m| Mismatch {
            how: format!("{name}: {}", m.how),
            ..m
        })?;
    }
    checked.tokens = want.tokens.iter().flatten().map(Vec::len).sum();
    checked.bytes = want.bufs.iter().flatten().map(Vec::len).sum();
    Ok(checked)
}

pub fn compare_with(engine: &Engine, specs: &[Spec]) -> Result<Checked, Mismatch> {
    compare_card(engine, specs, &by_steps(engine.model(), specs))
}

pub(crate) fn compare_card(
    engine: &impl RunsModel,
    specs: &[Spec],
    want: &Run,
) -> Result<Checked, Mismatch> {
    let all: Vec<usize> = (0..specs.len()).collect();
    let alone: Vec<Vec<usize>> = all.iter().map(|&i| vec![i]).collect();
    compare_runs(want, &by_engine(engine, specs, &[all]), "together")?;
    compare_runs(want, &by_engine(engine, specs, &alone), "each alone")?;
    let mut checked = Checked {
        sessions: specs.len(),
        turns: turns(specs),
        ways: 2,
        tokens: want.tokens.iter().flatten().map(Vec::len).sum(),
        bytes: want.bufs.iter().flatten().map(Vec::len).sum(),
        ..Default::default()
    };
    compare_reread(engine, specs, false, &mut checked)?;
    Ok(checked)
}

/// The steps of [`compare_card_to`], in order, as a card's check names them.
pub const CARD_STEPS: [&str; 5] = [
    "writing the sessions together",
    "writing each session alone",
    "writing the answers",
    "reading the answers again",
    "reading altered answers",
];

/// [`compare_card`] against right answers worked out already ([`reference::Reference`]), so that nothing
/// runs on the processor: the sessions together and each alone, the answers they give and the
/// picks behind them, those answers read again, and altered ones read. `step` hears each step
/// as it starts.
pub(crate) fn compare_card_to(
    engine: &impl RunsModel,
    specs: &[Spec],
    right: &reference::Reference,
    step: &mut dyn FnMut(&'static str),
) -> Result<(), Mismatch> {
    let [together, alone, writing, reading, altered] = CARD_STEPS;
    let all: Vec<usize> = (0..specs.len()).collect();
    let each: Vec<Vec<usize>> = all.iter().map(|&i| vec![i]).collect();
    step(together);
    right.compare_turns(&by_engine(engine, specs, &[all]), "together")?;
    step(alone);
    right.compare_turns(&by_engine(engine, specs, &each), "each alone")?;
    step(writing);
    right.compare_answers(&answered(engine, specs))?;
    step(reading);
    let texts = &right.written.texts;
    let mut picks: Vec<Vec<Vec<Heard>>> =
        texts.iter().map(|t| vec![vec![]; t.claims.len()]).collect();
    let read = engine
        .reread(texts, &mut |claim, p| {
            picks[p.session][claim].push(heard(&p))
        })
        .expect("these texts can be read");
    right.compare_reread(&read, &picks)?;
    step(altered);
    for some in right.altered.chunks(ALTERED_AT_ONCE) {
        let texts: Vec<Text> = some.iter().map(|a| a.text.clone()).collect();
        let read = engine
            .reread(&texts, &mut |_, _| {})
            .expect("these texts can be read");
        right.compare_altered(some, &read)?;
    }
    Ok(())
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
    let mut checked = Checked::default();
    for (i, engine) in pool
        .engines()
        .iter()
        .enumerate()
        .filter(|(i, _)| !failed.iter().any(|(f, _)| f == i))
    {
        let name = format!(
            "engine {i} ({})",
            engine.device().unwrap_or("the processor")
        );
        compare_runs(
            &want,
            &by_engine(engine, specs, std::slice::from_ref(&all)),
            &format!("{name}, together"),
        )?;
        compare_runs(
            &want,
            &by_engine(engine, specs, &alone),
            &format!("{name}, each alone"),
        )?;
        compare_reread(engine, specs, false, &mut checked).map_err(|m| Mismatch {
            how: format!("{name}: {}", m.how),
            ..m
        })?;
    }
    let spread = by_calls(model, specs, &[all], |slices, on_token| {
        pool.run_with(slices, on_token)
    });
    compare_runs(&want, &spread, "spread over the engines")?;
    Ok(Checked {
        sessions: specs.len(),
        turns: turns(specs),
        ways: 2 * pool.working() + 1,
        tokens: want.tokens.iter().flatten().map(Vec::len).sum(),
        bytes: want.bufs.iter().flatten().map(Vec::len).sum(),
        ..checked
    })
}

fn compare_runs(want: &Run, got: &Run, name: &str) -> Result<(), Mismatch> {
    for (t, (wb, gb)) in want.bufs.iter().zip(&got.bufs).enumerate() {
        for (s, (w, g)) in wb.iter().zip(gb).enumerate() {
            if want.tokens[t][s] != got.tokens[t][s] {
                return Err(Mismatch {
                    how: format!(
                        "{name}: tokens {:?} against {:?}",
                        got.tokens[t][s], want.tokens[t][s]
                    ),
                    session: s,
                    turn: t,
                    byte: None,
                });
            }
            if let Some(i) = w.iter().zip(g).position(|(a, b)| a != b) {
                return Err(Mismatch {
                    how: format!("{name}: session bytes differ"),
                    session: s,
                    turn: t,
                    byte: Some(i),
                });
            }
        }
    }
    Ok(())
}

/// A pick as it was reported, with its residual.
pub type Heard = (usize, u32, bool, Vec<i32>);

pub(crate) fn heard(p: &Pick) -> Heard {
    (p.pos, p.token, p.written, p.residual.to_vec())
}

/// Finished conversations and their answers, as `engine` writes them.
#[derive(Debug, Clone, Default)]
pub struct Answered {
    pub texts: Vec<Text>,
    /// The picks behind each claim of each text.
    pub picks: Vec<Vec<Vec<Heard>>>,
    /// The session each text is from.
    pub session: Vec<usize>,
}

pub fn answered(engine: &impl RunsModel, specs: &[Spec]) -> Answered {
    let cfg = engine.model().cfg;
    let mut out = Answered::default();
    for (i, spec) in specs.iter().enumerate() {
        let mut buf = new_session(engine.model(), spec);
        let mut text = Text {
            tokens: vec![],
            max_seq: spec.max_seq,
            temp_q16: spec.sampling.temp_q16,
            min_p_q16: spec.sampling.min_p_q16,
            repeat_q16: spec.repeat_q16,
            repeat_window: spec.repeat_window,
            claims: vec![],
        };
        let mut picks: Vec<Vec<Heard>> = vec![];
        let mut keep = |text: &Text, picks: &[Vec<Heard>]| {
            out.texts.push(text.clone());
            out.picks.push(picks.to_vec());
            out.session.push(i);
        };
        for t in 0..=spec.turns.len() {
            let mut max_new = spec.max_new;
            if let Some(turn) = t.checked_sub(1).map(|t| &spec.turns[t]) {
                let mut ss = Session::open(cfg, &mut buf).expect("a session");
                let (Turn::Append(tokens, new) | Turn::RewindAppend(_, tokens, new)) = turn;
                max_new = *new;
                if let Turn::RewindAppend(n, ..) = turn {
                    if ss.rewind(*n).is_err() {
                        continue;
                    }
                    keep(&text, &picks);
                    let whole = text
                        .claims
                        .iter()
                        .take_while(|c| c.from + c.len <= *n)
                        .count();
                    text.claims.truncate(whole);
                    picks.truncate(whole);
                }
                if ss.append(tokens, max_new).is_err() {
                    continue;
                }
            }
            let ss = Session::open(cfg, &mut buf).expect("a session");
            let (from, rng) = (ss.n_tokens(), ss.rng());
            let mut turn = vec![];
            engine
                .run_picks(&mut [&mut buf[..]], &mut |p| turn.push(heard(&p)))
                .expect("the engine runs it");
            let ss = Session::open(cfg, &mut buf).expect("a session");
            text.tokens = (0..ss.n_tokens()).map(|i| ss.token(i)).collect();
            text.claims.push(Claim {
                from,
                len: ss.n_tokens() - from,
                max_new,
                ended: ss.done(),
                rng,
                rng_after: ss.rng(),
            });
            picks.push(turn);
        }
        keep(&text, &picks);
    }
    out
}

fn verdicts(engine: &impl RunsModel, texts: &[Text]) -> Vec<Vec<Option<Wrong>>> {
    let cfg = engine.model().cfg;
    let claims: Vec<(&Text, &Claim)> = texts
        .iter()
        .flat_map(|t| t.claims.iter().map(move |c| (t, c)))
        .collect();
    let mut bufs: Vec<Vec<u8>> = claims
        .iter()
        .map(|(t, c)| {
            let mut buf = vec![0u8; SessionLayout::new(&cfg, t.max_seq).expect("fits").len];
            let shape = SessionShape {
                max_seq: t.max_seq,
                part_layers: 0,
                max_new: c.max_new,
                repeat_q16: t.repeat_q16,
                repeat_window: t.repeat_window,
            };
            let sampling = Sampling {
                temp_q16: t.temp_q16,
                min_p_q16: t.min_p_q16,
                seed: 1,
            };
            Session::init_with(
                cfg,
                &mut buf,
                shape,
                &t.tokens[..c.from],
                sampling,
                &[0; 32],
            )
            .expect("a question")
            .set_rng(c.rng);
            buf
        })
        .collect();
    let mut model: Vec<Vec<Next>> = vec![vec![]; claims.len()];
    let mut slices: Vec<&mut [u8]> = bufs.iter_mut().map(|b| b.as_mut_slice()).collect();
    engine
        .run_picks(&mut slices, &mut |p| {
            if p.written {
                model[p.session].push(Next::Word(p.token))
            }
        })
        .expect("the engine runs these");
    let mut found = claims
        .iter()
        .zip(&mut bufs)
        .zip(&mut model)
        .map(|(((t, c), buf), model)| {
            let ss = Session::open(cfg, buf).expect("a session");
            model.push(Next::End(ss.done()));
            let words = t.tokens[c.from..c.from + c.len]
                .iter()
                .map(|&t| Next::Word(t));
            let claimed: Vec<Next> = words.chain([Next::End(c.ended)]).collect();
            match claimed.iter().zip(&*model).position(|(a, b)| a != b) {
                Some(word) => Some(Wrong::At {
                    word,
                    claimed: claimed[word],
                    model: model[word],
                }),
                None => (c.rng_after != ss.rng()).then(|| Wrong::Rng {
                    claimed: c.rng_after,
                    model: ss.rng(),
                }),
            }
        });
    texts
        .iter()
        .map(|t| {
            t.claims
                .iter()
                .map(|_| found.next().expect("one for each claim"))
                .collect()
        })
        .collect()
}

pub fn compare_reread(
    engine: &impl RunsModel,
    specs: &[Spec],
    every: bool,
    checked: &mut Checked,
) -> Result<(), Mismatch> {
    let model = engine.model();
    let written = answered(engine, specs);
    type Hear<'h> = &'h mut (dyn FnMut(usize, Pick) + Send);
    type Way<'w> = (
        &'w str,
        &'w dyn Fn(&[Text], Hear) -> Result<Reread, EngineError>,
    );
    let ways: [Way; 2] = [
        ("read again", &|texts, hear| engine.reread(texts, hear)),
        ("read again a layer at a time", &|texts, hear| {
            engine.reread_on_processor(texts, hear)
        }),
    ];
    let fail = |how: String, text: usize, turn: usize| {
        Err(Mismatch {
            how,
            session: written.session[text],
            turn,
            byte: None,
        })
    };
    for (name, way) in ways {
        let mut picks: Vec<Vec<Vec<Heard>>> = written
            .texts
            .iter()
            .map(|t| vec![vec![]; t.claims.len()])
            .collect();
        let got = way(&written.texts, &mut |claim, p| {
            picks[p.session][claim].push(heard(&p))
        })
        .expect("these texts can be read");
        for (i, (claims, (heard, want))) in got
            .claims
            .iter()
            .zip(picks.iter().zip(&written.picks))
            .enumerate()
        {
            if let Some(j) = claims.iter().position(Option::is_some) {
                return fail(format!("{name}: {:?}", claims[j]), i, j);
            }
            if let Some(j) = heard.iter().zip(want).position(|(a, b)| a != b) {
                return fail(
                    format!("{name}: the picks aren't the ones the writer reported"),
                    i,
                    j,
                );
            }
            checked.reread += claims.len();
        }
    }
    let altered = altered_texts(&written.texts, model.cfg.vocab as u32, every);
    for some in altered.chunks(ALTERED_AT_ONCE) {
        let texts: Vec<Text> = some.iter().map(|(_, _, t)| t.clone()).collect();
        let want = verdicts(engine, &texts);
        for (name, way) in ways {
            let got = way(&texts, &mut |_, _| {}).expect("these texts can be read");
            for ((i, j, text), (got, want)) in some.iter().zip(got.claims.iter().zip(&want)) {
                if got != want {
                    return fail(
                        format!("{name}: {got:?} against {want:?} for {text:?}"),
                        *i,
                        *j,
                    );
                }
                checked.altered += got[*j].is_some() as usize;
            }
        }
    }
    Ok(())
}

/// Altered texts read in one call.
pub(crate) const ALTERED_AT_ONCE: usize = 64;

/// The altered texts a check reads: for each text, its claims (`every`) or only its last, each
/// altered every way, or with only every `texts.len()`th way kept for each text. Each comes with
/// the index of the text and of the claim it alters.
pub(crate) fn altered_texts(texts: &[Text], vocab: u32, every: bool) -> Vec<(usize, usize, Text)> {
    let mut altered = vec![];
    for (i, text) in texts.iter().enumerate() {
        let last = text.claims.len().saturating_sub(1);
        let claims = if every {
            0..text.claims.len()
        } else {
            last..text.claims.len()
        };
        for j in claims {
            let ways = alterations(text, j, vocab).into_iter().enumerate();
            altered.extend(
                ways.filter(|(k, _)| every || k % texts.len() == i)
                    .map(|(_, t)| (i, j, t)),
            );
        }
    }
    altered
}

/// `text` with its claim `j` altered, one way in each.
fn alterations(text: &Text, j: usize, vocab: u32) -> Vec<Text> {
    let c = text.claims[j];
    // Only the conversation up to the end of this answer.
    let mut upto = text.clone();
    upto.claims.truncate(j + 1);
    let with = |f: &dyn Fn(&mut Text)| {
        let mut t = upto.clone();
        f(&mut t);
        t
    };
    let mut out = vec![
        with(&|t| t.claims[j].rng ^= 1 << 40),
        with(&|t| t.claims[j].rng_after ^= 1),
        with(&|t| t.claims[j].ended = c.ended % 3 + 1),
        with(&|t| t.claims[j].max_new += 1),
        with(&|t| t.temp_q16 = if t.temp_q16 == 0 { 1 << 16 } else { 0 }),
        with(&|t| t.repeat_q16 = if t.repeat_q16 == 0 { 2 << 16 } else { 0 }),
        with(&|t| t.repeat_window = 32),
    ];
    if c.max_new > 1 {
        out.push(with(&|t| t.claims[j].max_new -= 1));
    }
    if c.len > 0 {
        out.push(with(&|t| t.claims[j].len -= 1));
    }
    if c.from + c.len < text.tokens.len().min(text.max_seq) {
        // The next words of the conversation taken into the answer.
        out.push(with(&|t| t.claims[j].len += 1));
    }
    for word in [0, c.len / 2, c.len.saturating_sub(1)] {
        if word < c.len {
            out.push(with(&|t| {
                t.tokens[c.from + word] = (t.tokens[c.from + word] + 1) % vocab
            }));
        }
    }
    // A word of the question.
    if c.from > 1 {
        out.push(with(&|t| {
            t.tokens[c.from - 1] = (t.tokens[c.from - 1] + 1) % vocab
        }));
    }
    out
}

/// A deterministic spread of sessions for `model`: greedy and sampled, with and without the
/// repetition penalty and a token limit, a question of one token, one long enough to be read
/// over several rounds, one that fills its context, and turns appended and rewound.
pub fn specs(model: &Model, scale: usize) -> Vec<Spec> {
    let c = model.cfg;
    let mut seed = 0x5EED_u64 ^ c.vocab as u64;
    let mut word = move || loop {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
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
    let sampled = Sampling {
        temp_q16: 52429,
        min_p_q16: 3277,
        seed: 7,
    };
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
        Spec {
            prompt: with_bos(text(9)),
            max_seq: ctx,
            max_new: 3 * scale.max(1),
            sampling: sampled,
            repeat_q16: 81920,
            repeat_window: 64,
            turns: vec![Turn::Append(text(4), 4)],
        },
        // A question of one token.
        Spec {
            prompt: vec![c.bos],
            max_seq: ctx,
            max_new: 4,
            sampling: Sampling {
                seed: 99,
                ..sampled
            },
            repeat_q16: 0,
            repeat_window: 0,
            turns: vec![],
        },
        // A question longer than a round of 7, and long questions appended after it, in a context
        // of an odd length, so that the cache's rows don't start on whole words.
        Spec {
            prompt: with_bos(text(ctx / 2)),
            max_seq: ctx - 1,
            max_new: 2,
            sampling: Sampling::GREEDY,
            repeat_q16: 72090,
            repeat_window: 16,
            turns: vec![
                Turn::Append(text(ctx / 8), 2),
                Turn::Append(text(ctx / 8), 2),
            ],
        },
        // No limit in a small context: it stops at the end of its turn or when it's full.
        Spec {
            prompt: with_bos(text(3)),
            max_seq: 15,
            max_new: 0,
            sampling: Sampling { seed: 3, ..sampled },
            repeat_q16: 0,
            repeat_window: 0,
            turns: vec![Turn::Append(text(2), 0)],
        },
    ]
}
