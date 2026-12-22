use {
    crate::lane::{
        adapters::runner::Runner,
        core::{
            event::LaneEvent,
            fingerprint::TraceStep,
            queue::{are_numbers_due, Queue, QueueEntry},
            request::RequestKey,
            second_look::{note, note_level_one, LookNumbers, SecondLook},
            traces::Traces,
        },
        lock::lock,
        ports::Operators,
    },
    log::{info, warn},
    neuron_sequencer::{
        lane::{Conversation, LaneWork, Named, Refused, Rules, PROGRAM_ID},
        Block, Rollup,
    },
    solana_account::ReadableAccount,
    solana_clock::Slot,
    solana_keypair::Keypair,
    solana_pubkey::Pubkey,
    std::{
        collections::HashSet,
        sync::{Arc, Condvar, Mutex, MutexGuard},
        time::Instant,
    },
    tokio::sync::{broadcast, Notify},
};

const EVENTS_KEPT: usize = 4_096;
pub(super) struct State {
    pub queue: Queue,
    pub traces: Traces,
    pub idle_cards: usize,
    pub working: usize,
    pub callers: usize,
    pub has_unsaved_counts: bool,
    pub numbers_logged: Option<Instant>,
    pub is_closed: bool,
    pub is_stopped: bool,
    pub look: SecondLook,
    pub checks: CheckNumbers,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct CheckNumbers {
    pub by_machines: u64,
    pub by_node: u64,
    pub on_writers_card: u64,
    pub lapsed: u64,
}

impl State {
    fn new(look: SecondLook) -> State {
        State {
            queue: Queue::default(),
            traces: Traces::default(),
            idle_cards: 0,
            working: 0,
            callers: 0,
            has_unsaved_counts: false,
            numbers_logged: None,
            is_closed: false,
            is_stopped: false,
            look,
            checks: CheckNumbers::default(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LookStatus {
    pub has_second_card: bool,
    pub note: Option<&'static str>,
    pub numbers: LookNumbers,
    pub level_one_note: Option<String>,
    pub check_wait: std::time::Duration,
    pub checks: CheckNumbers,
}

pub struct Lane {
    pub(super) runner: Arc<Runner>,
    rules: Rules,
    pub(super) operators: Option<Arc<dyn Operators>>,
    state: Mutex<State>,
    pub(super) work: Condvar,
    pub(super) ended: Condvar,
    pub(super) asked: Notify,
    events: broadcast::Sender<Arc<LaneEvent>>,
    levels_from: std::sync::atomic::AtomicU64,
}

pub struct Landed<'b> {
    pub block: &'b Block,
    pub refused: &'b [Refused],
    pub written: Vec<Pubkey>,
}

impl Lane {
    pub fn new(
        runner: Arc<Runner>,
        rules: Rules,
        operators: Option<Arc<dyn Operators>>,
    ) -> Arc<Lane> {
        let (idle, busy) = runner.look_shares();
        let secret = Keypair::new().secret_bytes()[..32]
            .try_into()
            .expect("32 bytes");
        let look = SecondLook::new(secret, idle, busy);
        Arc::new(Lane {
            runner,
            rules,
            operators,
            state: Mutex::new(State::new(look)),
            work: Condvar::new(),
            ended: Condvar::new(),
            asked: Notify::new(),
            events: broadcast::channel(EVENTS_KEPT).0,
            levels_from: std::sync::atomic::AtomicU64::new(u64::MAX),
        })
    }

    pub(super) fn state(&self) -> MutexGuard<'_, State> {
        lock(&self.state)
    }

    pub fn look_status(&self) -> LookStatus {
        let has_second_card = self.runner.copies() >= 2;
        let (numbers, checks) = {
            let state = self.state();
            (state.look.numbers(), state.checks)
        };
        let check_wait = self.runner.check_wait();
        LookStatus {
            has_second_card,
            note: note(has_second_card, &numbers),
            numbers,
            level_one_note: note_level_one(has_second_card, check_wait),
            check_wait,
            checks,
        }
    }

    pub fn set_answer_levels_from(&self, from: Option<Slot>) {
        let from = from.unwrap_or(u64::MAX);
        self.levels_from
            .store(from, std::sync::atomic::Ordering::SeqCst);
    }

    pub(super) fn levels_from(&self) -> Option<Slot> {
        let from = self.levels_from.load(std::sync::atomic::Ordering::SeqCst);
        (from != u64::MAX).then_some(from)
    }

    pub fn rules(&self) -> Rules {
        self.rules
    }

    pub fn subscribe(&self) -> broadcast::Receiver<Arc<LaneEvent>> {
        self.events.subscribe()
    }

    pub(super) fn publish(&self, events: impl IntoIterator<Item = LaneEvent>) {
        for event in events {
            let _ = self.events.send(Arc::new(event));
        }
    }

    pub fn scan(&self, rollup: &Rollup) {
        let mut waiting = Vec::new();
        rollup.scan_accounts(|key, account| {
            if *account.owner() == PROGRAM_ID {
                let conversation = Conversation::unpack(account.data());
                waiting.extend(conversation.filter(|c| c.waiting).map(|c| (*key, c)));
            }
        });
        let found = waiting.len();
        for (key, conversation) in waiting {
            self.update(key, Some(conversation));
        }
        if found > 0 {
            info!("lane: {found} requests waiting");
        }
    }

    fn update(&self, conversation: Pubkey, now: Option<Conversation>) {
        if self.state().queue.update(conversation, now) {
            self.work.notify_one();
            self.asked.notify_waiters();
        }
    }

    pub(super) fn wake_all(&self) {
        self.work.notify_all();
        self.asked.notify_waiters();
    }

    pub fn after_block(&self, landed: Landed, account: impl Fn(&Pubkey) -> Option<Conversation>) {
        let (slot, work) = (landed.block.slot, &landed.block.lane);
        for refused in landed.refused {
            self.drop_refused(slot, refused);
        }
        let answered = work.answers.iter().map(|a| a.conversation);
        let expired = work.expired.iter().map(|e| e.conversation);
        let mut seen = HashSet::new();
        for key in answered.chain(expired).chain(landed.written) {
            if seen.insert(key) {
                self.update(key, account(&key));
            }
        }
        self.publish(work.answers.iter().map(|a| LaneEvent::answered(a, slot)));
        self.publish(work.expired.iter().map(|e| LaneEvent::expired(e, slot)));
        self.log_numbers(slot);
    }

    fn log_numbers(&self, slot: Slot) {
        let mut state = self.state();
        let now = Instant::now();
        if !are_numbers_due(state.numbers_logged, now) {
            return;
        }
        if let Some(numbers) = state.queue.numbers(slot) {
            state.numbers_logged = Some(now);
            info!("lane: {numbers}");
        }
    }

    fn drop_refused(&self, slot: Slot, refused: &Refused) {
        warn!(
            "lane: the block at slot {slot} left out {}: {}",
            refused.what, refused.reason
        );
        if let Named::Request {
            conversation,
            request_slot,
        } = refused.what
        {
            self.state().queue.remove((conversation, request_slot));
        }
    }

    pub fn has_ready(&self) -> bool {
        self.state().queue.has_ready()
    }

    pub fn take_work(&self, slot: Slot) -> LaneWork {
        self.state().queue.work_for(slot, &self.rules)
    }

    pub fn entries(&self) -> Vec<QueueEntry> {
        self.state().queue.entries()
    }

    pub fn trace(&self, request: &RequestKey) -> Option<Arc<Vec<TraceStep>>> {
        self.state().traces.of(request)
    }

    pub fn stop(&self) {
        self.state().is_stopped = true;
        self.wake_all();
    }
}
