use {
    crate::lane::{
        core::{fingerprint::WorkTrace, queue::MAX_BATCH},
        lock::lock,
    },
    log::warn,
    neuron_llm_core::layout::Model,
    neuron_llm_engine::{Engine, EngineError, Pick, Pool, Text, Wrong},
    std::{collections::BTreeMap, sync::Mutex},
};

#[derive(Clone, Copy)]
pub enum Spread {
    EveryCopy,
    OneCopy,
}

pub struct Loaded {
    pub model: &'static Model<'static>,
    pool: Pool<'static>,
    places: Vec<usize>,
    reported_lost: Mutex<usize>,
}

impl Loaded {
    pub fn new(
        model: &'static Model<'static>,
        engines: Vec<Engine<'static>>,
        places: Vec<usize>,
    ) -> Loaded {
        Loaded {
            model,
            pool: Pool::new(engines, MAX_BATCH),
            places,
            reported_lost: Mutex::new(0),
        }
    }

    pub fn places(&self) -> &[usize] {
        &self.places
    }

    pub fn engine(&self, index: usize) -> &Engine<'static> {
        &self.pool.engines()[index]
    }

    pub fn working(&self) -> usize {
        self.pool.working()
    }

    pub fn retire(&self, failed: &BTreeMap<usize, String>) {
        for (engine, place) in self.places.iter().enumerate() {
            if let Some(why) = failed.get(place) {
                self.pool.retire(engine, why);
            }
        }
        *lock(&self.reported_lost) = self.pool.lost().len();
    }

    pub fn ran(&self) -> Vec<u64> {
        self.pool.ran()
    }

    pub fn write(
        &self,
        sessions: &mut [&mut [u8]],
        spread: Spread,
        on_pick: impl FnMut(Pick) + Send,
    ) -> Result<(), EngineError> {
        let ran = match spread {
            Spread::EveryCopy => self.pool.run_picks(sessions, on_pick),
            Spread::OneCopy => self.pool.run_on_one(sessions, on_pick),
        };
        self.report_lost();
        ran.map(|_| ())
    }

    pub fn read(
        &self,
        texts: &[Text],
        works: &mut [WorkTrace],
    ) -> Result<Vec<Option<Wrong>>, EngineError> {
        let found = self.pool.reread(texts, |_, pick| {
            works[pick.session].add(&pick);
        });
        self.report_lost();
        let claims = found?.claims.into_iter();
        Ok(claims.map(|of_text| of_text[0]).collect())
    }

    pub fn read_claims(
        &self,
        texts: &[Text],
        works: &mut [Vec<WorkTrace>],
    ) -> Result<Vec<Vec<Option<Wrong>>>, EngineError> {
        let found = self.pool.reread(texts, |_, pick| {
            let claims = &texts[pick.session].claims;
            let claim = claims
                .iter()
                .rposition(|c| c.from <= pick.pos + 1)
                .unwrap_or(0);
            works[pick.session][claim].add(&pick);
        });
        self.report_lost();
        Ok(found?.claims)
    }

    fn report_lost(&self) {
        let mut reported = lock(&self.reported_lost);
        let lost = self.pool.lost();
        if lost.len() > *reported {
            *reported = lost.len();
            let whys: Vec<String> = lost.into_iter().map(|(_, why)| why).collect();
            warn!(
                "lane: {} of {} copies have failed and aren't used until the node restarts: {}",
                whys.len(),
                self.pool.engines().len(),
                whys.join("; ")
            );
        }
    }
}
