use {
    super::{error::RunError, request::Request},
    neuron_llm_core::layout::{Config, Sampling, Session, SessionLayout, SessionShape},
    neuron_sequencer::lane::Conversation,
    solana_pubkey::Pubkey,
    std::collections::HashMap,
};

#[cfg(test)]
mod tests;

struct Kept {
    model: Pubkey,
    session: Vec<u8>,
    card: Option<usize>,
    used: u64,
}

pub struct SessionCache {
    max_bytes: usize,
    kept: HashMap<Pubkey, Kept>,
    bytes: usize,
    clock: u64,
}

impl SessionCache {
    pub fn new(max_bytes: usize) -> SessionCache {
        SessionCache {
            max_bytes,
            kept: HashMap::new(),
            bytes: 0,
            clock: 0,
        }
    }

    pub fn take(&mut self, request: &Request) -> Option<Vec<u8>> {
        let kept = self.remove(&request.conversation)?;
        (kept.model == request.state.model).then_some(kept.session)
    }

    pub fn put(&mut self, request: &Request, session: Vec<u8>, card: Option<usize>) {
        if session.len() > self.max_bytes {
            return;
        }
        self.remove(&request.conversation);
        self.clock += 1;
        self.bytes += session.len();
        let kept = Kept {
            model: request.state.model,
            session,
            card,
            used: self.clock,
        };
        self.kept.insert(request.conversation, kept);
        while self.bytes > self.max_bytes {
            self.drop_oldest();
        }
    }

    pub fn forget(&mut self, conversation: &Pubkey) {
        self.remove(conversation);
    }

    pub fn forget_written_on(&mut self, card: usize) {
        let written_on: Vec<Pubkey> = self
            .kept
            .iter()
            .filter(|(_, kept)| kept.card == Some(card))
            .map(|(conversation, _)| *conversation)
            .collect();
        for conversation in &written_on {
            self.remove(conversation);
        }
    }

    fn remove(&mut self, conversation: &Pubkey) -> Option<Kept> {
        let kept = self.kept.remove(conversation)?;
        self.bytes -= kept.session.len();
        Some(kept)
    }

    fn drop_oldest(&mut self) {
        let oldest = self.kept.iter().min_by_key(|(_, kept)| kept.used);
        if let Some(conversation) = oldest.map(|(conversation, _)| *conversation) {
            self.remove(&conversation);
        }
    }
}

pub fn carry_on(config: Config, request: &Request, session: &mut [u8]) -> Option<()> {
    let state = &request.state;
    let shape = shape_of(state);
    let mut session = Session::open(config, session).ok()?;
    let is_same_kind = session.max_seq() == shape.max_seq
        && session.part_layers() == shape.part_layers
        && session.sampling() == (state.temp_q16, state.min_p_q16)
        && session.repeat() == (shape.repeat_q16, shape.repeat_window);
    if !is_same_kind {
        return None;
    }
    let keep = words_to_keep(&session, config, &state.tokens);
    if keep == 0 {
        return None;
    }
    session.rewind(keep).ok()?;
    session.append(&state.tokens[keep..], shape.max_new).ok()?;
    session.set_rng(state.rng);
    Some(())
}

fn words_to_keep(session: &Session, config: Config, words: &[u32]) -> usize {
    let shared = (0..session.n_tokens())
        .zip(words)
        .take_while(|(i, &word)| session.token(*i) == word)
        .count();
    let last_position_is_cached = session.layer() >= config.n_layers;
    let cached = session.pos() + usize::from(last_position_is_cached);
    let all_but_the_last = words.len() - 1;
    shared.min(cached).min(all_but_the_last)
}

pub fn start(config: Config, request: &Request) -> Result<Vec<u8>, RunError> {
    let state = &request.state;
    let shape = shape_of(state);
    let layout = SessionLayout::new(&config, shape.max_seq)
        .map_err(|e| RunError::Capacity(format!("{e:?}")))?;
    let mut bytes = vec![0u8; layout.len];
    let sampling = Sampling {
        temp_q16: state.temp_q16,
        min_p_q16: state.min_p_q16,
        seed: state.rng,
    };
    let owner = request.conversation.to_bytes();
    let mut session =
        Session::init_with(config, &mut bytes, shape, &state.tokens, sampling, &owner)
            .map_err(|e| RunError::Session(format!("{e:?}")))?;
    session.set_rng(state.rng);
    Ok(bytes)
}

fn shape_of(state: &Conversation) -> SessionShape {
    SessionShape {
        max_seq: state.capacity as usize,
        part_layers: 0,
        max_new: state.max_new as usize,
        repeat_q16: state.repeat_q16,
        repeat_window: state.repeat_window as usize,
    }
}
