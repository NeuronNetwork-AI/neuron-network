use {
    super::{operators::Late, writers::MAX_WRITERS, *},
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
        follow: Duration::ZERO,
        pct: 100,
        time_for: &|_| JOB,
        keeps: &|_| false,
    };
    queue.hand_out(key, &call, &sharing).jobs.len()
}

fn write_batch(queue: &mut Queue, idle_cards: usize) -> Vec<Request> {
    queue.take_batch(
        idle_cards,
        Instant::now(),
        Duration::ZERO,
        &|_| false,
        &|_| true,
    )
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
    let batch: Vec<_> = write_batch(&mut queue, 2)
        .iter()
        .map(Request::key)
        .collect();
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
    let batch: Vec<_> = write_batch(&mut queue, 1)
        .iter()
        .map(Request::key)
        .collect();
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
    write_batch(&mut queue, 1);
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
    write_batch(&mut queue, 2);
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
    write_batch(&mut queue, 1);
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
    write_batch(&mut queue, 1);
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
    assert_eq!(queue.next_deadline(start), None);
    hand_out(&mut queue, &operator(1), start);
    assert_eq!(queue.next_deadline(start), Some(start + JOB));
    assert_eq!(queue.reclaim(start + JOB - Duration::from_nanos(1)), []);
    let late = Late {
        key: operator(1),
        request,
    };
    assert_eq!(queue.reclaim(start + JOB), [late]);
    assert_eq!(hand_out(&mut queue, &operator(1), start), 0);
    assert_eq!(hand_out(&mut queue, &operator(2), start), 1);
}

#[test]
fn a_machine_offered_less_is_given_that_part_of_what_a_full_share_is() {
    let given = |pct| {
        let mut queue = Queue::default();
        (1..=8).for_each(|slot| {
            ask(&mut queue, slot);
        });
        let call = Call {
            models: &[Pubkey::default()],
            room: 99,
            holding: None,
        };
        let sharing = Sharing {
            now: Instant::now(),
            callers: 1,
            follow: Duration::ZERO,
            pct,
            time_for: &|_| JOB,
            keeps: &|_| false,
        };
        queue.hand_out(&operator(1), &call, &sharing).jobs.len()
    };
    assert_eq!([given(100), given(50), given(25), given(1)], [8, 4, 2, 1]);
}

const FOLLOW: Duration = Duration::from_secs(2);

fn other_model() -> Pubkey {
    Pubkey::new_from_array([7; 32])
}

fn take(queue: &mut Queue, key: &Pubkey, models: &[Pubkey], now: Instant) -> usize {
    take_unless_kept(queue, key, models, now, &|_| false)
}

fn take_unless_kept(
    queue: &mut Queue,
    key: &Pubkey,
    models: &[Pubkey],
    now: Instant,
    keeps: &dyn Fn(&Conversation) -> bool,
) -> usize {
    let call = Call {
        models,
        room: 99,
        holding: None,
    };
    let sharing = Sharing {
        now,
        callers: 1,
        follow: FOLLOW,
        pct: 100,
        time_for: &|_| JOB,
        keeps,
    };
    queue.hand_out(key, &call, &sharing).jobs.len()
}

fn take_now(queue: &mut Queue, key: &Pubkey, now: Instant) -> usize {
    take(queue, key, &[Pubkey::default()], now)
}

fn written_by_operator(queue: &mut Queue, key: &Pubkey) -> RequestKey {
    let request = ask(queue, 1);
    take_now(queue, key, Instant::now());
    queue.take_answer(key, answer(request, 3)).unwrap();
    queue.remove(request);
    request
}

fn written_by_cards(queue: &mut Queue) -> RequestKey {
    let request = ask(queue, 1);
    write_batch(queue, 1);
    queue.finish_writing(request, Some(answer(request, 3)));
    queue.remove(request);
    request
}

fn ask_again((conversation, slot): RequestKey, queue: &mut Queue) {
    queue.update(conversation, Some(waiting(slot + 1)));
}

fn cards_take(queue: &mut Queue, now: Instant) -> usize {
    queue
        .take_batch(1, now, FOLLOW, &|_| false, &|_| true)
        .len()
}

fn cards_take_lending(queue: &mut Queue, now: Instant) -> usize {
    queue.take_batch(1, now, FOLLOW, &|_| true, &|_| true).len()
}

fn story_owner() -> Pubkey {
    Pubkey::new_from_array([9; 32])
}

fn is_story(question: &Conversation) -> bool {
    question.owner == story_owner()
}

fn ask_story(queue: &mut Queue, slot: u64) -> RequestKey {
    let conversation = Pubkey::new_from_array([slot as u8; 32]);
    let question = Conversation {
        owner: story_owner(),
        ..waiting(slot)
    };
    queue.update(conversation, Some(question));
    (conversation, slot)
}

#[test]
fn a_first_question_goes_to_anyone() {
    let mut queue = Queue::default();
    ask(&mut queue, 1);
    assert_eq!(take_now(&mut queue, &operator(2), Instant::now()), 1);
}

#[test]
fn a_follow_up_is_held_from_a_key_that_did_not_write_last() {
    let mut queue = Queue::default();
    let first = written_by_operator(&mut queue, &operator(1));
    ask_again(first, &mut queue);
    assert_eq!(take_now(&mut queue, &operator(2), Instant::now()), 0);
}

#[test]
fn the_key_that_wrote_last_gets_the_follow_up_at_once() {
    let mut queue = Queue::default();
    let first = written_by_operator(&mut queue, &operator(1));
    ask_again(first, &mut queue);
    let now = Instant::now();
    assert_eq!(take_now(&mut queue, &operator(2), now), 0);
    assert_eq!(take_now(&mut queue, &operator(1), now), 1);
}

#[test]
fn a_held_follow_up_goes_to_anyone_once_follow_has_passed_since_it_was_first_held() {
    let mut queue = Queue::default();
    let first = written_by_operator(&mut queue, &operator(1));
    ask_again(first, &mut queue);
    let start = Instant::now();
    assert_eq!(take_now(&mut queue, &operator(2), start), 0);
    let almost = start + FOLLOW - Duration::from_nanos(1);
    assert_eq!(take_now(&mut queue, &operator(2), almost), 0);
    assert_eq!(take_now(&mut queue, &operator(2), start + FOLLOW), 1);
}

#[test]
fn the_wait_is_counted_from_the_first_time_a_request_is_held() {
    let mut queue = Queue::default();
    let first = written_by_operator(&mut queue, &operator(1));
    ask_again(first, &mut queue);
    let start = Instant::now();
    take_now(&mut queue, &operator(2), start);
    take_now(&mut queue, &operator(3), start + FOLLOW / 2);
    assert_eq!(queue.next_deadline(start), Some(start + FOLLOW));
}

#[test]
fn a_story_request_never_goes_to_a_machine_and_the_cards_take_it_at_once() {
    let mut queue = Queue::default();
    ask_story(&mut queue, 1);
    let start = Instant::now();
    let models = [Pubkey::default()];
    for later in [Duration::ZERO, FOLLOW, JOB] {
        let took = take_unless_kept(&mut queue, &operator(1), &models, start + later, &is_story);
        assert_eq!(took, 0);
    }
    assert_eq!(cards_take(&mut queue, start), 1);
}

#[test]
fn a_request_that_is_not_the_storys_still_goes_to_a_machine() {
    let mut queue = Queue::default();
    ask(&mut queue, 1);
    let models = [Pubkey::default()];
    let took = take_unless_kept(&mut queue, &operator(1), &models, Instant::now(), &is_story);
    assert_eq!(took, 1);
}

#[test]
fn a_follow_up_to_the_own_cards_goes_to_a_machine_at_once() {
    let mut queue = Queue::default();
    let first = written_by_cards(&mut queue);
    ask_again(first, &mut queue);
    assert_eq!(take_now(&mut queue, &operator(1), Instant::now()), 1);
}

#[test]
fn a_request_for_a_machine_is_held_from_the_cards_while_a_machine_takes_it() {
    let mut queue = Queue::default();
    ask(&mut queue, 1);
    let start = Instant::now();
    assert_eq!(cards_take_lending(&mut queue, start), 0);
    assert_eq!(take_now(&mut queue, &operator(1), start + FOLLOW / 2), 1);
    assert_eq!(cards_take_lending(&mut queue, start + FOLLOW), 0);
    assert_eq!(statuses(&queue)[0].0, "out");
}

#[test]
fn a_request_for_a_machine_that_none_takes_is_written_by_the_cards_after_follow() {
    let mut queue = Queue::default();
    ask(&mut queue, 1);
    let start = Instant::now();
    assert_eq!(cards_take_lending(&mut queue, start), 0);
    let almost = start + FOLLOW - Duration::from_nanos(1);
    assert_eq!(cards_take_lending(&mut queue, almost), 0);
    assert_eq!(queue.next_deadline(start), Some(start + FOLLOW));
    assert_eq!(cards_take_lending(&mut queue, start + FOLLOW), 1);
}

#[test]
fn a_request_the_cards_were_already_waiting_with_is_theirs_at_once_when_a_machine_gives_it_back() {
    let mut queue = Queue::default();
    ask(&mut queue, 1);
    let start = Instant::now();
    assert_eq!(cards_take_lending(&mut queue, start), 0);
    assert_eq!(take_now(&mut queue, &operator(1), start), 1);

    queue.take_back(&operator(1));

    assert_eq!(cards_take_lending(&mut queue, start), 1);
}

#[test]
fn a_request_a_machine_was_late_with_is_written_by_the_cards_at_once() {
    let mut queue = Queue::default();
    ask(&mut queue, 1);
    let start = Instant::now();
    assert_eq!(take_now(&mut queue, &operator(1), start), 1);
    assert_eq!(queue.reclaim(start + JOB).len(), 1);
    assert_eq!(cards_take_lending(&mut queue, start + JOB), 1);
}

#[test]
fn a_follow_up_to_a_machine_stays_with_it_while_the_cards_wait() {
    let mut queue = Queue::default();
    let first = written_by_operator(&mut queue, &operator(1));
    ask_again(first, &mut queue);
    let now = Instant::now();
    assert_eq!(cards_take_lending(&mut queue, now), 0);
    assert_eq!(take_now(&mut queue, &operator(2), now), 0);
    assert_eq!(take_now(&mut queue, &operator(1), now), 1);
}

#[test]
fn a_follow_up_to_an_operator_is_held_from_the_own_cards() {
    let mut queue = Queue::default();
    let first = written_by_operator(&mut queue, &operator(1));
    ask_again(first, &mut queue);
    let start = Instant::now();
    assert_eq!(cards_take(&mut queue, start), 0);
    assert_eq!(cards_take(&mut queue, start + FOLLOW), 1);
}

#[test]
fn a_follow_up_goes_to_anyone_at_once_when_the_key_that_wrote_last_is_out() {
    let mut queue = Queue::default();
    let first = written_by_operator(&mut queue, &operator(1));
    ask_again(first, &mut queue);
    queue.take_back(&operator(1));
    assert_eq!(take_now(&mut queue, &operator(2), Instant::now()), 1);
}

#[test]
fn a_follow_up_goes_to_anyone_at_once_when_the_last_call_of_the_writer_lacks_its_model() {
    let mut queue = Queue::default();
    let first = written_by_operator(&mut queue, &operator(1));
    ask_again(first, &mut queue);
    let now = Instant::now();
    take(&mut queue, &operator(1), &[other_model()], now);
    assert_eq!(take_now(&mut queue, &operator(2), now), 1);
}

#[test]
fn the_last_writers_kept_are_bounded_and_the_oldest_are_dropped_first() {
    let mut writers = Writers::default();
    let conversation = |n: usize| {
        let mut bytes = [0u8; 32];
        bytes[..8].copy_from_slice(&(n as u64).to_le_bytes());
        Pubkey::new_from_array(bytes)
    };
    for n in 0..=MAX_WRITERS {
        writers.record(conversation(n), Writer::Cards);
    }
    assert_eq!(writers.len(), MAX_WRITERS);
    assert_eq!(writers.last(&conversation(0)), None);
    assert_eq!(writers.last(&conversation(1)), Some(Writer::Cards));
}

fn written_on(queue: &mut Queue, slot: u64, card: usize, check: bool) -> RequestKey {
    let request = ask(queue, slot);
    write_batch(queue, 2);
    let wrote = Wrote {
        card,
        state: waiting(slot),
        check,
    };
    assert!(queue.finish_writing_on(request, answer(request, 3), wrote));
    request
}

#[test]
fn an_answer_picked_for_a_second_look_is_not_ready_until_it_has_had_it() {
    let mut queue = Queue::default();
    let request = written_on(&mut queue, 1, 0, true);
    assert!(!queue.has_ready());
    assert_eq!(statuses(&queue), [("checking", 5)]);
    let mut unchecked = queue.take_unchecked();
    assert_eq!(unchecked.len(), 1);
    let unchecked = unchecked.remove(0);
    assert_eq!((unchecked.request.key(), unchecked.card), (request, 0));
    assert_eq!(statuses(&queue), [("checking", 0)]);
    assert!(queue.take_unchecked().is_empty());
    assert!(queue.finish_checking(request, Look::Right(unchecked.answer)));
    assert_eq!(statuses(&queue), [("ready", 5)]);
    assert!(queue.has_ready());
}

#[test]
fn an_answer_not_picked_is_ready_at_once() {
    let mut queue = Queue::default();
    written_on(&mut queue, 1, 0, false);
    assert_eq!(statuses(&queue), [("ready", 5)]);
    assert!(queue.take_unchecked().is_empty());
}

#[test]
fn a_block_does_not_take_an_answer_waiting_for_its_second_look() {
    let mut queue = Queue::default();
    written_on(&mut queue, 1, 0, true);
    written_on(&mut queue, 2, 0, false);
    let work = queue.work_for(50, &RULES);
    let slots: Vec<u64> = work.answers.iter().map(|a| a.request_slot).collect();
    assert_eq!(slots, [2]);
}

#[test]
fn a_wrong_answer_is_not_kept_and_its_request_is_written_again() {
    let mut queue = Queue::default();
    let request = written_on(&mut queue, 1, 0, true);
    queue.take_unchecked();
    assert!(queue.finish_checking(request, Look::Wrong(waiting(1))));
    assert_eq!(statuses(&queue), [("queued", 7)]);
    assert!(!queue.has_ready());
    assert_eq!(write_batch(&mut queue, 1).len(), 1);
}

#[test]
fn an_answer_whose_second_look_could_not_be_made_is_ready() {
    let mut queue = Queue::default();
    let request = written_on(&mut queue, 1, 0, true);
    let unchecked = queue.take_unchecked().remove(0);
    assert!(queue.finish_checking(request, Look::Skipped(unchecked.answer)));
    assert_eq!(statuses(&queue), [("ready", 5)]);
}

#[test]
fn a_second_look_is_only_for_an_answer_waiting_for_it() {
    let mut queue = Queue::default();
    let request = written_on(&mut queue, 1, 0, false);
    assert!(!queue.finish_checking(request, Look::Wrong(waiting(1))));
    assert_eq!(statuses(&queue), [("ready", 5)]);
}

#[test]
fn answers_to_read_come_from_one_card_at_a_time() {
    let mut queue = Queue::default();
    written_on(&mut queue, 1, 0, true);
    written_on(&mut queue, 2, 1, true);
    written_on(&mut queue, 3, 0, true);
    let first = queue.take_unchecked();
    assert_eq!(first.iter().map(|u| u.card).collect::<Vec<_>>(), [0, 0]);
    let second = queue.take_unchecked();
    assert_eq!(second.iter().map(|u| u.card).collect::<Vec<_>>(), [1]);
}

#[test]
fn the_answers_a_card_wrote_that_were_never_read_again_are_read_before_they_are_used() {
    let mut queue = Queue::default();
    written_on(&mut queue, 1, 0, false);
    written_on(&mut queue, 2, 1, false);
    let checked = written_on(&mut queue, 3, 0, true);
    let unchecked = queue.take_unchecked().remove(0);
    queue.finish_checking(checked, Look::Right(unchecked.answer));
    assert_eq!(statuses(&queue), [("ready", 5), ("ready", 5), ("ready", 5)]);
    assert_eq!(queue.check_again(0), 1);
    assert_eq!(
        statuses(&queue),
        [("checking", 5), ("ready", 5), ("ready", 5)]
    );
    assert_eq!(queue.check_again(0), 0);
    let work = queue.work_for(50, &RULES);
    let slots: Vec<u64> = work.answers.iter().map(|a| a.request_slot).collect();
    assert_eq!(slots, [2, 3]);
    let again = queue.take_unchecked();
    assert_eq!(again.iter().map(|u| u.card).collect::<Vec<_>>(), [0]);
}

#[test]
fn an_answer_written_without_a_card_is_never_read_again_for_one() {
    let mut queue = Queue::default();
    let request = ask(&mut queue, 1);
    write_batch(&mut queue, 1);
    queue.finish_writing(request, Some(answer(request, 3)));
    assert_eq!(queue.check_again(0), 0);
    assert_eq!(statuses(&queue), [("ready", 5)]);
}

fn answered_at_level(level: Option<u8>, picked: bool) -> (Vec<(&'static str, u64)>, usize) {
    let mut queue = Queue::default();
    let conversation = Pubkey::new_from_array([1; 32]);
    queue.update(
        conversation,
        Some(Conversation {
            level,
            ..waiting(1)
        }),
    );
    hand_out(&mut queue, &operator(1), Instant::now());
    let mut asked = 0;
    let taken = queue.take_answer_at_level(&operator(1), answer((conversation, 1), 3), &mut || {
        asked += 1;
        picked
    });
    assert!(taken.is_ok());
    (statuses(&queue), asked)
}

#[test]
fn a_level_1_answer_from_a_machine_is_read_again_without_asking_the_share() {
    assert_eq!(answered_at_level(Some(1), false), (vec![("reading", 5)], 0));
}

#[test]
fn an_answer_in_a_conversation_with_no_level_is_read_again_as_level_1() {
    assert_eq!(answered_at_level(None, false), (vec![("reading", 5)], 0));
}

#[test]
fn a_level_0_answer_from_a_machine_is_ready_unless_the_share_picks_it() {
    assert_eq!(answered_at_level(Some(0), false), (vec![("ready", 5)], 1));
    assert_eq!(answered_at_level(Some(0), true), (vec![("reading", 5)], 1));
}

const WAIT: Duration = Duration::from_secs(30);

fn offered(queue: &mut Queue, slot: u64, now: Instant) -> RequestKey {
    let request = ask(queue, slot);
    hand_out(queue, &operator(1), now);
    let offer = Next::Offer(now + WAIT);
    let mut next = Some(offer);
    queue
        .take_answer_by(&operator(1), answer(request, 3), &mut |_| {
            next.take().unwrap()
        })
        .unwrap();
    request
}

fn lend_to(queue: &mut Queue, key: &Pubkey, now: Instant) -> Vec<Check> {
    let reader = Reader {
        key,
        shares_owner: &|writer| writer == key,
        leaves_to_another: &|_, _| false,
        last_call: WAIT / 2,
    };
    queue.hand_checks(&reader, 99, now, &|_| JOB)
}

fn checks_for(queue: &mut Queue, key: &Pubkey, now: Instant) -> Vec<(RequestKey, usize)> {
    let checks = lend_to(queue, key, now);
    let asked = checks
        .iter()
        .map(|c| ((c.conversation, c.request_slot), c.job.answer.tokens.len()));
    asked.collect()
}

#[test]
fn an_offered_answer_is_handed_to_a_machine_that_did_not_write_it_and_never_to_its_writer() {
    let mut queue = Queue::default();
    let now = Instant::now();
    let request = offered(&mut queue, 1, now);
    assert_eq!(statuses(&queue), [("checking", 5)]);
    assert!(checks_for(&mut queue, &operator(1), now).is_empty());
    assert_eq!(checks_for(&mut queue, &operator(2), now), [(request, 3)]);
    assert!(
        checks_for(&mut queue, &operator(3), now).is_empty(),
        "handed out once"
    );
}

#[test]
fn a_machine_leaves_an_answer_to_another_make_until_half_the_wait_is_over() {
    let mut queue = Queue::default();
    let now = Instant::now();
    let request = offered(&mut queue, 1, now);
    let mut given_at = |key: u8, after: Duration| {
        let reader = Reader {
            key: &operator(key),
            shares_owner: &|_| false,
            leaves_to_another: &|writer, _| *writer == operator(1) && key == 2,
            last_call: WAIT / 2,
        };
        let checks = queue.hand_checks(&reader, 99, now + after, &|_| JOB);
        let given = checks.iter().map(|c| (c.conversation, c.request_slot));
        given.collect::<Vec<_>>()
    };
    let just_before_half = WAIT / 2 - Duration::from_millis(1);
    assert_eq!(given_at(2, just_before_half), []);
    assert_eq!(given_at(2, WAIT / 2), [request]);

    let mut queue = Queue::default();
    let request = offered(&mut queue, 1, now);
    let reader = Reader {
        key: &operator(3),
        shares_owner: &|_| false,
        leaves_to_another: &|_, _| false,
        last_call: WAIT / 2,
    };
    let checks = queue.hand_checks(&reader, 99, now, &|_| JOB);
    assert_eq!((checks[0].conversation, checks[0].request_slot), request);
}

#[test]
fn a_machine_that_finds_the_answer_right_makes_it_ready_and_only_the_machine_it_was_lent_to_can() {
    let mut queue = Queue::default();
    let now = Instant::now();
    let request = offered(&mut queue, 1, now);
    checks_for(&mut queue, &operator(2), now);
    assert!(queue.take_check(&operator(3), request, true).is_none());
    assert!(queue.take_check(&operator(1), request, true).is_none());
    assert!(matches!(
        queue.take_check(&operator(2), request, true),
        Some(Checked::Right(By::Machine(writer))) if writer == operator(1)
    ));
    assert_eq!(statuses(&queue), [("ready", 5)]);
    assert!(queue.take_check(&operator(2), request, true).is_none());
}

#[test]
fn a_machine_that_says_wrong_sends_the_answer_to_the_nodes_own_cards_to_decide() {
    let mut queue = Queue::default();
    let now = Instant::now();
    let request = offered(&mut queue, 1, now);
    checks_for(&mut queue, &operator(2), now);
    assert!(matches!(
        queue.take_check(&operator(2), request, false),
        Some(Checked::Doubted)
    ));
    assert_eq!(statuses(&queue), [("reading", 5)]);
    let sent = queue.take_sent().remove(0);
    assert_eq!(sent.key, operator(1));
}

#[test]
fn an_offer_nobody_takes_and_a_check_that_runs_late_both_go_to_the_nodes_own_cards() {
    let mut queue = Queue::default();
    let now = Instant::now();
    offered(&mut queue, 1, now);
    assert!(queue
        .lapse_checks(now + WAIT - Duration::from_secs(1))
        .is_empty());
    let lapsed = queue.lapse_checks(now + WAIT);
    assert_eq!(lapsed.len(), 1);
    assert_eq!(lapsed[0].1.checker, None);
    assert_eq!(statuses(&queue), [("reading", 5)]);

    let mut queue = Queue::default();
    let request = offered(&mut queue, 1, now);
    lend_to(&mut queue, &operator(2), now);
    assert_eq!(queue.next_deadline(now), Some(now + JOB));
    let lapsed = queue.lapse_checks(now + JOB);
    assert_eq!(lapsed[0].1.checker, Some(operator(2)));
    assert!(queue.take_check(&operator(2), request, true).is_none());
    assert_eq!(statuses(&queue), [("reading", 5)]);
}

#[test]
fn a_machine_taken_out_gives_back_the_answers_it_was_to_read() {
    let mut queue = Queue::default();
    let now = Instant::now();
    offered(&mut queue, 1, now);
    lend_to(&mut queue, &operator(2), now);
    queue.take_back(&operator(2));
    assert_eq!(statuses(&queue), [("reading", 5)]);
}

// ----- a model this node doesn't run -----

fn offered_to_others(queue: &mut Queue, slot: u64, now: Instant) -> RequestKey {
    let request = ask(queue, slot);
    hand_out(queue, &operator(1), now);
    let mut next = Some(Next::OfferToOthers(now + WAIT, WAIT));
    queue
        .take_answer_by(&operator(1), answer(request, 3), &mut |_| {
            next.take().unwrap()
        })
        .unwrap();
    request
}

#[test]
fn the_cards_never_write_a_model_this_node_does_not_run() {
    let mut queue = Queue::default();
    ask(&mut queue, 1);
    let batch = queue.take_batch(1, Instant::now(), Duration::ZERO, &|_| false, &|_| false);
    assert!(batch.is_empty());
    assert_eq!(statuses(&queue), [("queued", 7)]);
    assert_eq!(
        hand_out(&mut queue, &operator(1), Instant::now()),
        1,
        "a machine still may"
    );
}

#[test]
fn an_answer_no_card_here_can_read_is_offered_again_to_others_until_one_reads_it() {
    let mut queue = Queue::default();
    let now = Instant::now();
    let request = offered_to_others(&mut queue, 1, now);
    let lapsed = queue.lapse_checks(now + WAIT);
    assert_eq!(
        lapsed[0].1,
        Lapsed {
            checker: None,
            again: true
        }
    );
    assert_eq!(statuses(&queue), [("checking", 5)]);
    assert!(
        queue.take_sent().is_empty(),
        "no card of this node's reads it"
    );

    // One that is lent and runs late is skipped, and the answer offered to the next.
    lend_to(&mut queue, &operator(2), now + WAIT);
    let lapsed = queue.lapse_checks(now + WAIT + JOB);
    assert_eq!(lapsed[0].1.checker, Some(operator(2)));
    assert!(checks_for(&mut queue, &operator(2), now + WAIT + JOB).is_empty());
    assert_eq!(
        checks_for(&mut queue, &operator(3), now + WAIT + JOB),
        [(request, 3)]
    );
    assert!(matches!(
        queue.take_check(&operator(3), request, true),
        Some(Checked::Right(By::Machine(writer))) if writer == operator(1)
    ));
    assert_eq!(statuses(&queue), [("ready", 5)]);
}

#[test]
fn a_doubted_answer_no_card_here_can_read_is_written_again_by_another_machine() {
    let mut queue = Queue::default();
    let now = Instant::now();
    let request = offered_to_others(&mut queue, 1, now);
    checks_for(&mut queue, &operator(2), now);
    assert!(matches!(
        queue.take_check(&operator(2), request, false),
        Some(Checked::WrittenAgain)
    ));
    assert_eq!(statuses(&queue), [("queued", 7)]);
    assert_eq!(
        hand_out(&mut queue, &operator(1), now),
        0,
        "not to its writer"
    );
    assert_eq!(hand_out(&mut queue, &operator(3), now), 1);
    // Its next answer is offered to others afresh, the doubter among them no more.
    let mut next = Some(Next::OfferToOthers(now + WAIT, WAIT));
    queue
        .take_answer_by(&operator(3), answer(request, 3), &mut |_| {
            next.take().unwrap()
        })
        .unwrap();
    assert!(checks_for(&mut queue, &operator(2), now).is_empty());
    assert_eq!(checks_for(&mut queue, &operator(4), now), [(request, 3)]);
}
