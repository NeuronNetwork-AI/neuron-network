use crate::host::{a_question, story_model, with_machine, QUICK};
use neuron_llm_core::{
    forward::{step, Scratch, Step},
    host::decode,
    layout::{Model, Sampling, Session, SessionLayout, SessionShape},
    matmul::Reference,
};
use serde_json::{json, Value};

const ROOM: usize = 512;
const FINISHED: u8 = 2;
const LONGEST: u8 = 3;

struct Asked {
    prompt: Vec<u32>,
    sampling: Sampling,
    repeat: (u32, usize),
    longest: usize,
}

fn a_story() -> Asked {
    Asked {
        prompt: vec![1, 403, 407],
        sampling: Sampling::GREEDY,
        repeat: (65_536, 0),
        longest: 40,
    }
}

fn step_by_step(blob: &[u8], asked: &Asked) -> Vec<u8> {
    let model = Model::parse(blob).unwrap();
    let shape = SessionShape {
        max_seq: ROOM,
        part_layers: 0,
        max_new: asked.longest,
        repeat_q16: asked.repeat.0,
        repeat_window: asked.repeat.1,
    };
    let mut bytes = vec![0; SessionLayout::new(&model.cfg, ROOM).unwrap().len];
    let (prompt, sampling) = (&asked.prompt, asked.sampling);
    let mut session =
        Session::init_with(model.cfg, &mut bytes, shape, prompt, sampling, &[0; 32]).unwrap();
    let (wide, narrow) = Scratch::sizes(&model.cfg, ROOM);
    let (mut wide, mut narrow) = (vec![0; wide], vec![0; narrow]);
    let mut scratch = Scratch::new(&model.cfg, ROOM, &mut wide, &mut narrow);
    let mut tokens = vec![];
    loop {
        match step(&model, &mut session, &mut scratch, &mut Reference) {
            Step::Done => break,
            Step::Token(token) => tokens.push(token),
            _ => {}
        }
    }
    decode(&model, prompt[prompt.len() - 1], &tokens)
}

#[test]
fn a_machine_writes_what_the_chain_would_write_word_for_word() {
    let Some(blob) = story_model() else {
        return eprintln!("no weights; skipped");
    };
    let drawn = Sampling {
        temp_q16: 65_536,
        min_p_q16: 6_554,
        seed: 7,
    };
    let cases = [
        (json!({}), a_story(), LONGEST),
        (
            json!({ "sampling": { "temp": 1, "minP": 0.1, "repeat": 1, "repeatWindow": 0 } }),
            Asked {
                sampling: drawn,
                ..a_story()
            },
            LONGEST,
        ),
        (
            json!({ "longestAnswer": 120, "sampling": { "temp": 0, "minP": 0, "repeat": 1.5, "repeatWindow": 64 } }),
            Asked {
                repeat: (98_304, 64),
                longest: 120,
                ..a_story()
            },
            LONGEST,
        ),
        (
            json!({ "conversation": { "kind": "tokens", "tokens": [1] } }),
            Asked {
                prompt: vec![1],
                ..a_story()
            },
            LONGEST,
        ),
        (
            json!({ "longestAnswer": 5_000 }),
            Asked {
                longest: 0,
                ..a_story()
            },
            LONGEST,
        ),
        (
            json!({ "seed": "6", "longestAnswer": 5_000, "sampling": { "temp": 1, "minP": 0.1, "repeat": 1, "repeatWindow": 0 } }),
            Asked {
                sampling: Sampling { seed: 6, ..drawn },
                longest: 0,
                ..a_story()
            },
            FINISHED,
        ),
    ];

    with_machine(&blob, QUICK, |host| {
        for (changes, asked, ending) in cases {
            let answer = host.answer_to("q", &a_question(changes.clone()));
            let expected = step_by_step(&blob, &asked);
            assert_eq!(
                String::from_utf8_lossy(&answer.words),
                String::from_utf8_lossy(&expected),
                "{changes}"
            );
            assert_eq!(answer.ending, ending, "{changes}");
        }
    })
    .unwrap();
}

#[test]
fn the_work_belongs_to_one_request() {
    let Some(blob) = story_model() else {
        return eprintln!("no weights; skipped");
    };
    let other = "CQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQk=";
    with_machine(&blob, QUICK, |host| {
        let mut work = |changes: Value| host.answer_to("q", &a_question(changes)).work;
        let first = work(json!({}));

        assert_eq!(work(json!({ "salt": other })), first);
        assert_ne!(work(json!({ "requestId": other })), first);
    })
    .unwrap();
}
