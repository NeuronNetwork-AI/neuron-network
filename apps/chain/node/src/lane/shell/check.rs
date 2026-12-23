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

pub fn claimed<'a>(
    recorded: &'a [Answer],
    mut conversation: impl FnMut(&Pubkey) -> Option<Conversation>,
) -> (Vec<(usize, Request, &'a Answer)>, Vec<String>) {
    let mut details = Vec::new();
    let mut asked = Vec::new();
    for (i, answer) in recorded.iter().enumerate() {
        let request = conversation(&answer.conversation).map(|state| Request {
            conversation: answer.conversation,
            state,
        });
        match request.filter(|r| r.state.waiting && r.key() == request_of(answer)) {
            Some(request) => asked.push((i, request, answer)),
            None => details.push(format!(
                "answer {i} ({} at slot {}): the conversation isn't waiting on that request",
                answer.conversation, answer.request_slot
            )),
        }
    }
    (asked, details)
}

/// What `check_answers` found: what differs, the answers it ran again, and how many it took as
/// recorded because this machine has no room for their model (`Runner::has_room_to_check`).
pub struct Checked<'a> {
    pub details: Vec<String>,
    pub run: Vec<&'a Answer>,
    pub taken: u64,
}

pub fn check_answers<'a>(
    runner: &Runner,
    recorded: &'a [Answer],
    conversation: impl FnMut(&Pubkey) -> Option<Conversation>,
) -> Checked<'a> {
    let (claimed, mut details) = claimed(recorded, conversation);
    let (claimed, taken): (Vec<_>, Vec<_>) = claimed
        .into_iter()
        .partition(|(_, request, _)| runner.has_room_to_check(&request.state.model));
    let requests: Vec<Request> = claimed.iter().map(|(_, r, _)| r.clone()).collect();
    let asked: Vec<(usize, &Answer)> = claimed.iter().map(|(i, _, a)| (*i, *a)).collect();
    let run = asked.iter().map(|(_, a)| *a).collect();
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
    Checked {
        details,
        run,
        taken: taken.len() as u64,
    }
}
