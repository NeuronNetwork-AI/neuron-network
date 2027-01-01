use neuron_llm_core::layout::{Model, Rules};
use neuron_llm_engine::{pool, Engine, Options};
use neuron_private_machine::{serve, Answering, Chat, Check, Machine, Pace, Shown};
use sha2::{Digest, Sha256};
use std::{
    error::Error,
    fs, io,
    path::{Path, PathBuf},
    process::ExitCode,
    time::Duration,
};

const USAGE: &str = "neuron-private-machine [check SHOWN.json] MODEL.nllm [--chat FOLDER] [--place processor|0|0+1]";
const SAME: &str = "The same: this model gives this answer to this question, word for word, and both machines in the receipt signed it. This doesn't show that they were approved machines.";
const NOT_SIGNED: &str =
    "Not signed: the two machines in the receipt didn't sign this answer to this question.";
const DIFFERENT: &str =
    "Different: both machines signed this answer, and this model gives another one:";
const PACE: Pace = Pace {
    piece_every: Duration::from_millis(250),
    longest_silence: Duration::from_secs(30),
};

struct Settings {
    shown: Option<PathBuf>,
    model: PathBuf,
    chat: Option<PathBuf>,
    place: String,
}

fn read_settings(mut words: impl Iterator<Item = String>) -> Option<Settings> {
    let mut first = words.next()?;
    let mut shown = None;
    if first == "check" {
        shown = Some(words.next()?.into());
        first = words.next()?;
    }
    let mut settings = Settings {
        shown,
        model: first.into(),
        chat: None,
        place: "processor".into(),
    };
    while let Some(name) = words.next() {
        match name.as_str() {
            "--chat" => settings.chat = Some(words.next()?.into()),
            "--place" => settings.place = words.next()?,
            _ => return None,
        }
    }
    Some(settings)
}

fn read_if_there(file: &Path) -> io::Result<String> {
    match fs::read_to_string(file) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(String::new()),
        read => read,
    }
}

fn read_chat(folder: &Path, model: &Model) -> Result<Chat, Box<dyn Error>> {
    let tokenizer = fs::read(folder.join("tokenizer.json"))?;
    let settings = read_if_there(&folder.join("tokenizer_config.json"))?;
    Ok(Chat::read(&tokenizer, &settings, model.cfg.bos)?)
}

fn open_engine<'m>(model: &'m Model<'m>, place: &str) -> Result<Engine<'m>, String> {
    let places = pool::places_here(place)?;
    let [_] = places[..] else {
        return Err("a sealed machine runs one copy of its model".into());
    };
    let (mut engines, failed) = pool::open(model, Options::default(), &places);
    engines
        .pop()
        .ok_or_else(|| format!("the model didn't start: {failed:?}"))
}

fn told(check: Check) -> (String, ExitCode) {
    match check {
        Check::Same => (SAME.into(), ExitCode::SUCCESS),
        Check::NotSigned => (NOT_SIGNED.into(), ExitCode::FAILURE),
        Check::Different { words } => {
            let words = String::from_utf8_lossy(&words);
            (format!("{DIFFERENT}\n\n{words}"), ExitCode::FAILURE)
        }
    }
}

fn check(shown: &Path, answering: &Answering, model: &str) -> Result<ExitCode, Box<dyn Error>> {
    let shown = Shown::read(&fs::read(shown)?)?;
    let (text, code) = told(shown.check(answering, model)?);
    println!("{text}");
    Ok(code)
}

fn run(settings: &Settings) -> Result<ExitCode, Box<dyn Error>> {
    let blob = fs::read(&settings.model)?;
    let model = Model::parse_for(&blob, Rules::Machine)
        .map_err(|error| format!("not a model: {error:?}"))?;
    let folder = settings.chat.as_deref();
    let chat = folder.map(|folder| read_chat(folder, &model)).transpose()?;
    let answering = Answering::new(open_engine(&model, &settings.place)?, chat);
    let model = hex::encode(Sha256::digest(&blob));
    if let Some(shown) = &settings.shown {
        return check(shown, &answering, &model);
    }
    let host = (io::BufReader::new(io::stdin()), io::stdout());
    serve(&Machine::with_new_keys(model), &answering, PACE, host)?;
    Ok(ExitCode::SUCCESS)
}

fn main() -> ExitCode {
    let Some(settings) = read_settings(std::env::args().skip(1)) else {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    };
    match run(&settings) {
        Ok(code) => code,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::from(2)
        }
    }
}
