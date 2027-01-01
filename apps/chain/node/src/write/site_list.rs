use {
    super::MAX_REPLY_BYTES,
    crate::follow::{self, Source},
    serde::Deserialize,
    std::collections::BTreeMap,
};

#[derive(Deserialize)]
struct Offered {
    address: String,
    name: String,
}

#[derive(Deserialize)]
struct Offers {
    models: Vec<Offered>,
}

pub fn names_in(said: &[u8]) -> Option<BTreeMap<String, String>> {
    let offers: Offers = serde_json::from_slice(said).ok()?;
    let named = offers.models.into_iter().map(|m| (m.address, m.name));
    Some(named.collect())
}

pub async fn site_names(source: &Source) -> Option<BTreeMap<String, String>> {
    let response = source.get("/feed/models").await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let said = follow::body(response, MAX_REPLY_BYTES).await.ok()?;
    names_in(&said)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_sites_list_gives_each_model_its_name() {
        let said = br#"{"window":60,"models":[{"id":"smollm2","name":"SmolLM2 360M","line":"Small","address":"A1","hosts":2,"bytes":null}]}"#;
        let names = names_in(said).unwrap();
        assert_eq!(names.get("A1").map(String::as_str), Some("SmolLM2 360M"));
        assert_eq!(names_in(b"<html>not the list</html>"), None);
    }
}
