use {
    super::*,
    crate::lane::core::fixtures,
    neuron_sequencer::lane::{Conversation, ENDED_TURN},
    solana_clock::Slot,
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
        slot: question.len() as Slot,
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

fn no_delay(_: &Pubkey) -> i64 {
    0
}

#[test]
fn an_answer_waits_until_its_conversation_has_been_quiet_for_ten_minutes() {
    let mut pending = Pending::default();
    pending.add(0, held(1, &[1, 300], &[7, 8]));
    assert!(pending.take_due(599, &open, &no_delay).is_empty());
    assert_eq!(pending.len(), 1);
    assert_eq!(pending.take_due(600, &open, &no_delay).len(), 1);
    assert_eq!(pending.len(), 0);
}

#[test]
fn a_new_answer_restarts_the_quiet_time() {
    let mut pending = Pending::default();
    pending.add(0, held(1, &[1, 300], &[7, 8]));
    pending.add(500, held(1, &[1, 300, 7, 8, 9], &[5]));
    assert!(pending.take_due(1_099, &open, &no_delay).is_empty());
    assert_eq!(pending.take_due(1_100, &open, &no_delay).len(), 2);
}

#[test]
fn a_conversation_that_keeps_talking_is_checked_after_an_hour() {
    let mut pending = Pending::default();
    for n in 0..8 {
        pending.add(n * 500, held(1, &[1, 300 + n as u32], &[7]));
    }
    assert!(pending.take_due(3_599, &open, &no_delay).is_empty());
    assert_eq!(pending.take_due(3_600, &open, &no_delay).len(), 8);
}

#[test]
fn a_closed_conversation_is_checked_at_once_and_the_others_wait() {
    let mut pending = Pending::default();
    pending.add(0, held(1, &[1, 300], &[7]));
    pending.add(0, held(2, &[1, 301], &[7]));
    let due = pending.take_due(1, &|c| *c == key(1), &no_delay);
    assert_eq!(due.len(), 1);
    assert_eq!(due[0].request.conversation, key(1));
    assert_eq!(pending.conversations(), vec![key(2)]);
}

#[test]
fn what_is_taken_for_checking_is_in_the_order_it_arrived() {
    let mut pending = Pending::default();
    pending.add(0, held(1, &[1, 300], &[7, 8]));
    pending.add(1, held(1, &[1, 300, 7, 8, 9], &[5]));
    let taken = pending.take_due(10_000, &open, &no_delay);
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

#[test]
fn a_conversations_extra_delay_is_added_to_its_ten_minutes() {
    let mut pending = Pending::default();
    pending.add(0, held(1, &[1, 300], &[7]));
    pending.add(0, held(2, &[1, 301], &[7]));
    let delay = |c: &Pubkey| if *c == key(1) { 90 } else { 0 };
    assert_eq!(pending.take_due(600, &open, &delay).len(), 1);
    assert_eq!(pending.conversations(), vec![key(1)]);
    assert!(pending.take_due(689, &open, &delay).is_empty());
    assert_eq!(pending.take_due(690, &open, &delay).len(), 1);
}

#[test]
fn the_hour_is_the_longest_wait_whatever_the_delay() {
    let mut pending = Pending::default();
    pending.add(0, held(1, &[1, 300], &[7]));
    assert_eq!(pending.take_due(3_600, &open, &|_| 3_000).len(), 1);
}

#[test]
fn what_is_held_is_counted_in_bytes_and_the_oldest_conversation_goes_first_over_the_cap() {
    let mut pending = Pending::with_cap(40);
    assert!(pending.add(0, held(1, &[1, 300], &[7, 8])).is_empty());
    assert!(pending.add(1, held(2, &[1, 301], &[7, 8])).is_empty());
    assert_eq!(pending.bytes(), 32);
    let out = pending.add(2, held(3, &[1, 302], &[7, 8]));
    assert_eq!(out.len(), 1);
    assert_eq!(out[0].request.conversation, key(1));
    assert_eq!(pending.conversations(), vec![key(2), key(3)]);
    assert_eq!(pending.bytes(), 32);
}

#[test]
fn a_conversation_larger_than_the_cap_alone_is_given_back_at_once() {
    let mut pending = Pending::with_cap(10);
    let out = pending.add(0, held(1, &[1, 300], &[7, 8]));
    assert_eq!(out.len(), 1);
    assert_eq!((pending.len(), pending.bytes()), (0, 0));
}

#[test]
fn growing_questions_of_one_conversation_share_their_prefix() {
    let mut pending = Pending::default();
    pending.add(0, held(1, &[1, 300], &[7, 8]));
    pending.add(1, held(1, &[1, 300, 7, 8, 9], &[5]));
    pending.add(2, held(1, &[1, 300, 7, 8, 9, 5, 6], &[4, 3]));
    assert_eq!(pending.bytes(), (7 + 2) * 4);
    let all = pending.held();
    assert_eq!(all.len(), 3);
    assert_eq!(all[0].request.state.tokens, vec![1, 300]);
    assert_eq!(all[0].answer.tokens, vec![7, 8]);
    assert_eq!(all[1].request.state.tokens, vec![1, 300, 7, 8, 9]);
    assert_eq!(all[1].answer.tokens, vec![5]);
    let (runs, _) = runs(pending.take_all());
    assert_eq!(runs.len(), 1);
    assert_eq!(runs[0].text.tokens, vec![1, 300, 7, 8, 9, 5, 6, 4, 3]);
}

#[test]
fn a_branch_that_does_not_continue_keeps_its_own_words() {
    let mut pending = Pending::default();
    pending.add(0, held(1, &[1, 300], &[7, 8]));
    pending.add(1, held(1, &[1, 300, 6, 6, 9], &[5]));
    assert_eq!(pending.bytes(), (4 + 6) * 4);
}
