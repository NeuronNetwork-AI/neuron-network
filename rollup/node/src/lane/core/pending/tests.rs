use {
    super::*,
    crate::lane::core::fixtures,
    neuron_sequencer::lane::{Conversation, ENDED_TURN},
};

fn key(n: u8) -> Pubkey {
    Pubkey::new_from_array([n; 32])
}

fn held(conversation: u8, question: &[u32], answer: &[u32]) -> Held {
    let state = Conversation {
        tokens: question.to_vec(),
        capacity: 20,
        request_slot: question.len() as u64,
        max_new: 5,
        ..fixtures::waiting()
    };
    Held {
        request: Request {
            conversation: key(conversation),
            state,
        },
        answer: Answer {
            conversation: key(conversation),
            request_slot: question.len() as u64,
            ..fixtures::answer(answer)
        },
    }
}

fn open(_: &Pubkey) -> bool {
    false
}

#[test]
fn an_answer_waits_until_its_conversation_has_been_quiet_for_ten_minutes() {
    let mut pending = Pending::default();
    pending.add(0, held(1, &[1, 300], &[7, 8]));
    assert!(pending.take_due(599, &open).is_empty());
    assert_eq!(pending.len(), 1);
    assert_eq!(pending.take_due(600, &open).len(), 1);
    assert_eq!(pending.len(), 0);
}

#[test]
fn a_new_answer_restarts_the_quiet_time() {
    let mut pending = Pending::default();
    pending.add(0, held(1, &[1, 300], &[7, 8]));
    pending.add(500, held(1, &[1, 300, 7, 8, 9], &[5]));
    assert!(pending.take_due(1_099, &open).is_empty());
    assert_eq!(pending.take_due(1_100, &open).len(), 2);
}

#[test]
fn a_conversation_that_keeps_talking_is_checked_after_an_hour() {
    let mut pending = Pending::default();
    for n in 0..8 {
        pending.add(n * 500, held(1, &[1, 300 + n as u32], &[7]));
    }
    assert!(pending.take_due(3_599, &open).is_empty());
    assert_eq!(pending.take_due(3_600, &open).len(), 8);
}

#[test]
fn a_closed_conversation_is_checked_at_once_and_the_others_wait() {
    let mut pending = Pending::default();
    pending.add(0, held(1, &[1, 300], &[7]));
    pending.add(0, held(2, &[1, 301], &[7]));
    let due = pending.take_due(1, &|c| *c == key(1));
    assert_eq!(due.len(), 1);
    assert_eq!(due[0].request.conversation, key(1));
    assert_eq!(pending.conversations(), vec![key(2)]);
}

#[test]
fn what_is_taken_for_checking_is_in_the_order_it_arrived() {
    let mut pending = Pending::default();
    pending.add(0, held(1, &[1, 300], &[7, 8]));
    pending.add(1, held(1, &[1, 300, 7, 8, 9], &[5]));
    let taken = pending.take_due(10_000, &open);
    let lens: Vec<usize> = taken.iter().map(|h| h.request.state.tokens.len()).collect();
    assert_eq!(lens, vec![2, 5]);
}

#[test]
fn the_answers_of_one_conversation_that_follow_each_other_are_one_pass() {
    let first = held(1, &[1, 300], &[7, 8]);
    let second = held(1, &[1, 300, 7, 8, 9], &[5]);
    let (runs, unreadable) = runs(vec![first, second]);
    assert!(unreadable.is_empty());
    assert_eq!(runs.len(), 1);
    assert_eq!(runs[0].text.tokens, vec![1, 300, 7, 8, 9, 5]);
    let claims: Vec<(usize, usize)> = runs[0]
        .text
        .claims
        .iter()
        .map(|c| (c.from, c.len))
        .collect();
    assert_eq!(claims, vec![(2, 2), (5, 1)]);
    assert_eq!(runs[0].held.len(), 2);
}

#[test]
fn a_rewound_conversation_is_a_pass_for_each_branch() {
    let first = held(1, &[1, 300], &[7, 8]);
    let rewound = held(1, &[1, 300, 6, 6, 9], &[5]);
    let (runs, _) = runs(vec![first, rewound]);
    assert_eq!(runs.len(), 2);
}

#[test]
fn a_question_that_adds_no_words_is_its_own_pass() {
    let first = held(1, &[1, 300], &[7, 8]);
    let again = held(1, &[1, 300, 7, 8], &[5]);
    let (runs, _) = runs(vec![first, again]);
    assert_eq!(runs.len(), 2);
}

#[test]
fn answers_of_different_conversations_or_sampling_are_other_passes() {
    let a = held(1, &[1, 300], &[7, 8]);
    let b = held(2, &[1, 300, 7, 8, 9], &[5]);
    assert_eq!(runs(vec![a.clone(), b]).0.len(), 2);
    let mut warmer = held(1, &[1, 300, 7, 8, 9], &[5]);
    warmer.request.state.temp_q16 = 60_000;
    assert_eq!(runs(vec![a, warmer]).0.len(), 2);
}

#[test]
fn an_answer_that_ended_in_no_known_way_is_given_back_unread() {
    let mut odd = held(1, &[1, 300], &[7, 8]);
    odd.answer.ended = ENDED_TURN + 100;
    let fine = held(2, &[1, 300], &[7, 8]);
    let (runs, unreadable) = runs(vec![odd, fine]);
    assert_eq!(runs.len(), 1);
    assert_eq!(unreadable.len(), 1);
}
