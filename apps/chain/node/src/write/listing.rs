use {
    super::{choice, live_models, places, reach, ChainModel, WriteOptions},
    crate::{
        follow::{Source, STATE_FILE},
        memory::{self, Needs},
    },
    anyhow::Result,
    neuron_llm_core::layout::MODEL_HEADER,
    std::path::{Path, PathBuf},
};

pub struct ListedModel {
    pub model: ChainModel,
    pub needs: Needs,
    pub is_chosen: bool,
    pub unused_file: Option<PathBuf>,
}

impl ListedModel {
    pub fn lines(&self) -> Vec<String> {
        let chosen = if self.is_chosen { "  chosen" } else { "" };
        let heading = format!("{}  {}{chosen}", self.model.model, self.model.size());
        let unused = self.unused_file.iter().map(|file| {
            let file = file.display();
            format!("not chosen, and its file still takes room: delete {file} to free it")
        });
        let details = self.needs.lines().into_iter().chain(unused);
        std::iter::once(heading)
            .chain(details.map(|line| format!("    {line}")))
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
    let kept = choice::kept(&options.data_dir)?;
    let has_choice = kept.is_some();
    let chosen = kept.unwrap_or_default();
    let is_shared = options.data_dir.join(STATE_FILE).exists();
    let can_free = has_choice && !is_shared;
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
        let file = options.data_dir.join(&model.path);
        let is_unused = can_free && !is_chosen && file.is_file();
        listed.push(ListedModel {
            model,
            needs,
            is_chosen,
            unused_file: is_unused.then_some(file),
        });
    }
    Ok(listed)
}
