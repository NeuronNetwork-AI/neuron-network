mod scratch;

use {
    neuron_node::{
        config::OutsideConfig,
        outside::{Outside, STANDING_FILE},
    },
    scratch::Scratch,
    solana_pubkey::Pubkey,
};

const ADDRESS: &str = "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi";

fn open(dir: &Scratch, standing: &str) -> Result<Outside, String> {
    std::fs::write(dir.path().join(STANDING_FILE), standing).unwrap();
    let config: OutsideConfig = toml::from_str("").unwrap();
    Outside::open(&config, dir.path(), "").map_err(|e| format!("{e:#}"))
}

fn refusal(standing: &str) -> String {
    let dir = Scratch::new();
    open(&dir, standing).err().expect("refused")
}

#[test]
fn a_standing_file_from_before_late_counts_were_owed_reads_as_owing_none() {
    let dir = Scratch::new();

    let outside = open(
        &dir,
        &format!(r#"{{"{ADDRESS}":{{"written":4,"late":2,"wrong":1}}}}"#),
    )
    .unwrap();

    let standing = outside.standing(&ADDRESS.parse().unwrap());
    assert_eq!(
        (
            standing.written,
            standing.late,
            standing.wrong,
            standing.behind
        ),
        (4, 2, 1, 0)
    );
}

#[test]
fn a_standing_file_with_a_field_this_node_does_not_know_stops_it() {
    let err = refusal(&format!(
        r#"{{"{ADDRESS}":{{"written":1,"late":0,"wrong":0,"paid":5}}}}"#
    ));

    assert!(err.contains(STANDING_FILE), "{err}");
    assert!(err.contains("unknown field `paid`"), "{err}");
}

#[test]
fn a_standing_file_naming_something_that_is_no_key_stops_the_node() {
    let err = refusal(r#"{"someone":{"written":1,"late":0,"wrong":0}}"#);

    assert!(err.contains("\"someone\" isn't a key"), "{err}");
}

#[test]
fn a_standing_file_cut_short_stops_the_node() {
    let err = refusal("{\"");

    assert!(err.contains(STANDING_FILE), "{err}");
}

#[test]
fn a_machine_that_names_one_model_twice_counts_once_for_it() {
    let dir = Scratch::new();
    let outside = open(&dir, "{}").unwrap();
    let model = Pubkey::new_from_array([7; 32]);

    outside.note_take(&ADDRESS.parse().unwrap(), &[model, model], 100);

    assert_eq!(outside.hosts(100).get(&model), Some(&1));
}
