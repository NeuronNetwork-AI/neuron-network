use {
    super::{
        card_check::{ModelCopy, Offered},
        card_reference::{self, Asked, Served},
        copies::Copies,
    },
    crate::{
        config::LaneConfig,
        genesis::Genesis,
        lane::{
            core::{error::RunError, picking::Share, session::SessionCache},
            lock::lock,
        },
    },
    anyhow::Result,
    neuron_llm_core::{host::decode, layout::Model},
    neuron_llm_engine::{card_check::RunsModel, reference::Reference},
    solana_pubkey::Pubkey,
    std::{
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
    #[cfg(feature = "test-hooks")]
    faulty: Mutex<Option<(usize, u32)>>,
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
            #[cfg(feature = "test-hooks")]
            faulty: Mutex::new(None),
        })
    }

    pub fn copies(&self) -> usize {
        self.copies.count()
    }

    pub fn cards(&self) -> usize {
        self.copies.cards()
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
