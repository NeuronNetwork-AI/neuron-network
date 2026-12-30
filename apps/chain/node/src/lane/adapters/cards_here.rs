use crate::card_reports::NamedCard;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CardHere {
    pub named: NamedCard,
    pub memory: Option<u64>,
}

#[cfg(feature = "gpu")]
pub fn cards_here() -> Vec<CardHere> {
    let system = system_drivers();
    neuron_llm_engine::gpu::cards()
        .into_iter()
        .map(|card| CardHere {
            memory: card.memory.map(|memory| memory.total),
            named: NamedCard {
                name: card.name,
                driver: system.clone().unwrap_or(card.driver),
            },
        })
        .collect()
}

#[cfg(not(feature = "gpu"))]
pub fn cards_here() -> Vec<CardHere> {
    Vec::new()
}

#[cfg(all(feature = "gpu", target_os = "macos"))]
fn system_drivers() -> Option<String> {
    let said = std::process::Command::new("/usr/bin/sw_vers")
        .arg("-productVersion")
        .output()
        .ok()?;
    let version = String::from_utf8(said.stdout).ok()?;
    Some(format!("macOS {}", version.trim()))
}

#[cfg(all(feature = "gpu", not(target_os = "macos")))]
fn system_drivers() -> Option<String> {
    None
}
