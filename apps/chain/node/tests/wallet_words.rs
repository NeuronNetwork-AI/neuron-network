use {neuron_node::wallet_words::WalletWords, serde::Deserialize};

const EXAMPLES: &str = include_str!("fixtures/wallet-words.json");

#[derive(Deserialize)]
struct Example {
    name: String,
    lines: Vec<String>,
    fields: Option<Fields>,
}

#[derive(Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Fields {
    site: String,
    wallet: String,
    statement: String,
    nonce: String,
    issued_at: String,
    expires_at: String,
    chain: String,
}

impl From<WalletWords> for Fields {
    fn from(words: WalletWords) -> Self {
        Self {
            site: words.site,
            wallet: words.wallet.to_string(),
            statement: words.statement,
            nonce: words.nonce,
            issued_at: format!("{:.3}", words.issued_at),
            expires_at: format!("{:.3}", words.expires_at),
            chain: words.chain,
        }
    }
}

#[test]
fn the_examples_the_sites_server_also_reads_give_the_same_fields_or_nothing() {
    let examples: Vec<Example> = serde_json::from_str(EXAMPLES).unwrap();
    assert_eq!(examples.len(), 15);
    for Example {
        name,
        lines,
        fields,
    } in examples
    {
        let read = WalletWords::read(&lines.join("\n")).map(Fields::from);
        assert_eq!(read, fields, "{name}");
    }
}

#[test]
fn words_longer_than_any_page_makes_are_not_read() {
    let examples: Vec<Example> = serde_json::from_str(EXAMPLES).unwrap();
    let text = examples[0].lines.join("\n");
    let long = text.replace("Link machine", &"Link machine ".repeat(60));
    assert!(WalletWords::read(&text).is_some());
    assert_eq!(WalletWords::read(&long), None);
}
