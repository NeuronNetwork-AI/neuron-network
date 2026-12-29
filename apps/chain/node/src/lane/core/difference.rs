use {crate::difference::WordsPart, neuron_sequencer::lane::Answer};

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

fn first_other_word(theirs: &[u32], ours: &[u32]) -> Option<usize> {
    let shared = theirs.iter().zip(ours).take_while(|(a, b)| a == b).count();
    (shared < theirs.len().max(ours.len())).then_some(shared)
}

pub fn words_part(recorded: &Answer, ran: &Answer) -> WordsPart {
    let at = first_other_word(&recorded.tokens, &ran.tokens);
    WordsPart {
        at,
        recorded: at.and_then(|i| recorded.tokens.get(i).copied()),
        ran: at.and_then(|i| ran.tokens.get(i).copied()),
    }
}

pub fn first_difference(recorded: &Answer, ran: &Answer) -> String {
    let (theirs, ours) = (&recorded.tokens, &ran.tokens);
    if let Some(at) = first_other_word(theirs, ours) {
        format!("first different token at {at}")
    } else if recorded.ended == ran.ended && recorded.fingerprint != ran.fingerprint {
        "the same tokens, another fingerprint".to_string()
    } else {
        "the same tokens, recorded otherwise".to_string()
    }
}
