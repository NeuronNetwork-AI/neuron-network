use {
    super::{
        choice::{self, Job},
        live_models, machine, places, reach,
        site_list::site_names,
        ChainModel, WriteOptions,
    },
    crate::{
        follow::{Source, STATE_FILE},
        memory::{self, Needs},
        sealed::Sealed,
    },
    anyhow::Result,
    neuron_llm_core::layout::MODEL_HEADER,
    neuron_llm_engine::pool::Place,
    std::path::{Path, PathBuf},
};

#[derive(Debug, Clone, Default)]
pub struct Asked {
    pub jobs: Vec<Job>,
    pub choose: Option<Vec<solana_pubkey::Pubkey>>,
}

pub struct ListedModel {
    pub model: ChainModel,
    pub name: Option<String>,
    pub needs: Needs,
    pub check_needs: Needs,
    pub is_chosen: bool,
    pub is_checked: bool,
    pub takes_private: Option<bool>,
    pub unused_file: Option<PathBuf>,
}

fn verdict(job: &str, lacks: Option<String>) -> String {
    match lacks {
        None => format!("{job}: yes"),
        Some(why) => format!("{job}: no, {why}"),
    }
}

impl ListedModel {
    pub fn can(&self, job: Job) -> bool {
        let needs = match job {
            Job::Write => &self.needs,
            Job::Check => &self.check_needs,
        };
        needs.lacks(&self.model.model).is_none()
    }

    pub fn lines(&self) -> Vec<String> {
        let model = &self.model;
        let name = self
            .name
            .as_ref()
            .map_or(String::new(), |n| format!("  {n}"));
        let chosen = if self.is_chosen { "  chosen" } else { "" };
        let checked = if self.is_checked { "  checked" } else { "" };
        let heading = format!("{}{name}  {}{chosen}{checked}", model.model, model.size());
        let writes = verdict("writes answers", self.needs.lacks(&model.model));
        let checks = verdict(
            "checks the chain, on the processor",
            self.check_needs.lacks(&model.model),
        );
        let private = self.takes_private.map(|takes| match takes {
            true => "private questions: yes, once they open".to_string(),
            false => "private questions: no, as it can't write answers with it".to_string(),
        });
        let unused = self.unused_file.iter().map(|file| {
            let file = file.display();
            format!("not chosen, and its file still takes room: delete {file} to free it")
        });
        let details = self
            .needs
            .lines()
            .into_iter()
            .chain([writes, checks])
            .chain(private)
            .chain(unused);
        std::iter::once(heading)
            .chain(details.map(|line| format!("    {line}")))
            .collect()
    }
}

pub struct Listing {
    pub machine: Vec<String>,
    pub models: Vec<ListedModel>,
    pub left_out: usize,
    pub not_on_site: usize,
}

impl Listing {
    pub fn lines(&self) -> Vec<String> {
        let models = self.models.iter().flat_map(ListedModel::lines);
        let not_on_site = (self.not_on_site > 0).then(|| {
            format!(
                "{} more of the chain's models aren't on the site's list of models, so they aren't shown",
                self.not_on_site
            )
        });
        let left_out = (self.left_out > 0).then(|| {
            format!(
                "{} more don't fit this machine for that job, so they aren't shown; without --job every model shows, with why",
                self.left_out
            )
        });
        self.machine
            .iter()
            .cloned()
            .chain(models)
            .chain(not_on_site)
            .chain(left_out)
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

fn choose(options: &WriteOptions, asked: &Asked, live: &[ChainModel]) -> Result<()> {
    let Some(named) = &asked.choose else {
        return Ok(());
    };
    let jobs = if asked.jobs.is_empty() {
        &[Job::Write][..]
    } else {
        &asked.jobs
    };
    let live = choice::addresses_of(live);
    for job in jobs {
        choice::choose(&options.data_dir, *job, &live, named)?;
    }
    Ok(())
}

pub async fn list_models(options: &WriteOptions, asked: &Asked) -> Result<Listing> {
    let source = Source::new(&options.from, options.token.clone())?;
    let genesis = reach(&source, options).await?;
    let live = live_models(&source, &genesis).await?;
    choose(options, asked, &live)?;
    let kept = choice::kept(&options.data_dir, Job::Write)?;
    let checked = choice::kept(&options.data_dir, Job::Check)?.unwrap_or_default();
    let has_choice = kept.is_some();
    let chosen = kept.unwrap_or_default();
    let is_shared = options.data_dir.join(STATE_FILE).exists();
    let can_free = has_choice && !is_shared;
    let places = places(options)?;
    let sealed = Sealed::here();
    let names = site_names(&source).await;
    let (mut listed, mut left_out, mut not_on_site) = (Vec::new(), 0, 0);
    for model in live {
        let address = model.model.to_string();
        let name = names
            .as_ref()
            .and_then(|names| names.get(&address).cloned());
        let is_chosen = chosen.contains(&model.model);
        let is_checked = checked.contains(&model.model);
        if names.is_some() && name.is_none() && !is_chosen && !is_checked {
            not_on_site += 1;
            continue;
        }
        let header = header(&source, &options.data_dir, &model).await;
        let needs_on = |places: &[Place]| {
            memory::needs(
                model.bytes.unwrap_or(0),
                header.as_deref(),
                places,
                options.engine_options(),
                options.free_memory(),
            )
        };
        let (needs, check_needs) = (needs_on(&places), needs_on(&[Place::Processor]));
        let file = options.data_dir.join(&model.path);
        let is_unused = can_free && !is_chosen && file.is_file();
        let mut shown = ListedModel {
            name,
            needs,
            check_needs,
            is_chosen,
            is_checked,
            takes_private: None,
            unused_file: is_unused.then_some(file),
            model,
        };
        if sealed.is_sealed() {
            shown.takes_private = Some(shown.can(Job::Write));
        }
        if asked.jobs.iter().all(|job| shown.can(*job)) {
            listed.push(shown);
        } else {
            left_out += 1;
        }
    }
    Ok(Listing {
        machine: machine::lines(options, &sealed),
        models: listed,
        left_out,
        not_on_site,
    })
}
