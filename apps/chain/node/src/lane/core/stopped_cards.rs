#[cfg(test)]
mod tests;

const WHAT_TO_CHECK: &str = "What to check: the card's driver is up to date, the card isn't overheating or overclocked, and no other program keeps it busy";

pub fn stopped_words(stopped: &[String], cards: usize) -> String {
    let working = cards - stopped.len();
    let left = match working {
        0 => "No card is left for this model, so this machine can't run it until it restarts".into(),
        _ => format!("The model keeps running on {working} of {cards} cards, and a stopped card gets no work until this program restarts"),
    };
    format!(
        "stopped working: {}. {left}. {WHAT_TO_CHECK}.",
        stopped.join("; ")
    )
}
