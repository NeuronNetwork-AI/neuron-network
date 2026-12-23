use {neuron_sequencer::lane::Conversation, solana_clock::Slot};

#[cfg(test)]
mod tests;

pub fn effective_level(state: &Conversation, levels_from: Option<Slot>) -> Option<u8> {
    state.level.or_else(|| {
        levels_from
            .filter(|&from| state.request_slot >= from)
            .map(|_| 1)
    })
}
