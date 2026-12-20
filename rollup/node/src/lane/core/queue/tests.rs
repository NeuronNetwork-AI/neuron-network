use {
    super::{operators::Late, *},
    crate::lane::{core::request::Request, ports::Operators},
    neuron_sequencer::lane::{Answer, ENDED_TURN},
    std::time::{Duration, Instant},
};

const JOB: Duration = Duration::from_secs(30);
const RULES: Rules = Rules {
    expiry_slots: 100,
    max_positions: 10,
    authority: None,
};

struct SameTimeForAll;

impl Operators for SameTimeForAll {
    fn writes_here(&self) -> bool {
        true
    }
    fn is_out(&self, _: &Pubkey) -> bool {
        false
    }
    fn time_for(&self, _: &Conversation) -> Duration {
        JOB
    }
    fn count_right(&self, _: &Pubkey) {}
    fn count_late(&self, _: &Pubkey) {}
    fn count_wrong(&self, _: &Pubkey) {}
    fn save(&self) {}
}

fn waiting(request_slot: u64) -> Conversation {
    Conversation {
        waiting: true,
        last_ended: 0,
        bump: 0,
        owner: Pubkey::default(),
        model: Pubkey::default(),
        id: 0,
        capacity: 10,
        answered: 0,
        vocab: 512,
        bos: 1,
        temp_q16: 0,
        min_p_q16: 0,
        repeat_q16: 0,
        repeat_window: 0,
        rng: 0,
        request_slot,
        max_new: 5,
        read: 2,
        held: 0,
        last_answer_slot: 0,
        last_fingerprint: [0; 32],
        tokens: vec![1, 300],
    }
}

fn answer((conversation, request_slot): RequestKey, words: usize) -> Answer {
    Answer {
        conversation,
        request_slot,
        tokens: vec![4; words],
        ended: ENDED_TURN,
        rng: 0,
        fingerprint: [0; 32],
        positions_read: 2,
        positions_written: words as u32,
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
        room: 9,
        holding: None,
    };
    let moment = Moment {
        now,
        callers: 1,
        operators: &SameTimeForAll,
    };
    queue.hand_out(key, &call, &moment).jobs.len()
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
