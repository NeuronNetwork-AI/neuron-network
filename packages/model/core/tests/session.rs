//! Long-running sessions: a turn appended to a finished one continues exactly as a fresh
//! session over the whole text would, a cache kept in parts computes the same as one account,
//! and a token limit stops a turn where it should. Uses packages/model/weights (packages/model/scripts/fetch.sh); skipped if
//! they aren't there.
#![cfg(feature = "host")]

use neuron_llm_core::{
    forward::{step, Scratch, Step},
    host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer},
    layout::{Model, Sampling, Session, SessionLayout, SessionShape, DONE_EOS, DONE_LIMIT},
    matmul::Packed,
};

fn blob() -> Option<Vec<u8>> {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../weights");
    let ck = Checkpoint::parse(&std::fs::read(dir.join("stories260K.bin")).ok()?).unwrap();
    let tok =
        Tokenizer::parse(&std::fs::read(dir.join("tok512.bin")).ok()?, ck.shape.vocab).unwrap();
    Some(convert(&ck, &tok))
}

/// Runs a session until it stops; returns the tokens it wrote.
fn run(model: &Model, ss: &mut Session) -> Vec<u32> {
    let (ni, nb) = Scratch::sizes(&model.cfg, ss.max_seq());
    let (mut i32s, mut i8s) = (vec![0i32; ni], vec![0i8; nb]);
    let mut s = Scratch::new(&model.cfg, ss.max_seq(), &mut i32s, &mut i8s);
    let mut out = vec![];
    loop {
        match step(model, ss, &mut s, &mut Packed) {
            Step::Done => return out,
            Step::Token(t) => out.push(t),
            _ => {}
        }
    }
}

fn fresh(
    model: &Model,
    max_seq: usize,
    prompt: &[u32],
    max_new: usize,
) -> (Vec<u8>, Vec<u32>, u32) {
    let lay = SessionLayout::new(&model.cfg, max_seq).unwrap();
    let mut buf = vec![0u8; lay.len];
    let shape = SessionShape {
        max_seq,
        part_layers: 0,
        max_new,
        repeat_q16: 0,
        repeat_window: 0,
    };
    let mut ss = Session::init_with(
        model.cfg,
        &mut buf,
        shape,
        prompt,
        Sampling::GREEDY,
        &[0; 32],
    )
    .unwrap();
    let out = run(model, &mut ss);
    let done = ss.done();
    (buf, out, done)
}

#[test]
fn an_appended_turn_continues_like_one_session_over_the_whole_text() {
    let Some(blob) = blob() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let max_seq = 256;
    // Turn one: a 6-token limit (DONE_LIMIT), then a turn that runs to the end of a story.
    let p1: Vec<u32> = vec![1, 403, 407, 261];
    let (mut buf, t1, done) = fresh(&model, max_seq, &p1, 6);
    assert_eq!((t1.len(), done), (6, DONE_LIMIT));
    let more: Vec<u32> = vec![400, 261, 365];
    let t2 = {
        let mut ss = Session::open(model.cfg, &mut buf).unwrap();
        ss.append(&more, 0).unwrap();
        let t = run(&model, &mut ss);
        assert_eq!(ss.done(), DONE_EOS, "the story ends on its own");
        t
    };
    // The same text in one go: the prompt, turn one, the appended tokens.
    let whole: Vec<u32> = p1
        .iter()
        .copied()
        .chain(t1.iter().map(|&t| t))
        .chain(more.iter().copied())
        .collect();
    let (_, t2_fresh, _) = fresh(&model, max_seq, &whole, 0);
    assert_eq!(t2, t2_fresh);

    // After a turn that ended on its own, the next one starts after its last token.
    let next: Vec<u32> = vec![1, 403];
    let mut ss = Session::open(model.cfg, &mut buf).unwrap();
    ss.append(&next, 8).unwrap();
    let t3 = run(&model, &mut ss);
    assert_eq!((t3.len(), ss.done()), (8, DONE_LIMIT));
    let whole: Vec<u32> = whole
        .iter()
        .copied()
        .chain(t2.iter().map(|&t| t))
        .chain(next.iter().copied())
        .collect();
    let (_, t3_fresh, _) = fresh(&model, max_seq, &whole, 8);
    assert_eq!(t3, t3_fresh);
}

#[test]
fn append_needs_a_finished_turn_and_room() {
    let Some(blob) = blob() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let lay = SessionLayout::new(&model.cfg, 32).unwrap();
    let mut buf = vec![0u8; lay.len];
    let mut ss = Session::init(
        model.cfg,
        &mut buf,
        32,
        &[1, 403],
        Sampling::GREEDY,
        &[0; 32],
    )
    .unwrap();
    assert!(ss.append(&[261], 0).is_err(), "not while it's running");
    run(&model, &mut ss);
    assert!(ss.done() != 0);
    assert!(ss.append(&[261; 40], 0).is_err(), "no room");
}

/// The cache in parts: each "transaction" opens the session with only the part its next
/// layer needs, and the tokens match a session in one account.
#[test]
fn a_cache_in_parts_computes_the_same() {
    let Some(blob) = blob() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let c = model.cfg;
    assert_eq!(c.n_layers, 5);
    let max_seq = 128;
    let prompt: Vec<u32> = vec![1, 403, 407];
    let (_, want, _) = fresh(&model, max_seq, &prompt, 40);

    let pl = 2; // parts of layers 0-1, 2-3, 4
    let lay = SessionLayout::new(&c, max_seq).unwrap();
    assert_eq!(lay.n_kv_parts(&c, pl), 3);
    let mut head = vec![0u8; lay.head_len(pl)];
    let mut parts: Vec<Vec<u8>> = (0..3)
        .map(|j| vec![0xAA; lay.kv_part(&c, pl, j).1])
        .collect(); // stale bytes are harmless
    assert_eq!(lay.kv_part(&c, pl, 2).1, lay.kv_stride);
    let shape = SessionShape {
        max_seq,
        part_layers: pl,
        max_new: 40,
        repeat_q16: 0,
        repeat_window: 0,
    };
    Session::init_with(c, &mut head, shape, &prompt, Sampling::GREEDY, &[0; 32]).unwrap();
    let (ni, nb) = Scratch::sizes(&c, max_seq);
    let (mut i32s, mut i8s) = (vec![0i32; ni], vec![0i8; nb]);
    let mut got = vec![];
    loop {
        // Bring only the part the next unit needs (none for the classifier).
        let peek = Session::open_parts(c, &mut head, vec![]).unwrap();
        let (l, done) = (peek.layer(), peek.done());
        assert!(l >= c.n_layers || !peek.has_kv(l));
        drop(peek);
        if done != 0 {
            break;
        }
        let bring: Vec<(usize, &mut [u8])> = parts
            .iter_mut()
            .enumerate()
            .filter(|(j, _)| l < c.n_layers && *j == l / pl)
            .map(|(j, p)| (j, p.as_mut_slice()))
            .collect();
        let mut ss = Session::open_parts(c, &mut head, bring).unwrap();
        assert!(l >= c.n_layers || ss.has_kv(l));
        let mut s = Scratch::new(&c, max_seq, &mut i32s, &mut i8s);
        if let Step::Token(t) = step(&model, &mut ss, &mut s, &mut Packed) {
            got.push(t);
        }
    }
    assert_eq!(got, want);
}

#[test]
fn cache_parts_are_checked() {
    let Some(blob) = blob() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let c = model.cfg;
    let lay = SessionLayout::new(&c, 64).unwrap();
    let mut head = vec![0u8; lay.head_len(2)];
    Session::init_with(
        c,
        &mut head,
        SessionShape {
            max_seq: 64,
            part_layers: 2,
            max_new: 0,
            repeat_q16: 0,
            repeat_window: 0,
        },
        &[1],
        Sampling::GREEDY,
        &[0; 32],
    )
    .unwrap();
    let mut a = vec![0u8; lay.kv_part(&c, 2, 0).1];
    let mut b = vec![0u8; lay.kv_part(&c, 2, 0).1];
    let mut short = vec![0u8; lay.kv_part(&c, 2, 2).1];
    assert!(
        Session::open_parts(c, &mut head, vec![(0, &mut a[..]), (0, &mut b[..])]).is_err(),
        "the same part twice"
    );
    assert!(
        Session::open_parts(c, &mut head, vec![(3, &mut a[..])]).is_err(),
        "no part 3"
    );
    assert!(
        Session::open_parts(c, &mut head, vec![(0, &mut short[..])]).is_err(),
        "wrong size"
    );
    assert!(
        Session::open(c, &mut vec![0u8; lay.len][..]).is_err(),
        "not a session"
    );
}

/// Rewinding to an earlier token and appending again computes what a fresh session over that
/// text would: a retried turn, or a new chapter after a prompt that is kept.
#[test]
fn a_rewound_session_continues_like_a_fresh_one() {
    let Some(blob) = blob() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let max_seq = 256;
    let p1: Vec<u32> = vec![1, 403, 407, 261];
    let (mut buf, t1, _) = fresh(&model, max_seq, &p1, 12);
    let mut ss = Session::open(model.cfg, &mut buf).unwrap();
    assert!(
        ss.rewind(p1.len() + t1.len() + 1).is_err(),
        "the last token isn't through the layers yet"
    );
    // Keep the prompt and the first three tokens of the turn, then a new turn.
    ss.rewind(p1.len() + 3).unwrap();
    assert!(ss.rewind(0).is_err());
    let more: Vec<u32> = vec![400, 261];
    ss.append(&more, 10).unwrap();
    let t2 = run(&model, &mut ss);
    let whole: Vec<u32> = p1
        .iter()
        .copied()
        .chain(t1[..3].iter().map(|&t| t))
        .chain(more.iter().copied())
        .collect();
    assert_eq!(t2, fresh(&model, max_seq, &whole, 10).1);
    // Back to the prompt alone.
    ss.rewind(p1.len()).unwrap();
    ss.append(&more, 10).unwrap();
    let t3 = run(&model, &mut ss);
    let whole: Vec<u32> = p1.iter().copied().chain(more.iter().copied()).collect();
    assert_eq!(t3, fresh(&model, max_seq, &whole, 10).1);
}

/// The repetition penalty steers greedy decoding off what it just wrote: fewer repeated
/// tokens in the same length of text, and 1.0 changes nothing.
#[test]
fn the_repetition_penalty_breaks_loops() {
    let Some(blob) = blob() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let max_seq = 200;
    let lay = SessionLayout::new(&model.cfg, max_seq).unwrap();
    let run_with = |repeat_q16: u32| {
        let mut buf = vec![0u8; lay.len];
        let shape = SessionShape {
            max_seq,
            part_layers: 0,
            max_new: 150,
            repeat_q16,
            repeat_window: 64,
        };
        let mut ss = Session::init_with(
            model.cfg,
            &mut buf,
            shape,
            &[1, 403],
            Sampling::GREEDY,
            &[0; 32],
        )
        .unwrap();
        run(&model, &mut ss)
    };
    // Share of tokens that already appeared in the 64 before them.
    let repeats = |t: &[u32]| {
        (1..t.len())
            .filter(|&i| t[i.saturating_sub(64)..i].contains(&t[i]))
            .count() as f64
            / t.len() as f64
    };
    let (plain, same, penalized) = (run_with(0), run_with(1 << 16), run_with(85197));
    assert_eq!(plain, same, "a penalty of 1.0 is none");
    assert_ne!(plain, penalized);
    assert!(
        repeats(&penalized) < repeats(&plain),
        "{} vs {}",
        repeats(&penalized),
        repeats(&plain)
    );
}

/// A classifier run a piece at a time, its scores kept in the session until the last piece
/// picks (Qwen3's way), writes the same tokens as one run in a single unit: greedy, sampled, and
/// with the repetition penalty.
#[test]
fn a_classifier_in_pieces_picks_the_same_tokens() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../weights");
    let Ok(ck_bytes) = std::fs::read(dir.join("stories260K.bin")) else {
        return;
    };
    let ck = Checkpoint::parse(&ck_bytes).unwrap();
    let tok = Tokenizer::parse(
        &std::fs::read(dir.join("tok512.bin")).unwrap(),
        ck.shape.vocab,
    )
    .unwrap();
    // Five blocks of 104 columns: one unit, then two blocks a piece (three pieces).
    let whole = neuron_llm_core::host::convert::convert_with(&ck, &tok, Some(104));
    let mut pieces = whole.clone();
    pieces[60..64].copy_from_slice(&2u32.to_le_bytes());
    let (a, b) = (
        Model::parse(&whole).unwrap(),
        Model::parse(&pieces).unwrap(),
    );
    assert_eq!(
        (a.cfg.logits_in_session(), a.cfg.classifier_units()),
        (false, 1)
    );
    assert_eq!(
        (b.cfg.logits_in_session(), b.cfg.classifier_units()),
        (true, 3)
    );
    let max_seq = 200;
    let go = |model: &Model, sampling: Sampling, repeat_q16: u32| -> (Vec<u32>, usize) {
        let lay = SessionLayout::new(&model.cfg, max_seq).unwrap();
        let mut buf = vec![0u8; lay.len];
        let shape = SessionShape {
            max_seq,
            part_layers: 0,
            max_new: 0,
            repeat_q16,
            repeat_window: 32,
        };
        let mut ss = Session::init_with(
            model.cfg,
            &mut buf,
            shape,
            &[1, 403, 407],
            sampling,
            &[0; 32],
        )
        .unwrap();
        let (ni, nb) = Scratch::sizes(&model.cfg, max_seq);
        let (mut i32s, mut i8s) = (vec![0i32; ni], vec![0i8; nb]);
        let mut s = Scratch::new(&model.cfg, max_seq, &mut i32s, &mut i8s);
        let (mut out, mut logits) = (vec![], 0);
        loop {
            match step(model, &mut ss, &mut s, &mut Packed) {
                Step::Done => return (out, logits),
                Step::Token(t) => out.push(t),
                Step::Logits => logits += 1,
                _ => {}
            }
        }
    };
    for (sampling, repeat) in [
        (Sampling::GREEDY, 0),
        (
            Sampling {
                temp_q16: 52_429,
                min_p_q16: 6_554,
                seed: 3,
            },
            0,
        ),
        (
            Sampling {
                temp_q16: 52_429,
                min_p_q16: 6_554,
                seed: 4,
            },
            72_090,
        ),
    ] {
        let (one, none) = go(&a, sampling, repeat);
        let (three, two_each) = go(&b, sampling, repeat);
        assert!(one.len() > 20, "{one:?}");
        assert_eq!(one, three, "{sampling:?} repeat {repeat}");
        assert_eq!((none, two_each), (0, 2 * (three.len() + 1)));
    }
}
