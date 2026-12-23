#![cfg(feature = "host")]

use neuron_llm_core::host::tokenizer::Tokenizer;

const SPACE: u32 = 259;

fn piece(bytes: &[u8]) -> Vec<u8> {
    let mut out = 0f32.to_le_bytes().to_vec();
    out.extend((bytes.len() as i32).to_le_bytes());
    out.extend(bytes);
    out
}

fn file() -> Vec<u8> {
    let mut out = vec![0; 4];
    out.extend(piece(b"<unk>"));
    out.extend(piece(b"<s>"));
    out.extend(piece(b"</s>"));
    for byte in 0..=255u8 {
        out.extend(piece(format!("<0x{byte:02X}>").as_bytes()));
    }
    out.extend(piece(b" "));
    out
}

fn byte_tokenizer() -> Tokenizer {
    Tokenizer::parse(&file(), 260).unwrap()
}

fn decoded(tokenizer: &Tokenizer, tokens: &[u32]) -> Vec<u8> {
    tokens
        .iter()
        .flat_map(|&token| tokenizer.decoded_piece(token))
        .collect()
}

#[track_caller]
fn assert_round_trips(text: &str) {
    let tokenizer = byte_tokenizer();

    let tokens = tokenizer.encode(text, false);

    assert_eq!(
        decoded(&tokenizer, &tokens),
        format!(" {text}").into_bytes()
    );
}

#[test]
fn emoji_survive_a_round_trip() {
    assert_round_trips("go 👩‍👩‍👧 🇫🇷");
}

#[test]
fn combining_marks_survive_a_round_trip() {
    assert_round_trips("e\u{301} n\u{303}\u{308}");
}

#[test]
fn arabic_with_its_marks_survives_a_round_trip() {
    assert_round_trips("مَرْحَبًا ١٢");
}

#[test]
fn control_characters_and_a_replacement_character_survive_a_round_trip() {
    assert_round_trips("\0\t\r\n\u{FFFD}");
}

#[test]
fn empty_text_is_only_the_start_token_when_asked_for() {
    let tokenizer = byte_tokenizer();

    assert_eq!(tokenizer.encode("", true), [1]);
    assert_eq!(tokenizer.encode("", false), Vec::<u32>::new());
}

#[test]
fn text_of_only_spaces_keeps_every_space() {
    let tokens = byte_tokenizer().encode("  ", false);

    assert_eq!(tokens, [SPACE, SPACE, SPACE]);
}

#[test]
fn a_special_token_typed_as_text_stays_text() {
    let tokens = byte_tokenizer().encode("<s>", false);

    assert_eq!(tokens, [SPACE, 63, 118, 65]);
}

#[test]
fn a_byte_token_that_is_not_hex_stands_for_itself() {
    let mut bytes = vec![0; 4];
    bytes.extend(piece(b"<0xZZ>"));
    let tokenizer = Tokenizer::parse(&bytes, 1).unwrap();

    assert_eq!(tokenizer.decoded_piece(0), b"<0xZZ>");
}

#[test]
fn a_tokenizer_file_cut_short_at_any_length_is_an_error() {
    let bytes = file();

    for length in 0..bytes.len() {
        assert!(Tokenizer::parse(&bytes[..length], 260).is_err(), "{length}");
    }
}

#[test]
fn a_negative_piece_length_is_an_error() {
    let mut bytes = vec![0; 8];
    bytes.extend((-1i32).to_le_bytes());

    let error = Tokenizer::parse(&bytes, 1).err();

    assert_eq!(error.as_deref(), Some("negative piece length"));
}

#[test]
fn a_piece_length_past_the_file_is_an_error() {
    let mut bytes = vec![0; 8];
    bytes.extend(i32::MAX.to_le_bytes());

    let error = Tokenizer::parse(&bytes, 1).err();

    assert_eq!(error.as_deref(), Some("tokenizer truncated"));
}
