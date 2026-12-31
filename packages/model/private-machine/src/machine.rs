use crate::{
    crypt::random_bytes,
    lock::{open_question, LockKeys, Opened},
    question::{read_question, Question},
    refusal::Refusal,
    signer::Signer,
};

pub struct Machine {
    pub lock_keys: LockKeys,
    pub signer: Signer,
    pub model: String,
}

impl Machine {
    pub fn with_new_keys(model: String) -> Machine {
        Machine {
            lock_keys: LockKeys::from_secret(&random_bytes()),
            signer: Signer::from_secret(&random_bytes()),
            model,
        }
    }

    pub fn open(&self, locked: &str) -> Result<(Question, Opened), Refusal> {
        let locked = serde_json::from_str(locked).map_err(|_| Refusal::Damaged)?;
        let opened = open_question(&locked, &self.signer.machine(), &self.lock_keys)?;
        let question = read_question(&opened.sent)?;
        if question.model != self.model {
            return Err(Refusal::AnotherModel);
        }
        Ok((question, opened))
    }
}
