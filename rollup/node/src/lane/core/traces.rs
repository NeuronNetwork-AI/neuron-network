use {
    super::{fingerprint::TraceStep, request::RequestKey},
    std::{collections::VecDeque, sync::Arc},
};

#[cfg(test)]
mod tests;

pub const TRACES_KEPT: usize = 1_024;

#[derive(Default)]
pub struct Traces(VecDeque<(RequestKey, Arc<Vec<TraceStep>>)>);

impl Traces {
    pub fn keep(&mut self, request: RequestKey, steps: Vec<TraceStep>) {
        self.0.push_back((request, Arc::new(steps)));
        if self.0.len() > TRACES_KEPT {
            self.0.pop_front();
        }
    }

    pub fn of(&self, request: &RequestKey) -> Option<Arc<Vec<TraceStep>>> {
        let newest_first = self.0.iter().rev();
        let mut found = newest_first.filter(|(kept, _)| kept == request);
        found.next().map(|(_, steps)| steps.clone())
    }
}
