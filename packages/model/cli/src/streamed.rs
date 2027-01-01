use neuron_llm_core::{
    host::{balance::Balance, bpe::Bpe, hf::Hf, stream::convert_hf, write::Sink},
    layout::{Model, Rules},
};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{BufWriter, Write},
    path::Path,
};

struct FileSink {
    out: BufWriter<File>,
    at: usize,
    hash: Sha256,
}

impl FileSink {
    fn write(&mut self, bytes: &[u8]) -> Result<(), String> {
        self.out
            .write_all(bytes)
            .map_err(|e| format!("writing the model: {e}"))?;
        self.hash.update(bytes);
        self.at += bytes.len();
        Ok(())
    }
}

impl Sink for FileSink {
    fn put(&mut self, at: usize, bytes: &[u8]) -> Result<(), String> {
        if at < self.at {
            return Err(format!("a region at {at} comes after byte {}", self.at));
        }
        self.write(&vec![0u8; at - self.at])?;
        self.write(bytes)
    }
}

pub fn convert(
    dir: &Path,
    context: usize,
    balance: Option<&Balance>,
    out: &Path,
) -> Result<(), String> {
    let mut hf = Hf::open(dir, context)?;
    let tok_bytes =
        std::fs::read(dir.join("tokenizer.json")).map_err(|e| format!("tokenizer.json: {e}"))?;
    let bpe = Bpe::parse(&tok_bytes, hf.bos).map_err(|e| format!("tokenizer.json: {e}"))?;
    let file = File::create(out).map_err(|e| format!("{}: {e}", out.display()))?;
    let mut sink = FileSink {
        out: BufWriter::with_capacity(1 << 24, file),
        at: 0,
        hash: Sha256::new(),
    };
    let done = convert_hf(&mut hf, balance, &bpe, &mut sink)?;
    if sink.at != done.len {
        return Err(format!(
            "{} bytes written of a model of {}",
            sink.at, done.len
        ));
    }
    sink.out
        .flush()
        .map_err(|e| format!("{}: {e}", out.display()))?;
    let sha: String = sink
        .hash
        .finalize()
        .iter()
        .map(|x| format!("{x:02x}"))
        .collect();
    let file = File::open(out).map_err(|e| format!("{}: {e}", out.display()))?;
    let map =
        unsafe { memmap2::Mmap::map(&file) }.map_err(|e| format!("{}: {e}", out.display()))?;
    Model::parse_for(&map, Rules::Machine)
        .map_err(|e| format!("the converted model doesn't parse: {e:?}"))?;
    println!("{} ({} bytes) sha256 {sha}", out.display(), done.len);
    if Model::parse(&map).is_err() {
        println!("the chain's programs don't take this model: the model lane's engine runs it");
    }
    Ok(())
}
