use neuron_llm_core::layout::Model;
use neuron_llm_engine::{pool, Engine, Options};
use neuron_private_machine::{serve, Answering, Chat, Machine, Pace};
use sha2::{Digest, Sha256};
use std::{
    error::Error,
    fs, io,
    path::{Path, PathBuf},
    process::ExitCode,
    time::Duration,
};

const USAGE: &str = "neuron-private-machine MODEL.nllm [--chat FOLDER] [--place processor|0|0+1]";
const PACE: Pace = Pace {
    piece_every: Duration::from_millis(250),
    longest_silence: Duration::from_secs(30),
};

struct Settings {
    model: PathBuf,
    chat: Option<PathBuf>,
    place: String,
}

fn read_settings(mut words: impl Iterator<Item = String>) -> Option<Settings> {
    let mut settings = Settings {
        model: words.next()?.into(),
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

fn run(settings: &Settings) -> Result<(), Box<dyn Error>> {
    let blob = fs::read(&settings.model)?;
    let model = Model::parse(&blob).map_err(|error| format!("not a model: {error:?}"))?;
    let folder = settings.chat.as_deref();
    let chat = folder.map(|folder| read_chat(folder, &model)).transpose()?;
    let answering = Answering::new(open_engine(&model, &settings.place)?, chat);
    let machine = Machine::with_new_keys(hex::encode(Sha256::digest(&blob)));
    let host = (io::BufReader::new(io::stdin()), io::stdout());
    Ok(serve(&machine, &answering, PACE, host)?)
}

fn main() -> ExitCode {
    let Some(settings) = read_settings(std::env::args().skip(1)) else {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    };
    match run(&settings) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}
