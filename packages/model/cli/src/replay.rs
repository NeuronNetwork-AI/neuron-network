//! `neuron-llm replay`: a story's session run again from the model's bytes, with nothing read
//! from packages/model/weights. packages/model/scripts/replay.cjs reads those bytes and the story's StartSession from a
//! chain, runs this, and compares what comes out with what the chain recorded.
//!
//!   neuron-llm replay --blob FILE --tag HEX --max-seq N --prompt 1,403,…
//!                     [--temp-q16 T --min-p-q16 P --seed S] [--units N]
//!                     [--session-out FILE] [--by-kind-out FILE]
//!
//! `--blob` is the model as it is stored on chain (the model account's bytes after its
//! header), `--tag` the model's address as 64 hex digits (a session keeps it), and the rest is
//! StartSession's data. `--units N` stops after N units, for a story that isn't finished;
//! without it the session runs to its end.
//!
//! One line of JSON on stdout:
//! - `trace`: a letter for each unit, in order: `L` a layer, `P` the end of a prompt position
//!   (the next token is given), `C` a unit of a classifier that takes several and isn't the
//!   last, `T` the end of a position that picked a token;
//! - `tokens`: the tokens picked, one for each `T`, and `pieces`: what the program logs for
//!   each (hex);
//! - `prompt`: the prompt's text (hex);
//! - `done`: why the session stopped (0 if it hasn't), `pos`, `n_tokens`;
//! - `layout`: where the residual, the tokens and the cache start in the session, so a
//!   difference can be named;
//! - `session_sha256`: SHA-256 of the session's bytes, which `--session-out` writes;
//! - `by_kind_sha256`: the same for the session with its cache in the order the program used
//!   when it wrote its first story (`cache_by_kind` in packages/model/core/src/host/replay.rs), which
//!   `--by-kind-out` writes.

use crate::{read, sha256_hex, Args};
use neuron_llm_core::{
    host::replay::{cache_by_kind, replay},
    layout::Sampling,
};
use std::path::PathBuf;

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 || !s.is_ascii() {
        return None;
    }
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).ok())
        .collect()
}

pub fn run(a: &Args) {
    let need = |flag: &str| {
        a.get(flag).unwrap_or_else(|| {
            panic!("replay needs {flag} (packages/model/scripts/replay.cjs gives it everything)")
        })
    };
    let blob = read(&PathBuf::from(need("--blob")));
    let tag: [u8; 32] = unhex(need("--tag"))
        .and_then(|t| t.try_into().ok())
        .expect("--tag is 64 hex digits");
    let prompt: Vec<u32> = need("--prompt")
        .split(',')
        .map(|t| {
            t.trim()
                .parse()
                .expect("--prompt is token ids, comma separated")
        })
        .collect();
    let sampling = Sampling {
        temp_q16: a.num("--temp-q16", 0),
        min_p_q16: a.num("--min-p-q16", 0),
        seed: a.num("--seed", 0),
    };
    let max_seq: usize = need("--max-seq").parse().expect("--max-seq");
    let units = a.get("--units").map(|u| u.parse().expect("--units"));
    let r = replay(&blob, &tag, max_seq, &prompt, sampling, units).unwrap_or_else(|e| {
        eprintln!("{e}");
        std::process::exit(2)
    });
    let by_kind = cache_by_kind(&r.session, &r.cfg, &r.layout);
    for (flag, bytes) in [("--session-out", &r.session), ("--by-kind-out", &by_kind)] {
        if let Some(out) = a.get(flag) {
            std::fs::write(out, bytes).unwrap_or_else(|e| panic!("{out}: {e}"));
        }
    }
    let list = |v: Vec<String>| v.join(",");
    println!(
        "{{\"trace\":\"{}\",\"tokens\":[{}],\"pieces\":[{}],\"prompt\":\"{}\",\"done\":{},\"pos\":{},\"n_tokens\":{},\"layout\":{{\"x\":{},\"tokens\":{},\"kv\":{},\"len\":{}}},\"session_sha256\":\"{}\",\"by_kind_sha256\":\"{}\"}}",
        r.trace,
        list(r.tokens.iter().map(|t| t.to_string()).collect()),
        list(r.pieces.iter().map(|p| format!("\"{}\"", hex(p))).collect()),
        hex(&r.prompt),
        r.done,
        r.pos,
        r.n_tokens,
        r.layout.x,
        r.layout.tokens,
        r.layout.kv,
        r.layout.len,
        sha256_hex(&r.session),
        sha256_hex(&by_kind),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unhex_reads_what_hex_writes_and_refuses_the_rest() {
        assert_eq!(
            unhex(&hex(&[0, 1, 0xab, 0xff])),
            Some(vec![0, 1, 0xab, 0xff])
        );
        assert_eq!(unhex("abc"), None);
        assert_eq!(unhex("zz"), None);
        assert_eq!(unhex("é0"), None);
    }
}
