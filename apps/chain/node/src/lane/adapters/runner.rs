use {
    super::{
        card_check::{ModelCopy, Offered},
        card_reference::{self, Asked, Served},
        copies::Copies,
    },
    crate::{
        card_reports::NamedCard,
        config::LaneConfig,
        genesis::Genesis,
        lane::{
            core::{error::RunError, picking::Share, session::SessionCache},
            lock::lock,
        },
        memory,
        models::Chosen,
    },
    anyhow::Result,
    log::{info, warn},
    neuron_llm_core::{host::decode, layout::Model},
    neuron_llm_engine::{card_check::RunsModel, reference::Reference},
    solana_pubkey::Pubkey,
    std::{
        collections::BTreeMap,
        path::Path,
        sync::{
            atomic::{AtomicU64, Ordering::Relaxed},
            Arc, Mutex,
        },
        time::Duration,
    },
};

const BYTES_PER_MB: usize = 1 << 20;

pub struct Runner {
    pub(super) copies: Copies,
    pub(super) cache: Mutex<SessionCache>,
    pub(super) carried_on: AtomicU64,
    pub(super) started_new: AtomicU64,
    look_shares: (Share, Share),
    check_wait: std::time::Duration,
    /// The card check's right answers this node serves to writers.
    served: Served,
    /// For each model whose recorded answers were to be run again here, whether this machine
    /// had room for it: decided once, the first time, and kept until the node starts again.
    room: Mutex<BTreeMap<Pubkey, bool>>,
    /// The models added after genesis this node runs (`--models`).
    chosen: Chosen,
    #[cfg(feature = "test-hooks")]
    faulty: Mutex<Option<(usize, u32)>>,
    #[cfg(feature = "test-hooks")]
    fake_free_memory: Mutex<Option<u64>>,
}

impl Runner {
    pub fn new(genesis: &Genesis, data_dir: &Path, config: LaneConfig) -> Result<Runner> {
        let cache = SessionCache::new(config.cache_mb.saturating_mul(BYTES_PER_MB));
        Ok(Runner {
            copies: Copies::open(genesis, data_dir, &config)?,
            cache: Mutex::new(cache),
            carried_on: AtomicU64::default(),
            started_new: AtomicU64::default(),
            look_shares: (config.second_look_idle, config.second_look_busy),
            check_wait: std::time::Duration::from_millis(config.check_wait_ms),
            served: Served::default(),
            room: Mutex::default(),
            chosen: config.chosen()?,
            #[cfg(feature = "test-hooks")]
            faulty: Mutex::new(None),
            #[cfg(feature = "test-hooks")]
            fake_free_memory: Mutex::new(None),
        })
    }

    pub fn copies(&self) -> usize {
        self.copies.count()
    }

    pub fn cards(&self) -> usize {
        self.copies.cards()
    }

    /// The memory of the cards this machine writes on, as it tells its node.
    pub fn cards_memory(&self) -> Option<memory::CardsMemory> {
        self.copies.cards_memory()
    }

    pub fn places(&self) -> usize {
        self.copies.places()
    }

    pub fn is_offered(&self, place: usize) -> bool {
        self.copies.is_offered(place)
    }

    #[cfg(feature = "test-hooks")]
    pub fn fake_card(&self, card: Option<NamedCard>) {
        self.copies.fake_card(card);
    }

    pub fn named_cards(&self, place: usize) -> Vec<NamedCard> {
        self.copies.named_cards(place)
    }

    pub fn check_wait(&self) -> std::time::Duration {
        self.check_wait
    }

    pub fn look_shares(&self) -> (Share, Share) {
        self.look_shares
    }

    #[cfg(feature = "test-hooks")]
    pub fn fake_wrong_writes_on(&self, card: usize, answers: u32) {
        *lock(&self.faulty) = Some((card, answers));
    }

    #[cfg(feature = "test-hooks")]
    pub(super) fn corrupted(
        &self,
        mut tokens: Vec<u32>,
        card: Option<usize>,
        vocab: u32,
    ) -> Vec<u32> {
        let mut faulty = lock(&self.faulty);
        if let (Some(card), Some((bad, left)), Some(first)) =
            (card, faulty.as_mut(), tokens.first_mut())
        {
            if *bad == card && *left > 0 {
                *left -= 1;
                *first = (*first + 1) % vocab;
            }
        }
        tokens
    }

    /// The memory this machine has free, said here instead of asked of the system.
    #[cfg(feature = "test-hooks")]
    pub fn fake_free_memory(&self, bytes: u64) {
        *lock(&self.fake_free_memory) = Some(bytes);
    }

    #[cfg(feature = "test-hooks")]
    pub fn fake_engine_error(&self, why: Option<String>) {
        self.copies.fake_engine_error(why);
    }

    fn free_memory(&self) -> Option<u64> {
        #[cfg(feature = "test-hooks")]
        if let Some(free) = *lock(&self.fake_free_memory) {
            return Some(free);
        }
        memory::free()
    }

    fn promised(&self, room: &BTreeMap<Pubkey, bool>) -> Vec<memory::Needs> {
        let accepted = room
            .iter()
            .filter(|(_, fits)| **fits)
            .map(|(model, _)| model);
        accepted
            .filter(|model| self.copies.model_in_memory(model).is_none())
            .map(|model| self.copies.needs(model, None))
            .collect()
    }

    /// Whether this node runs `model`: one of the genesis, or an added one it was told to run.
    pub fn runs(&self, model: &Pubkey) -> bool {
        self.copies.is_genesis(model) || self.chosen.runs(model)
    }

    pub fn leave_out_unrun(&self, models: &[Pubkey]) {
        let mut room = lock(&self.room);
        for model in models.iter().filter(|model| !self.runs(model)) {
            room.insert(*model, false);
        }
    }

    pub fn has_room_to_check(&self, model: &Pubkey) -> bool {
        let mut room = lock(&self.room);
        if let Some(&fits) = room.get(model) {
            return fits;
        }
        if !self.runs(model) {
            info!("model {model} isn't one of the models this node runs (--models): its answers are taken as recorded, not run again");
            room.insert(*model, false);
            return false;
        }
        let lacks = match self.copies.model_in_memory(model) {
            Some(_) => None,
            None => self
                .copies
                .needs(model, self.free_memory())
                .beside(&self.promised(&room))
                .lacks(model),
        };
        if let Some(why) = &lacks {
            warn!("{why}; its answers are taken as recorded, not run again, until this node starts again");
        }
        *room.entry(*model).or_insert(lacks.is_none())
    }

    /// The models whose recorded answers are taken as recorded here: for want of room, or because
    /// this node doesn't run them.
    pub fn taken_as_recorded(&self) -> Vec<Pubkey> {
        let room = lock(&self.room);
        room.iter()
            .filter(|(_, fits)| !**fits)
            .map(|(model, _)| *model)
            .collect()
    }

    pub fn is_taken_out(&self, card: usize) -> bool {
        self.copies.is_taken_out(card)
    }

    pub fn take_out(&self, card: usize, why: &str) -> bool {
        let is_new = self.copies.take_out(card, why);
        if is_new {
            lock(&self.cache).forget_written_on(card);
        }
        is_new
    }

    pub fn has_other_card(&self, writer: usize) -> bool {
        let writer_works = !self.is_taken_out(writer);
        self.copies() > usize::from(writer_works)
    }

    pub fn forget_session(&self, conversation: &Pubkey) {
        lock(&self.cache).forget(conversation);
    }

    #[cfg(feature = "test-hooks")]
    pub fn fake_slow_load(&self, model: Pubkey, takes: std::time::Duration) {
        self.copies.fake_slow_load(model, takes);
    }

    pub fn ran(&self, model: &Pubkey) -> Option<Vec<u64>> {
        Some(self.copies.started(model)?.ran())
    }

    pub fn sessions(&self) -> (u64, u64) {
        (
            self.carried_on.load(Relaxed),
            self.started_new.load(Relaxed),
        )
    }

    pub fn warm(&self, model: &Pubkey) -> Result<(), RunError> {
        self.copies.of(model).map(|_| ())
    }

    pub fn keep_cards_that_pass<C: RunsModel + Send + Sync + 'static>(
        &self,
        models: &[(Pubkey, Arc<Reference>)],
        wrap: impl Fn(ModelCopy) -> C,
    ) -> Result<Offered, RunError> {
        self.copies.keep_cards_that_pass(models, wrap)
    }

    /// Model `model`, read from its file the first time.
    pub fn model(&self, model: &Pubkey) -> Result<&'static Model<'static>, RunError> {
        self.copies.model(model)
    }

    /// Works out model `model`'s card check answers here, on the processor, by `limit`.
    pub fn work_out_answers(&self, model: &Pubkey, limit: Duration) -> Result<Reference, String> {
        let read = self.model(model).map_err(|e| e.to_string())?;
        card_reference::work_out(model, read, limit)
    }

    /// Model `model`'s card check answers, for a writer that asks: kept, or worked out the
    /// first time they are asked for.
    pub fn answers_for_writers(self: &Arc<Self>, model: &Pubkey) -> Asked {
        let (runner, address) = (self.clone(), *model);
        self.served.ask(self.copies.data_dir(), model, move || {
            runner.model(&address).map_err(|e| e.to_string())
        })
    }

    pub fn decode(&self, model: &Pubkey, tokens: &[u32]) -> Option<String> {
        let model = self.copies.model_in_memory(model)?;
        let is_known = |&token: &u32| (token as usize) < model.cfg.vocab;
        let text = tokens
            .iter()
            .all(is_known)
            .then(|| decode(model, 0, tokens))?;
        Some(String::from_utf8_lossy(&text).into_owned())
    }
}
