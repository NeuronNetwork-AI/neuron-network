use neuron_sequencer::lane::Answer;

#[cfg(test)]
mod tests;

const FINGERPRINT_BYTES_SHOWN: usize = 8;

pub fn summary(answer: &Answer) -> String {
    format!(
        "{} tokens ended {} fingerprint {}",
        answer.tokens.len(),
        answer.ended,
        hex::encode(&answer.fingerprint[..FINGERPRINT_BYTES_SHOWN])
    )
}

pub fn first_difference(recorded: &Answer, ran: &Answer) -> String {
    let (theirs, ours) = (&recorded.tokens, &ran.tokens);
    let shared = theirs.iter().zip(ours).take_while(|(a, b)| a == b).count();
    if shared < theirs.len().max(ours.len()) {
        format!("first different token at {shared}")
    } else if recorded.ended == ran.ended && recorded.fingerprint != ran.fingerprint {
        "the same tokens, another fingerprint".to_string()
    } else {
        "the same tokens, recorded otherwise".to_string()
    }
}
