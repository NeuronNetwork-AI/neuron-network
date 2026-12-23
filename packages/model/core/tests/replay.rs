//! `host::replay`: a session run again from the model's bytes gives the run the program does,
//! can stop part way, and can be written in the cache order of the first story's account.
//! Uses packages/model/weights (packages/model/scripts/fetch.sh); skipped if they aren't there.

use neuron_llm_core::{
    host::{
        convert::convert,
        generate_int,
        llama2c::Checkpoint,
        replay::{cache_by_kind, replay},
        tokenizer::Tokenizer,
    },
    layout::{Model, Sampling, Session},
    matmul::Reference,
};

fn blob() -> Option<Vec<u8>> {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../weights");
    let ck_bytes = std::fs::read(dir.join("stories260K.bin")).ok()?;
    let tok_bytes = std::fs::read(dir.join("tok512.bin")).ok()?;
    let ck = Checkpoint::parse(&ck_bytes).expect("checkpoint");
    let tok = Tokenizer::parse(&tok_bytes, ck.shape.vocab).expect("tokenizer");
    Some(convert(&ck, &tok))
}

#[test]
fn a_replay_is_the_run_the_program_does() {
    let Some(blob) = blob() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let prompt = [model.cfg.bos, 403, 407, 261, 378];
    let r = replay(&blob, &[7; 32], 48, &prompt, Sampling::GREEDY, None).unwrap();
    // The same tokens and the same number of units as the host's reference run.
    let want = generate_int(&blob, &prompt, 48, Sampling::GREEDY, &mut Reference);
    assert_eq!(r.tokens, want.tokens);
    assert_eq!(r.trace.len(), want.units);
    assert_eq!(r.done, want.done);
    // One letter a unit: five layers, then the end of the position.
    assert!(r.trace.starts_with("LLLLLPLLLLLP"));
    assert_eq!(r.trace.matches('T').count(), r.tokens.len());
    assert_eq!(r.trace.matches('P').count(), prompt.len() - 1);
    assert_eq!(r.pieces.len(), r.tokens.len());
    // The session keeps the model's address and every token.
    assert_eq!(Session::tag(&r.session), Some(&[7u8; 32][..]));
    assert_eq!(r.n_tokens, prompt.len() + r.tokens.len());
    assert_eq!(r.session.len(), r.layout.len);
}

#[test]
fn a_replay_can_stop_part_way_and_is_the_start_of_the_whole_run() {
    let Some(blob) = blob() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let prompt = [model.cfg.bos, 403, 407, 261, 378];
    let whole = replay(&blob, &[7; 32], 48, &prompt, Sampling::GREEDY, None).unwrap();
    let part = replay(&blob, &[7; 32], 48, &prompt, Sampling::GREEDY, Some(40)).unwrap();
    assert_eq!(part.trace.len(), 40);
    assert_eq!(part.trace, whole.trace[..40]);
    assert_eq!(part.done, 0);
    assert_eq!(part.tokens, whole.tokens[..part.tokens.len()]);
    assert_ne!(part.session, whole.session);
    // Nothing to run: a session that has only been started.
    let none = replay(&blob, &[7; 32], 48, &prompt, Sampling::GREEDY, Some(0)).unwrap();
    assert_eq!(
        (none.trace.as_str(), none.pos, none.n_tokens),
        ("", 0, prompt.len())
    );
}

#[test]
fn the_older_cache_order_moves_regions_and_changes_no_byte() {
    let Some(blob) = blob() else {
        return eprintln!("no weights; skipped");
    };
    let model = Model::parse(&blob).unwrap();
    let prompt = [model.cfg.bos, 403, 407, 261, 378];
    let r = replay(&blob, &[7; 32], 48, &prompt, Sampling::GREEDY, None).unwrap();
    let old = cache_by_kind(&r.session, &r.cfg, &r.layout);
    let (c, lay) = (&r.cfg, &r.layout);
    assert_eq!(old.len(), r.session.len());
    assert_ne!(old, r.session);
    // Up to the end of layer 0's keys the two orders are the same.
    let keys = c.n_kv_heads * lay.max_seq * c.head_size();
    assert_eq!(old[..lay.kv + keys], r.session[..lay.kv + keys]);
    // Then come layer 1's keys, and layer 0's values after every layer's keys.
    assert_eq!(
        old[lay.kv + keys..lay.kv + 2 * keys],
        r.session[lay.kv_block(1)..lay.kv_block(1) + keys]
    );
    let values = lay.kv + c.n_layers * keys;
    assert_eq!(
        old[values..values + keys],
        r.session[lay.kv + keys..lay.kv + 2 * keys]
    );
    // The last bytes are the last layer's value scales, as they are today.
    let scales = c.n_kv_heads * lay.max_seq * 4;
    assert_eq!(
        old[old.len() - scales..],
        r.session[r.session.len() - scales..]
    );
    // The same bytes, in another order.
    let (mut a, mut b) = (old.clone(), r.session.clone());
    a.sort_unstable();
    b.sort_unstable();
    assert_eq!(a, b);
}

#[test]
fn a_bad_model_or_prompt_is_an_error_not_a_panic() {
    assert!(replay(&[1, 2, 3], &[0; 32], 16, &[1], Sampling::GREEDY, None).is_err());
    let Some(blob) = blob() else {
        return eprintln!("no weights; skipped");
    };
    // A prompt has to start with BOS, and a session has to fit the model's context.
    assert!(replay(&blob, &[0; 32], 16, &[5, 6], Sampling::GREEDY, None).is_err());
    assert!(replay(&blob, &[0; 32], 100_000, &[1], Sampling::GREEDY, None).is_err());
}
