use {
    fixtures::VOCAB,
    neuron_llm_core::layout::MODEL_MAGIC,
    neuron_node::{
        config::{LaneConfig, OutsideConfig},
        genesis::Genesis,
        lane::{
            check_answers, Call, Fate, Heard, Job, Landed, Lane, LaneEvent, Operators, Request,
            RequestKey, RunError, Runner, Taken, MAX_HELD,
        },
        models,
        outside::{Outside, Standing},
    },
    neuron_sequencer::{
        lane::{Answer, Conversation, Expired, LaneWork, Named, Refused, Rules, ENDED_TURN},
        Block,
    },
    serde_json::json,
    solana_pubkey::Pubkey,
    std::{
        fs::File,
        path::{Path, PathBuf},
        sync::{
            atomic::{AtomicUsize, Ordering},
            mpsc::{channel, Receiver, Sender},
            Arc, Mutex, OnceLock, Weak,
        },
        time::{Duration, Instant, SystemTime},
    },
    tokio::sync::broadcast,
};

#[path = "../src/lane/core/fixtures.rs"]
mod fixtures;

const EXPIRY_SLOTS: u64 = 4;
const CHANCES: u32 = 2;
const JOB_MS: u64 = 30_000;
const LONG_ENOUGH: Duration = Duration::from_secs(10);

fn model() -> Pubkey {
    Pubkey::new_from_array([7; 32])
}

fn conversation(n: u8) -> Pubkey {
    Pubkey::new_from_array([n; 32])
}

fn operator(n: u8) -> Pubkey {
    Pubkey::new_from_array([100 + n; 32])
}

fn waiting(request_slot: u64) -> Conversation {
    Conversation {
        model: model(),
        request_slot,
        ..fixtures::waiting()
    }
}

fn answer((conversation, request_slot): RequestKey, tokens: &[u32]) -> Answer {
    Answer {
        conversation,
        request_slot,
        ..fixtures::answer(tokens)
    }
}

struct Desk {
    lane: Arc<Lane>,
    outside: Arc<Outside>,
    events: broadcast::Receiver<Arc<LaneEvent>>,
}

fn new_dir() -> PathBuf {
    static N: AtomicUsize = AtomicUsize::new(0);
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../target/tmp/node-tests")
        .join(format!(
            "lane-queue-{}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::Relaxed)
        ));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn runner_without_models(dir: &Path) -> Runner {
    let genesis: Genesis = serde_json::from_value(json!({
        "version": 1, "genesis_time": 0, "accounts": [], "programs": [], "faucet": null,
        "genesis_blockhash": "", "genesis_state_root": "",
    }))
    .unwrap();
    Runner::new(&genesis, dir, LaneConfig::default()).unwrap()
}

fn lane_with(dir: &Path, operators: Arc<dyn Operators>) -> Arc<Lane> {
    let runner = runner_without_models(dir);
    let rules = Rules {
        expiry_slots: EXPIRY_SLOTS,
        max_positions: 100,
        authority: None,
    };
    Lane::new(Arc::new(runner), rules, Some(operators))
}

struct Change<'c> {
    work: LaneWork,
    refused: &'c [Refused],
    now: &'c [(Pubkey, Option<Conversation>)],
}

fn land(lane: &Lane, change: Change) {
    let block = Block {
        slot: 50,
        unix_timestamp: 0,
        parent_blockhash: Default::default(),
        blockhash: Default::default(),
        state_root: [0; 32],
        transactions_root: [0; 32],
        transactions: vec![],
        lane: change.work,
        lane_root: [0; 32],
    };
    let landed = Landed {
        block: &block,
        refused: change.refused,
        written: change.now.iter().map(|(key, _)| *key).collect(),
    };
    lane.after_block(landed, |key| {
        let mut now = change.now.iter();
        now.find(|(k, _)| k == key).and_then(|(_, c)| c.clone())
    });
}

impl Desk {
    fn new() -> Desk {
        let dir = new_dir();
        let outside = OutsideConfig {
            keys: vec![],
            chances: CHANCES,
            write_here: false,
            keep_owners: Vec::new(),
            job_ms: JOB_MS,
            word_ms: 0,
            follow_ms: 0,
            late_cut_pct: 25,
            late_floor_pct: 10,
            late_recover: 2,
            invite_key: None,
            gate_key: None,
            site: None,
            open: false,
        };
        let outside = Arc::new(Outside::open(&outside, &dir, "").unwrap());
        let lane = lane_with(&dir, outside.clone());
        let events = lane.subscribe();
        Desk {
            lane,
            outside,
            events,
        }
    }

    fn block(&self, work: LaneWork, refused: &[Refused]) {
        let now = &[];
        land(&self.lane, Change { work, refused, now });
    }

    fn set(&self, conversation: Pubkey, now: Option<Conversation>) {
        let change = Change {
            work: LaneWork::default(),
            refused: &[],
            now: &[(conversation, now)],
        };
        land(&self.lane, change);
    }

    fn ask(&self, n: u8, request_slot: u64) -> RequestKey {
        self.set(conversation(n), Some(waiting(request_slot)));
        (conversation(n), request_slot)
    }

    fn ask_many(&self, n: u8) -> Vec<RequestKey> {
        (1..=n).map(|i| self.ask(i, i as u64)).collect()
    }

    fn take(&self, key: &Pubkey, room: usize, holding: Option<&[RequestKey]>) -> Vec<RequestKey> {
        self.jobs(key, room, holding)
            .iter()
            .map(|job| (job.conversation, job.state.request_slot))
            .collect()
    }

    fn jobs(&self, key: &Pubkey, room: usize, holding: Option<&[RequestKey]>) -> Vec<Job> {
        let call = Call {
            models: &[model()],
            room,
            holding,
        };
        self.lane.hand_out(key, &call)
    }

    fn hear(&self, key: &Pubkey, from: u32, tokens: &[u32]) -> bool {
        let heard = Heard {
            request: (conversation(1), 1),
            from,
            tokens,
        };
        self.lane.hear(key, &heard)
    }

    fn statuses(&self) -> Vec<&'static str> {
        self.lane.entries().iter().map(|e| e.status).collect()
    }

    fn standing(&self, key: &Pubkey) -> (u64, u64) {
        let Standing { late, wrong, .. } = self.outside.standing(key);
        (late, wrong)
    }

    fn words(&mut self) -> Vec<(u32, u32)> {
        std::iter::from_fn(|| self.events.try_recv().ok())
            .filter_map(|e| match &*e {
                LaneEvent::Token { index, token, .. } => Some((*index, *token)),
                _ => None,
            })
            .collect()
    }
}

type OnSave = Box<dyn Fn(&Lane, usize) + Send + Sync>;

struct StandIn {
    writes_here: bool,
    time: Duration,
    lane: OnceLock<Weak<Lane>>,
    saves: AtomicUsize,
    seen: Sender<&'static str>,
    on_save: OnSave,
}

impl Operators for StandIn {
    fn writes_here(&self) -> bool {
        self.writes_here
    }
    fn is_out(&self, _: &Pubkey) -> bool {
        false
    }
    fn follow(&self) -> Duration {
        Duration::ZERO
    }
    fn share_pct(&self, _: &Pubkey) -> u64 {
        100
    }
    fn time_for(&self, _: &Conversation) -> Duration {
        self.time
    }
    fn count_right(&self, _: &Pubkey) {}
    fn count_late(&self, _: &Pubkey) {
        let _ = self.seen.send("late");
    }
    fn count_wrong(&self, _: &Pubkey) {
        let _ = self.seen.send("wrong");
    }
    fn note_answer(&self, _: &Pubkey, _: &RequestKey, answer: Fate) {
        if answer == Fate::Taken {
            let _ = self.seen.send("taken");
        }
    }
    fn save(&self) {
        let _ = self.seen.send("saved");
        let lane = self.lane.get().and_then(Weak::upgrade).unwrap();
        (self.on_save)(&lane, self.saves.fetch_add(1, Ordering::Relaxed));
    }
}

fn lane_that_on_save(
    writes_here: bool,
    time: Duration,
    on_save: OnSave,
) -> (Arc<Lane>, Receiver<&'static str>) {
    let (seen, events) = channel();
    let operators = Arc::new(StandIn {
        writes_here,
        time,
        lane: OnceLock::new(),
        saves: AtomicUsize::new(0),
        seen,
        on_save,
    });
    let lane = lane_with(&new_dir(), operators.clone());
    operators.lane.set(Arc::downgrade(&lane)).unwrap();
    (lane, events)
}

fn ask_first(lane: &Lane) {
    ask_at_level(lane, None);
}

fn ask_at_level(lane: &Lane, level: Option<u8>) {
    let asked = Conversation {
        level,
        ..waiting(1)
    };
    let change = Change {
        work: LaneWork::default(),
        refused: &[],
        now: &[(conversation(1), Some(asked))],
    };
    land(lane, change);
}

fn wait_until_failed(lane: &Lane) {
    let started = Instant::now();
    while !lane.entries().iter().any(|e| e.status == "failed") {
        assert!(started.elapsed() < LONG_ENOUGH, "{:?}", lane.entries());
        std::thread::yield_now();
    }
}

#[test]
fn a_request_that_arrives_while_the_standing_is_saved_is_not_left_waiting() {
    let ask_on_the_first = |lane: &Lane, save: usize| {
        if save == 0 {
            ask_first(lane);
        }
    };
    let (lane, _seen) = lane_that_on_save(true, Duration::ZERO, Box::new(ask_on_the_first));
    lane.spawn();
    wait_until_failed(&lane);
    lane.stop_within(LONG_ENOUGH);
}

#[test]
fn each_answer_gets_its_own_reason_for_not_being_read() {
    let runner = runner_without_models(&new_dir());
    let request = Request {
        conversation: conversation(1),
        state: waiting(1),
    };
    let no_ending = Answer {
        ended: 0,
        ..answer(request.key(), &[4])
    };
    let of_another = answer((conversation(2), 1), &[4]);
    let readings = runner.read_again(&[(&request, &no_ending), (&request, &of_another)]);
    let [Err(RunError::ModelFile { .. }), Err(RunError::OtherRequest)] = &readings[..] else {
        panic!("{readings:?}");
    };
}

#[test]
fn a_file_that_is_not_a_model_is_read_once_until_it_changes() {
    let dir = new_dir();
    let runner = runner_without_models(&dir);
    let path = models::path(&dir, &model());
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let write = |start: &[u8], written_at: SystemTime| {
        let mut bytes = [0; 256];
        bytes[..start.len()].copy_from_slice(start);
        std::fs::write(&path, bytes).unwrap();
        let file = File::options().write(true).open(&path).unwrap();
        file.set_modified(written_at).unwrap();
    };
    let then = SystemTime::UNIX_EPOCH;
    write(b"no model", then);
    let first = runner.warm(&model());
    assert!(matches!(first, Err(RunError::NotAModel { .. })));
    write(&MODEL_MAGIC, then);
    assert_eq!(runner.warm(&model()), first);
    write(&MODEL_MAGIC, then + Duration::from_secs(1));
    let read_again = runner.warm(&model());
    assert!(matches!(read_again, Err(RunError::NotAModel { .. })));
    assert_ne!(read_again, first);
}

#[test]
fn answers_nobody_asked_for_differ_and_a_missing_model_is_this_machines_fault() {
    let runner = runner_without_models(&new_dir());
    let recorded = [1, 2, 3].map(|n| answer((conversation(n), 5), &[4]));
    let checked = check_answers(&runner, &recorded, |key| {
        if *key == conversation(1) {
            return None;
        }
        let asked_at = if *key == conversation(2) { 6 } else { 5 };
        Some(waiting(asked_at))
    });
    assert_eq!(checked.details.len(), 2);
    for (i, n) in [(0, 1), (1, 2)] {
        let not_waiting = format!(
            "answer {i} ({} at slot 5): the conversation isn't waiting on that request",
            conversation(n)
        );
        assert_eq!(checked.details[i].said, not_waiting);
    }
    let (at, why) = checked.fault.unwrap();
    assert_eq!(at, model());
    assert!(matches!(why, RunError::ModelFile { .. }), "{why}");
}

#[test]
fn an_answer_this_node_cannot_read_fails_its_request_and_counts_for_nobody() {
    let desk = Desk::new();
    let request = desk.ask(1, 1);
    let key = operator(1);
    desk.take(&key, 1, None);
    assert_eq!(
        desk.lane.take_answer(&key, answer(request, &[4])),
        Taken::Yes
    );
    desk.lane.spawn();
    wait_until_failed(&desk.lane);
    desk.lane.stop_within(LONG_ENOUGH);
    let Standing {
        written,
        late,
        wrong,
        ..
    } = desk.outside.standing(&key);
    assert_eq!((written, late, wrong), (0, 0, 0));
}

fn take_one(lane: &Lane) -> usize {
    let call = Call {
        models: &[model()],
        room: 1,
        holding: None,
    };
    lane.hand_out(&operator(1), &call).len()
}

fn sees_the_count_saved(time: Duration, counted: &'static str, during_the_first_save: fn(&Lane)) {
    sees_it_saved_at(None, time, counted, during_the_first_save);
}

fn sees_it_saved_at(
    level: Option<u8>,
    time: Duration,
    counted: &'static str,
    during_the_first_save: fn(&Lane),
) {
    let on_the_first = move |lane: &Lane, save: usize| {
        if save == 0 {
            during_the_first_save(lane);
        }
    };
    let (lane, seen) = lane_that_on_save(false, time, Box::new(on_the_first));
    ask_at_level(&lane, level);
    lane.spawn();
    for expected in ["saved", counted, "saved"] {
        assert_eq!(seen.recv_timeout(LONG_ENOUGH), Ok(expected));
    }
    lane.stop_within(LONG_ENOUGH);
}

#[test]
fn a_late_machine_counted_after_a_save_is_saved_before_the_thread_waits() {
    sees_the_count_saved(Duration::ZERO, "late", |lane| {
        assert_eq!(take_one(lane), 1);
    });
}

#[test]
fn a_late_machine_another_call_counts_during_a_save_is_saved_before_the_thread_waits() {
    sees_the_count_saved(Duration::ZERO, "late", |lane| {
        assert_eq!(take_one(lane) + take_one(lane), 1);
    });
}

#[test]
fn the_cards_beside_an_answer_nobody_reads_again_are_saved_when_it_comes_during_a_save() {
    let not_read_again = Some(0);
    sees_it_saved_at(not_read_again, LONG_ENOUGH * 6, "taken", |lane| {
        assert_eq!(take_one(lane), 1);
        let taken = lane.take_answer(&operator(1), answer((conversation(1), 1), &[4]));
        assert_eq!(taken, Taken::Yes);
    });
}

#[test]
fn a_wrong_answer_counted_during_a_save_is_saved_before_the_thread_waits() {
    sees_the_count_saved(LONG_ENOUGH * 6, "wrong", |lane| {
        assert_eq!(take_one(lane), 1);
        let no_word_of_the_model = answer((conversation(1), 1), &[VOCAB]);
        let taken = lane.take_answer(&operator(1), no_word_of_the_model);
        assert_eq!(taken, Taken::Wrong);
    });
}

struct Logged(Mutex<Vec<String>>);

impl log::Log for Logged {
    fn enabled(&self, _: &log::Metadata) -> bool {
        true
    }
    fn log(&self, record: &log::Record) {
        self.0.lock().unwrap().push(record.args().to_string());
    }
    fn flush(&self) {}
}

#[test]
fn the_queues_numbers_are_logged_after_a_block_and_not_after_every_block() {
    static LOGGED: Logged = Logged(Mutex::new(Vec::new()));
    log::set_logger(&LOGGED).unwrap();
    log::set_max_level(log::LevelFilter::Info);
    let desk = Desk::new();
    let asked = [(conversation(1), Some(waiting(3)))];
    for _ in 0..2 {
        let change = Change {
            work: LaneWork::default(),
            refused: &[],
            now: &asked,
        };
        land(&desk.lane, change);
    }
    let numbers = "lane: 1 requests in the queue, the oldest for 47 slots, 0 failed";
    let lines = LOGGED.0.lock().unwrap();
    assert_eq!(lines.iter().filter(|line| *line == numbers).count(), 1);
}

#[test]
fn a_stop_waits_for_the_last_save_but_not_for_a_stuck_thread() {
    let (go_on, gate) = channel::<()>();
    let gate = Mutex::new(gate);
    let saved = Arc::new(AtomicUsize::new(0));
    let finished = saved.clone();
    let wait_at_the_gate = move |_: &Lane, _: usize| {
        let _ = gate.lock().unwrap().recv();
        finished.fetch_add(1, Ordering::Relaxed);
    };
    let (lane, seen) = lane_that_on_save(true, Duration::ZERO, Box::new(wait_at_the_gate));
    lane.spawn();
    assert_eq!(seen.recv_timeout(LONG_ENOUGH), Ok("saved"));
    let stopping = Instant::now();
    lane.stop_within(Duration::from_millis(1));
    assert!(stopping.elapsed() < LONG_ENOUGH);
    assert_eq!(saved.load(Ordering::Relaxed), 0);
    drop(go_on);
    lane.stop_within(LONG_ENOUGH);
    let the_one_begun_and_the_last = 2;
    assert_eq!(saved.load(Ordering::Relaxed), the_one_begun_and_the_last);
}

#[test]
fn requests_wait_in_the_order_their_asks_landed() {
    let desk = Desk::new();
    desk.ask(1, 9);
    desk.ask(3, 8);
    desk.ask(2, 8);
    let order: Vec<_> = desk
        .lane
        .entries()
        .iter()
        .map(|e| (e.conversation, e.request_slot, e.status, e.positions))
        .collect();
    assert_eq!(
        order,
        [
            (conversation(2), 8, "queued", 7),
            (conversation(3), 8, "queued", 7),
            (conversation(1), 9, "queued", 7),
        ]
    );
}

#[test]
fn a_request_stays_while_its_conversation_waits_on_it_and_leaves_after() {
    let desk = Desk::new();
    desk.ask(1, 5);
    assert_eq!(desk.take(&operator(1), 1, None).len(), 1);
    desk.ask(1, 5);
    assert_eq!(desk.statuses(), ["out"]);
    desk.ask(1, 6);
    assert_eq!(desk.statuses(), ["queued"]);
    assert_eq!(desk.lane.entries()[0].request_slot, 6);
    let idle = Conversation {
        waiting: false,
        ..waiting(6)
    };
    desk.set(conversation(1), Some(idle));
    assert!(desk.statuses().is_empty());
    desk.ask(1, 7);
    desk.set(conversation(1), None);
    assert!(desk.statuses().is_empty());
}

#[test]
fn a_request_a_block_refused_leaves_the_queue() {
    let desk = Desk::new();
    let requests = desk.ask_many(2);
    let refused = Refused {
        what: Named::Request {
            conversation: requests[0].0,
            request_slot: requests[0].1,
        },
        reason: String::new(),
    };
    desk.block(LaneWork::default(), &[refused]);
    assert_eq!(desk.lane.entries().len(), 1);
    assert_eq!(desk.lane.entries()[0].conversation, requests[1].0);
}

#[test]
fn a_request_expires_once_it_has_waited_the_rules_slots_wherever_it_is() {
    let desk = Desk::new();
    let requests = desk.ask_many(2);
    desk.take(&operator(1), 1, None);
    assert!(desk.lane.take_work(EXPIRY_SLOTS).is_empty());
    let expired: Vec<_> = desk
        .lane
        .take_work(2 + EXPIRY_SLOTS)
        .expired
        .into_iter()
        .map(|e| (e.conversation, e.request_slot))
        .collect();
    assert_eq!(expired, requests);
    assert_eq!(desk.lane.take_work(1 + EXPIRY_SLOTS).expired.len(), 1);
}

#[test]
fn subscribers_hear_what_a_block_answered_and_expired() {
    let mut desk = Desk::new();
    let requests = desk.ask_many(2);
    let work = LaneWork {
        answers: vec![answer(requests[0], &[4, 5])],
        expired: vec![Expired {
            conversation: requests[1].0,
            request_slot: requests[1].1,
        }],
        ..LaneWork::default()
    };
    desk.block(work, &[]);
    assert_eq!(
        *desk.events.try_recv().unwrap(),
        LaneEvent::Answered {
            conversation: requests[0].0,
            request_slot: 1,
            slot: 50,
            tokens: vec![4, 5],
            ended: ENDED_TURN,
        }
    );
    assert_eq!(
        *desk.events.try_recv().unwrap(),
        LaneEvent::Expired {
            conversation: requests[1].0,
            request_slot: 2,
            slot: 50,
        }
    );
    assert!(desk.statuses().is_empty());
}

#[test]
fn a_machine_gets_the_oldest_requests_for_its_models_up_to_its_room() {
    let desk = Desk::new();
    let requests = desk.ask_many(3);
    let another_model = Call {
        models: &[operator(9)],
        room: 9,
        holding: None,
    };
    assert!(desk.lane.hand_out(&operator(1), &another_model).is_empty());
    assert!(desk.take(&operator(1), 0, None).is_empty());
    let jobs = desk.jobs(&operator(1), 2, None);
    assert_eq!(jobs[0].state, waiting(1));
    assert_eq!(jobs[0].within, Duration::from_millis(JOB_MS));
    assert_eq!(desk.statuses(), ["out", "out", "queued"]);
    assert_eq!(desk.take(&operator(2), 9, None), requests[2..]);
}

#[test]
fn machines_waiting_at_once_share_what_is_queued() {
    let desk = Desk::new();
    desk.ask_many(5);
    let first = desk.lane.caller();
    let second = desk.lane.caller();
    assert_eq!(desk.take(&operator(1), 9, None).len(), 3);
    drop((first, second));
    assert_eq!(desk.take(&operator(2), 9, None).len(), 2);
}

#[test]
fn a_key_holds_at_most_four_cards_worth_lost_requests_included() {
    let desk = Desk::new();
    desk.ask_many(MAX_HELD as u8 + 2);
    let mut held = 0;
    for _ in 0..6 {
        held += desk.take(&operator(1), 99, None).len();
    }
    assert_eq!(held, MAX_HELD);
    let all_lost = desk.take(&operator(1), 99, Some(&[]));
    assert_eq!(all_lost.len(), MAX_HELD);
}

#[test]
fn a_closed_queue_gives_no_more_requests() {
    let desk = Desk::new();
    desk.ask(1, 1);
    assert!(!desk.lane.is_closed());
    desk.lane.close();
    assert!(desk.lane.is_closed());
    assert!(desk.take(&operator(1), 9, None).is_empty());
}

#[test]
fn a_request_lost_on_the_way_comes_again_and_one_without_room_goes_back() {
    let desk = Desk::new();
    let requests = desk.ask_many(3);
    let key = operator(1);
    assert_eq!(desk.take(&key, 3, None), requests);
    assert_eq!(desk.take(&key, 1, Some(&requests[..1])), requests[1..2]);
    assert_eq!(desk.statuses(), ["out", "out", "queued"]);
    assert_eq!(desk.take(&key, 1, Some(&requests[..2])), requests[2..]);
    assert!(desk.take(&key, 0, Some(&[])).is_empty());
    assert_eq!(desk.statuses(), ["queued"; 3]);
    assert_eq!(desk.standing(&key), (0, 0));
}

#[test]
fn an_answer_is_taken_once_from_the_key_that_has_the_request() {
    let desk = Desk::new();
    let request = desk.ask(1, 1);
    let key = operator(1);
    let good = answer(request, &[4, 5, 6]);
    assert_eq!(desk.lane.take_answer(&key, good.clone()), Taken::NotYours);
    desk.take(&key, 1, None);
    assert_eq!(
        desk.lane.take_answer(&operator(2), good.clone()),
        Taken::NotYours
    );
    let unknown = answer((conversation(9), 1), &[4]);
    assert_eq!(desk.lane.take_answer(&key, unknown), Taken::NotYours);
    assert_eq!(desk.lane.take_answer(&key, good.clone()), Taken::Yes);
    assert_eq!(desk.lane.take_answer(&key, good), Taken::NotYours);
    let entry = &desk.lane.entries()[0];
    assert_eq!((entry.status, entry.positions), ("reading", 5));
    assert!(!desk.lane.has_ready());
}

#[test]
fn an_answer_that_cannot_be_one_counts_as_wrong_and_the_last_chance_takes_all_back() {
    let desk = Desk::new();
    let requests = desk.ask_many(3);
    let key = operator(1);
    desk.take(&key, 3, None);
    let unknown_word = |request| answer(request, &[VOCAB]);
    assert_eq!(
        desk.lane.take_answer(&key, unknown_word(requests[0])),
        Taken::Wrong
    );
    assert_eq!(desk.standing(&key), (0, 1));
    assert_eq!(desk.statuses(), ["queued", "out", "out"]);
    assert!(desk.take(&key, 9, None).is_empty());
    assert_eq!(
        desk.lane.take_answer(&key, unknown_word(requests[1])),
        Taken::Wrong
    );
    assert_eq!(desk.statuses(), ["queued"; 3]);
    desk.ask(4, 4);
    assert!(desk.take(&key, 9, None).is_empty());
    assert_eq!(desk.take(&operator(2), 9, None).len(), 4);
}

#[test]
fn subscribers_never_get_a_word_the_model_does_not_have_or_what_follows_it() {
    let mut desk = Desk::new();
    desk.ask(1, 1);
    desk.take(&operator(1), 1, None);
    assert!(desk.hear(&operator(1), 0, &[VOCAB - 1, VOCAB, 5]));
    assert_eq!(desk.words(), [(0, VOCAB - 1)]);
}

#[test]
fn subscribers_get_each_word_once_and_a_changed_word_replaces_what_followed() {
    let mut desk = Desk::new();
    desk.ask(1, 1);
    let key = operator(1);
    assert!(!desk.hear(&key, 0, &[4]));
    desk.take(&key, 1, None);
    assert!(!desk.hear(&operator(2), 0, &[4]));
    assert!(desk.hear(&key, 0, &[4, 5, 6]));
    assert_eq!(desk.words(), [(0, 4), (1, 5), (2, 6)]);
    assert!(desk.hear(&key, 0, &[4, 5, 6]));
    assert!(desk.hear(&key, 4, &[9]));
    assert_eq!(desk.words(), []);
    assert!(desk.hear(&key, 1, &[7, 8]));
    assert_eq!(desk.words(), [(1, 7), (2, 8)]);
    assert!(desk.hear(&key, 3, &[9; 20]));
    let last = desk.words().last().copied();
    assert_eq!(last, Some((fixtures::CAPACITY - 2 - 1, 9)));
}

fn outside_for_shares(late_cut_pct: u64, late_floor_pct: u64, late_recover: u64) -> Outside {
    let config = OutsideConfig {
        keys: vec![],
        chances: CHANCES,
        write_here: false,
        keep_owners: Vec::new(),
        job_ms: JOB_MS,
        word_ms: 0,
        follow_ms: 0,
        late_cut_pct,
        late_floor_pct,
        late_recover,
        invite_key: None,
        gate_key: None,
        site: None,
        open: false,
    };
    Outside::open(&config, &new_dir(), "").unwrap()
}

fn shares_after(outside: &Outside, key: &Pubkey, steps: &str) -> Vec<u64> {
    steps
        .chars()
        .map(|step| {
            match step {
                'L' => outside.count_late(key),
                _ => outside.count_right(key),
            }
            outside.share_pct(key)
        })
        .collect()
}

#[test]
fn a_machine_that_was_never_late_is_given_a_full_share() {
    let outside = outside_for_shares(25, 10, 2);
    assert_eq!(outside.share_pct(&operator(1)), 100);
    assert_eq!(shares_after(&outside, &operator(1), "RRR"), [100, 100, 100]);
}

#[test]
fn a_machine_that_keeps_running_out_of_time_is_given_less_each_time_down_to_the_floor() {
    let outside = outside_for_shares(25, 10, 2);
    assert_eq!(
        shares_after(&outside, &operator(1), "LLLLL"),
        [75, 50, 25, 10, 10]
    );
    assert_eq!(outside.share_pct(&operator(2)), 100);
}

#[test]
fn a_machine_gets_its_share_back_as_it_finishes_work_in_time() {
    let outside = outside_for_shares(25, 10, 2);
    assert_eq!(
        shares_after(&outside, &operator(1), "LLRRRRRRL"),
        [75, 50, 50, 75, 75, 100, 100, 100, 75]
    );
}

#[test]
fn running_out_of_time_is_not_one_of_the_chances() {
    let outside = outside_for_shares(25, 10, 2);
    shares_after(&outside, &operator(1), "LLLLLLLL");
    assert!(!outside.is_out(&operator(1)));
    let standing = outside.standing(&operator(1));
    assert_eq!((standing.late, standing.wrong), (8, 0));
}

#[test]
fn a_machine_that_hands_its_work_back_keeps_its_full_share() {
    let desk = Desk::new();
    let key = operator(1);
    desk.ask(1, 1);
    assert_eq!(desk.take(&key, 1, None).len(), 1);
    assert_eq!(desk.take(&key, 0, Some(&[])).len(), 0);
    assert_eq!(desk.statuses(), ["queued"]);
    assert_eq!(desk.outside.standing(&key), Standing::default());
    assert_eq!(desk.outside.share_pct(&key), 100);
}

fn story_owner() -> Pubkey {
    Pubkey::new_from_array([9; 32])
}

fn unix_now() -> i64 {
    let since = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH);
    since.unwrap().as_secs() as i64
}

/// A node whose own cards write too and keep the story's conversations, with `lending`
/// machines that said they host the model.
fn sharing_desk(follow_ms: u64, lending: &[Pubkey]) -> Desk {
    let dir = new_dir();
    let config = OutsideConfig {
        keys: vec![],
        chances: CHANCES,
        write_here: true,
        keep_owners: vec![story_owner().to_string()],
        job_ms: JOB_MS,
        word_ms: 0,
        follow_ms,
        late_cut_pct: 25,
        late_floor_pct: 10,
        late_recover: 2,
        invite_key: None,
        gate_key: None,
        site: None,
        open: true,
    };
    let outside = Arc::new(Outside::open(&config, &dir, "").unwrap());
    lending
        .iter()
        .for_each(|key| outside.note_take(key, &[model()], unix_now()));
    let lane = lane_with(&dir, outside.clone());
    let events = lane.subscribe();
    Desk {
        lane,
        outside,
        events,
    }
}

impl Desk {
    fn ask_story(&self, n: u8, request_slot: u64) {
        let question = Conversation {
            owner: story_owner(),
            ..waiting(request_slot)
        };
        self.set(conversation(n), Some(question));
    }

    fn until_written_here(&self) {
        let started = Instant::now();
        while self.statuses() != ["failed"] {
            assert!(started.elapsed() < LONG_ENOUGH, "{:?}", self.statuses());
            std::thread::sleep(Duration::from_millis(5));
        }
    }
}

#[test]
fn a_story_request_never_goes_to_a_lending_machine() {
    let desk = sharing_desk(60_000, &[operator(1)]);
    desk.ask_story(1, 1);
    assert!(desk.take(&operator(1), 4, None).is_empty());
    desk.lane.spawn();
    desk.until_written_here();
    desk.lane.stop_within(LONG_ENOUGH);
}

#[test]
fn a_chat_request_goes_to_a_lending_machine_that_hosts_its_model_before_the_node_writes_it() {
    let desk = sharing_desk(60_000, &[operator(1)]);
    desk.lane.spawn();
    let request = desk.ask(1, 1);
    std::thread::sleep(Duration::from_millis(200));
    assert_eq!(desk.statuses(), ["queued"]);
    assert_eq!(desk.take(&operator(1), 4, None), [request]);
    desk.lane.stop_within(LONG_ENOUGH);
}

#[test]
fn a_chat_request_no_lending_machine_takes_in_time_is_written_by_the_node() {
    let follow = Duration::from_millis(300);
    let desk = sharing_desk(follow.as_millis() as u64, &[operator(1)]);
    desk.lane.spawn();
    let asked = Instant::now();
    desk.ask(1, 1);
    desk.until_written_here();
    assert!(asked.elapsed() >= follow, "{:?}", asked.elapsed());
    desk.lane.stop_within(LONG_ENOUGH);
}

#[test]
fn a_chat_request_with_no_machine_hosting_its_model_is_written_by_the_node_at_once() {
    let desk = sharing_desk(60_000, &[]);
    desk.lane.spawn();
    desk.ask(1, 1);
    desk.until_written_here();
    desk.lane.stop_within(LONG_ENOUGH);
}
