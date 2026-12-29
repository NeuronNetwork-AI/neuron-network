pub fn reply_opening(tokenizer_settings: &str) -> &'static str {
    if tokenizer_settings.contains("enable_thinking") {
        "<think>\n\n</think>\n\n"
    } else {
        ""
    }
}
