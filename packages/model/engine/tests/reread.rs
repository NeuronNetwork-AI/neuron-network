//! An answer is checked by reading it in one pass (see `reread`). `check::compare_reread` holds
//! that check to writing the answer again, on the answers of `check::specs` and on altered ones,
//! and tests/identity.rs runs it with the rest. Here are the things it leaves out: long answers,
//! changed weights, texts that can't be read, and cards. Uses the small story models in
//! packages/model/weights (packages/model/scripts/fetch.sh); skipped if they aren't there.

use neuron_llm_core::{
    host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer},
    layout::{Model, Sampling, DONE_EOS},
};
use neuron_llm_engine::{
    check::{answered, Answered, Spec, Turn},
    reread_by_layer, Engine, EngineError, Next, Options, Text, Wrong,
};

fn stories260k() -> Option<Vec<u8>> {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../weights");
    let ck = Checkpoint::parse(&std::fs::read(dir.join("stories260K.bin")).ok()?).unwrap();
    let tok =
        Tokenizer::parse(&std::fs::read(dir.join("tok512.bin")).ok()?, ck.shape.vocab).unwrap();
    Some(convert(&ck, &tok))
}

/// Conversations of a few long turns, greedy and sampled, with and without the penalty.
fn long(model: &Model) -> Vec<Spec> {
    let c = model.cfg;
    let word = |i: usize| (3 + i * 7919 % (c.vocab - 3)) as u32;
    (0..6)
        .map(|i| Spec {
            prompt: [c.bos].into_iter().chain((0..10 + i).map(word)).collect(),
            max_seq: 300,
            max_new: 70,
            sampling: if i % 2 == 0 {
                Sampling::GREEDY
            } else {
                Sampling {
                    temp_q16: 58_982,
                    min_p_q16: 3_277,
                    seed: 40 + i as u64,
                }
            },
            repeat_q16: if i % 3 == 0 { 75_000 } else { 0 },
            repeat_window: 48,
            turns: vec![
                Turn::Append((20..29).map(word).collect(), 80),
                Turn::Append((40 + i..50).map(word).collect(), 60),
            ],
        })
        .collect()
}

fn written(model: &Model) -> Answered {
    let out = answered(
        &Engine::new(model, Options::default()).unwrap(),
        &long(model),
    );
    let words: usize = out
        .texts
        .iter()
        .flat_map(|t| &t.claims)
        .map(|c| c.len)
        .sum();
    assert!(words > 500, "{words} words to check");
    out
}

/// Every engine and round size finds the same thing in `texts`.
fn all_ways(model: &Model, texts: &[Text]) -> Vec<Vec<Option<Wrong>>> {
    let by_layer = reread_by_layer(model, texts, Options::default(), |_, _| {}).unwrap();
    for max_rows in [1, 7, 64, 4096] {
        let opts = Options { max_rows };
        assert_eq!(
            reread_by_layer(model, texts, opts, |_, _| {}).unwrap(),
            by_layer,
            "a layer at a time, rounds of {max_rows}"
        );
        assert_eq!(
            Engine::new(model, opts)
                .unwrap()
                .reread(texts, |_, _| {})
                .unwrap(),
            by_layer,
            "rounds of {max_rows}"
        );
    }
    by_layer.claims
}

#[test]
fn long_answers_pass_and_any_changed_word_is_found() {
    let Some(blob) = stories260k() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let out = written(&model);
    assert!(all_ways(&model, &out.texts)
        .iter()
        .flatten()
        .all(Option::is_none));
    // One word changed in each answer, anywhere in it: it is found exactly there, and the
    // answers before it still pass.
    for step in [0, 13, 29, 57] {
        let mut bad = out.texts.clone();
        let mut at = vec![];
        for t in &mut bad {
            let claims = t.claims.len();
            let j = step % claims;
            let c = t.claims[j];
            let word = step.min(c.len - 1);
            let w = &mut t.tokens[c.from + word];
            *w = if *w == 100 { 101 } else { 100 };
            at.push((j, word, *w));
        }
        for (claims, (j, word, w)) in all_ways(&model, &bad).iter().zip(at) {
            assert!(claims[..j].iter().all(Option::is_none), "{claims:?}");
            assert!(
                matches!(claims[j], Some(Wrong::At { word: k, claimed: Next::Word(t), .. }) if k == word && t == w),
                "{claims:?} for word {word}"
            );
        }
    }
}

/// Another model, or the same one with a weight changed, doesn't write these answers.
#[test]
fn changed_weights_are_found() {
    let Some(blob) = stories260k() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let out = written(&model);
    let lay = &model.lay;
    for l in 0..model.cfg.n_layers {
        for mat in [
            lay.layer.wq,
            lay.layer.wv,
            lay.layer.wo,
            lay.layer.w1,
            lay.layer.w2,
        ] {
            let mut other = blob.clone();
            let at = lay.layer_base(l) + mat.w;
            // A run of weights turned over, and their column sums with them, as a converter
            // that got them wrong would leave them.
            for w in &mut other[at..at + mat.n] {
                *w = (*w as i8).saturating_neg() as u8;
            }
            let other = Model::parse(&other).unwrap();
            let mut heard = 0;
            let mut same = 0;
            let found = reread_by_layer(&other, &out.texts, Options::default(), |claim, p| {
                let picks = &out.picks[p.session][claim];
                let c = out.texts[p.session].claims[claim];
                heard += 1;
                same += (picks[p.pos + 1 - c.from].3 == p.residual) as usize;
            })
            .unwrap();
            // Words may come out the same here and there. What they came from hardly ever does,
            // and that is what the fingerprint is made of.
            assert!(same * 10 < heard, "layer {l}: {same} of {heard} residuals");
            assert!(!found.all_right(), "layer {l}");
        }
    }
}

#[test]
fn texts_that_cannot_be_read_are_refused() {
    let Some(blob) = stories260k() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let good = written(&model).texts;
    let engine = Engine::new(&model, Options::default()).unwrap();
    let bad: [&dyn Fn(&mut Text); 9] = [
        &|t| t.tokens[3] = model.cfg.vocab as u32,
        &|t| t.max_seq = t.tokens.len() - 1,
        &|t| t.max_seq = model.cfg.seq_len + 1,
        &|t| t.min_p_q16 = (1 << 16) + 1,
        &|t| t.repeat_window = 1 << 20,
        &|t| t.claims[0].from = 0,
        &|t| t.claims[1].from = t.claims[0].from,
        &|t| t.claims[2].len = t.tokens.len(),
        &|t| t.claims[2].from = usize::MAX,
    ];
    for (i, f) in bad.iter().enumerate() {
        let mut texts = good.clone();
        f(&mut texts[2]);
        assert_eq!(
            engine.reread(&texts, |_, _| {}),
            Err(EngineError::BadSession(2)),
            "way {i}"
        );
        assert_eq!(
            reread_by_layer(&model, &texts, Options::default(), |_, _| {}),
            Err(EngineError::BadSession(2)),
            "way {i}"
        );
    }
    // Nothing to check is fine, and so is a text with no answers.
    assert_eq!(engine.reread(&[], |_, _| {}).unwrap().positions, 0);
    let quiet = Text {
        claims: vec![],
        ..good[0].clone()
    };
    let found = engine.reread(&[quiet, good[1].clone()], |_, _| {}).unwrap();
    assert!(found.claims[0].is_empty() && found.all_right() && found.picks > 0);
    // An answer of no words: the model has to end the turn at once, and here it doesn't.
    let mut none = good[0].clone();
    none.claims.truncate(1);
    none.claims[0].len = 0;
    none.claims[0].ended = DONE_EOS;
    let found = engine.reread(&[none], |_, _| {}).unwrap();
    assert!(
        matches!(
            found.claims[0][0],
            Some(Wrong::At {
                word: 0,
                claimed: Next::End(DONE_EOS),
                model: Next::Word(_)
            })
        ),
        "{found:?}"
    );
}

/// The same on this machine's card, and on the model split over it three ways.
#[cfg(feature = "gpu")]
#[test]
fn cards_find_the_same() {
    use neuron_llm_engine::gpu;
    let Some(blob) = stories260k() else {
        return eprintln!("no weights; skipped");
    };
    let Some(&card) = gpu::usable(&gpu::cards()).first() else {
        return eprintln!("no GPU the engine can use; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let mut texts = written(&model).texts;
    for (i, t) in texts.clone().iter().enumerate() {
        let mut bad = t.clone();
        let c = bad.claims[i % 3];
        bad.tokens[c.from + i % c.len] ^= 1;
        bad.claims[(i + 1) % 3].rng_after ^= 8;
        texts.push(bad);
    }
    let mut want_picks = vec![];
    let want = reread_by_layer(&model, &texts, Options::default(), |c, p| {
        want_picks.push((c, p.session, p.pos, p.token, p.written, p.residual.to_vec()))
    })
    .unwrap();
    assert!(!want.all_right());
    for (cards, max_rows) in [(1, 256), (1, 50), (1, 3), (3, 256)] {
        let engine = Engine::new_split(&model, Options { max_rows }, &vec![card; cards]).unwrap();
        let mut picks = vec![];
        let got = engine
            .reread(&texts, |c, p| {
                picks.push((c, p.session, p.pos, p.token, p.written, p.residual.to_vec()))
            })
            .unwrap();
        assert_eq!(got, want, "{cards} cards, rounds of {max_rows}");
        assert!(
            picks == want_picks,
            "the picks differ on {cards} cards, rounds of {max_rows}"
        );
        // The card goes on to write, as a node's does between checks.
        assert_eq!(answered(&engine, &long(&model)).texts, texts[..6]);
    }
}
