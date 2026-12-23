//! Sessions spread over several engines (see `pool`), on stories260K (packages/model/scripts/fetch.sh; skipped
//! without it). Processor engines stand in for cards where a machine has none. Built with
//! `--features gpu`, the machine's own card is opened twice, so that two cards' worth of work
//! runs at the same time, and beside a processor engine, so that two kinds of hardware share
//! one set of sessions.

use neuron_llm_core::{
    host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer},
    layout::{Model, Sampling, Session},
};
use neuron_llm_engine::{
    check::{answered, compare_pool, new_session, specs, step_run, Spec},
    reread_by_layer, Engine, EngineError, Options, Pool, Reread, Text,
};

fn stories260k() -> Option<Vec<u8>> {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../weights");
    let ck = Checkpoint::parse(&std::fs::read(dir.join("stories260K.bin")).ok()?).unwrap();
    let tok =
        Tokenizer::parse(&std::fs::read(dir.join("tok512.bin")).ok()?, ck.shape.vocab).unwrap();
    Some(convert(&ck, &tok))
}

/// `n` sampled sessions of different lengths.
fn many(model: &Model, n: usize) -> Vec<Spec> {
    let sampling = |i: usize| Sampling {
        temp_q16: 60000,
        min_p_q16: 2000,
        seed: 100 + i as u64,
    };
    (0..n)
        .map(|i| Spec {
            prompt: std::iter::once(model.cfg.bos)
                .chain((0..i % 7).map(|t| 300 + t as u32))
                .collect(),
            max_seq: 96,
            max_new: 8 + (i * 13) % 60,
            sampling: sampling(i),
            repeat_q16: 0,
            repeat_window: 0,
            turns: vec![],
        })
        .collect()
}

/// What each session of `specs` ends as, and its tokens, one unit at a time.
fn steps(model: &Model, specs: &[Spec]) -> (Vec<Vec<u8>>, Vec<Vec<u32>>) {
    specs
        .iter()
        .map(|s| {
            let mut buf = new_session(model, s);
            let tokens = step_run(model, &mut buf);
            (buf, tokens)
        })
        .unzip()
}

/// Runs `specs` over the pool and holds every byte and token to the Step path's.
fn spread(pool: &Pool, model: &Model, specs: &[Spec], mut each: impl FnMut(usize) + Send) {
    let (want, want_tokens) = steps(model, specs);
    let mut bufs: Vec<Vec<u8>> = specs.iter().map(|s| new_session(model, s)).collect();
    let mut tokens = vec![vec![]; specs.len()];
    let mut written = 0;
    let mut slices: Vec<&mut [u8]> = bufs.iter_mut().map(|b| b.as_mut_slice()).collect();
    let stats = pool
        .run_with(&mut slices, |s, t| {
            tokens[s].push(t);
            written += 1;
            each(written);
        })
        .unwrap();
    assert_eq!(tokens, want_tokens);
    assert!(bufs == want, "a session's bytes differ");
    assert!(stats.written >= written);
}

#[test]
fn processor_engines_share_the_sessions() {
    let Some(blob) = stories260k() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let engine = || Engine::new(&model, Options::default()).unwrap();
    let pool = Pool::new(vec![engine(), engine(), engine()], 4);
    compare_pool(&pool, &specs(&model, 2)).unwrap_or_else(|m| panic!("{m:?}"));
    spread(&pool, &model, &many(&model, 25), |_| {});
    assert_eq!((pool.working(), pool.lost().len()), (3, 0));
}

/// Callers with queues of their own get a card each, and wait when there is none.
#[test]
fn batches_from_several_callers_wait_for_a_free_engine() {
    let Some(blob) = stories260k() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let pool = Pool::new(
        (0..2)
            .map(|_| Engine::new(&model, Options::default()).unwrap())
            .collect(),
        16,
    );
    let specs = many(&model, 24);
    let (want, _) = steps(&model, &specs);
    let mut bufs: Vec<Vec<u8>> = specs.iter().map(|s| new_session(&model, s)).collect();
    std::thread::scope(|scope| {
        for group in bufs.chunks_mut(4) {
            let pool = &pool;
            scope.spawn(move || {
                let mut slices: Vec<&mut [u8]> =
                    group.iter_mut().map(|b| b.as_mut_slice()).collect();
                pool.run_on_one(&mut slices, |_| {}).unwrap();
            });
        }
    });
    assert!(bufs == want);
}

/// A pick as a check reports it: the claim, the text, the position, the token, whether it was
/// written, and the residual.
type Read = (usize, usize, usize, u32, bool, Vec<i32>);

/// The answers of `n` sessions as texts, then the same texts with a word changed in each, and
/// what reading them a layer at a time finds and reports.
fn texts_to_read(model: &Model, n: usize) -> (Vec<Text>, Reread, Vec<Read>) {
    let engine = Engine::new(model, Options::default()).unwrap();
    let mut texts = answered(&engine, &many(model, n)).texts;
    for (i, t) in texts.clone().into_iter().enumerate() {
        let mut bad = t;
        let c = bad.claims[0];
        bad.tokens[c.from + i % c.len] ^= 1;
        texts.push(bad);
    }
    let mut picks = vec![];
    let want = reread_by_layer(model, &texts, Options::default(), |c, p| {
        picks.push((c, p.session, p.pos, p.token, p.written, p.residual.to_vec()))
    })
    .unwrap();
    assert!(want.claims[..n].iter().flatten().all(Option::is_none));
    assert!(want.claims[n..].iter().flatten().all(Option::is_some));
    (texts, want, picks)
}

/// A pool reads answers again as one engine does, while its other engines write.
#[test]
fn a_pool_reads_answers_again_beside_its_writing() {
    let Some(blob) = stories260k() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let (texts, want, want_picks) = texts_to_read(&model, 12);
    let pool = Pool::new(
        (0..2)
            .map(|_| Engine::new(&model, Options::default()).unwrap())
            .collect(),
        8,
    );
    std::thread::scope(|scope| {
        let writing = scope.spawn(|| spread(&pool, &model, &many(&model, 20), |_| {}));
        for _ in 0..3 {
            let mut picks = vec![];
            let got = pool
                .reread(&texts, |c, p| {
                    picks.push((c, p.session, p.pos, p.token, p.written, p.residual.to_vec()))
                })
                .unwrap();
            assert_eq!(got, want);
            assert!(picks == want_picks, "the picks a check reports");
        }
        writing.join().unwrap();
    });
    // A check isn't a run: only the sessions written count.
    assert_eq!(pool.ran().iter().sum::<u64>(), 20);
    let mut bad = texts[0].clone();
    bad.max_seq = model.cfg.seq_len + 1;
    assert_eq!(
        pool.reread(&[texts[1].clone(), bad], |_, _| {})
            .unwrap_err(),
        EngineError::BadSession(1)
    );
}

/// A check can be kept off the engine that wrote the answer.
#[test]
fn a_check_is_read_on_an_engine_other_than_the_one_named() {
    let Some(blob) = stories260k() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let (texts, want, _) = texts_to_read(&model, 4);
    let pool = Pool::new(
        (0..2)
            .map(|_| Engine::new(&model, Options::default()).unwrap())
            .collect(),
        8,
    );
    for avoid in [0, 1] {
        let (card, got) = pool
            .reread_avoiding(Some(avoid), &texts, |_, _| {})
            .unwrap();
        assert_eq!((card, &got), (1 - avoid, &want));
    }
    let (card, got) = pool.reread_avoiding(None, &texts, |_, _| {}).unwrap();
    assert_eq!((card, &got), (0, &want));

    pool.retire(1, "lost in a test");
    let err = pool
        .reread_avoiding(Some(0), &texts, |_, _| {})
        .unwrap_err();
    assert!(
        matches!(&err, EngineError::Gpu(e) if e.starts_with("no other card works")),
        "{err:?}"
    );
    let (card, _) = pool.reread_avoiding(Some(1), &texts, |_, _| {}).unwrap();
    assert_eq!(card, 0);

    pool.retire(0, "lost in a test");
    let err = pool
        .reread_avoiding(Some(0), &texts, |_, _| {})
        .unwrap_err();
    assert!(
        matches!(&err, EngineError::Gpu(e) if e.starts_with("every card has failed")),
        "{err:?}"
    );
}

/// A write on one engine says which engine ran it.
#[test]
fn a_write_on_one_engine_says_which_engine_ran_it() {
    let Some(blob) = stories260k() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let pool = Pool::new(
        (0..2)
            .map(|_| Engine::new(&model, Options::default()).unwrap())
            .collect(),
        8,
    );
    pool.retire(0, "lost in a test");
    let mut sessions: Vec<Vec<u8>> = many(&model, 2)
        .iter()
        .map(|spec| new_session(&model, spec))
        .collect();
    let mut each: Vec<&mut [u8]> = sessions.iter_mut().map(|s| s.as_mut_slice()).collect();
    let (card, _) = pool.write_on_one(&mut each, |_| {}).unwrap();
    assert_eq!(card, 1);
    assert_eq!(pool.ran(), [0, 2]);
}

/// A session that isn't one is named by its place in the caller's list, whichever engine met it.
#[test]
fn a_bad_session_is_named_by_its_place() {
    let Some(blob) = stories260k() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let pool = Pool::new(
        (0..2)
            .map(|_| Engine::new(&model, Options::default()).unwrap())
            .collect(),
        2,
    );
    let mut bufs: Vec<Vec<u8>> = many(&model, 7)
        .iter()
        .map(|s| new_session(&model, s))
        .collect();
    // Part way through a position's layers: only the Step path can finish it.
    Session::open(model.cfg, &mut bufs[5]).unwrap().set_layer(1);
    let mut slices: Vec<&mut [u8]> = bufs.iter_mut().map(|b| b.as_mut_slice()).collect();
    assert_eq!(
        pool.run_with(&mut slices, |_, _| {}),
        Err(EngineError::MidPosition(5))
    );
    let mut junk = vec![0u8; 64];
    slices[3] = &mut junk;
    assert_eq!(
        pool.run_with(&mut slices, |_, _| {}),
        Err(EngineError::BadSession(3))
    );
}

#[cfg(feature = "gpu")]
mod cards {
    use super::*;
    use neuron_llm_engine::{
        check::compare_by,
        gpu,
        pool::{open, places_here, Place},
    };

    /// The first card the engine can use, if this machine has one.
    fn card() -> Option<usize> {
        let cards = gpu::cards();
        let usable = gpu::usable(&cards);
        if usable.is_empty() {
            eprintln!("no GPU the engine can use; skipped");
        }
        usable.first().copied()
    }

    #[test]
    fn two_engines_on_cards_and_one_on_the_processor_agree() {
        let Some(blob) = stories260k() else {
            return eprintln!("no weights; skipped");
        };
        let Some(c) = card() else { return };
        let model = Model::parse(&blob).unwrap();
        let (mut engines, failed) = open(
            &model,
            Options::default(),
            &[Place::Cards(vec![c]), Place::Cards(vec![c])],
        );
        assert_eq!((engines.len(), &failed), (2, &vec![]));
        engines.push(Engine::new(&model, Options::default()).unwrap());
        let pool = Pool::new(engines, 4);
        compare_pool(&pool, &specs(&model, 2)).unwrap_or_else(|m| panic!("{m:?}"));
        spread(&pool, &model, &many(&model, 25), |_| {});
    }

    /// A card fails with sessions half written. They finish on the other card with the bytes
    /// they would have had, and no word is reported twice.
    #[test]
    fn a_card_that_fails_hands_its_sessions_to_another() {
        let Some(blob) = stories260k() else {
            return eprintln!("no weights; skipped");
        };
        let Some(c) = card() else { return };
        let model = Model::parse(&blob).unwrap();
        let (engines, _) = open(
            &model,
            Options::default(),
            &[Place::Cards(vec![c]), Place::Cards(vec![c])],
        );
        let pool = Pool::new(engines, 4);
        spread(&pool, &model, &many(&model, 20), |written| {
            if written == 30 {
                pool.engines()[0].lose_card();
            }
        });
        assert_eq!(pool.working(), 1);
        let lost = pool.lost();
        assert_eq!((lost.len(), lost[0].0), (1, 0), "{lost:?}");
        // The pool goes on with the card it has, and says so when that fails too.
        spread(&pool, &model, &many(&model, 5), |_| {});
        pool.engines()[1].lose_card();
        let mut buf = new_session(&model, &many(&model, 1)[0]);
        let err = pool.run_with(&mut [&mut buf[..]], |_, _| {}).unwrap_err();
        assert!(
            matches!(&err, EngineError::Gpu(e) if e.starts_with("every card has failed")),
            "{err:?}"
        );
    }

    /// A card fails while it reads answers again. The other card reads them from the start, and
    /// the caller hears every pick once.
    #[test]
    fn a_card_that_fails_hands_its_reading_to_another() {
        let Some(blob) = stories260k() else {
            return eprintln!("no weights; skipped");
        };
        let Some(c) = card() else { return };
        let model = Model::parse(&blob).unwrap();
        let (texts, want, want_picks) = texts_to_read(&model, 12);
        let (engines, _) = open(
            &model,
            Options::default(),
            &[Place::Cards(vec![c]), Place::Cards(vec![c])],
        );
        let pool = Pool::new(engines, 4);
        let mut picks = vec![];
        let got = pool
            .reread(&texts, |c, p| {
                picks.push((c, p.session, p.pos, p.token, p.written, p.residual.to_vec()));
                if picks.len() == 30 {
                    pool.engines()[0].lose_card();
                }
            })
            .unwrap();
        assert_eq!(got, want);
        assert!(picks == want_picks, "the picks a check reports");
        let lost = pool.lost();
        assert_eq!((lost.len(), lost[0].0), (1, 0), "{lost:?}");
        pool.engines()[1].lose_card();
        let err = pool.reread(&texts, |_, _| {}).unwrap_err();
        assert!(
            matches!(&err, EngineError::Gpu(e) if e.starts_with("every card has failed")),
            "{err:?}"
        );
    }

    /// The model in two, three and five stretches of layers (it has five), held to the Step path
    /// in every way the whole engine is, then two split copies sharing sessions with one of
    /// them failing.
    #[test]
    fn a_model_split_over_cards_matches_the_step_path() {
        let Some(blob) = stories260k() else {
            return eprintln!("no weights; skipped");
        };
        let Some(c) = card() else { return };
        let model = Model::parse(&blob).unwrap();
        for k in [2, 3, 5] {
            compare_by(&model, &specs(&model, 2), |opts| {
                Engine::new_split(&model, opts, &vec![c; k]).unwrap()
            })
            .unwrap_or_else(|m| panic!("over {k} cards: {m:?}"));
        }
        assert!(
            matches!(
                Engine::new_split(&model, Options::default(), &[c; 6]),
                Err(EngineError::Gpu(_))
            ),
            "more cards than layers"
        );
        let (engines, failed) = open(
            &model,
            Options::default(),
            &[Place::Cards(vec![c, c]), Place::Cards(vec![c, c, c])],
        );
        assert!(failed.is_empty(), "{failed:?}");
        let pool = Pool::new(engines, 4);
        spread(&pool, &model, &many(&model, 20), |written| {
            if written == 30 {
                pool.engines()[1].lose_card();
            }
        });
        assert_eq!(pool.working(), 1);
    }

    #[test]
    fn a_card_that_is_not_there_is_reported() {
        let Some(blob) = stories260k() else {
            return eprintln!("no weights; skipped");
        };
        let model = Model::parse(&blob).unwrap();
        let (engines, failed) = open(&model, Options::default(), &[Place::Cards(vec![99])]);
        assert!(engines.is_empty());
        assert!(
            failed.len() == 1
                && failed[0].0 == Place::Cards(vec![99])
                && failed[0].1.starts_with("no GPU 99"),
            "{failed:?}"
        );
        assert!(places_here("99").unwrap_err().starts_with("no card 99"));
    }
}
