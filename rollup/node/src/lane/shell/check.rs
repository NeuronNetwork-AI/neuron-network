use {
    crate::lane::{
        adapters::runner::Runner,
        core::{
            difference::{first_difference, summary},
            picking::{Picker, Share},
            request::{request_of, Request},
        },
    },
    neuron_sequencer::lane::{Answer, Conversation},
    solana_pubkey::Pubkey,
    std::sync::Arc,
};

#[derive(Clone)]
pub enum Answers {
    Run(Arc<Runner>),
    Pick {
        runner: Arc<Runner>,
        picker: Picker,
        share: Share,
    },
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
