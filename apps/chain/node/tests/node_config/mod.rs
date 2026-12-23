use {super::scratch::Scratch, neuron_node::config::Config};

pub fn load(rest: &str) -> Result<Config, String> {
    let dir = Scratch::new();
    let path = dir.path().join("node.toml");
    std::fs::write(&path, format!("data_dir = \"d\"\n{rest}\n")).unwrap();
    Config::load(&path).map_err(|e| format!("{e:#}"))
}

pub fn refusal(rest: &str) -> String {
    load(rest).expect_err("the config is refused")
}
