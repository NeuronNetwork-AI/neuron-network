use {
    crate::genesis::sync_dir,
    anyhow::{Context, Result},
    serde::{de::DeserializeOwned, Serialize},
    std::{io::ErrorKind, path::Path},
};

pub fn read<T: DeserializeOwned>(data_dir: &Path, name: &str) -> Result<Option<T>> {
    let path = data_dir.join(name);
    match std::fs::read(&path) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .with_context(|| format!("reading {}", path.display())),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e).with_context(|| format!("reading {}", path.display())),
    }
}

pub fn write<T: Serialize>(data_dir: &Path, name: &str, value: &T) -> Result<()> {
    let path = data_dir.join(name);
    let tmp = data_dir.join(format!("{name}.tmp"));
    std::fs::write(&tmp, serde_json::to_vec(value)?)
        .with_context(|| format!("writing {}", tmp.display()))?;
    std::fs::rename(&tmp, &path).with_context(|| format!("replacing {}", path.display()))?;
    sync_dir(data_dir)
}
