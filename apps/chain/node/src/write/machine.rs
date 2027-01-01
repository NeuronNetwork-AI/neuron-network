use {
    super::WriteOptions,
    crate::{memory, sealed::Sealed},
};

#[cfg(feature = "gpu")]
fn card_lines() -> Vec<String> {
    let cards = neuron_llm_engine::gpu::cards();
    if cards.is_empty() {
        return vec!["cards: none found, so it writes on the processor".into()];
    }
    let line = |(number, card): (usize, neuron_llm_engine::gpu::Card)| {
        let memory = card.memory.map_or("its memory unknown".into(), |memory| {
            let free = memory
                .free
                .map_or(String::new(), |free| format!(", {} free", memory::gb(free)));
            format!("{}{free}", memory::gb(memory.total))
        });
        match card.problem {
            Some(why) => format!("card {number} ({}): can't be used: {why}", card.name),
            None => format!("card {number} ({}): {memory}", card.name),
        }
    };
    cards.into_iter().enumerate().map(line).collect()
}

#[cfg(not(feature = "gpu"))]
fn card_lines() -> Vec<String> {
    vec!["cards: not looked for, as this neuron-node is built without --features gpu; it writes on the processor".into()]
}

pub fn lines(options: &WriteOptions, sealed: &Sealed) -> Vec<String> {
    let memory = match (memory::total(), options.free_memory()) {
        (Some(total), Some(free)) => {
            format!("memory: {}, {} free", memory::gb(total), memory::gb(free))
        }
        (Some(total), None) => format!("memory: {}", memory::gb(total)),
        (None, Some(free)) => format!("memory: {} free", memory::gb(free)),
        (None, None) => "memory: unknown".into(),
    };
    let details = card_lines()
        .into_iter()
        .chain([memory, sealed.line()])
        .map(|line| format!("    {line}"));
    std::iter::once("This machine".to_string())
        .chain(details)
        .collect()
}
