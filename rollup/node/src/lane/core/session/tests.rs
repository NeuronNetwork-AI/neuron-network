use {
    super::*,
    crate::lane::core::fixtures::{waiting, CAPACITY, VOCAB},
    neuron_llm_core::layout::{DONE_EOS, DONE_NO},
};

const MAX_BYTES: usize = 10;
const LAYERS: usize = 2;
const KEPT: [u32; 4] = [1, 300, 4, 5];
const ALL_RAN: usize = 4;
const CONFIG: Config = Config {
    dim: 8,
    hidden: 8,
    n_layers: LAYERS,
    n_heads: 2,
    n_kv_heads: 2,
    vocab: VOCAB as usize,
    seq_len: 64,
    attn_mult: 1,
    bos: 1,
    eos: 0,
    emb_block_cols: 0,
    head_dim: 0,
    features: 0,
    eps_q32: 0,
    emb_blocks_per_unit: 0,
};

fn request(conversation: u8, model: u8) -> Request {
    Request {
        conversation: Pubkey::new_from_array([conversation; 32]),
        state: Conversation {
            model: Pubkey::new_from_array([model; 32]),
            ..waiting()
        },
    }
}

fn asking(words: &[u32]) -> Request {
    let state = Conversation {
        tokens: words.to_vec(),
        rng: 9,
        ..waiting()
    };
    Request {
        state,
        ..request(1, 7)
    }
}

fn kept_after_running(words_ran: usize) -> Vec<u8> {
    let mut bytes = start(CONFIG, &asking(&KEPT)).unwrap();
    let mut session = Session::open(CONFIG, &mut bytes).unwrap();
    session.set_pos(words_ran - 1);
    session.set_layer(LAYERS);
    session.set_done(DONE_EOS);
    session.set_rng(1);
    bytes
}

#[test]
fn a_kept_session_is_given_once_and_only_for_its_model() {
    let mut cache = SessionCache::new(MAX_BYTES);
    cache.put(&request(1, 7), vec![4; 3], None);
    assert_eq!(cache.take(&request(1, 7)), Some(vec![4; 3]));
    assert_eq!(cache.take(&request(1, 7)), None);
    cache.put(&request(1, 7), vec![4; 3], None);
    assert_eq!(cache.take(&request(1, 8)), None);
}

#[test]
fn the_session_used_longest_ago_goes_when_memory_runs_out() {
    let mut cache = SessionCache::new(MAX_BYTES);
    cache.put(&request(1, 7), vec![1; 5], None);
    cache.put(&request(2, 7), vec![2; 5], None);
    let first = cache.take(&request(1, 7)).unwrap();
    cache.put(&request(1, 7), first, None);
    cache.put(&request(3, 7), vec![3; 1], None);
    assert_eq!(cache.take(&request(2, 7)), None);
    assert_eq!(cache.take(&request(1, 7)), Some(vec![1; 5]));
    assert_eq!(cache.take(&request(3, 7)), Some(vec![3; 1]));
}

#[test]
fn a_session_bigger_than_the_memory_is_not_kept_and_pushes_nothing_out() {
    let mut cache = SessionCache::new(MAX_BYTES);
    cache.put(&request(1, 7), vec![1; 1], None);
    cache.put(&request(2, 7), vec![2; MAX_BYTES + 1], None);
    assert_eq!(cache.take(&request(2, 7)), None);
    assert_eq!(cache.take(&request(1, 7)), Some(vec![1; 1]));
}

#[test]
fn a_session_put_again_counts_its_memory_once() {
    let mut cache = SessionCache::new(MAX_BYTES);
    cache.put(&request(1, 7), vec![1; 5], None);
    cache.put(&request(2, 7), vec![2; 5], None);
    cache.put(&request(2, 7), vec![3; 5], None);
    assert_eq!(cache.take(&request(1, 7)), Some(vec![1; 5]));
    assert_eq!(cache.take(&request(2, 7)), Some(vec![3; 5]));
}

#[test]
fn a_session_carried_on_holds_every_word_and_the_conversations_sampling_state() {
    let words = [1, 300, 4, 5, 6, 7];
    let mut bytes = kept_after_running(ALL_RAN);
    assert_eq!(carry_on(CONFIG, &asking(&words), &mut bytes), Some(()));
    let session = Session::open(CONFIG, &mut bytes).unwrap();
    let held: Vec<u32> = (0..session.n_tokens()).map(|i| session.token(i)).collect();
    assert_eq!(held, words);
    assert_eq!((session.rng(), session.done()), (9, DONE_NO));
    assert_eq!(session.stop_at(), words.len() + 5);
}

#[test]
fn only_shared_words_the_layers_ran_are_kept_and_never_the_last() {
    let cases: [(usize, &[u32], usize); 5] = [
        (ALL_RAN, &[1, 300, 4, 5, 6], 4),
        (3, &[1, 300, 4, 5, 6], 3),
        (ALL_RAN, &[1, 300, 9, 5, 6], 2),
        (ALL_RAN, &[1, 300, 4, 5], 3),
        (ALL_RAN, &[2, 300, 4, 5], 0),
    ];
    for (ran, words, kept) in cases {
        let mut bytes = kept_after_running(ran);
        let mut session = Session::open(CONFIG, &mut bytes).unwrap();
        assert_eq!(words_to_keep(&session, CONFIG, words), kept, "{words:?}");
        session.set_layer(0);
        let last_position_not_through = kept.min(ran - 1);
        assert_eq!(
            words_to_keep(&session, CONFIG, words),
            last_position_not_through
        );
    }
}

#[test]
fn a_session_of_another_kind_or_with_nothing_shared_is_not_carried_on() {
    let same = asking(&[1, 300, 4, 5, 6]).state;
    let others = [
        Conversation {
            capacity: CAPACITY + 1,
            ..same.clone()
        },
        Conversation {
            temp_q16: 1,
            ..same.clone()
        },
        Conversation {
            min_p_q16: 1,
            ..same.clone()
        },
        Conversation {
            repeat_q16: 1,
            ..same.clone()
        },
        Conversation {
            repeat_window: 1,
            ..same.clone()
        },
        Conversation {
            tokens: vec![2, 300],
            ..same
        },
    ];
    for state in others {
        let other = Request {
            state,
            ..request(1, 7)
        };
        let mut bytes = kept_after_running(ALL_RAN);
        assert_eq!(carry_on(CONFIG, &other, &mut bytes), None, "{other:?}");
    }
}

#[test]
fn a_conversation_that_does_not_fit_the_model_does_not_start() {
    let full = asking(&[1; CAPACITY as usize]);
    assert!(matches!(start(CONFIG, &full), Err(RunError::Session(_))));
    let mut too_long = asking(&KEPT);
    too_long.state.capacity = CONFIG.seq_len as u32 + 1;
    let refused = start(CONFIG, &too_long);
    assert!(matches!(refused, Err(RunError::Capacity(_))));
}
