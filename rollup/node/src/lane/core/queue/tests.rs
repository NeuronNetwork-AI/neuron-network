use {
    super::{operators::Late, *},
    crate::lane::core::{fixtures, request::Request},
    neuron_sequencer::lane::Answer,
    std::time::{Duration, Instant},
};

const JOB: Duration = Duration::from_secs(30);
const RULES: Rules = Rules {
    expiry_slots: 100,
    max_positions: 10,
    authority: None,
};

fn waiting(request_slot: u64) -> Conversation {
    Conversation {
        request_slot,
        ..fixtures::waiting()
    }
}

fn answer((conversation, request_slot): RequestKey, words: usize) -> Answer {
    Answer {
        conversation,
        request_slot,
        ..fixtures::answer(&vec![4; words])
    }
}

fn operator(n: u8) -> Pubkey {
    Pubkey::new_from_array([100 + n; 32])
}

fn ask(queue: &mut Queue, slot: u64) -> RequestKey {
    let conversation = Pubkey::new_from_array([slot as u8; 32]);
    queue.update(conversation, Some(waiting(slot)));
    (conversation, slot)
}

fn hand_out(queue: &mut Queue, key: &Pubkey, now: Instant) -> usize {
    let call = Call {
        models: &[Pubkey::default()],
        room: 99,
        holding: None,
    };
    let sharing = Sharing {
        now,
        callers: 1,
        time_for: &|_| JOB,
    };
    queue.hand_out(key, &call, &sharing).jobs.len()
}

fn send_for_reading(queue: &mut Queue, slot: u64) -> (RequestKey, SentAnswer) {
    let request = ask(queue, slot);
    hand_out(queue, &operator(1), Instant::now());
    queue.take_answer(&operator(1), answer(request, 3)).unwrap();
    (request, queue.take_sent().remove(0))
}

fn statuses(queue: &Queue) -> Vec<(&'static str, u64)> {
    let entries = queue.entries().into_iter();
    entries.map(|e| (e.status, e.positions)).collect()
}

#[test]
fn idle_cards_share_what_is_queued() {
    assert_eq!(share(1, 11), 1);
    assert_eq!(share(22, 11), 2);
    assert_eq!(share(23, 11), 3);
    assert_eq!(share(5, 1), 5);
    assert_eq!(share(5, 0), 5);
    assert_eq!(share(500, 11), MAX_BATCH);
}

#[test]
fn a_card_takes_its_share_of_the_oldest_requests() {
    let mut queue = Queue::default();
    let requests: Vec<_> = (1..=3).map(|slot| ask(&mut queue, slot)).collect();
    let batch: Vec<_> = queue.take_batch(2).iter().map(Request::key).collect();
    assert_eq!(batch, requests[..2]);
    assert_eq!(
        statuses(&queue),
        [("running", 0), ("running", 0), ("queued", 7)]
    );
    assert_eq!(queue.queued(), 1);
}

#[test]
fn a_card_takes_at_most_one_batch_at_a_time() {
    let mut queue = Queue::default();
    let requests: Vec<_> = (1..=MAX_BATCH as u64 + 1)
        .map(|slot| ask(&mut queue, slot))
        .collect();
    let batch: Vec<_> = queue.take_batch(1).iter().map(Request::key).collect();
    assert_eq!(batch, requests[..MAX_BATCH]);
}

#[test]
fn a_card_reads_at_most_one_batch_of_answers_at_a_time() {
    let mut queue = Queue::default();
    let requests: Vec<_> = (1..=MAX_BATCH as u64 + 1)
        .map(|slot| ask(&mut queue, slot))
        .collect();
    for _ in 0..2 {
        hand_out(&mut queue, &operator(1), Instant::now());
    }
    for request in &requests {
        queue
            .take_answer(&operator(1), answer(*request, 3))
            .unwrap();
    }
    assert_eq!(queue.take_sent().len(), MAX_BATCH);
    assert_eq!(queue.take_sent().len(), 1);
    assert!(queue.take_sent().is_empty());
}

#[test]
fn a_request_taken_out_can_come_back() {
    let mut queue = Queue::default();
    let request = ask(&mut queue, 1);
    queue.remove(request);
    assert!(queue.entries().is_empty());
    ask(&mut queue, 1);
    assert_eq!(statuses(&queue), [("queued", 7)]);
}

#[test]
fn a_written_answer_is_ready_and_one_the_engine_could_not_write_failed() {
    let mut queue = Queue::default();
    let written = ask(&mut queue, 1);
    let failed = ask(&mut queue, 2);
    queue.take_batch(1);
    assert!(!queue.has_ready());
    assert!(queue.finish_writing(written, Some(answer(written, 3))));
    assert!(queue.finish_writing(failed, None));
    assert!(queue.has_ready());
    assert_eq!(statuses(&queue), [("ready", 5), ("failed", 0)]);
}

#[test]
fn the_numbers_are_due_at_first_and_then_a_minute_after_the_last() {
    let last = Instant::now();
    let a_minute_on = last + Duration::from_secs(60);
    assert!(are_numbers_due(None, last));
    assert!(!are_numbers_due(
        Some(last),
        a_minute_on - Duration::from_nanos(1)
    ));
    assert!(are_numbers_due(Some(last), a_minute_on));
}

#[test]
fn the_numbers_count_every_request_the_longest_wait_and_the_failures() {
    let mut queue = Queue::default();
    assert_eq!(queue.numbers(9), None);
    let failed = ask(&mut queue, 4);
    ask(&mut queue, 6);
    queue.take_batch(2);
    queue.finish_writing(failed, None);
    assert_eq!(
        queue.numbers(9).unwrap().to_string(),
        "2 requests in the queue, the oldest for 5 slots, 1 failed"
    );
}

#[test]
fn an_answer_to_a_request_that_is_not_being_written_is_dropped() {
    let mut queue = Queue::default();
    let gone = ask(&mut queue, 1);
    queue.take_batch(1);
    queue.remove(gone);
    assert!(!queue.finish_writing(gone, Some(answer(gone, 3))));
    let queued = ask(&mut queue, 2);
    assert!(!queue.finish_writing(queued, Some(answer(queued, 3))));
    assert!(!queue.finish_reading(queued, Verdict::Unreadable));
    assert_eq!(statuses(&queue), [("queued", 7)]);
}

#[test]
fn a_block_takes_ready_answers_in_order_while_they_fit() {
    let mut queue = Queue::default();
    let requests: Vec<_> = (1..=4).map(|slot| ask(&mut queue, slot)).collect();
    queue.take_batch(1);
    for (request, words) in requests.iter().zip([4, 3, 2, 1]) {
        queue.finish_writing(*request, Some(answer(*request, words)));
    }
    let taken = |slot| -> Vec<u64> {
        let answers = queue.work_for(slot, &RULES).answers;
        answers.iter().map(|a| a.request_slot).collect()
    };
    assert_eq!(taken(9), [1, 3]);
    assert!(taken(1).is_empty());
    assert_eq!(taken(2), [1]);
    assert_eq!(taken(1 + RULES.expiry_slots), [1, 3]);
    assert!(queue.work_for(500, &RULES).expired.is_empty());
}

#[test]
fn a_right_answer_is_ready() {
    let mut queue = Queue::default();
    let (request, sent) = send_for_reading(&mut queue, 1);
    assert_eq!((sent.request.key(), sent.key), (request, operator(1)));
    assert_eq!(statuses(&queue), [("reading", 0)]);
    assert!(queue.finish_reading(request, Verdict::Right(sent.answer)));
    assert_eq!(statuses(&queue), [("ready", 5)]);
}

#[test]
fn a_wrong_answers_request_goes_to_anyone_but_the_key_that_sent_it() {
    let mut queue = Queue::default();
    let (request, sent) = send_for_reading(&mut queue, 1);
    let wrong = Verdict::Wrong {
        key: sent.key,
        state: sent.request.state,
    };
    assert!(queue.finish_reading(request, wrong));
    assert_eq!(statuses(&queue), [("queued", 7)]);
    assert_eq!(hand_out(&mut queue, &operator(1), Instant::now()), 0);
    assert_eq!(hand_out(&mut queue, &operator(2), Instant::now()), 1);
}

#[test]
fn a_request_whose_answer_cannot_be_read_failed() {
    let mut queue = Queue::default();
    let (request, _) = send_for_reading(&mut queue, 1);
    assert!(queue.finish_reading(request, Verdict::Unreadable));
    assert_eq!(statuses(&queue), [("failed", 0)]);
}

#[test]
fn a_machine_is_late_once_its_time_is_up_and_not_before() {
    let mut queue = Queue::default();
    let request = ask(&mut queue, 1);
    let start = Instant::now();
    assert_eq!(queue.next_deadline(), None);
    hand_out(&mut queue, &operator(1), start);
    assert_eq!(queue.next_deadline(), Some(start + JOB));
    assert_eq!(queue.reclaim(start + JOB - Duration::from_nanos(1)), []);
    let late = Late {
        key: operator(1),
        request,
    };
    assert_eq!(queue.reclaim(start + JOB), [late]);
    assert_eq!(hand_out(&mut queue, &operator(1), start), 0);
    assert_eq!(hand_out(&mut queue, &operator(2), start), 1);
}
