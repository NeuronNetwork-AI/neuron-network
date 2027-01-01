//! neuron-llm: host tools for the on-chain LLM.
//!
//!   neuron-llm float   [--prompt TEXT] [--steps N]          float32 reference (llama2.c run.c)
//!   neuron-llm convert [--out FILE]                         checkpoint → on-chain int8 blob
//!   neuron-llm balance --hf DIR [--texts N] [--alpha A]     measure a model once and write
//!                                                           packages/model/balance/<model>.nbal (see below)
//!   neuron-llm int     [--prompt TEXT] [--steps N] [--kernel ref|packed]
//!                      [--temp T --min-p P --seed S]        the integer path the program runs
//!   neuron-llm compare [--prompt TEXT] [--steps N]          where float and integer diverge
//!   neuron-llm eval    [--stories N] [--max-chars N] [--no-float] [--kernel ref]
//!                                                           the scorecard (packages/model/scorecard/<model>.json)
//!   neuron-llm judge   [--show-test|--show-hand-dev] [--no-write]
//!                                                           the spend judge's scorecard (packages/model/judge/scorecard.json)
//!   neuron-llm chat    --hf DIR --script FILE.json [--kernel packed|ref]
//!                                                           a chat model's turns, appended to one session
//!                                                           the way a story session on chain runs
//!   neuron-llm chat-info --hf DIR [--blob FILE] [--max-seq N] [--part-layers P]
//!                                                           JSON for a client driving a chat model on chain
//!   neuron-llm encode  --hf DIR                             a tokenizer on stdin/stdout, one JSON line each
//!   neuron-llm judge-prompts [--file judge/handwritten-dev.tsv]
//!                                                           requests as prompts, for on-chain runs
//!   neuron-llm judge-verdicts --ckpt FILE --tok FILE --prompts FILE
//!                                                           any judge's answers, integer and float,
//!                                                           for prompts given as token ids
//!   neuron-llm lane    --blob FILE [--check] [--bench] [--ask "Q1|Q2"] [--hf DIR] [--threads N]
//!                      [--gpu | --cards all|0,1|0+1,2+3]
//!                                                           the model lane's engine (packages/model/engine) on
//!                                                           a converted model: proved against the
//!                                                           Step path, timed, or asked questions
//!   neuron-llm cards                                       this machine's graphics cards, and which
//!                                                           the engine can use (--features gpu)
//!   neuron-llm replay  --blob FILE --tag HEX --max-seq N --prompt IDS [--units N]
//!                                                           a story's session run again from the
//!                                                           model's bytes alone (see replay.rs;
//!                                                           packages/model/scripts/replay.ts reads them from a chain)
//!
//! Defaults read packages/model/weights/stories260K.bin and tok512.bin (see packages/model/scripts/fetch.sh); pick another
//! model with `--ckpt stories15M.bin --tok tokenizer.bin`, or a Hugging Face Llama model with
//! `--hf smollm2-135m` (a folder in packages/model/weights holding config.json, model.safetensors and
//! tokenizer.json) and `--ctx N` for its context (default 2048). A name with a `/` is a path
//! under packages/model/ (`judge` reads judge/model/judge.bin and judge-tok.bin by default).
//!
//! A model with a file in packages/model/balance is rescaled with it as it is loaded, by every command, so
//! that rounding to 8 bits costs it less (`neuron_llm_core::host::balance`): in float it is the
//! same model, bit for bit. `--no-balance` loads it as published.

use neuron_llm_core::{
    host::{
        balance::{self, Balance},
        bpe::Bpe,
        chat::reply_opening,
        convert::{convert, part_lens},
        decode,
        eval::{float_bits, int_bits, story_stats},
        float_ref, generate_int, hf,
        llama2c::Checkpoint,
        tokenizer::{TextTokenizer, Tokenizer},
    },
    layout::{Model, Rules, Sampling, DONE_EOS},
    matmul::{Packed, Reference},
};
use std::{
    path::{Path, PathBuf},
    time::Instant,
};

mod judge;
mod replay;
mod streamed;

fn weights(name: &str) -> PathBuf {
    let llm = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
    if name.contains('/') {
        llm.join(name)
    } else {
        llm.join("weights").join(name)
    }
}

/// Where a model's balance is kept (in the repository, unlike the weights).
fn balance_file(stem: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../balance")
        .join(format!("{stem}.nbal"))
}

fn read(path: &PathBuf) -> Vec<u8> {
    std::fs::read(path).unwrap_or_else(|e| {
        panic!(
            "{}: {e} (run packages/model/scripts/fetch.sh)",
            path.display()
        )
    })
}

struct Args(Vec<String>);
impl Args {
    fn get(&self, flag: &str) -> Option<&str> {
        self.0
            .iter()
            .position(|a| a == flag)
            .and_then(|i| self.0.get(i + 1))
            .map(|s| s.as_str())
    }
    fn num<T: std::str::FromStr>(&self, flag: &str, default: T) -> T {
        self.get(flag)
            .map(|v| v.parse().unwrap_or_else(|_| panic!("bad {flag}")))
            .unwrap_or(default)
    }
}

fn sha256_hex(bytes: &[u8]) -> String {
    sha256(bytes).iter().map(|x| format!("{x:02x}")).collect()
}

/// A Solana account holds at most 10 MiB. The model account keeps a 96-byte header plus one
/// 32-byte address per later part (room for all 7 is reserved); a part keeps a 48-byte header.
const MAX_ACCOUNT: usize = 10 * 1024 * 1024;
const FIRST_PART_MAX: usize = MAX_ACCOUNT - 96 - 32 * 7;
const PART_MAX: usize = MAX_ACCOUNT - 48;

/// The fingerprint the program stores when a model is finalized: SHA-256 of the blob for a
/// one-part model; for a model in parts, h = SHA-256(h ‖ chunk) over 1 MiB chunks from 32
/// zero bytes (SealModel's chain).
fn fingerprint_hex(blob: &[u8], n_parts: usize) -> String {
    if n_parts == 1 {
        return sha256_hex(blob);
    }
    let mut h = [0u8; 32];
    for c in blob.chunks(1 << 20) {
        let mut m = h.to_vec();
        m.extend_from_slice(c);
        h = sha256(&m);
    }
    h.iter().map(|x| format!("{x:02x}")).collect()
}

fn sha256(bytes: &[u8]) -> [u8; 32] {
    // Small, dependency-free SHA-256 for the model fingerprint.
    let k: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];
    // Whole blocks are read in place (a checkpoint can be gigabytes); only the last partial
    // block is copied, to pad it.
    let whole = bytes.len() / 64 * 64;
    let mut tail = bytes[whole..].to_vec();
    let bits = (bytes.len() as u64) * 8;
    tail.push(0x80);
    while tail.len() % 64 != 56 {
        tail.push(0);
    }
    tail.extend_from_slice(&bits.to_be_bytes());
    for chunk in bytes[..whole].chunks(64).chain(tail.chunks(64)) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes(chunk[i * 4..i * 4 + 4].try_into().unwrap());
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }
        let mut v = h;
        for i in 0..64 {
            let s1 = v[4].rotate_right(6) ^ v[4].rotate_right(11) ^ v[4].rotate_right(25);
            let ch = (v[4] & v[5]) ^ (!v[4] & v[6]);
            let t1 = v[7]
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(k[i])
                .wrapping_add(w[i]);
            let s0 = v[0].rotate_right(2) ^ v[0].rotate_right(13) ^ v[0].rotate_right(22);
            let maj = (v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]);
            let t2 = s0.wrapping_add(maj);
            v = [
                t1.wrapping_add(t2),
                v[0],
                v[1],
                v[2],
                v[3].wrapping_add(t1),
                v[4],
                v[5],
                v[6],
            ];
        }
        for i in 0..8 {
            h[i] = h[i].wrapping_add(v[i]);
        }
    }
    let mut out = [0u8; 32];
    for (i, x) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&x.to_be_bytes());
    }
    out
}

/// Runs `f` over `items` on every core, keeping the order.
fn par_map<T: Sync, R: Send>(items: &[T], f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    let chunk = items.len().div_ceil(threads).max(1);
    std::thread::scope(|sc| {
        let f = &f;
        let jobs: Vec<_> = items
            .chunks(chunk)
            .map(|c| sc.spawn(move || c.iter().map(f).collect::<Vec<R>>()))
            .collect();
        jobs.into_iter().flat_map(|j| j.join().unwrap()).collect()
    })
}

fn json_str(s: &str) -> String {
    let mut o = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => o.push_str("\\\""),
            '\\' => o.push_str("\\\\"),
            '\n' => o.push_str("\\n"),
            c if (c as u32) < 0x20 => o.push_str(&format!("\\u{:04x}", c as u32)),
            c => o.push(c),
        }
    }
    o.push('"');
    o
}

struct ClientInfo<'a> {
    name: &'a str,
    blob: &'a Path,
    blob_len: usize,
    sha256: String,
    parts: Vec<usize>,
    fingerprint: String,
    max_seq: usize,
    session_len: usize,
    tokens_offset: usize,
    bos: u32,
    prompt: &'a [u32],
    tok_pieces: &'a [Vec<u8>],
    tok_scores: &'a [f32],
    vocab: Vec<&'a [u8]>,
}

impl ClientInfo<'_> {
    fn json(&self) -> String {
        let bytes = |b: &[u8]| {
            format!(
                "[{}]",
                b.iter()
                    .map(|x| x.to_string())
                    .collect::<Vec<_>>()
                    .join(",")
            )
        };
        format!(
            "{{\"name\":{},\"blob\":{},\"blob_len\":{},\"sha256\":\"{}\",\"parts\":[{}],\"fingerprint\":\"{}\",\"max_seq\":{},\"session_len\":{},\"tokens_offset\":{},\"bos\":{},\"prompt\":[{}],\"tok_pieces\":[{}],\"tok_scores\":[{}],\"vocab\":[{}]}}",
            json_str(self.name),
            json_str(&self.blob.display().to_string()),
            self.blob_len,
            self.sha256,
            self.parts.iter().map(|l| l.to_string()).collect::<Vec<_>>().join(","),
            self.fingerprint,
            self.max_seq,
            self.session_len,
            self.tokens_offset,
            self.bos,
            self.prompt.iter().map(|t| t.to_string()).collect::<Vec<_>>().join(","),
            self.tok_pieces.iter().map(|p| bytes(p)).collect::<Vec<_>>().join(","),
            self.tok_scores.iter().map(|s| format!("{s:?}")).collect::<Vec<_>>().join(","),
            self.vocab.iter().map(|p| bytes(p)).collect::<Vec<_>>().join(",")
        )
    }
}

// Fixed prompts and seeds, so every model writes from the same starting points.
const EVAL_PROMPTS: [&str; 8] = [
    "Once upon a time",
    "One day, a little girl named Lily",
    "Tom and his dog",
    "The sun was hot and",
    "There was a big red ball",
    "Max wanted to fly",
    "In a small house by the sea",
    "Ben was sad because",
];
const EVAL_SEEDS: [u64; 3] = [1, 2, 3];
// The live terminal's settings (apps/api/server.ts).
const EVAL_TEMP: f64 = 0.8;
const EVAL_MIN_P: f64 = 0.1;

/// Bits per byte on held-out texts.
struct Measured {
    file: String,
    texts: usize,
    max_chars: usize,
    bytes: usize,
    tokens: usize,
    int_bpb: f64,
    float_bpb: Option<f64>,
}

/// Bits per byte on the first `n` texts of `file` (in packages/model/weights, separated by
/// <|endoftext|>) that are at most `max_chars` long: the integer path, and float beside it.
fn measure(
    file: &str,
    n: usize,
    max_chars: usize,
    blob: &[u8],
    ck: &Checkpoint,
    tok: &dyn TextTokenizer,
    no_float: bool,
    native: bool,
) -> Measured {
    let model = Model::parse_for(blob, Rules::Machine).unwrap();
    let text = String::from_utf8_lossy(&read(&weights(file))).into_owned();
    let texts: Vec<&str> = text
        .split("<|endoftext|>")
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= max_chars)
        .take(n)
        .collect();
    assert_eq!(texts.len(), n, "not enough held-out texts in {file}");
    let toks: Vec<Vec<u32>> = texts.iter().map(|s| tok.encode(s, true)).collect();
    if let Some(t) = toks.iter().find(|t| t.len() >= model.cfg.seq_len) {
        panic!("a text in {file} is {} tokens, past this model's context of {}; lower the character limit", t.len(), model.cfg.seq_len);
    }
    let bytes: usize = toks
        .iter()
        .map(|t| decode(&model, t[0], &t[1..]).len())
        .sum();
    let tokens: usize = toks.iter().map(|t| t.len() - 1).sum();
    let t0 = Instant::now();
    let int_total: f64 = par_map(&toks, |t| {
        if native {
            int_bits(blob, t, &mut Reference)
        } else {
            int_bits(blob, t, &mut Packed)
        }
    })
    .iter()
    .sum();
    eprintln!("{file}, integer path: {:.1} s", t0.elapsed().as_secs_f64());
    let float_bpb = (!no_float).then(|| {
        let t0 = Instant::now();
        let f: f64 = par_map(&toks, |t| float_bits(ck, t)).iter().sum();
        eprintln!(
            "{file}, float reference: {:.1} s",
            t0.elapsed().as_secs_f64()
        );
        f / bytes as f64
    });
    Measured {
        file: file.into(),
        texts: n,
        max_chars,
        bytes,
        tokens,
        int_bpb: int_total / bytes as f64,
        float_bpb,
    }
}

/// The scorecard: held-out bits per byte (integer path, and float beside it) and what the
/// model's own stories look like. Writes packages/model/scorecard/<model>.json.
///
/// `--kernel ref` runs the integer path with the loop the rollup's syscalls run natively
/// instead of the one written for bytecode. Both give the same numbers bit for bit (the core's
/// tests hold them to that); on a host the first is several times faster, which matters for a
/// model of a billion parameters or more.
fn eval(
    a: &Args,
    name: &str,
    ck_sha256: &str,
    balance_sha256: Option<&str>,
    ck: &Checkpoint,
    tok: &dyn TextTokenizer,
) {
    let native = a.get("--kernel") == Some("ref");
    let blob = convert(ck, tok);
    let model = Model::parse_for(&blob, Rules::Machine).unwrap();
    let cfg = model.cfg;
    let (s, kv, q) = (ck.shape, ck.shape.kv_dim(), ck.shape.q_dim());
    let params = s.vocab * s.dim
        + s.n_layers * (2 * s.dim + 2 * s.dim * q + 2 * s.dim * kv + 3 * s.dim * s.hidden)
        + s.dim
        + ck.q_norm.len()
        + ck.k_norm.len();

    // Held-out text: the first N stories of TinyStories' official validation split that are at
    // most --max-chars long, so the same stories fit every model's context. With --general FILE
    // (in packages/model/weights, texts separated by <|endoftext|>), the same measurement on general
    // English too.
    let no_float = a.0.iter().any(|x| x == "--no-float");
    let held = measure(
        "TinyStories-valid.txt",
        a.num("--stories", 300),
        a.num("--max-chars", 700),
        &blob,
        ck,
        tok,
        no_float,
        native,
    );
    let (n_stories, max_chars, bytes, n_tokens) =
        (held.texts, held.max_chars, held.bytes, held.tokens);
    let general = a.get("--general").map(|f| {
        measure(
            f,
            a.num("--general-n", 200),
            a.num("--general-max-chars", 600),
            &blob,
            ck,
            tok,
            no_float,
            native,
        )
    });
    // Stories it writes: every prompt with every seed, at the terminal's settings.
    let max_seq = cfg.seq_len.min(256);
    let runs: Vec<(usize, u64)> = (0..EVAL_PROMPTS.len())
        .flat_map(|p| EVAL_SEEDS.iter().map(move |&s| (p, s)))
        .collect();
    let t0 = Instant::now();
    let written = par_map(&runs, |&(p, seed)| {
        let prompt = tok.encode(EVAL_PROMPTS[p], true);
        let sampling = Sampling {
            temp_q16: (EVAL_TEMP * 65536.0).round() as u32,
            min_p_q16: (EVAL_MIN_P * 65536.0).round() as u32,
            seed,
        };
        let run = if native {
            generate_int(&blob, &prompt, max_seq, sampling, &mut Reference)
        } else {
            generate_int(&blob, &prompt, max_seq, sampling, &mut Packed)
        };
        let story = format!(
            "{}{}",
            EVAL_PROMPTS[p],
            String::from_utf8_lossy(&decode(&model, *prompt.last().unwrap(), &run.tokens))
        );
        (p, seed, story, run.done == DONE_EOS)
    });
    eprintln!("stories: {:.1} s", t0.elapsed().as_secs_f64());
    let stats: Vec<_> = written
        .iter()
        .map(|(_, _, t, ended)| story_stats(t, *ended))
        .collect();
    let n = stats.len() as f64;
    let ended = stats.iter().filter(|s| s.ended).count() as f64 / n;
    let repeated = stats.iter().map(|s| s.repeated_4grams).sum::<f64>() / n;
    let words = stats.iter().map(|s| s.words).sum::<usize>() as f64 / n;

    let (int_bpb, float_bpb) = (held.int_bpb, held.float_bpb);
    let general_json = general.as_ref().map_or("null".to_string(), |g| {
        format!(
            "{{\"source\": {}, \"texts\": {}, \"max_chars\": {}, \"bytes\": {}, \"tokens\": {}, \"int_bits_per_byte\": {:.4}, \"float_bits_per_byte\": {}}}",
            json_str(&g.file),
            g.texts,
            g.max_chars,
            g.bytes,
            g.tokens,
            g.int_bpb,
            g.float_bpb.map(|f| format!("{f:.4}")).unwrap_or_else(|| "null".into())
        )
    });
    let samples: Vec<String> = written
        .iter()
        .filter(|(_, seed, _, _)| *seed == EVAL_SEEDS[0])
        .map(|(p, seed, t, _)| {
            format!(
                "    {{\"prompt\": {}, \"seed\": {seed}, \"text\": {}}}",
                json_str(EVAL_PROMPTS[*p]),
                json_str(t.trim_end())
            )
        })
        .collect();
    // Only a balanced model says so: the others' results read as they always have.
    let balanced = balance_sha256
        .map(|h| format!("\n  \"balance_sha256\": \"{h}\","))
        .unwrap_or_default();
    let json = format!(
        "{{\n  \"model\": {},\n  \"checkpoint_sha256\": \"{}\",{balanced}\n  \"blob_sha256\": \"{}\",\n  \"blob_bytes\": {},\n  \"params\": {params},\n  \"config\": {{\"dim\": {}, \"hidden\": {}, \"layers\": {}, \"heads\": {}, \"kv_heads\": {}, \"vocab\": {}, \"context\": {}}},\n  \"held_out\": {{\"source\": \"TinyStories-valid.txt, the dataset's official validation split\", \"stories\": {n_stories}, \"max_chars\": {max_chars}, \"bytes\": {bytes}, \"tokens\": {n_tokens}, \"int_bits_per_byte\": {int_bpb:.4}, \"float_bits_per_byte\": {}}},\n  \"general\": {general_json},\n  \"stories\": {{\"prompts\": {}, \"seeds\": {}, \"temp\": {EVAL_TEMP}, \"min_p\": {EVAL_MIN_P}, \"max_tokens\": {max_seq}, \"ended_on_their_own\": {ended:.4}, \"repeated_4grams\": {repeated:.4}, \"avg_words\": {words:.1}}},\n  \"samples\": [\n{}\n  ]\n}}\n",
        json_str(name),
        ck_sha256,
        sha256_hex(&blob),
        blob.len(),
        s.dim,
        s.hidden,
        s.n_layers,
        s.n_heads,
        s.n_kv_heads,
        s.vocab,
        s.seq_len,
        float_bpb.map(|f| format!("{f:.4}")).unwrap_or_else(|| "null".into()),
        EVAL_PROMPTS.len(),
        EVAL_SEEDS.len(),
        samples.join(",\n")
    );
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../scorecard");
    std::fs::create_dir_all(&dir).unwrap();
    let out = dir.join(format!("{name}.json"));
    std::fs::write(&out, json).unwrap();
    println!("{name}: {params} parameters, {} bytes on chain", blob.len());
    println!("  held-out ({n_stories} stories, {bytes} bytes): {int_bpb:.3} bits per byte on the integer path{}", float_bpb.map(|f| format!(", {f:.3} in float")).unwrap_or_default());
    if let Some(g) = &general {
        println!(
            "  general English ({}, {} texts, {} bytes): {:.3} bits per byte on the integer path{}",
            g.file,
            g.texts,
            g.bytes,
            g.int_bpb,
            g.float_bpb
                .map(|f| format!(", {f:.3} in float"))
                .unwrap_or_default()
        );
    }
    // Rounded half away from zero, like the scorecard table (packages/model/scripts/scorecard.ts).
    println!("  its own stories ({} written): {}% ended on their own, {:.1}% repeated 4-word runs, {} words on average", stats.len(), (ended * 100.0).round(), repeated * 100.0, words.round());
    println!("  wrote {}", out.display());
}

/// How a chat model's turns are written (ChatML, which SmolLM2-Instruct and Qwen3 both use): what
/// follows the start token in a session's first turn, and what opens each of the model's
/// replies. SmolLM2's start token is `<|im_start|>` itself; Qwen's is `<|endoftext|>`, and its
/// turns open with `<|im_start|>`. Qwen3 thinks before it answers unless its reply opens with an
/// empty thought, which is what its chat template writes when thinking is off
/// (`enable_thinking=False`): the story's lines are short and every word costs compute.
fn chat_format(dir: &str, bos_piece: &[u8]) -> (String, String) {
    let first = if bos_piece == b"<|im_start|>" {
        "system\n"
    } else {
        "<|im_start|>system\n"
    };
    let settings = std::fs::read_to_string(weights(dir).join("tokenizer_config.json"));
    let reply = reply_opening(&settings.unwrap_or_default());
    (first.into(), reply.into())
}

/// `chat --script FILE.json`: `{"system": "...", "turns": ["...", ...], "max_new": 48, "temp": 0.7,
/// "min_p": 0.1, "seed": 1, "repeat": 1.1, "repeat_window": 64}` (no "repeat": no penalty). The system message and first user turn start one session (in the
/// ChatML format: see `chat_format`); every later turn is appended to it, so only new tokens
/// are computed, exactly as a story session runs on chain. Prints each reply and its timing.
fn chat(a: &Args, ck: &Checkpoint, tok: &dyn TextTokenizer) {
    use neuron_llm_core::{
        forward::{step, Scratch, Step},
        layout::{Session, SessionLayout, SessionShape},
    };
    let path = a.get("--script").expect("--script FILE.json");
    let script: serde_json::Value =
        serde_json::from_slice(&read(&PathBuf::from(path))).expect("script JSON");
    let text = |k: &str| script[k].as_str().unwrap_or_default().to_string();
    let num = |k: &str, d: f64| script[k].as_f64().unwrap_or(d);
    let turns: Vec<String> = script["turns"]
        .as_array()
        .expect("turns")
        .iter()
        .map(|t| t.as_str().unwrap_or_default().to_string())
        .collect();
    let max_new = num("max_new", 48.0) as usize;
    let sampling = Sampling {
        temp_q16: (num("temp", 0.7) * 65536.0).round() as u32,
        min_p_q16: (num("min_p", 0.1) * 65536.0).round() as u32,
        seed: num("seed", 1.0) as u64,
    };
    let blob = convert(ck, tok);
    let model = Model::parse_for(&blob, Rules::Machine).unwrap();
    let cfg = model.cfg;
    let max_seq = cfg.seq_len;
    let lay = SessionLayout::new(&cfg, max_seq).unwrap();
    let mut buf = vec![0u8; lay.len];
    let ids = |s: &str, bos: bool| -> Vec<u32> { tok.encode(s, bos) };
    let (open, reply) = chat_format(a.get("--hf").unwrap_or_default(), model.piece(cfg.bos));
    let first = ids(
        &format!(
            "{open}{}<|im_end|>\n<|im_start|>user\n{}<|im_end|>\n<|im_start|>assistant\n{reply}",
            text("system"),
            turns[0]
        ),
        true,
    );
    let shape = SessionShape {
        max_seq,
        part_layers: 0,
        max_new,
        repeat_q16: (num("repeat", 0.0) * 65536.0).round() as u32,
        repeat_window: num("repeat_window", 64.0) as usize,
    };
    let mut ss = Session::init_with(cfg, &mut buf, shape, &first, sampling, &[0; 32])
        .expect("the first turn fits");
    let (ni, nb) = Scratch::sizes(&cfg, max_seq);
    let (mut i32s, mut i8s) = (vec![0i32; ni], vec![0i8; nb]);
    let mut s = Scratch::new(&cfg, max_seq, &mut i32s, &mut i8s);
    let packed = a.get("--kernel") != Some("ref");
    // What this run computed with, for a caller that compares it with a converted file.
    println!("blob: {}", sha256_hex(&blob));
    println!("system: {}", text("system"));
    for (i, turn) in turns.iter().enumerate() {
        if i > 0 {
            ss.append(&ids(&format!("<|im_end|>\n<|im_start|>user\n{turn}<|im_end|>\n<|im_start|>assistant\n{reply}"), false), max_new).expect("room for the turn");
        }
        let (t0, at) = (Instant::now(), ss.pos());
        let mut out = vec![];
        loop {
            let r = if packed {
                step(&model, &mut ss, &mut s, &mut Packed)
            } else {
                step(&model, &mut ss, &mut s, &mut Reference)
            };
            match r {
                Step::Done => break,
                Step::Token(t) => out.push(t),
                _ => {}
            }
        }
        // Decoded as one text: a character may be split across tokens.
        let bytes: Vec<u8> = out.iter().flat_map(|&t| tok.decoded_piece(t)).collect();
        let reply = String::from_utf8_lossy(&bytes).into_owned();
        let why = if ss.done() == DONE_EOS {
            ""
        } else {
            " [cut at the limit]"
        };
        println!(
            "user: {turn}\nreply: {}{why}   ({} tokens in {:.1} s, {} positions in the session)",
            reply.trim(),
            out.len(),
            t0.elapsed().as_secs_f64(),
            ss.pos() + 1
        );
        let _ = at;
    }
}

#[cfg(feature = "gpu")]
fn gpu_engine<'a>(
    model: &'a Model<'a>,
    opts: neuron_llm_engine::Options,
) -> neuron_llm_engine::Engine<'a> {
    neuron_llm_engine::Engine::new_gpu(model, opts)
        .unwrap_or_else(|e| panic!("the GPU engine: {e:?}"))
}

#[cfg(not(feature = "gpu"))]
fn gpu_engine<'a>(
    _: &'a Model<'a>,
    _: neuron_llm_engine::Options,
) -> neuron_llm_engine::Engine<'a> {
    panic!("--gpu needs a build with --features gpu")
}

/// `cards`: what this machine has, by the index `--cards` takes.
#[cfg(feature = "gpu")]
fn list_cards() {
    let cards = neuron_llm_engine::gpu::cards();
    let usable = neuron_llm_engine::gpu::usable(&cards);
    if cards.is_empty() {
        println!("no graphics cards: on Linux, `vulkaninfo --summary` shows what Vulkan sees");
    }
    for (i, c) in cards.iter().enumerate() {
        let note = match &c.problem {
            Some(why) => format!("can't be used: {why}"),
            None if usable.contains(&i) => "ready".into(),
            None => "built in, left out of --cards all".into(),
        };
        println!("card {i}: {c}: {note}");
    }
}

#[cfg(not(feature = "gpu"))]
fn list_cards() {
    panic!("cards needs a build with --features gpu")
}

/// What `--check` says about checking answers in one pass.
fn reread_line(c: &neuron_llm_engine::check::Checked) -> String {
    format!("check: read again in one pass, {} answers were found to be the model's, with the same picks, and {} altered ones were found out as writing them again does", c.reread, c.altered)
}

/// A greedy session that has stopped, as a text whose one answer begins after `read` words.
fn finished(
    cfg: neuron_llm_core::layout::Config,
    buf: &mut [u8],
    read: usize,
    max_new: usize,
) -> neuron_llm_engine::Text {
    let ss = neuron_llm_core::layout::Session::open(cfg, buf).unwrap();
    let tokens: Vec<u32> = (0..ss.n_tokens()).map(|i| ss.token(i)).collect();
    let claim = neuron_llm_engine::Claim {
        from: read,
        len: tokens.len() - read,
        max_new,
        ended: ss.done(),
        rng: ss.rng(),
        rng_after: ss.rng(),
    };
    neuron_llm_engine::Text {
        tokens,
        max_seq: ss.max_seq(),
        temp_q16: 0,
        min_p_q16: 0,
        repeat_q16: 0,
        repeat_window: 0,
        claims: vec![claim],
    }
}

/// The engines `--cards LIST` asks for: one for each place it names (`pool::places`). Cards that
/// don't start are reported, and the rest go on without them.
fn card_engines<'a>(
    model: &'a Model<'a>,
    opts: neuron_llm_engine::Options,
    list: &str,
) -> Vec<neuron_llm_engine::Engine<'a>> {
    let want = neuron_llm_engine::pool::places_here(list).unwrap_or_else(|e| {
        println!("--cards {list}: {e}");
        std::process::exit(1);
    });
    let (engines, failed) = neuron_llm_engine::pool::open(model, opts, &want);
    for (place, why) in &failed {
        println!("card {place} didn't start: {why}");
    }
    if engines.is_empty() {
        println!("no card started");
        std::process::exit(1);
    }
    println!(
        "{} of {} started: --cards {}",
        engines.len(),
        want.len(),
        want.iter()
            .map(|p| p.to_string())
            .collect::<Vec<_>>()
            .join(",")
    );
    engines
}

/// `lane --blob FILE`: the model lane's engine on a converted model (docs/model-lane.md).
/// `--check` runs a spread of sessions through the Step path, one unit at a time as the program
/// runs them, and through the engine, all together and each alone, and compares every byte of
/// every session after every turn (packages/model/engine/src/check.rs). It then checks the answers again in
/// one pass, as they are and altered. `--bench` times reading a long question, writing one reply
/// and several at once, and checking answers in one pass, beside the Step path on this machine. `--ask "Q1|Q2"` with `--hf DIR` (the model's tokenizer) answers each question as a
/// chat model, all of them at once. `--threads N` caps the engine's threads. `--gpu` runs the
/// layers on the GPU (built with `--features gpu`). `--cards all`, or `--cards 0,2`, loads the
/// model on several cards, and `0+1` splits it over two: `--check` then proves every copy on its
/// own and all of them together, `--bench` times each copy and then all at once, and `--ask`
/// spreads the questions over them.
fn lane(a: &Args) {
    use neuron_llm_core::layout::{Session, SessionLayout, SessionShape};
    use neuron_llm_engine::{check, Engine, Options, Pool, Text};
    if let Some(n) = a.get("--threads") {
        neuron_llm_engine::use_threads(n.parse().expect("--threads N")).unwrap();
    }
    let path = weights(a.get("--blob").expect("--blob FILE"));
    let blob = read(&path);
    let model = Model::parse_for(&blob, Rules::Machine).expect("a converted model");
    let cfg = model.cfg;
    let t0 = Instant::now();
    let opts = Options {
        max_rows: a.num("--max-rows", 256),
    };
    /// Sessions a card runs at once, as a node does.
    const BATCH: usize = 16;
    let engines = match a.get("--cards") {
        Some(list) => card_engines(&model, opts, list),
        None if a.0.iter().any(|x| x == "--gpu") => vec![gpu_engine(&model, opts)],
        None => vec![Engine::new(&model, opts).expect("every layer is in the file")],
    };
    let pool = Pool::new(
        engines,
        if a.get("--cards").is_some() {
            BATCH
        } else {
            usize::MAX
        },
    );
    // How many copies of the model there are: one a card, unless they are split over several.
    let (engine, copies) = (&pool.engines()[0], pool.engines().len());
    if let (Some(name), 1) = (engine.device(), copies) {
        println!("on the GPU: {name}");
    }
    println!(
        "{}: {} layers, width {}, {} heads of {}, vocabulary {}, context {}; turned {:.2} GB of weights{} in {:.1} s",
        path.display(),
        cfg.n_layers,
        cfg.dim,
        cfg.n_heads,
        cfg.head_size(),
        cfg.vocab,
        cfg.seq_len,
        engine.weight_bytes() as f64 / 1e9,
        if copies > 1 { format!(" for each of {copies} copies") } else { String::new() },
        t0.elapsed().as_secs_f64()
    );
    let flag = |f: &str| a.0.iter().any(|x| x == f);
    let mut seed = 0xBE9C_u64;
    let mut words = |n: usize| -> Vec<u32> {
        let mut v = vec![cfg.bos];
        while v.len() < n {
            seed = seed
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            let t = ((seed >> 33) % cfg.vocab as u64) as u32;
            if !cfg.ends(t) {
                v.push(t);
            }
        }
        v
    };
    let session = |prompt: &[u32], max_seq: usize, max_new: usize| -> Vec<u8> {
        let lay = SessionLayout::new(&cfg, max_seq).unwrap();
        let mut buf = vec![0u8; lay.len];
        let shape = SessionShape {
            max_seq,
            part_layers: 0,
            max_new,
            repeat_q16: 0,
            repeat_window: 0,
        };
        Session::init_with(cfg, &mut buf, shape, prompt, Sampling::GREEDY, &[0; 32]).unwrap();
        buf
    };
    // Runs sessions through the engine; returns each token's (session, time since the start).
    let timed = |engine: &Engine, bufs: &mut Vec<Vec<u8>>| -> (Vec<(usize, f64)>, f64) {
        let mut slices: Vec<&mut [u8]> = bufs.iter_mut().map(|b| b.as_mut_slice()).collect();
        let t = Instant::now();
        let mut times = vec![];
        engine
            .run_with(&mut slices, |s, _| {
                times.push((s, t.elapsed().as_secs_f64()))
            })
            .unwrap();
        (times, t.elapsed().as_secs_f64())
    };
    if flag("--check") && copies > 1 {
        let t = Instant::now();
        match check::compare_pool(&pool, &check::specs(&model, 1)) {
            Ok(c) => {
                println!(
                    "check: all {} copies match the Step path, each on its own and with the sessions spread over them: {} sessions, {} turns, {} tokens, {} session bytes compared {} ways ({:.1} s)",
                    pool.working(),
                    c.sessions,
                    c.turns,
                    c.tokens,
                    c.bytes,
                    c.ways,
                    t.elapsed().as_secs_f64()
                );
                println!("{}", reread_line(&c));
            }
            Err(m) => {
                println!("check FAILED: {m:?}");
                std::process::exit(1);
            }
        }
    } else if flag("--check") {
        let t = Instant::now();
        match check::compare_with(engine, &check::specs(&model, 1)) {
            Ok(c) => {
                println!(
                    "check: the engine matches the Step path: {} sessions, {} turns, run together and each alone, {} tokens, {} session bytes compared ({:.1} s)",
                    c.sessions,
                    c.turns,
                    c.tokens,
                    c.bytes,
                    t.elapsed().as_secs_f64()
                );
                println!("{}", reread_line(&c));
            }
            Err(m) => {
                println!("check FAILED: {m:?}");
                std::process::exit(1);
            }
        }
    }
    if flag("--bench") {
        let ctx = cfg.seq_len.min(2048);
        for (i, engine) in pool.engines().iter().enumerate() {
            if copies > 1 {
                println!("copy {i}: {}", engine.device().unwrap_or("?"));
            }
            // Reading: a question of up to 1,827 tokens and 12 new ones, the chain's long test.
            let p = 1827.min(ctx - 13);
            let mut bufs = vec![session(&words(p), ctx, 12)];
            let (times, total) = timed(engine, &mut bufs);
            let first = times[0].1;
            let write = if times.len() > 1 {
                (times.len() - 1) as f64 / (times.last().unwrap().1 - first)
            } else {
                0.0
            };
            println!("read: a question of {p} tokens in {first:.2} s ({:.0} tokens/s), then {} written at {write:.1} tokens/s ({total:.2} s in all)", p as f64 / first, times.len());
            // Writing one reply.
            let mut bufs = vec![session(&words(16), 256, 64)];
            let (times, _) = timed(engine, &mut bufs);
            let span = times.last().unwrap().1 - times[0].1;
            println!(
                "write: one reply, {} tokens at {:.1} tokens/s",
                times.len(),
                (times.len() - 1) as f64 / span
            );
            // Writing several replies at once.
            for n in [4usize, 16] {
                let mut bufs: Vec<Vec<u8>> =
                    (0..n).map(|i| session(&words(16 + i), 256, 64)).collect();
                let (times, total) = timed(engine, &mut bufs);
                println!(
                    "write: {n} replies at once, {} tokens in {total:.2} s ({:.1} tokens/s in all)",
                    times.len(),
                    times.len() as f64 / total
                );
            }
            // Checking answers by reading them, beside writing the same ones: 200 words after a
            // question of 100.
            for n in [1usize, 4, 16] {
                let (read, write) = (100.min(ctx / 4), 200.min(ctx / 2));
                let mut bufs: Vec<Vec<u8>> = (0..n)
                    .map(|_| session(&words(read), read + write + 8, write))
                    .collect();
                let (times, wrote) = timed(engine, &mut bufs);
                let texts: Vec<Text> = bufs
                    .iter_mut()
                    .map(|b| finished(cfg, b, read, write))
                    .collect();
                let t = Instant::now();
                let found = engine.reread(&texts, |_, _| {}).unwrap();
                let checked = t.elapsed().as_secs_f64();
                assert!(
                    found.all_right(),
                    "the engine doesn't agree with itself: {:?}",
                    found.claims
                );
                println!("reread: {n} answers, {} tokens written in {wrote:.2} s, checked in one pass in {checked:.2} s ({:.1} times quicker)", times.len(), wrote / checked);
            }
        }
        if copies > 1 {
            // Every card full, as a busy node's are: the sessions shared out by the pool.
            let n = BATCH * copies;
            let mut bufs: Vec<Vec<u8>> = (0..n)
                .map(|i| session(&words(16 + i % 16), 256, 64))
                .collect();
            let mut slices: Vec<&mut [u8]> = bufs.iter_mut().map(|b| b.as_mut_slice()).collect();
            let t = Instant::now();
            let stats = pool.run_with(&mut slices, |_, _| {}).unwrap();
            let total = t.elapsed().as_secs_f64();
            println!("all {copies} copies: {n} replies at once, {} tokens in {total:.2} s ({:.1} tokens/s in all)", stats.written, stats.written as f64 / total);
        }
        // The Step path on this machine, one unit at a time, for comparison.
        let mut buf = session(&words(16), 256, 8);
        let t = Instant::now();
        let out = check::step_run(&model, &mut buf);
        let s = t.elapsed().as_secs_f64();
        println!("step path: 16 tokens read and {} written, one unit at a time, in {s:.2} s ({:.2} positions/s)", out.len(), (15 + out.len()) as f64 / s);
    }
    if let Some(asks) = a.get("--ask") {
        let dir = a
            .get("--hf")
            .expect("--ask needs --hf DIR for the tokenizer");
        let tok = Bpe::parse(&read(&weights(dir).join("tokenizer.json")), cfg.bos)
            .expect("tokenizer.json");
        let (open, reply) = chat_format(dir, model.piece(cfg.bos));
        let questions: Vec<&str> = asks.split('|').collect();
        let mut bufs: Vec<Vec<u8>> = questions
            .iter()
            .map(|q| {
                let ids = tok.encode(&format!("{open}You are a helpful assistant.<|im_end|>\n<|im_start|>user\n{q}<|im_end|>\n<|im_start|>assistant\n{reply}"), true);
                session(&ids, 1024.min(cfg.seq_len), a.num("--max-new", 96))
            })
            .collect();
        let mut out: Vec<Vec<u32>> = vec![vec![]; questions.len()];
        let mut slices: Vec<&mut [u8]> = bufs.iter_mut().map(|b| b.as_mut_slice()).collect();
        let t = Instant::now();
        let stats = pool
            .run_with(&mut slices, |s, tok| out[s].push(tok))
            .unwrap();
        let secs = t.elapsed().as_secs_f64();
        for (q, toks) in questions.iter().zip(&out) {
            let bytes: Vec<u8> = toks.iter().flat_map(|&t| tok.decoded_piece(t)).collect();
            println!("Q: {q}\nA: {}\n", String::from_utf8_lossy(&bytes).trim());
        }
        for (_, why) in pool.lost() {
            println!("{why}");
        }
        println!("{} questions at once: {} tokens read and written in {} rounds, {} written, {secs:.2} s", questions.len(), stats.positions, stats.rounds, stats.written);
    }
}

/// The two kinds of tokenizer: llama2.c's, and a Hugging Face byte-level BPE.
enum Tok {
    Llama2c(Tokenizer),
    Bpe(Bpe),
}

impl Tok {
    fn as_dyn(&self) -> &dyn TextTokenizer {
        match self {
            Tok::Llama2c(t) => t,
            Tok::Bpe(b) => b,
        }
    }
}

/// `chat-info --hf DIR [--blob FILE] [--max-seq N] [--part-layers P]`: what a client needs to
/// drive a converted chat model on a chain where it was placed at genesis, read from the blob
/// alone. Its parts (as genesis stores them), which parts each unit reads (so a Step brings
/// only those), and the layout of a story session with its cache in parts.
fn chat_info(a: &Args) {
    use neuron_llm_core::{
        host::convert::{genesis_part_lens, genesis_part_lens_big, needs_big_accounts},
        layout::SessionLayout,
    };
    let dir = a.get("--hf").expect("--hf DIR");
    // By default the converted model beside the weights (`neuron-llm convert --hf DIR` writes it
    // there), wherever this tool was built: a client then uses the path it reports.
    let path = a
        .get("--blob")
        .map(PathBuf::from)
        .unwrap_or_else(|| weights(&format!("{}.nllm", dir.trim_end_matches('/'))));
    let path = path.canonicalize().unwrap_or_else(|e| {
        panic!(
            "{}: {e} (neuron-llm convert --hf {dir} --ctx 2048)",
            path.display()
        )
    });
    // Mapped rather than read: a big model's file is tens of GB, more than the machine that asks
    // has memory for, and only reading it through once for its hashes is needed here. The file
    // is only read.
    let opened = std::fs::File::open(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    let mapped = unsafe { memmap2::Mmap::map(&opened) }
        .unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    let blob: &[u8] = &mapped;
    let model = Model::parse_for(blob, Rules::Machine).expect("a model blob");
    let (cfg, lay) = (model.cfg, model.lay);
    // As genesis stores it: in accounts of at most 10 MiB if every unit fits one, otherwise
    // the way a chain with room for big models does, each oversized layer in its own account.
    // A model that only the model lane takes, such as Qwen3-8B under the rules for bigger
    // models, is in the lane's 10 MiB accounts, and no program runs it.
    let lens = genesis_part_lens(blob)
        .or_else(|_| genesis_part_lens_big(blob))
        .unwrap_or_else(|_| {
            let starts = (0..blob.len()).step_by(MAX_ACCOUNT);
            starts
                .map(|at| (blob.len() - at).min(MAX_ACCOUNT))
                .collect()
        });
    let big_models = needs_big_accounts(&lens);
    // Parts no program can be handed (over 10 MiB): a Step lists them and they are read in place.
    let in_place: Vec<usize> = (1..lens.len())
        .filter(|&i| lens[i] > MAX_ACCOUNT - 48)
        .collect();
    let mut starts = vec![0usize];
    for l in &lens {
        starts.push(starts.last().unwrap() + l);
    }
    let part_of = |at: usize| (0..lens.len()).rfind(|&i| starts[i] <= at).unwrap();
    // Part 0 is the model account, which every Step brings: left out of the lists.
    let parts_for = |regions: Vec<(usize, usize)>| -> Vec<usize> {
        let mut v: Vec<usize> = regions
            .into_iter()
            .map(|(at, _)| part_of(at))
            .filter(|&i| i != 0)
            .collect();
        v.sort_unstable();
        v.dedup();
        v
    };
    let list = |v: &[usize]| {
        v.iter()
            .map(|i| i.to_string())
            .collect::<Vec<_>>()
            .join(",")
    };
    let layer_parts: Vec<String> = (0..cfg.n_layers)
        .map(|l| {
            format!(
                "[{}]",
                list(&parts_for(
                    lay.unit_regions(&cfg, l, true, cfg.vocab as u32 - 1)
                        .into_iter()
                        .take(2)
                        .collect()
                ))
            )
        })
        .collect();
    let emb_parts: Vec<usize> = (0..lay.n_emb)
        .map(|b| part_of(lay.emb_block(b).w))
        .collect();
    // The classifier: one unit, or for a big vocabulary several (each a share of its blocks; the
    // last also reads the vocabulary), and all of them together.
    let unit_parts: Vec<Vec<usize>> = (0..cfg.classifier_units())
        .map(|u| parts_for(lay.unit_regions(&cfg, cfg.n_layers + u, true, 0)))
        .collect();
    let mut classifier: Vec<usize> = unit_parts.concat();
    classifier.sort_unstable();
    classifier.dedup();
    let unit_parts: Vec<String> = unit_parts
        .iter()
        .map(|v| format!("[{}]", list(v)))
        .collect();
    let unit_cols: Vec<usize> = (0..cfg.classifier_units())
        .map(|u| cfg.classifier_blocks(u))
        .map(|r| (r.end * lay.emb_cols).min(cfg.vocab) - r.start * lay.emb_cols)
        .collect();
    // The chat format's opening (after BOS) and what a reply starts with (`chat_format`).
    let (chat_first, chat_reply) = chat_format(dir, model.piece(cfg.bos));
    let json = |s: &str| serde_json::to_string(s).unwrap();
    let max_seq: usize = a.num("--max-seq", cfg.seq_len);
    let sl = SessionLayout::new(&cfg, max_seq).expect("--max-seq fits the model's context");
    // Layers per cache part: as asked, or fewer when that many don't fit one account (a cache
    // part is an ordinary account, 10 MiB at most, with a 48-byte header).
    let asked: usize = a.num("--part-layers", 4);
    let part_layers = (1..=asked.max(1)).rev().find(|&p| 48 + p * sl.kv_stride <= MAX_ACCOUNT).unwrap_or_else(|| panic!("one layer's cache for {max_seq} positions is {} bytes, more than an account holds: lower --max-seq", sl.kv_stride));
    let part_layers = if asked == 0 { 0 } else { part_layers };
    let kv: Vec<usize> = (0..sl.n_kv_parts(&cfg, part_layers))
        .map(|j| sl.kv_part(&cfg, part_layers, j).1)
        .collect();
    // Each token's bytes (some are part of a multi-byte character), to decode a session.
    let vocab: Vec<String> = (0..cfg.vocab as u32)
        .map(|t| {
            format!(
                "[{}]",
                list(
                    &model
                        .piece(t)
                        .iter()
                        .map(|&b| b as usize)
                        .collect::<Vec<_>>()
                )
            )
        })
        .collect();
    println!(
        "{{\"name\":{},\"kind\":\"chat\",\"blob\":{},\"blob_len\":{},\"sha256\":\"{}\",\"parts\":[{}],\"fingerprint\":\"{}\",\"bos\":{},\"eos\":{},\"n_layers\":{},\"dim\":{},\"hidden\":{},\"n_heads\":{},\"n_kv_heads\":{},\"vocab\":{},\"seq_len\":{},\"emb_cols\":{},\"layer_parts\":[{}],\"emb_parts\":[{}],\"classifier_parts\":[{}],\"classifier_unit_parts\":[{}],\"classifier_unit_cols\":[{}],\"logits_in_session\":{},\"wide_layers\":{},\"token_bytes\":{},\"head_size\":{},\"q_dim\":{},\"qk_norm\":{},\"wide_models\":{},\"chat_first\":{},\"chat_reply\":{},\"big_models\":{big_models},\"in_place_parts\":[{}],\"max_seq\":{max_seq},\"part_layers\":{part_layers},\"head_len\":{},\"kv_parts\":[{}],\"tokens_offset\":{},\"vocab\":[{}]}}",
        json(dir.trim_end_matches('/')),
        json(&path.display().to_string()),
        blob.len(),
        sha256_hex(blob),
        list(&lens),
        fingerprint_hex(blob, lens.len()),
        cfg.bos,
        cfg.eos,
        cfg.n_layers,
        cfg.dim,
        cfg.hidden,
        cfg.n_heads,
        cfg.n_kv_heads,
        cfg.vocab,
        cfg.seq_len,
        lay.emb_cols,
        layer_parts.join(","),
        list(&emb_parts),
        list(&classifier),
        unit_parts.join(","),
        list(&unit_cols),
        cfg.logits_in_session(),
        cfg.head_dim != 0 || cfg.features != 0 || cfg.eps_q32 != 0,
        cfg.token_bytes(),
        cfg.head_size(),
        cfg.q_dim(),
        cfg.qk_norm(),
        cfg.head_dim != 0 || cfg.features != 0 || cfg.eps_q32 != 0 || cfg.emb_blocks_per_unit != 0 || cfg.vocab > u16::MAX as usize,
        json(&chat_first),
        json(&chat_reply),
        list(&in_place),
        sl.head_len(part_layers),
        list(&kv),
        sl.tokens,
        vocab.join(","),
    );
}

/// `encode --hf DIR`: a tokenizer for a client. Each line on stdin is a JSON string; each line
/// out is its token ids as a JSON array (no BOS). Reads only tokenizer.json and config.json.
fn encode_lines(a: &Args) {
    use std::io::{BufRead, Write};
    let path = weights(a.get("--hf").expect("--hf DIR"));
    let cfg: serde_json::Value =
        serde_json::from_slice(&read(&path.join("config.json"))).expect("config.json");
    let bpe = Bpe::parse(
        &read(&path.join("tokenizer.json")),
        cfg["bos_token_id"].as_u64().unwrap_or(0) as u32,
    )
    .expect("tokenizer.json");
    let (stdin, stdout) = (std::io::stdin(), std::io::stdout());
    let mut out = stdout.lock();
    for line in stdin.lock().lines() {
        let line = line.expect("stdin");
        let text: String = serde_json::from_str(&line).expect("a JSON string per line");
        let ids: Vec<String> = bpe
            .encode(&text, false)
            .iter()
            .map(|t| t.to_string())
            .collect();
        writeln!(out, "[{}]", ids.join(",")).unwrap();
        out.flush().unwrap();
    }
}

fn balance_of(a: &Args, stem: &str) -> Option<(Balance, String)> {
    let path = balance_file(stem);
    if a.0.iter().any(|x| x == "--no-balance") || !path.exists() {
        return None;
    }
    let bytes = read(&path);
    let b = Balance::parse(&bytes).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    eprintln!(
        "balanced with packages/model/balance/{stem}.nbal ({} of {} inputs rescaled)",
        b.changed(),
        b.exps.len()
    );
    Some((b, sha256_hex(&bytes)))
}

fn convert_streamed(a: &Args, dir: &str) {
    let stem = dir.trim_end_matches('/');
    let out = a
        .get("--out")
        .map(PathBuf::from)
        .unwrap_or_else(|| weights(&format!("{stem}.nllm")));
    let balance = balance_of(a, stem);
    streamed::convert(
        &weights(dir),
        a.num("--ctx", 2048),
        balance.as_ref().map(|(b, _)| b),
        &out,
    )
    .unwrap_or_else(|e| panic!("{dir}: {e}"));
}

fn main() {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    let cmd = argv.first().cloned().unwrap_or_default();
    let a = Args(argv);
    if let ("convert", Some(dir)) = (cmd.as_str(), a.get("--hf")) {
        return convert_streamed(&a, dir);
    }
    match cmd.as_str() {
        "chat-info" => return chat_info(&a),
        "encode" => return encode_lines(&a),
        "replay" => return replay::run(&a),
        "lane" => return lane(&a),
        "cards" => return list_cards(),
        _ => {}
    }
    let is_judge = cmd.starts_with("judge");
    // A Hugging Face model (--hf DIR in packages/model/weights) or a llama2.c checkpoint (--ckpt, --tok).
    let (ck, tok, ck_bytes, tok_bytes, stem) = if let Some(dir) = a.get("--hf") {
        let path = weights(dir);
        let m = hf::load(&path, a.num("--ctx", 2048)).unwrap_or_else(|e| panic!("{dir}: {e}"));
        let tok_bytes = read(&path.join("tokenizer.json"));
        let bpe = Bpe::parse(&tok_bytes, m.ck.bos).expect("tokenizer.json");
        // The checkpoint's bytes aren't kept (gigabytes for a big model): eval reads the file
        // again for its hash.
        (
            m.ck,
            Tok::Bpe(bpe),
            Vec::new(),
            tok_bytes,
            dir.trim_end_matches('/').to_string(),
        )
    } else {
        let ck_name = a
            .get("--ckpt")
            .unwrap_or(if is_judge {
                "judge/model/judge.bin"
            } else {
                "stories260K.bin"
            })
            .to_string();
        let ck_bytes = read(&weights(&ck_name));
        let ck = Checkpoint::parse(&ck_bytes).expect("checkpoint");
        let tok_bytes = read(&weights(a.get("--tok").unwrap_or(if is_judge {
            "judge/model/judge-tok.bin"
        } else {
            "tok512.bin"
        })));
        let t = Tokenizer::parse(&tok_bytes, ck.shape.vocab).expect("tokenizer");
        (
            ck,
            Tok::Llama2c(t),
            ck_bytes,
            tok_bytes,
            ck_name.trim_end_matches(".bin").to_string(),
        )
    };
    // A balanced model is the same model in float and a better one after rounding.
    let mut ck = ck;
    let balance_path = balance_file(&stem);
    let balance = if cmd == "balance" {
        None
    } else {
        balance_of(&a, &stem)
    };
    if let Some((b, _)) = &balance {
        b.apply(&mut ck)
            .unwrap_or_else(|e| panic!("{}: {e}", balance_path.display()));
    }
    let balance_sha256 = balance.map(|(_, sha)| sha);
    let ck = ck;
    let tok_dyn = tok.as_dyn();
    let prompt_text = a.get("--prompt").unwrap_or("");
    let prompt = tok_dyn.encode(prompt_text, true);
    let steps: usize = a.num("--steps", 256);

    match cmd.as_str() {
        "float" => {
            let out = float_ref::generate(&ck, &prompt, steps);
            let blob = convert(&ck, tok_dyn);
            let model = Model::parse_for(&blob, Rules::Machine).unwrap();
            let last = *prompt.last().unwrap();
            print!("{prompt_text}{}", String::from_utf8_lossy(&decode(&model, last, &out)));
            println!();
        }
        "convert" => {
            let out = a.get("--out").map(PathBuf::from).unwrap_or_else(|| weights(&format!("{stem}.nllm")));
            let blob = convert(&ck, tok_dyn);
            Model::parse_for(&blob, Rules::Machine).expect("converted blob parses");
            std::fs::write(&out, &blob).unwrap();
            println!("{} ({} bytes) sha256 {}", out.display(), blob.len(), sha256_hex(&blob));
            if Model::parse(&blob).is_err() {
                println!("the chain's programs don't take this model: the model lane's engine runs it");
            }
        }
        "balance" => {
            // Short stories from TinyStories' validation split, past the ones the scorecard
            // reads: the model is never measured on a text it is scored on.
            let (n, skip, max_chars): (usize, usize, usize) = (a.num("--texts", 16), a.num("--skip", 300), a.num("--max-chars", 700));
            let alpha: f64 = a.num("--alpha", balance::DEFAULT_ALPHA);
            let text = String::from_utf8_lossy(&read(&weights("TinyStories-valid.txt"))).into_owned();
            let texts: Vec<&str> = text.split("<|endoftext|>").map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= max_chars).skip(skip).take(n).collect();
            assert_eq!(texts.len(), n, "not enough texts in TinyStories-valid.txt");
            let toks: Vec<Vec<u32>> = texts.iter().map(|s| tok_dyn.encode(s, true)).collect();
            assert!(toks.iter().all(|t| t.len() <= ck.shape.seq_len), "a text is past this model's context; lower --max-chars");
            let t0 = Instant::now();
            let seen = par_map(&toks, |t| balance::observe(&ck, t));
            let mut all = seen[0].clone();
            for s in &seen[1..] {
                balance::merge(&mut all, s);
            }
            let b = Balance::from_observed(&ck, &all, alpha);
            let out = a.get("--out").map(PathBuf::from).unwrap_or(balance_path);
            std::fs::create_dir_all(out.parent().unwrap()).unwrap();
            let bytes = b.to_bytes();
            std::fs::write(&out, &bytes).unwrap();
            let count = |e: i8| b.exps.iter().filter(|&&x| x == e).count();
            let spread: Vec<String> = (-balance::MAX_EXP..=balance::MAX_EXP).filter(|&e| count(e) > 0).map(|e| format!("2^{e}: {}", count(e))).collect();
            eprintln!("{n} texts, {} tokens, {:.1} s", toks.iter().map(Vec::len).sum::<usize>(), t0.elapsed().as_secs_f64());
            eprintln!("inputs divided by {}", spread.join(", "));
            println!("{} ({} bytes, {} of {} inputs rescaled) sha256 {}", out.display(), bytes.len(), b.changed(), b.exps.len(), sha256_hex(&bytes));
        }
        "int" | "compare" => {
            let blob = convert(&ck, tok_dyn);
            let model = Model::parse_for(&blob, Rules::Machine).unwrap();
            let sampling = Sampling {
                temp_q16: (a.num::<f64>("--temp", 0.0) * 65536.0).round() as u32,
                min_p_q16: (a.num::<f64>("--min-p", 0.0) * 65536.0).round() as u32,
                seed: a.num("--seed", 1u64),
            };
            let t0 = Instant::now();
            let run = match a.get("--kernel").unwrap_or("ref") {
                "packed" => generate_int(&blob, &prompt, steps, sampling, &mut Packed),
                _ => generate_int(&blob, &prompt, steps, sampling, &mut Reference),
            };
            let dt = t0.elapsed();
            let last = *prompt.last().unwrap();
            if cmd == "int" {
                print!("{prompt_text}{}", String::from_utf8_lossy(&decode(&model, last, &run.tokens)));
                println!();
                eprintln!("{} tokens, {} units, stop={}, {:.1} ms", run.tokens.len(), run.units, run.done, dt.as_secs_f64() * 1e3);
            } else {
                let float = float_ref::generate(&ck, &prompt, steps);
                let same = float.iter().zip(&run.tokens).take_while(|(a, b)| a == b).count();
                println!("float {} tokens, int {} tokens, identical for the first {same}", float.len(), run.tokens.len());
                let show = |t: &[u32]| String::from_utf8_lossy(&decode(&model, last, t)).replace('\n', " / ");
                println!("float: {}", show(&float[..float.len().min(same + 12)]));
                println!("int:   {}", show(&run.tokens[..run.tokens.len().min(same + 12)]));
            }
        }
        "pieces" => {
            // The generated tokens as a JSON array of strings (for the site's replay).
            let blob = convert(&ck, tok_dyn);
            let model = Model::parse_for(&blob, Rules::Machine).unwrap();
            let run = generate_int(&blob, &prompt, steps, Sampling::GREEDY, &mut Packed);
            let mut prev = *prompt.last().unwrap();
            let parts: Vec<String> = run
                .tokens
                .iter()
                .map(|&t| {
                    let s = String::from_utf8_lossy(&decode(&model, prev, &[t])).into_owned();
                    prev = t;
                    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\"").replace('\n', "\\n"))
                })
                .collect();
            println!("[{}]", parts.join(","));
        }
        "client-info" => {
            // What a client needs to drive the program: the converted blob (written next to
            // the weights), session size and token offset, prompt tokens, and the vocabulary.
            let blob = convert(&ck, tok_dyn);
            let model = Model::parse(&blob).unwrap();
            let out = weights(&format!("{stem}.nllm"));
            std::fs::write(&out, &blob).unwrap();
            let lay = neuron_llm_core::layout::SessionLayout::new(&model.cfg, steps).expect("--steps fits the model's context");
            // The tokenizer's own pieces and merge scores (byte tokens still as "<0xAB>"), so a
            // client can encode text exactly like llama2.c.
            let Tok::Llama2c(tok) = &tok else { panic!("client-info for a Hugging Face model comes with the terminal's BPE support") };
            // Bigger than one account: the parts (cut between regions) and the fingerprint the
            // program will store for them.
            let parts = part_lens(&blob, FIRST_PART_MAX, PART_MAX).expect("the model fits in parts");
            let info = ClientInfo {
                name: &stem,
                blob: &out,
                blob_len: blob.len(),
                sha256: sha256_hex(&blob),
                fingerprint: fingerprint_hex(&blob, parts.len()),
                parts,
                max_seq: steps,
                session_len: lay.len,
                tokens_offset: lay.tokens,
                bos: model.cfg.bos,
                prompt: &prompt,
                tok_pieces: &tok.pieces,
                tok_scores: &tok.scores,
                // Pieces as raw bytes: some are single bytes of a multi-byte character.
                vocab: (0..model.cfg.vocab as u32).map(|t| model.piece(t)).collect(),
            };
            println!("{}", info.json());
        }
        "eval" => {
            // A model in several files: each one's hash, in order, as Hugging Face lists them.
            let ck_sha256 = match a.get("--hf") {
                Some(dir) => hf::weight_files(&weights(dir)).expect("the weights").iter().map(|f| sha256_hex(&read(f))).collect::<Vec<_>>().join(","),
                None => sha256_hex(&ck_bytes),
            };
            eval(&a, &stem, &ck_sha256, balance_sha256.as_deref(), &ck, tok_dyn)
        }
        "chat" => chat(&a, &ck, tok_dyn),
        "judge" | "judge-prompts" | "judge-verdicts" => {
            let Tok::Llama2c(t) = &tok else { panic!("the spend judge uses a llama2.c tokenizer") };
            match cmd.as_str() {
                "judge" => judge::run(&a, &ck_bytes, &ck, t, &tok_bytes),
                "judge-prompts" => judge::prompts(&a, &ck, t),
                _ => judge::verdicts(&a, &ck, t),
            }
        }
        _ => eprintln!("usage: neuron-llm float|convert|balance|int|compare|pieces|client-info|eval|judge|replay [--ckpt FILE --tok FILE | --hf DIR] [--prompt TEXT] [--steps N]"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn client_info_is_json_whatever_the_blob_path_holds() {
        let path = r#"C:\Users\someone\llm\weights\a "model".nllm"#;
        let info = ClientInfo {
            name: "model",
            blob: Path::new(path),
            blob_len: 3,
            sha256: "ab".into(),
            parts: vec![3],
            fingerprint: "ab".into(),
            max_seq: 8,
            session_len: 64,
            tokens_offset: 16,
            bos: 1,
            prompt: &[1],
            tok_pieces: &[b"<0x0A>".to_vec()],
            tok_scores: &[-1.5],
            vocab: vec![&[0xe2, 0x80]],
        };
        let read: serde_json::Value = serde_json::from_str(&info.json()).expect("JSON");
        assert_eq!(read["blob"], path);
        assert_eq!(read["vocab"], serde_json::json!([[0xe2, 0x80]]));
        assert_eq!(read["tok_scores"], serde_json::json!([-1.5]));
    }
}
