use {
    solana_pubkey::Pubkey,
    std::collections::{BTreeMap, HashMap},
};

pub const MAX_WRITERS: usize = 4_096;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Writer {
    Cards,
    Operator(Pubkey),
}

#[derive(Default)]
pub struct Writers {
    last: HashMap<Pubkey, (u64, Writer)>,
    by_age: BTreeMap<u64, Pubkey>,
    next: u64,
    models: HashMap<Pubkey, Vec<Pubkey>>,
}

impl Writers {
    pub fn record(&mut self, conversation: Pubkey, writer: Writer) {
        if let Some((age, _)) = self.last.insert(conversation, (self.next, writer)) {
            self.by_age.remove(&age);
        }
        self.by_age.insert(self.next, conversation);
        self.next += 1;
        if self.last.len() > MAX_WRITERS {
            if let Some((_, oldest)) = self.by_age.pop_first() {
                self.last.remove(&oldest);
            }
        }
    }

    #[cfg(test)]
    pub fn len(&self) -> usize {
        self.last.len()
    }

    pub fn last(&self, conversation: &Pubkey) -> Option<Writer> {
        self.last.get(conversation).map(|&(_, writer)| writer)
    }

    pub fn called(&mut self, key: &Pubkey, models: &[Pubkey]) {
        self.models.insert(*key, models.to_vec());
    }

    pub fn forget(&mut self, key: &Pubkey) {
        self.models.remove(key);
        let gone = Writer::Operator(*key);
        self.last.retain(|_, (age, writer)| {
            let keep = *writer != gone;
            if !keep {
                self.by_age.remove(age);
            }
            keep
        });
    }

    pub fn holds_off(&self, conversation: &Pubkey, model: &Pubkey, who: Writer) -> bool {
        match self.last(conversation) {
            None => false,
            Some(last) if last == who => false,
            Some(Writer::Cards) => false,
            Some(Writer::Operator(key)) => {
                let models = self.models.get(&key);
                models.is_some_and(|models| models.contains(model))
            }
        }
    }
}
