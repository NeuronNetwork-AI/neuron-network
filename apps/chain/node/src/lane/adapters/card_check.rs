use {
    super::{copies::Copies, loaded::Loaded},
    crate::{card_reports::Found, lane::core::error::RunError},
    log::{error, info},
    neuron_llm_core::layout::Model,
    neuron_llm_engine::{
        card_check::{check_each, CardFault, Limits, OnClaimPick, OnPick, RunsModel},
        check::specs,
        reference::Reference,
        Engine, EngineError, Options, Reread, Stats, Text,
    },
    solana_pubkey::Pubkey,
    std::{
        collections::{BTreeMap, BTreeSet},
        sync::Arc,
        time::{Duration, Instant},
    },
};

/// How long a card may go without a sign of work.
const SILENCE_LIMIT: Duration = Duration::from_secs(120);
/// How long a card may take over one step of its check.
const STEP_LIMIT: Duration = Duration::from_secs(10 * 60);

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
    pub verdicts: Vec<Verdict>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Verdict {
    pub model: Pubkey,
    pub place: usize,
    pub found: Found,
}

#[derive(Default)]
struct Verdicts {
    passed: BTreeSet<usize>,
    failed: BTreeMap<usize, String>,
    all: Vec<Verdict>,
}

impl Copies {
    /// Checks every card with each model against that model's right answers.
    pub fn keep_cards_that_pass<C: RunsModel + Send + Sync + 'static>(
        &self,
        models: &[(Pubkey, Arc<Reference>)],
        wrap: impl Fn(ModelCopy) -> C,
    ) -> Result<Offered, RunError> {
        let loaded = models
            .iter()
            .map(|(model, _)| Ok((*model, self.of(model)?)))
            .collect::<Result<Vec<_>, RunError>>()?;
        let mut verdicts = Verdicts::default();
        for ((model, copies), (_, right)) in loaded.iter().zip(models) {
            self.check_with(model, copies, right, &wrap, &mut verdicts);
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
            verdicts: verdicts.all,
        })
    }

    fn check_with<C: RunsModel + Send + Sync + 'static>(
        &self,
        model: &Pubkey,
        copies: &Arc<Loaded>,
        right: &Arc<Reference>,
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
        let heard: Vec<String> = names.iter().map(|(_, card)| card.clone()).collect();
        let on = *model;
        let found = check_each(
            checked.into_iter().map(wrap).collect(),
            &specs(copies.model, 1),
            right.clone(),
            Limits::of(SILENCE_LIMIT, STEP_LIMIT),
            Arc::new(move |card, step| info!("{} with model {on}: {step}", heard[card])),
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
        self.all.push(Verdict {
            model: *model,
            place,
            found: found_of(&verdict),
        });
        let Err(fault) = verdict else {
            self.passed.insert(place);
            return;
        };
        let why = format!("{card} failed its check with model {model}: {fault}");
        error!("{why}. It isn't offered");
        self.failed.insert(place, why);
    }
}

fn found_of(verdict: &Result<(), CardFault>) -> Found {
    match verdict {
        Ok(()) => Found::Passed,
        Err(CardFault::Differs(at)) => Found::Differs {
            session: at.session,
            turn: at.turn,
        },
        Err(CardFault::Stopped(_)) => Found::Stopped,
        Err(CardFault::Silent { .. } | CardFault::TooSlow { .. }) => Found::TooSlow,
    }
}
