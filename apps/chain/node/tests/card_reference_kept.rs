use {
    neuron_llm_engine::reference::{self, Reference},
    neuron_node::lane::card_reference,
    solana_pubkey::Pubkey,
};

mod scratch;

use scratch::Scratch;

const MODEL: Pubkey = Pubkey::new_from_array([7; 32]);

fn answers() -> Reference {
    Reference {
        version: 1,
        specs: reference::specs_digest(&[]),
        turns: vec![],
        written: Default::default(),
        altered: vec![],
    }
}

fn file_in(dir: &Scratch) -> std::path::PathBuf {
    card_reference::path(dir.path(), &MODEL)
}

fn read_in(dir: &Scratch) -> Option<Result<Reference, String>> {
    card_reference::read(dir.path(), &MODEL, &[])
}

#[test]
fn answers_are_kept_under_the_models_address_and_the_checks_version() {
    let dir = Scratch::new();

    let file = file_in(&dir);

    assert_eq!(
        file,
        dir.path()
            .join("checks")
            .join("US517G5965aydkZ46HS38QLi7UQiSojurfbQfKCELFx.check-v1.json")
    );
}

#[test]
fn answers_cut_short_on_disk_are_said_to_be_unusable() {
    let dir = Scratch::new();
    card_reference::keep(dir.path(), &MODEL, &answers()).unwrap();
    let whole = std::fs::read(file_in(&dir)).unwrap();
    std::fs::write(file_in(&dir), &whole[..whole.len() / 2]).unwrap();

    let read = read_in(&dir);

    let why = read.unwrap().unwrap_err();
    assert!(
        why.starts_with("they aren't the check's answers: "),
        "{why}"
    );
}

#[test]
fn keeping_answers_replaces_a_damaged_file_and_leaves_nothing_beside_it() {
    let dir = Scratch::new();
    std::fs::create_dir_all(dir.path().join("checks")).unwrap();
    std::fs::write(file_in(&dir), b"{\"model\":").unwrap();

    card_reference::keep(dir.path(), &MODEL, &answers()).unwrap();

    assert_eq!(read_in(&dir), Some(Ok(answers())));
    let files: Vec<_> = std::fs::read_dir(dir.path().join("checks"))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .collect();
    assert_eq!(files, [file_in(&dir)]);
}
