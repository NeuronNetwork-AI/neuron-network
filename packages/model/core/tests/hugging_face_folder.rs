#![cfg(feature = "host")]

use neuron_llm_core::host::hf::load;
use std::path::{Path, PathBuf};

const HEADS: &str = r#""num_attention_heads":2"#;
const CONFIG: &str = r#"{"model_type":"llama","tie_word_embeddings":true,"hidden_act":"silu",
    "hidden_size":4,"intermediate_size":4,"num_hidden_layers":1,"num_attention_heads":2,
    "vocab_size":4,"max_position_embeddings":8}"#;

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let path = std::env::temp_dir().join(format!("nn-hf-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&path).unwrap();
        Folder(path)
    }

    fn with(name: &str, config: &str, weights: &[u8]) -> Folder {
        let folder = Folder::new(name);
        std::fs::write(folder.0.join("config.json"), config).unwrap();
        std::fs::write(folder.0.join("model.safetensors"), weights).unwrap();
        folder
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.0).ok();
    }
}

fn refusal(folder: &Path) -> String {
    load(folder, 8).err().expect("an error")
}

fn weights(header: &str) -> Vec<u8> {
    let mut out = (header.len() as u64).to_le_bytes().to_vec();
    out.extend(header.as_bytes());
    out
}

#[test]
fn a_folder_with_no_config_is_an_error() {
    let folder = Folder::new("empty");

    let error = refusal(&folder.0);

    assert!(error.starts_with("config.json: "), "{error}");
}

#[test]
fn another_architecture_is_refused() {
    let config = CONFIG.replace("llama", "gpt2");
    let folder = Folder::with("gpt2", &config, &weights("{}"));

    assert_eq!(
        refusal(&folder.0),
        "only Llama-architecture models and Qwen3 are supported"
    );
}

#[test]
fn a_config_missing_a_size_names_it() {
    let config = CONFIG.replace("vocab_size", "vocabulary");
    let folder = Folder::with("no-size", &config, &weights("{}"));

    assert_eq!(refusal(&folder.0), "config.json: no vocab_size");
}

#[test]
fn weights_without_a_tensor_name_the_tensor() {
    let folder = Folder::with("no-tensor", CONFIG, &weights("{}"));

    assert_eq!(
        refusal(&folder.0),
        "the weights have no model.layers.0.input_layernorm.weight"
    );
}

#[test]
fn a_tensor_of_the_wrong_shape_is_refused() {
    let header = r#"{"model.layers.0.input_layernorm.weight":
        {"dtype":"F32","shape":[5],"data_offsets":[0,20]}}"#;
    let folder = Folder::with("shape", CONFIG, &weights(header));

    assert_eq!(
        refusal(&folder.0),
        "model.layers.0.input_layernorm.weight: shape [5], expected [4]"
    );
}

#[test]
fn a_tensor_past_the_end_of_the_file_is_an_error() {
    let header = r#"{"model.layers.0.input_layernorm.weight":
        {"dtype":"F32","shape":[4],"data_offsets":[0,16]}}"#;
    let folder = Folder::with("past-end", CONFIG, &weights(header));

    let error = refusal(&folder.0);

    assert!(error.contains("input_layernorm.weight: "), "{error}");
}

#[test]
fn a_weight_file_cut_off_inside_its_header_is_an_error() {
    let mut bytes = 100u64.to_le_bytes().to_vec();
    bytes.extend(b"{}");
    let folder = Folder::with("cut-header", CONFIG, &bytes);

    let error = refusal(&folder.0);

    assert!(
        error.starts_with("model.safetensors: bad header"),
        "{error}"
    );
}

#[test]
#[should_panic(expected = "capacity overflow")]
fn a_weight_file_naming_an_impossible_header_length_is_an_error() {
    let folder = Folder::with("huge-header", CONFIG, &u64::MAX.to_le_bytes());

    assert!(load(&folder.0, 8).is_err());
}

#[test]
#[should_panic(expected = "divide by zero")]
fn a_config_with_no_attention_heads_is_an_error() {
    let config = CONFIG.replace(HEADS, r#""num_attention_heads":0"#);
    let folder = Folder::with("no-heads", &config, &weights("{}"));

    assert!(load(&folder.0, 8).is_err());
}
