use {
    super::{choice, live_models, places, reach, ChainModel, WriteOptions},
    crate::{
        follow::Source,
        memory::{self, Needs},
    },
    anyhow::Result,
    neuron_llm_core::layout::MODEL_HEADER,
    std::path::Path,
};

pub struct ListedModel {
    pub model: ChainModel,
    pub needs: Needs,
    pub is_chosen: bool,
}

impl ListedModel {
    pub fn lines(&self) -> Vec<String> {
        let chosen = if self.is_chosen { "  chosen" } else { "" };
        let heading = format!("{}  {}{chosen}", self.model.model, self.model.size());
        let needs = self.needs.lines().into_iter();
        std::iter::once(heading)
            .chain(needs.map(|line| format!("    {line}")))
            .collect()
    }
}

async fn header(source: &Source, data_dir: &Path, m: &ChainModel) -> Option<Vec<u8>> {
    let local = memory::header_of(&data_dir.join(&m.path));
    if local.is_some() {
        return local;
    }
    let path = format!("/sync/file/{}", m.path);
    source.first_bytes(&path, MODEL_HEADER).await.ok()
}

pub async fn list_models(options: &WriteOptions) -> Result<Vec<ListedModel>> {
    let source = Source::new(&options.from, options.token.clone())?;
    let genesis = reach(&source, options).await?;
    let live = live_models(&source, &genesis).await?;
    if let Some(named) = &options.models {
        choice::choose(&options.data_dir, &live, named)?;
    }
    let chosen = choice::kept(&options.data_dir)?.unwrap_or_default();
    let places = places(options)?;
    let mut listed = Vec::new();
    for model in live {
        let header = header(&source, &options.data_dir, &model).await;
        let needs = memory::needs(
            model.bytes.unwrap_or(0),
            header.as_deref(),
            &places,
            options.engine_options(),
            options.free_memory(),
        );
        let is_chosen = chosen.contains(&model.model);
        listed.push(ListedModel {
            model,
            needs,
            is_chosen,
        });
    }
    Ok(listed)
}
