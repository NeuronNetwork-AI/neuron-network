#![cfg(feature = "host")]

use neuron_llm_core::host::{
    bpe::{qwen_split, split, Bpe},
    tokenizer::TextTokenizer,
};

const MIXED: &str = " \t👩‍👩‍👧 e\u{301}  مَرْحَبًا ١٢'S\r\n\r\n \u{3000}!?\n ";

fn file(model: &str, normalizer: &str, pre_tokenizer: &str) -> Vec<u8> {
    format!(
        r#"{{"model":{model},"normalizer":{normalizer},"pre_tokenizer":{pre_tokenizer},
        "added_tokens":[{{"id":3,"content":"<|end|>"}}]}}"#
    )
    .into_bytes()
}

const MODEL: &str = r#"{"type":"BPE","vocab":{"a":0,"b":1,"ab":2},"merges":["a b"]}"#;
const DIGITS: &str = r#"{"type":"Sequence","pretokenizers":[
    {"type":"Digits","individual_digits":true},{"type":"ByteLevel"}]}"#;

fn tokenizer() -> Bpe {
    Bpe::parse(&file(MODEL, "null", DIGITS), 3).unwrap()
}

fn refusal(json: &[u8]) -> String {
    Bpe::parse(json, 0).err().expect("an error")
}

#[test]
fn both_ways_of_splitting_lose_no_text() {
    assert_eq!(split(MIXED).concat(), MIXED);
    assert_eq!(qwen_split(MIXED).concat(), MIXED);
}

#[test]
fn text_of_only_whitespace_is_kept_whole() {
    assert_eq!(split(" \n\t ").concat(), " \n\t ");
    assert_eq!(qwen_split(" \n\t ").concat(), " \n\t ");
}

#[test]
fn empty_text_is_only_the_start_token_when_asked_for() {
    let tokenizer = tokenizer();

    assert_eq!(tokenizer.encode("", true), [3]);
    assert_eq!(tokenizer.encode("", false), Vec::<u32>::new());
}

#[test]
fn an_added_token_in_the_text_is_one_token_and_is_never_split() {
    let tokens = tokenizer().encode("ab<|end|>ab", false);

    assert_eq!(tokens, [2, 3, 2]);
}

#[test]
fn half_an_added_token_is_ordinary_text() {
    let tokenizer = tokenizer();

    let tokens = tokenizer.encode("<|end|", false);

    assert_eq!(tokens.len(), 6);
    assert!(!tokens.contains(&3), "{tokens:?}");
}

#[test]
fn a_token_past_the_vocabulary_decodes_to_nothing() {
    let tokenizer = tokenizer();

    assert_eq!(tokenizer.decoded_piece(u32::MAX), b"");
    assert_eq!(tokenizer.decoded_piece(2), b"ab");
}

#[test]
fn a_tokenizer_file_that_is_cut_short_is_an_error() {
    let json = file(MODEL, "null", DIGITS);

    let error = refusal(&json[..json.len() / 2]);

    assert!(error.starts_with("tokenizer.json: "), "{error}");
}

#[test]
fn a_tokenizer_of_another_kind_is_an_error() {
    let json = file(r#"{"type":"WordPiece"}"#, "null", DIGITS);

    assert_eq!(refusal(&json), "tokenizer.json: not a BPE model");
}

#[test]
fn a_normalizer_that_is_not_supported_is_named() {
    let json = file(MODEL, r#"{"type":"Lowercase"}"#, DIGITS);

    assert_eq!(
        refusal(&json),
        "tokenizer.json: normalizer Lowercase isn't supported"
    );
}

#[test]
fn a_splitting_rule_that_is_not_supported_is_an_error() {
    let json = file(MODEL, "null", r#"{"type":"Whitespace"}"#);

    let error = refusal(&json);

    assert!(error.ends_with("isn't supported"), "{error}");
}

#[test]
fn a_tokenizer_with_no_vocabulary_or_a_bad_merge_is_an_error() {
    let no_vocabulary = file(r#"{"type":"BPE","merges":[]}"#, "null", DIGITS);
    let one_sided = file(
        r#"{"type":"BPE","vocab":{},"merges":["ab"]}"#,
        "null",
        DIGITS,
    );

    assert_eq!(refusal(&no_vocabulary), "tokenizer.json: no vocab");
    assert_eq!(refusal(&one_sided), "bad merge");
}
