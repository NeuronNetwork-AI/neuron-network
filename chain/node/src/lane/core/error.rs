use {solana_pubkey::Pubkey, thiserror::Error};

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum RunError {
    #[error("reading {path}: {why}")]
    ModelFile { path: String, why: String },
    #[error("model {model}: {why}")]
    NotAModel { model: Pubkey, why: String },
    #[error("no copy of model {model} started: {why}")]
    NoCopy { model: Pubkey, why: String },
    #[error("the conversation's capacity: {0}")]
    Capacity(String),
    #[error("the conversation as a session: {0}")]
    Session(String),
    #[error("the engine: {0}")]
    Engine(String),
    #[error("the session stopped with done {0}")]
    Stopped(u32),
    #[error("it answers another request")]
    OtherRequest,
    #[error("an answer can't end {0}")]
    Ending(u8),
    #[error("it can't be a conversation with this model")]
    NotThisModels,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum Misshapen {
    #[error("it ends in a way no answer does")]
    Ending,
    #[error("it has more words than the conversation has room for")]
    OverCapacity,
    #[error("it has more words than were asked for")]
    OverAsked,
    #[error("it has a word the model doesn't have")]
    UnknownWord,
    #[error("it counts other positions than the request read and the answer wrote")]
    Positions,
}
