use {
    crate::lane::core::error::RunError, neuron_llm_engine::EngineError, solana_pubkey::Pubkey,
    std::collections::BTreeMap,
};

pub struct Results<T>(BTreeMap<usize, Result<T, RunError>>);

impl<T> Results<T> {
    pub fn new() -> Results<T> {
        Results(BTreeMap::new())
    }

    pub fn put(&mut self, index: usize, result: Result<T, RunError>) {
        self.0.insert(index, result);
    }

    pub fn refuse(&mut self, indices: impl IntoIterator<Item = usize>, why: &RunError) {
        for index in indices {
            self.put(index, Err(why.clone()));
        }
    }

    pub fn in_order(mut self, count: usize) -> Vec<Result<T, RunError>> {
        let each = (0..count).map(|index| self.0.remove(&index));
        each.map(|result| result.expect("every request has a result"))
            .collect()
    }
}

pub fn by_model(models: impl IntoIterator<Item = (usize, Pubkey)>) -> BTreeMap<Pubkey, Vec<usize>> {
    let mut groups: BTreeMap<Pubkey, Vec<usize>> = BTreeMap::new();
    for (index, model) in models {
        groups.entry(model).or_default().push(index);
    }
    groups
}

pub fn engine_error(e: EngineError) -> RunError {
    RunError::Engine(format!("{e:?}"))
}
