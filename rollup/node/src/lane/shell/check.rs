use {
    crate::lane::{
        adapters::runner::Runner,
        core::request::{request_of, Request},
    },
    neuron_sequencer::lane::{Answer, Conversation},
    solana_pubkey::Pubkey,
    std::sync::Arc,
};

const FINGERPRINT_BYTES_SHOWN: usize = 8;

#[derive(Clone)]
pub enum Answers {
    Run(Arc<Runner>),
    Trust,
}

pub fn check_answers(
    runner: &Runner,
    recorded: &[Answer],
    mut conversation: impl FnMut(&Pubkey) -> Option<Conversation>,
) -> Vec<String> {
    let mut details = Vec::new();
    let mut requests = Vec::new();
    let mut asked = Vec::new();
    for (i, answer) in recorded.iter().enumerate() {
        let request = conversation(&answer.conversation).map(|state| Request {
            conversation: answer.conversation,
            state,
        });
        match request.filter(|r| r.state.waiting && r.key() == request_of(answer)) {
            Some(request) => {
                requests.push(request);
                asked.push((i, answer));
            }
            None => details.push(format!(
                "answer {i} ({} at slot {}): the conversation isn't waiting on that request",
                answer.conversation, answer.request_slot
            )),
        }
    }
    let results = runner.run(&requests, |_, _| {});
    for ((i, answer), result) in asked.into_iter().zip(results) {
        match result {
            Ok(written) if written.answer == *answer => {}
            Ok(written) => details.push(format!(
                "answer {i} ({} at slot {}): recorded {}, ran {}; {}",
                answer.conversation,
                answer.request_slot,
                summary(answer),
                summary(&written.answer),
                first_difference(answer, &written.answer)
            )),
            Err(e) => details.push(format!(
                "answer {i} ({}): can't run it: {e}",
                answer.conversation
            )),
        }
    }
    details
}

fn summary(answer: &Answer) -> String {
    format!(
        "{} tokens ended {} fingerprint {}",
        answer.tokens.len(),
        answer.ended,
        hex::encode(&answer.fingerprint[..FINGERPRINT_BYTES_SHOWN])
    )
}

fn first_difference(recorded: &Answer, ran: &Answer) -> String {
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
