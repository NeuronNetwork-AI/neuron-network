use {
    crate::models::ModelFile,
    neuron_llm_core::layout::{Model, Rules},
    neuron_sequencer::added::{
        model_address, needs_bigger_models, Announcement, Inspected, MAX_MODEL_LEN,
    },
    serde::{Deserialize, Serialize},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Facts {
    pub file: ModelFile,
    pub weights: u64,
    pub vocab: u32,
    pub context: u32,
    pub bigger_models: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Written {
    address: String,
    sha256: String,
    length: u64,
    parts: Parts,
    vocab: u32,
    context: u32,
    bigger_models: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Parts {
    weights: u64,
    vocabulary: u64,
}

impl Facts {
    pub fn of(file: ModelFile, seen: &Inspected, blob: &[u8]) -> Result<Facts, String> {
        let model = Model::parse_final_for(blob, Rules::Bigger)
            .map_err(|e| format!("not a model this neuron-node can run: {e:?}"))?;
        Ok(Facts {
            file,
            weights: model.lay.vocab_bytes as u64,
            vocab: seen.vocab,
            context: seen.context,
            bigger_models: needs_bigger_models(blob),
        })
    }

    pub fn to_json(&self) -> String {
        let written = Written {
            address: self.file.model.to_string(),
            sha256: hex::encode(self.file.sha256),
            length: self.file.length,
            parts: Parts {
                weights: self.weights,
                vocabulary: self.file.length - self.weights,
            },
            vocab: self.vocab,
            context: self.context,
            bigger_models: self.bigger_models,
        };
        serde_json::to_string_pretty(&written).expect("numbers, strings and a flag")
    }

    pub fn from_json(text: &str) -> Result<Facts, String> {
        let written: Written = serde_json::from_str(text).map_err(|e| {
            format!("not a model's facts as `neuron-node model show --json` prints them: {e}")
        })?;
        let sha256 = sha256_of(&written.sha256)?;
        let model = model_address(&sha256);
        if written.address != model.to_string() {
            return Err(format!(
                "its address is {}, and its sha256 gives {model}",
                written.address
            ));
        }
        sizes_add_up(&written)?;
        Ok(Facts {
            file: ModelFile {
                model,
                sha256,
                length: written.length,
            },
            weights: written.parts.weights,
            vocab: written.vocab,
            context: written.context,
            bigger_models: written.bigger_models,
        })
    }

    pub fn announcement(&self, read_price: u64, write_price: u64, from_slot: u64) -> Announcement {
        Announcement {
            sha256: self.file.sha256,
            length: self.file.length,
            read_price,
            write_price,
            from_slot,
        }
    }
}

fn sha256_of(text: &str) -> Result<[u8; 32], String> {
    hex::decode(text)
        .ok()
        .and_then(|bytes| bytes.try_into().ok())
        .ok_or_else(|| format!("its sha256 is \"{text}\", and a SHA-256 is 64 hex digits"))
}

fn sizes_add_up(written: &Written) -> Result<(), String> {
    let Parts {
        weights,
        vocabulary,
    } = written.parts;
    if weights.checked_add(vocabulary) != Some(written.length) {
        return Err(format!(
            "its parts, {weights} bytes of weights and {vocabulary} of vocabulary, don't add up to its length of {} bytes",
            written.length
        ));
    }
    if written.length > MAX_MODEL_LEN {
        return Err(format!(
            "its length of {} bytes is more than the longest file a chain takes, {MAX_MODEL_LEN}",
            written.length
        ));
    }
    if weights == 0 || written.vocab == 0 || written.context == 0 {
        return Err(
            "a model has weights, a vocabulary and a context, and its facts give 0 for one of them"
                .into(),
        );
    }
    Ok(())
}
