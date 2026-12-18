//! Byte-level BPE, GPT-2 style: the tokenizer of SmolLM2, Qwen3 and many Hugging Face models,
//! loaded from `tokenizer.json`.
//!
//! Encoding splits the text into pieces, turns each piece's bytes into printable characters
//! (GPT-2's byte table), and applies the merges in rank order. Every byte is in the
//! vocabulary, so nothing is unknown. Two ways of splitting are known, read from the file's
//! `pre_tokenizer`:
//! - SmolLM2's: each digit alone, then GPT-2's pattern (contractions, words, numbers,
//!   punctuation runs and spaces, a single space joining the piece after it).
//! - Qwen's: one regular expression (see [`QWEN_PATTERN`]): a word may take one symbol or
//!   space in front of it, each digit stands alone, and line breaks end the piece before them.
//!   Qwen also asks for Unicode NFC first; text is taken as already NFC (what keyboards and
//!   browsers send, and both test texts are).

use super::tokenizer::TextTokenizer;
use serde_json::Value;
use std::{
    collections::HashMap,
    format,
    string::{String, ToString},
    sync::Mutex,
    vec::Vec,
};

pub struct Bpe {
    vocab: HashMap<String, u32>,
    ranks: HashMap<(String, String), usize>,
    /// The bytes each token stands for.
    pieces: Vec<Vec<u8>>,
    byte_char: [char; 256],
    bos: u32,
    split: Split,
    /// Added tokens (`<|im_start|>` and the like) by their text, longest first: in text to
    /// encode they're one token each, never split.
    specials: Vec<(String, u32)>,
    /// Pieces already encoded (stories repeat their words).
    cache: Mutex<HashMap<String, Vec<u32>>>,
}

/// GPT-2's table from bytes to printable characters: printable Latin-1 bytes stand for
/// themselves, the rest move up past U+0100.
fn bytes_to_unicode() -> [char; 256] {
    let printable = |b: u32| {
        (b'!' as u32..=b'~' as u32).contains(&b)
            || (0xA1..=0xAC).contains(&b)
            || (0xAE..=0xFF).contains(&b)
    };
    let mut table = ['\0'; 256];
    let mut next = 0u32;
    for b in 0..256u32 {
        table[b as usize] = if printable(b) {
            char::from_u32(b).unwrap()
        } else {
            next += 1;
            char::from_u32(255 + next).unwrap()
        };
    }
    table
}

/// How text is cut into pieces before the merges.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Split {
    /// Each digit alone, then GPT-2's pattern (SmolLM2).
    Gpt2Digits,
    /// Qwen's pattern.
    Qwen,
}

/// Qwen2's and Qwen3's pre-tokenizer pattern, as `tokenizer.json` spells it.
pub const QWEN_PATTERN: &str = r"(?i:'s|'t|'re|'ve|'m|'ll|'d)|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+";

/// The split `tokenizer.json` asks for, or an error for one this file doesn't implement.
fn split_of(t: &Value) -> Result<Split, String> {
    match t["normalizer"]
        .as_object()
        .and_then(|n| n.get("type"))
        .and_then(Value::as_str)
    {
        None | Some("NFC") => {}
        Some(other) => {
            return Err(format!(
                "tokenizer.json: normalizer {other} isn't supported"
            ))
        }
    }
    let pre = &t["pre_tokenizer"];
    let steps: Vec<&Value> = match pre["type"].as_str() {
        Some("Sequence") => pre["pretokenizers"]
            .as_array()
            .map(|a| a.iter().collect())
            .unwrap_or_default(),
        _ => std::vec![pre],
    };
    let kind = |v: &Value| v["type"].as_str().unwrap_or("").to_string();
    let kinds: Vec<String> = steps.iter().map(|v| kind(v)).collect();
    if kinds == ["Digits", "ByteLevel"]
        && steps[0]["individual_digits"] == Value::Bool(true)
        && steps[1]["use_regex"] != Value::Bool(false)
    {
        return Ok(Split::Gpt2Digits);
    }
    if kinds == ["Split", "ByteLevel"]
        && steps[0]["pattern"]["Regex"].as_str() == Some(QWEN_PATTERN)
        && steps[0]["behavior"].as_str() == Some("Isolated")
        && steps[0]["invert"] != Value::Bool(true)
        && steps[1]["use_regex"] == Value::Bool(false)
        && steps[1]["add_prefix_space"] != Value::Bool(true)
    {
        return Ok(Split::Qwen);
    }
    Err(format!(
        "tokenizer.json: pre-tokenizer {kinds:?} isn't supported"
    ))
}

impl Bpe {
    /// `tokenizer.json` with `bos` as the start token (from the model's config).
    pub fn parse(json: &[u8], bos: u32) -> Result<Bpe, String> {
        let t: Value = serde_json::from_slice(json).map_err(|e| format!("tokenizer.json: {e}"))?;
        let model = &t["model"];
        if model["type"].as_str() != Some("BPE") {
            return Err("tokenizer.json: not a BPE model".into());
        }
        let split = split_of(&t)?;
        let byte_char = bytes_to_unicode();
        let char_byte: HashMap<char, u8> = byte_char
            .iter()
            .enumerate()
            .map(|(b, &c)| (c, b as u8))
            .collect();
        let mut vocab: HashMap<String, u32> = HashMap::new();
        for (k, v) in model["vocab"]
            .as_object()
            .ok_or("tokenizer.json: no vocab")?
        {
            vocab.insert(k.clone(), v.as_u64().ok_or("bad id")? as u32);
        }
        // Added tokens (<|endoftext|> and the like) are whole tokens; they stay as their text.
        let mut special: HashMap<u32, String> = HashMap::new();
        for a in t["added_tokens"].as_array().into_iter().flatten() {
            if let (Some(id), Some(s)) = (a["id"].as_u64(), a["content"].as_str()) {
                special.insert(id as u32, s.into());
                vocab.entry(s.into()).or_insert(id as u32);
            }
        }
        let mut ranks = HashMap::new();
        for (i, m) in model["merges"]
            .as_array()
            .ok_or("tokenizer.json: no merges")?
            .iter()
            .enumerate()
        {
            let (a, b) = match m {
                Value::String(s) => {
                    let (a, b) = s.split_once(' ').ok_or("bad merge")?;
                    (a.to_string(), b.to_string())
                }
                Value::Array(p) if p.len() == 2 => (
                    p[0].as_str().unwrap_or("").to_string(),
                    p[1].as_str().unwrap_or("").to_string(),
                ),
                _ => return Err("bad merge".into()),
            };
            ranks.insert((a, b), i);
        }
        let mut specials: Vec<(String, u32)> =
            special.iter().map(|(&id, s)| (s.clone(), id)).collect();
        specials.sort_by(|a, b| b.0.len().cmp(&a.0.len()).then(a.1.cmp(&b.1)));
        let n = vocab.values().copied().max().map_or(0, |m| m as usize + 1);
        let mut pieces = std::vec![Vec::new(); n];
        for (s, &id) in &vocab {
            pieces[id as usize] = match special.get(&id) {
                Some(text) => text.as_bytes().to_vec(),
                None => s
                    .chars()
                    .map(|c| char_byte.get(&c).copied().unwrap_or(b'?'))
                    .collect(),
            };
        }
        Ok(Bpe {
            vocab,
            ranks,
            pieces,
            byte_char,
            bos,
            split,
            specials,
            cache: Mutex::new(HashMap::new()),
        })
    }

    pub fn vocab_size(&self) -> usize {
        self.pieces.len()
    }

    /// The text's pieces, the way this tokenizer cuts them.
    pub fn pieces_of<'a>(&self, text: &'a str) -> Vec<&'a str> {
        match self.split {
            Split::Gpt2Digits => split(text),
            Split::Qwen => qwen_split(text),
        }
    }

    /// One piece's tokens: its bytes as characters, merged in rank order.
    fn encode_piece(&self, piece: &str) -> Vec<u32> {
        if let Some(hit) = self.cache.lock().unwrap().get(piece) {
            return hit.clone();
        }
        let mut word: Vec<String> = piece
            .bytes()
            .map(|b| self.byte_char[b as usize].to_string())
            .collect();
        while word.len() > 1 {
            let best = (0..word.len() - 1)
                .filter_map(|i| {
                    self.ranks
                        .get(&(word[i].clone(), word[i + 1].clone()))
                        .map(|&r| (r, i))
                })
                .min();
            let Some((_, i)) = best else { break };
            let (a, b) = (word[i].clone(), word[i + 1].clone());
            // Merge every occurrence of this pair, left to right.
            let mut out = Vec::with_capacity(word.len());
            let mut j = 0;
            while j < word.len() {
                if j + 1 < word.len() && word[j] == a && word[j + 1] == b {
                    out.push(format!("{a}{b}"));
                    j += 2;
                } else {
                    out.push(word[j].clone());
                    j += 1;
                }
            }
            word = out;
        }
        let ids: Vec<u32> = word
            .iter()
            .map(|s| self.vocab.get(s).copied().unwrap_or(0))
            .collect();
        self.cache.lock().unwrap().insert(piece.into(), ids.clone());
        ids
    }
}

/// The text's pieces: each digit on its own, then GPT-2's pattern on what's between
/// (`'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+`).
pub fn split(text: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut start = 0;
    for (i, c) in text.char_indices() {
        if c.is_numeric() {
            gpt2_split(&text[start..i], &mut out);
            out.push(&text[i..i + c.len_utf8()]);
            start = i + c.len_utf8();
        }
    }
    gpt2_split(&text[start..], &mut out);
    out
}

fn gpt2_split<'a>(s: &'a str, out: &mut Vec<&'a str>) {
    let cs: Vec<(usize, char)> = s.char_indices().collect();
    let at = |k: usize| if k < cs.len() { cs[k].0 } else { s.len() };
    let letter = |c: char| c.is_alphabetic();
    let number = |c: char| c.is_numeric();
    let other = |c: char| !c.is_whitespace() && !c.is_alphabetic() && !c.is_numeric();
    let run = |mut k: usize, f: &dyn Fn(char) -> bool| {
        while k < cs.len() && f(cs[k].1) {
            k += 1;
        }
        k
    };
    let mut i = 0;
    while i < cs.len() {
        let c = cs[i].1;
        // Contractions.
        if c == '\'' {
            let rest = &s[at(i + 1)..];
            if let Some(n) = ["s", "t", "re", "ve", "m", "ll", "d"]
                .iter()
                .find(|x| rest.starts_with(**x))
                .map(|x| x.len())
            {
                let j = i + 1 + n;
                out.push(&s[at(i)..at(j)]);
                i = j;
                continue;
            }
        }
        // An optional space, then letters, digits, or other symbols.
        let (lead, k) = if c == ' ' && i + 1 < cs.len() && !cs[i + 1].1.is_whitespace() {
            (1, i + 1)
        } else {
            (0, i)
        };
        let ck = cs[k].1;
        let end = if letter(ck) {
            run(k, &letter)
        } else if number(ck) {
            run(k, &number)
        } else if other(ck) {
            run(k, &other)
        } else {
            k
        };
        if end > k {
            out.push(&s[at(i)..at(end)]);
            i = end;
            continue;
        }
        let _ = lead;
        // Whitespace: a run, leaving its last character to the piece after it when one follows.
        let j = run(i, &|c: char| c.is_whitespace());
        let end = if j < cs.len() && j - i > 1 {
            j - 1
        } else {
            j.max(i + 1)
        };
        out.push(&s[at(i)..at(end)]);
        i = end;
    }
}

/// A Unicode class as sorted ranges, read from regex-syntax's tables.
struct Class(Vec<(char, char)>);

impl Class {
    fn of(pattern: &str) -> Class {
        use regex_syntax::hir::{Class as C, HirKind};
        let hir = regex_syntax::parse(pattern).expect("class");
        match hir.kind() {
            HirKind::Class(C::Unicode(u)) => {
                Class(u.ranges().iter().map(|r| (r.start(), r.end())).collect())
            }
            _ => panic!("not a Unicode class: {pattern}"),
        }
    }
    fn has(&self, c: char) -> bool {
        self.0
            .binary_search_by(|&(a, b)| {
                if b < c {
                    std::cmp::Ordering::Less
                } else if a > c {
                    std::cmp::Ordering::Greater
                } else {
                    std::cmp::Ordering::Equal
                }
            })
            .is_ok()
    }
}

/// Letters (`\p{L}`), numbers (`\p{N}`) and white space (`\s`), exactly as the pattern means them.
struct Classes {
    letter: Class,
    number: Class,
    space: Class,
}

fn classes() -> &'static Classes {
    static C: std::sync::OnceLock<Classes> = std::sync::OnceLock::new();
    C.get_or_init(|| Classes {
        letter: Class::of(r"\p{L}"),
        number: Class::of(r"\p{N}"),
        space: Class::of(r"\s"),
    })
}

/// The text's pieces under [`QWEN_PATTERN`], matched leftmost-first like the regular
/// expression: at each place the first alternative that matches takes its piece.
pub fn qwen_split(s: &str) -> Vec<&str> {
    let k = classes();
    let cs: Vec<(usize, char)> = s.char_indices().collect();
    let at = |i: usize| if i < cs.len() { cs[i].0 } else { s.len() };
    let letter = |c: char| {
        if c.is_ascii() {
            c.is_ascii_alphabetic()
        } else {
            k.letter.has(c)
        }
    };
    let number = |c: char| {
        if c.is_ascii() {
            c.is_ascii_digit()
        } else {
            k.number.has(c)
        }
    };
    let space = |c: char| {
        if c.is_ascii() {
            matches!(c, ' ' | '\t' | '\n' | '\x0b' | '\x0c' | '\r')
        } else {
            k.space.has(c)
        }
    };
    let newline = |c: char| c == '\r' || c == '\n';
    let other = |c: char| !space(c) && !letter(c) && !number(c);
    let run = |mut i: usize, f: &dyn Fn(char) -> bool| {
        while i < cs.len() && f(cs[i].1) {
            i += 1;
        }
        i
    };
    let mut out = Vec::new();
    let mut i = 0;
    while i < cs.len() {
        let c = cs[i].1;
        let next = cs.get(i + 1).map(|x| x.1);
        let end = 'm: {
            // (?i:'s|'t|'re|'ve|'m|'ll|'d)
            if c == '\'' {
                let rest = &s[at(i + 1)..];
                for x in ["s", "t", "re", "ve", "m", "ll", "d"] {
                    if rest.len() >= x.len()
                        && rest.is_char_boundary(x.len())
                        && rest[..x.len()].eq_ignore_ascii_case(x)
                    {
                        break 'm i + 1 + x.len();
                    }
                }
            }
            // [^\r\n\p{L}\p{N}]?\p{L}+
            if !newline(c) && !letter(c) && !number(c) && next.is_some_and(letter) {
                break 'm run(i + 1, &letter);
            }
            if letter(c) {
                break 'm run(i, &letter);
            }
            // \p{N}
            if number(c) {
                break 'm i + 1;
            }
            // ` ?[^\s\p{L}\p{N}]+[\r\n]*`
            if c == ' ' && next.is_some_and(other) {
                break 'm run(run(i + 1, &other), &newline);
            }
            if other(c) {
                break 'm run(run(i, &other), &newline);
            }
            // White space from here on.
            let j = run(i, &space);
            // \s*[\r\n]+: up to the run's last line break.
            if let Some(last) = (i..j).rev().find(|&x| newline(cs[x].1)) {
                break 'm last + 1;
            }
            // \s+(?!\S): the run, less its last character when something follows.
            if j == cs.len() {
                break 'm j;
            }
            if j - i > 1 {
                break 'm j - 1;
            }
            // \s+
            j
        };
        out.push(&s[at(i)..at(end)]);
        i = end;
    }
    out
}

impl TextTokenizer for Bpe {
    fn encode(&self, text: &str, bos: bool) -> Vec<u32> {
        let mut ids = if bos { std::vec![self.bos] } else { Vec::new() };
        // Added tokens first (a chat template's <|im_start|>), then ordinary text between them.
        let mut rest = text;
        while !rest.is_empty() {
            let next = self
                .specials
                .iter()
                .filter_map(|(s, id)| rest.find(s.as_str()).map(|at| (at, s.len(), *id)))
                .min_by_key(|&(at, len, _)| (at, std::cmp::Reverse(len)));
            let (plain, after) = match next {
                Some((at, len, id)) => {
                    let (plain, tail) = rest.split_at(at);
                    for piece in self.pieces_of(plain) {
                        ids.extend(self.encode_piece(piece));
                    }
                    ids.push(id);
                    (None, &tail[len..])
                }
                None => (Some(rest), ""),
            };
            if let Some(p) = plain {
                for piece in self.pieces_of(p) {
                    ids.extend(self.encode_piece(piece));
                }
            }
            rest = after;
        }
        ids
    }
    fn decoded_piece(&self, tok: u32) -> Vec<u8> {
        self.pieces.get(tok as usize).cloned().unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_like_gpt2() {
        assert_eq!(split("Hello world"), ["Hello", " world"]);
        assert_eq!(
            split("I'm here, ok?"),
            ["I", "'m", " here", ",", " ok", "?"]
        );
        assert_eq!(split("a  b"), ["a", " ", " b"]);
        assert_eq!(split("x\nY"), ["x", "\n", "Y"]);
        assert_eq!(split("in 2024!"), ["in", " ", "2", "0", "2", "4", "!"]);
        assert_eq!(split("end.  "), ["end", ".", "  "]);
        assert_eq!(split(" \"Hi\""), [" \"", "Hi", "\""]);
    }

    #[test]
    fn splits_like_qwen() {
        assert_eq!(qwen_split("Hello world"), ["Hello", " world"]);
        assert_eq!(
            qwen_split("I'm here, ok?"),
            ["I", "'m", " here", ",", " ok", "?"]
        );
        assert_eq!(qwen_split("a  b"), ["a", " ", " b"]);
        assert_eq!(qwen_split("x\nY"), ["x", "\n", "Y"]);
        assert_eq!(qwen_split("in 2024!"), ["in", " ", "2", "0", "2", "4", "!"]);
        assert_eq!(qwen_split("end.  "), ["end", ".", "  "]);
        assert_eq!(qwen_split(" \"Hi\""), [" \"", "Hi", "\""]);
        assert_eq!(qwen_split("a.\n\n  b"), ["a", ".\n\n", " ", " b"]);
        assert_eq!(qwen_split("x \n\n y"), ["x", " \n\n", " y"]);
        assert_eq!(qwen_split("IT'S"), ["IT", "'S"]);
    }

    #[test]
    fn byte_table_matches_gpt2() {
        let t = bytes_to_unicode();
        assert_eq!(t[b' ' as usize], 'Ġ');
        assert_eq!(t[b'\n' as usize], 'Ċ');
        assert_eq!(t[b'A' as usize], 'A');
    }
}
