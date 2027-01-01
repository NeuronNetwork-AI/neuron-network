use {
    super::{
        cards_here::{cards_here, CardHere},
        loaded::Loaded,
    },
    crate::{
        card_reports::NamedCard,
        config::LaneConfig,
        genesis::Genesis,
        lane::{core::error::RunError, lock::lock},
        memory::{self, CardsMemory, Needs},
        models,
    },
    anyhow::{bail, Result},
    log::{info, warn},
    neuron_llm_core::layout::{Model, Rules},
    neuron_llm_engine::{
        pool::{self, Place},
        Options,
    },
    solana_pubkey::Pubkey,
    std::{
        collections::{BTreeMap, BTreeSet, HashMap},
        path::{Path, PathBuf},
        str::FromStr,
        sync::{Arc, Mutex, OnceLock},
        time::{Instant, SystemTime},
    },
};

type LoadOnce = Arc<Mutex<Option<Arc<Loaded>>>>;
type FileVersion = (u64, SystemTime);

pub struct Copies {
    genesis_files: HashMap<Pubkey, PathBuf>,
    data_dir: PathBuf,
    options: Options,
    places: Vec<Place>,
    cards_here: OnceLock<Vec<CardHere>>,
    dropped: Mutex<BTreeSet<usize>>,
    taken_out: Mutex<BTreeMap<usize, String>>,
    loaded: Mutex<HashMap<Pubkey, LoadOnce>>,
    models: Mutex<HashMap<Pubkey, &'static Model<'static>>>,
    not_models: Mutex<HashMap<Pubkey, (FileVersion, RunError)>>,
    #[cfg(feature = "test-hooks")]
    slow_load: Mutex<Option<(Pubkey, std::time::Duration)>>,
    #[cfg(feature = "test-hooks")]
    engine_error: Mutex<Option<String>>,
    #[cfg(feature = "test-hooks")]
    fake_card: Mutex<Option<NamedCard>>,
}

impl Copies {
    pub fn open(genesis: &Genesis, data_dir: &Path, config: &LaneConfig) -> Result<Copies> {
        let places = places(config)?;
        let files = genesis.models.iter().map(|model| {
            let address = Pubkey::from_str(&model.address)?;
            Ok((address, data_dir.join(&model.file)))
        });
        Ok(Copies {
            genesis_files: files.collect::<Result<_>>()?,
            data_dir: data_dir.to_path_buf(),
            options: Options {
                max_rows: config.max_rows,
            },
            places,
            cards_here: OnceLock::new(),
            dropped: Mutex::default(),
            taken_out: Mutex::default(),
            loaded: Mutex::default(),
            models: Mutex::default(),
            not_models: Mutex::default(),
            #[cfg(feature = "test-hooks")]
            slow_load: Mutex::default(),
            #[cfg(feature = "test-hooks")]
            engine_error: Mutex::default(),
            #[cfg(feature = "test-hooks")]
            fake_card: Mutex::default(),
        })
    }

    pub fn places(&self) -> usize {
        self.places.len()
    }

    /// Whether `model` is one of the genesis models.
    pub fn is_genesis(&self, model: &Pubkey) -> bool {
        self.genesis_files.contains_key(model)
    }

    pub fn count(&self) -> usize {
        self.places.len() - lock(&self.dropped).len()
    }

    fn cards_in_use(&self) -> Vec<usize> {
        let dropped = lock(&self.dropped);
        let in_use = self
            .places
            .iter()
            .enumerate()
            .filter(|(i, _)| !dropped.contains(i));
        in_use
            .flat_map(|(_, place)| match place {
                Place::Cards(cards) => cards.clone(),
                Place::Processor => Vec::new(),
            })
            .collect()
    }

    /// Graphics cards in the copies still in use, a copy split over two counting both.
    pub fn cards(&self) -> usize {
        self.cards_in_use().len()
    }

    /// The memory of the cards in the copies still in use (`memory::of_cards`). Each card's is
    /// asked of its driver the first time.
    pub fn cards_memory(&self) -> Option<CardsMemory> {
        let cards_here = self.cards_here.get_or_init(cards_here);
        let own: Vec<Option<u64>> = self
            .cards_in_use()
            .into_iter()
            .map(|card| cards_here.get(card)?.memory)
            .collect();
        memory::of_cards(&own, memory::total(), memory::SHARES_MACHINE_MEMORY)
    }

    #[cfg(feature = "test-hooks")]
    pub fn fake_card(&self, card: Option<NamedCard>) {
        *lock(&self.fake_card) = card;
    }

    pub fn is_offered(&self, place: usize) -> bool {
        !lock(&self.dropped).contains(&place)
    }

    pub fn named_cards(&self, place: usize) -> Vec<NamedCard> {
        #[cfg(feature = "test-hooks")]
        if let Some(card) = lock(&self.fake_card).clone() {
            return vec![card];
        }
        let cards_here = self.cards_here.get_or_init(cards_here);
        match &self.places[place] {
            Place::Cards(cards) => cards
                .iter()
                .filter_map(|&card| Some(cards_here.get(card)?.named.clone()))
                .collect(),
            Place::Processor => Vec::new(),
        }
    }

    pub fn is_taken_out(&self, place: usize) -> bool {
        lock(&self.taken_out).contains_key(&place)
    }

    pub fn take_out(&self, place: usize, why: &str) -> bool {
        let is_new = lock(&self.taken_out)
            .insert(place, why.to_string())
            .is_none();
        if is_new {
            lock(&self.dropped).insert(place);
            let taken_out = lock(&self.taken_out).clone();
            let loads: Vec<LoadOnce> = lock(&self.loaded).values().cloned().collect();
            let loaded: Vec<Arc<Loaded>> =
                loads.iter().filter_map(|load| lock(load).clone()).collect();
            for loaded in loaded {
                loaded.retire(&taken_out);
            }
        }
        is_new
    }

    pub fn place(&self, index: usize) -> &Place {
        &self.places[index]
    }

    pub fn keep_only(&self, keep: impl Fn(usize) -> bool) {
        *lock(&self.dropped) = (0..self.places.len()).filter(|&i| !keep(i)).collect();
    }

    pub fn started(&self, model: &Pubkey) -> Option<Arc<Loaded>> {
        let load = lock(&self.loaded).get(model)?.clone();
        let loaded = lock(&load).clone();
        loaded
    }

    pub fn of(&self, model: &Pubkey) -> Result<Arc<Loaded>, RunError> {
        #[cfg(feature = "test-hooks")]
        self.fail_if_faked()?;
        let load = lock(&self.loaded).entry(*model).or_default().clone();
        let mut load = lock(&load);
        if let Some(loaded) = &*load {
            return Ok(loaded.clone());
        }
        let read = self.model(model)?;
        #[cfg(feature = "test-hooks")]
        self.wait_if_slow(model);
        let loaded = Arc::new(self.start(model, read)?);
        *load = Some(loaded.clone());
        Ok(loaded)
    }

    #[cfg(feature = "test-hooks")]
    pub fn fake_slow_load(&self, model: Pubkey, takes: std::time::Duration) {
        *lock(&self.slow_load) = Some((model, takes));
    }

    #[cfg(feature = "test-hooks")]
    pub fn fake_engine_error(&self, why: Option<String>) {
        *lock(&self.engine_error) = why;
    }

    #[cfg(feature = "test-hooks")]
    fn fail_if_faked(&self) -> Result<(), RunError> {
        match lock(&self.engine_error).clone() {
            Some(why) => Err(RunError::Engine(why)),
            None => Ok(()),
        }
    }

    #[cfg(feature = "test-hooks")]
    fn wait_if_slow(&self, model: &Pubkey) {
        let slow = *lock(&self.slow_load);
        if let Some((_, takes)) = slow.filter(|(slow, _)| slow == model) {
            std::thread::sleep(takes);
        }
    }

    pub fn model_in_memory(&self, model: &Pubkey) -> Option<&'static Model<'static>> {
        lock(&self.models).get(model).copied()
    }

    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }

    /// Model `address`, read from its file the first time.
    pub fn model(&self, address: &Pubkey) -> Result<&'static Model<'static>, RunError> {
        if let Some(model) = self.model_in_memory(address) {
            return Ok(model);
        }
        let file = self.file(address);
        let version = version_of(&file);
        if let Some((refused, why)) = lock(&self.not_models).get(address) {
            if version.as_ref() == Some(refused) {
                return Err(why.clone());
            }
        }
        let started = Instant::now();
        let read = read_for_good(address, &file);
        if let (Some(version), Err(why @ RunError::NotAModel { .. })) = (version, &read) {
            lock(&self.not_models).insert(*address, (version, why.clone()));
        }
        let model = read?;
        info!("lane: read model {address} in {:.1?}", started.elapsed());
        lock(&self.models).insert(*address, model);
        Ok(model)
    }

    /// What model `model` needs here, from its file's size and header, with `free_memory` free.
    pub fn needs(&self, model: &Pubkey, free_memory: Option<u64>) -> Needs {
        let file = self.file(model);
        let length = std::fs::metadata(&file).map_or(0, |f| f.len());
        memory::needs(
            length,
            memory::header_of(&file).as_deref(),
            &self.places,
            self.options,
            free_memory,
        )
    }

    fn file(&self, model: &Pubkey) -> PathBuf {
        let at_genesis = self.genesis_files.get(model).cloned();
        at_genesis.unwrap_or_else(|| models::path(&self.data_dir, model))
    }

    fn start(&self, address: &Pubkey, model: &'static Model<'static>) -> Result<Loaded, RunError> {
        let started = Instant::now();
        let (engines, failed) = pool::open(model, self.options, &self.places);
        for (place, why) in &failed {
            warn!("lane: no copy of model {address} on {place}: {why}");
        }
        if engines.is_empty() {
            let failed = failed.iter().map(|(place, why)| format!("{place}: {why}"));
            return Err(RunError::NoCopy {
                model: *address,
                why: failed.collect::<Vec<_>>().join("; "),
            });
        }
        let devices = engines
            .iter()
            .map(|e| e.device().unwrap_or("the processor"));
        info!(
            "lane: model {address} ready in {:.1?}, on {}",
            started.elapsed(),
            devices.collect::<Vec<_>>().join(", ")
        );
        let places = places_that_started(&self.places, &failed);
        let loaded = Loaded::new(model, engines, places);
        loaded.retire(&lock(&self.taken_out));
        Ok(loaded)
    }
}

fn places_that_started(places: &[Place], failed: &[(Place, String)]) -> Vec<usize> {
    let mut failed = failed.iter().map(|(place, _)| place).peekable();
    (0..places.len())
        .filter(|&i| failed.next_if(|&place| *place == places[i]).is_none())
        .collect()
}

fn places(config: &LaneConfig) -> Result<Vec<Place>> {
    if config.gpu && !cfg!(feature = "gpu") {
        bail!("[lane] gpu = true needs a neuron-node built with --features gpu");
    }
    if let Some(list) = &config.cards {
        return pool::places_here(list)
            .map_err(|e| anyhow::anyhow!("[lane] cards = {list:?}: {e}"));
    }
    if !config.gpu {
        return Ok(vec![Place::Processor]);
    }
    let cards = pool::places_here("all").map_err(|e| anyhow::anyhow!("[lane] gpu = true: {e}"))?;
    Ok(cards.into_iter().take(1).collect())
}

fn version_of(file: &Path) -> Option<FileVersion> {
    let found = std::fs::metadata(file).ok()?;
    Some((found.len(), found.modified().ok()?))
}

fn read_for_good(address: &Pubkey, file: &Path) -> Result<&'static Model<'static>, RunError> {
    let bytes = std::fs::read(file).map_err(|e| RunError::ModelFile {
        path: file.display().to_string(),
        why: e.to_string(),
    })?;
    let model = Model::parse_final_for(Box::leak(bytes.into_boxed_slice()), Rules::Bigger)
        .map_err(|e| RunError::NotAModel {
            model: *address,
            why: format!("{e:?}"),
        })?;
    Ok(Box::leak(Box::new(model)))
}
