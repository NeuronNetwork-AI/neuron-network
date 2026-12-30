use super::device::{lock, read, Answer, Locked};
use neuron_llm_core::{
    host::{convert::convert, llama2c::Checkpoint, tokenizer::Tokenizer},
    layout::Model,
};
use neuron_llm_engine::{Engine, Options};
use neuron_private_machine::{serve, Answering, Machine, Pace};
use serde_json::{json, Value};
use std::{
    io::{self, pipe, BufRead, BufReader, Lines, PipeReader, PipeWriter, Write},
    path::Path,
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

pub const MODEL: &str = "abababababababababababababababababababababababababababababababab";
pub const QUICK: Pace = Pace {
    piece_every: Duration::from_millis(1),
    longest_silence: Duration::from_secs(20),
};

pub fn story_model() -> Option<Vec<u8>> {
    let weights = Path::new(env!("CARGO_MANIFEST_DIR")).join("../weights");
    let checkpoint = std::fs::read(weights.join("stories260K.bin")).ok()?;
    let tokenizer = std::fs::read(weights.join("tok512.bin")).ok()?;
    let checkpoint = Checkpoint::parse(&checkpoint).unwrap();
    let tokenizer = Tokenizer::parse(&tokenizer, checkpoint.shape.vocab).unwrap();
    Some(convert(&checkpoint, &tokenizer))
}

pub fn a_question(changes: Value) -> String {
    let filler = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=";
    let mut question = json!({
        "model": MODEL,
        "conversation": { "kind": "tokens", "tokens": [1, 403, 407] },
        "seed": "7",
        "sampling": { "temp": 0, "minP": 0, "repeat": 1, "repeatWindow": 0 },
        "longestAnswer": 40,
        "salt": filler,
        "requestId": filler,
    });
    let changes = changes.as_object().unwrap().clone();
    question.as_object_mut().unwrap().extend(changes);
    question.to_string()
}

pub fn now() -> u64 {
    let since_1970 = SystemTime::now().duration_since(UNIX_EPOCH);
    since_1970.unwrap().as_secs()
}

pub struct Host {
    to: PipeWriter,
    from: Lines<BufReader<PipeReader>>,
    pub machine: String,
    pub lock_key: String,
}

impl Host {
    pub fn order(&mut self, order: Value) {
        let _ = writeln!(self.to, "{order}");
    }

    pub fn hear(&mut self) -> Value {
        let line = self.from.next().expect("the machine is still there");
        serde_json::from_str(&line.unwrap()).unwrap()
    }

    pub fn is_gone(&mut self) -> bool {
        self.from.next().is_none()
    }

    pub fn ask(&mut self, id: &str, sent: &str) -> Locked {
        let locked = lock(sent, &self.machine, &self.lock_key);
        self.order(
            json!({ "do": "answer", "question": id, "locked": locked.question.to_string() }),
        );
        locked
    }

    pub fn answer_to(&mut self, id: &str, sent: &str) -> Answer {
        let locked = self.ask(id, sent);
        let nonce = self.nonce_of(id);
        self.pieces_of(&locked, &nonce)
    }

    pub fn nonce_of(&mut self, id: &str) -> String {
        loop {
            let told = self.hear();
            if told["tell"] == "started" && told["question"] == id {
                return told["nonce"].as_str().unwrap().to_string();
            }
        }
    }

    pub fn pieces_of(&mut self, locked: &Locked, nonce: &str) -> Answer {
        let mut pieces = vec![];
        loop {
            let told = self.hear();
            if told["tell"] == "written" {
                return read(&locked.answer_key, nonce, &pieces);
            }
            pieces.push(told["piece"].as_str().unwrap().to_string());
        }
    }
}

pub fn with_machine(blob: &[u8], pace: Pace, test: impl FnOnce(&mut Host)) -> io::Result<()> {
    let model = Model::parse(blob).unwrap();
    let engine = Engine::new(&model, Options::default()).unwrap();
    let (answering, machine) = (
        Answering::new(engine, None),
        Machine::with_new_keys(MODEL.into()),
    );
    let ((orders, to), (from, news)) = (pipe()?, pipe()?);
    thread::scope(|threads| {
        let serving =
            threads.spawn(|| serve(&machine, &answering, pace, (BufReader::new(orders), news)));
        let mut from = BufReader::new(from).lines();
        let ready: Value = serde_json::from_str(&from.next().unwrap()?)?;
        let [machine, lock_key] =
            ["machine", "lockKey"].map(|n| ready[n].as_str().unwrap().to_string());
        assert_eq!(ready["models"], json!([MODEL]));
        let mut host = Host {
            to,
            from,
            machine,
            lock_key,
        };
        test(&mut host);
        drop(host);
        serving.join().unwrap()
    })
}
