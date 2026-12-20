use {
    super::{copies::Copies, loaded::Loaded},
    crate::lane::core::error::RunError,
    log::{error, info},
    neuron_llm_core::layout::Model,
    neuron_llm_engine::{
        card_check::{check_each, CardFault, OnClaimPick, OnPick, RunsModel, Silence},
        check::specs,
        Engine, EngineError, Options, Reread, Stats, Text,
    },
    solana_pubkey::Pubkey,
    std::{
        collections::{BTreeMap, BTreeSet},
        sync::Arc,
        time::{Duration, Instant},
    },
};

const SILENCE_LIMIT: Duration = Duration::from_secs(120);

pub struct ModelCopy {
    loaded: Arc<Loaded>,
    engine: usize,
}

impl ModelCopy {
    pub fn place(&self) -> usize {
        self.loaded.places()[self.engine]
    }

    fn engine(&self) -> &Engine<'static> {
        self.loaded.engine(self.engine)
    }
}

impl RunsModel for ModelCopy {
    fn model(&self) -> &Model<'_> {
        self.loaded.model
    }

    fn options(&self) -> Options {
        self.engine().options()
    }

    fn can_freeze(&self) -> bool {
        self.engine().can_freeze()
    }

    fn run_picks(&self, sessions: &mut [&mut [u8]], on_pick: OnPick) -> Result<Stats, EngineError> {
        self.engine().run_picks(sessions, on_pick)
    }

    fn reread(&self, texts: &[Text], on_pick: OnClaimPick) -> Result<Reread, EngineError> {
        self.engine().reread(texts, on_pick)
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct Offered {
    pub models: Vec<Pubkey>,
    pub failed: Vec<String>,
}

#[derive(Default)]
struct Verdicts {
    passed: BTreeSet<usize>,
    failed: BTreeMap<usize, String>,
}

impl Copies {
    pub fn keep_cards_that_pass<C: RunsModel + Send + Sync + 'static>(
        &self,
        models: &[Pubkey],
        wrap: impl Fn(ModelCopy) -> C,
    ) -> Result<Offered, RunError> {
        let loaded = models
            .iter()
            .map(|model| Ok((*model, self.of(model)?)))
            .collect::<Result<Vec<_>, RunError>>()?;
        let mut verdicts = Verdicts::default();
        for (model, copies) in &loaded {
            self.check_with(model, copies, &wrap, &mut verdicts);
        }
        for (_, copies) in &loaded {
            copies.retire(&verdicts.failed);
        }
        self.keep_only(|place| {
            verdicts.passed.contains(&place) && !verdicts.failed.contains_key(&place)
        });
        let runnable = loaded.iter().filter(|(_, copies)| copies.working() > 0);
        Ok(Offered {
            models: runnable.map(|(model, _)| *model).collect(),
            failed: verdicts.failed.into_values().collect(),
        })
    }

    fn check_with<C: RunsModel + Send + Sync + 'static>(
        &self,
        model: &Pubkey,
        copies: &Arc<Loaded>,
        wrap: &impl Fn(ModelCopy) -> C,
        verdicts: &mut Verdicts,
    ) {
        let still_good = (0..copies.places().len())
            .filter(|&engine| !verdicts.failed.contains_key(&copies.places()[engine]));
        let checked: Vec<ModelCopy> = still_good
            .map(|engine| ModelCopy {
                loaded: copies.clone(),
                engine,
            })
            .collect();
        let names: Vec<(usize, String)> = checked
            .iter()
            .map(|copy| (copy.place(), self.card_name(copy)))
            .collect();
        info!("checking {} cards with model {model}", names.len());
        let started = Instant::now();
        let found = check_each(
            copies.model,
            checked.into_iter().map(wrap).collect(),
            &specs(copies.model, 1),
            Silence::of(SILENCE_LIMIT),
        );
        info!("checked with model {model} in {:.1?}", started.elapsed());
        for ((place, card), verdict) in names.into_iter().zip(found) {
            verdicts.add(place, &card, model, verdict);
        }
    }

    fn card_name(&self, copy: &ModelCopy) -> String {
        match copy.engine().device() {
            Some(device) => format!("card {} ({device})", self.place(copy.place())),
            None => "the processor".into(),
        }
    }
}

impl Verdicts {
    fn add(&mut self, place: usize, card: &str, model: &Pubkey, verdict: Result<(), CardFault>) {
        let Err(fault) = verdict else {
            self.passed.insert(place);
            return;
        };
        let why = format!("{card} failed its check with model {model}: {fault}");
        error!("{why}. It isn't offered");
        self.failed.insert(place, why);
    }
}
