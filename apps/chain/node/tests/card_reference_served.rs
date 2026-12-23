use {
    neuron_llm_core::layout::Model,
    neuron_node::lane::card_reference::{self, Asked, Served},
    solana_pubkey::Pubkey,
    std::{
        sync::mpsc::{channel, Receiver},
        time::{Duration, Instant},
    },
};

mod scratch;

use scratch::Scratch;

const MODEL: Pubkey = Pubkey::new_from_array([7; 32]);

type Read = Result<&'static Model<'static>, String>;

fn told_when_read() -> (impl FnOnce() -> Read + Send + 'static, Receiver<()>) {
    let (read, was_read) = channel();
    let reader = move || {
        read.send(()).unwrap();
        Err("read again".to_string())
    };
    (reader, was_read)
}

fn ask_until_failed(served: &Served, dir: &Scratch) -> String {
    let started = Instant::now();
    loop {
        let asked = served.ask(dir.path(), &MODEL, || Err("no such model file".into()));
        if let Asked::Failed(why) = asked {
            return why;
        }
        assert!(started.elapsed() < Duration::from_secs(30), "{asked:?}");
        std::thread::yield_now();
    }
}

#[test]
fn answers_already_kept_are_ready_without_the_model_being_read() {
    let dir = Scratch::new();
    let kept = card_reference::path(dir.path(), &MODEL);
    std::fs::create_dir_all(kept.parent().unwrap()).unwrap();
    std::fs::write(&kept, b"kept").unwrap();
    let (reader, was_read) = told_when_read();

    let asked = Served::default().ask(dir.path(), &MODEL, reader);

    assert_eq!(asked, Asked::Ready(kept));
    assert!(was_read.recv().is_err());
}

#[test]
fn a_second_ask_while_answers_are_worked_out_does_not_start_them_again() {
    let dir = Scratch::new();
    let served = Served::default();
    let (let_go, held) = channel::<()>();
    served.ask(dir.path(), &MODEL, move || {
        let _ = held.recv();
        Err("given up".into())
    });
    let (reader, was_read) = told_when_read();

    let asked = served.ask(dir.path(), &MODEL, reader);

    assert_eq!(asked, Asked::Working);
    assert!(was_read.recv().is_err());
    drop(let_go);
}

#[test]
fn a_failure_is_told_to_the_next_to_ask_without_trying_again_at_once() {
    let dir = Scratch::new();
    let served = Served::default();
    let why = ask_until_failed(&served, &dir);
    let (reader, was_read) = told_when_read();

    let asked = served.ask(dir.path(), &MODEL, reader);

    assert_eq!(why, "no such model file");
    assert_eq!(asked, Asked::Failed(why));
    assert!(was_read.recv().is_err());
}
