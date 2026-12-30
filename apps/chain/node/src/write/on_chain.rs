use {
    super::MAX_REPLY_BYTES,
    crate::{
        follow::Source,
        genesis::{Genesis, MODELS_DIR},
        util::parse_hex32,
    },
    anyhow::{anyhow, bail, Context, Result},
    neuron_sequencer::added::model_address,
    serde::Deserialize,
    serde_json::json,
    solana_pubkey::Pubkey,
    std::str::FromStr,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChainModel {
    pub model: Pubkey,
    pub bytes: Option<u64>,
    pub path: String,
    pub sha256: String,
}

impl ChainModel {
    pub fn size(&self) -> String {
        self.bytes.map_or("size unknown".to_string(), |b| {
            format!("{:.1} MB", b as f64 / 1e6)
        })
    }
}

#[derive(Deserialize)]
struct Listed {
    model: String,
    sha256: Option<String>,
    length: Option<u64>,
}

fn added_later(model: Pubkey, sha256: &str, length: u64) -> Result<ChainModel> {
    if model_address(&parse_hex32(sha256)?) != model {
        bail!("the node says model {model} has a file whose hash gives another address");
    }
    Ok(ChainModel {
        model,
        bytes: Some(length),
        path: format!("{MODELS_DIR}/{model}.nllm"),
        sha256: sha256.to_ascii_lowercase(),
    })
}

fn in_first_block(model: Pubkey, genesis: &Genesis) -> Result<ChainModel> {
    let address = model.to_string();
    let named = genesis.models.iter().find(|g| g.address == address);
    let named = named.with_context(|| {
        format!("the node lists model {model} without its file's hash, and the chain's first block doesn't have it")
    })?;
    let bytes: u64 = named.parts.iter().map(|part| *part as u64).sum();
    Ok(ChainModel {
        model,
        bytes: Some(bytes).filter(|bytes| *bytes > 0),
        path: named.file.clone(),
        sha256: named.sha256.clone(),
    })
}

fn chain_model(listed: &Listed, genesis: &Genesis) -> Result<ChainModel> {
    let model =
        Pubkey::from_str(&listed.model).map_err(|_| anyhow!("{:?} isn't a model", listed.model))?;
    match (&listed.sha256, listed.length) {
        (Some(sha256), Some(length)) => added_later(model, sha256, length),
        _ => in_first_block(model, genesis),
    }
}

pub(super) async fn live_models(source: &Source, genesis: &Genesis) -> Result<Vec<ChainModel>> {
    let said = source
        .rpc("getLaneModels", json!([]), MAX_REPLY_BYTES)
        .await
        .context("asking the node for the chain's models")?;
    let listed: Vec<Listed> = serde_json::from_value(said["value"]["live"].clone())
        .context("the node's list of models")?;
    listed.iter().map(|m| chain_model(m, genesis)).collect()
}
