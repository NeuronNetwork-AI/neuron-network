use {
    super::{AnswersMode, FollowerState},
    crate::lane::coarse_run,
    serde::{Deserialize, Serialize},
    solana_clock::Slot,
    solana_pubkey::Pubkey,
};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AnswersChecked {
    pub mode: AnswersMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from: Option<Slot>,
    pub seen: u64,
    pub run: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub taken: Option<u64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub recorded: Vec<String>,
}

impl AnswersChecked {
    pub(super) fn of(state: &FollowerState, recorded: &[Pubkey]) -> AnswersChecked {
        let mode = state.answers_mode.unwrap_or(AnswersMode::None);
        let run = match mode {
            AnswersMode::Picked => coarse_run(state.answers_seen, state.answers_run),
            _ => state.answers_run,
        };
        let takes_all = mode == AnswersMode::None;
        let named = if takes_all { &[] } else { recorded };
        let some_taken = !takes_all && (state.answers_taken > 0 || !named.is_empty());
        AnswersChecked {
            mode,
            from: state.answers_from,
            seen: state.answers_seen,
            run,
            taken: some_taken.then_some(state.answers_taken),
            recorded: named.iter().map(Pubkey::to_string).collect(),
        }
    }
}

#[cfg(test)]
mod tests;
