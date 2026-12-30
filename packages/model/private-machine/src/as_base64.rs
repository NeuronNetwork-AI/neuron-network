use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{de::Error, Deserialize, Deserializer, Serializer};

pub fn serialize<S: Serializer>(bytes: &[u8], to: S) -> Result<S::Ok, S::Error> {
    to.serialize_str(&STANDARD.encode(bytes))
}

pub fn deserialize<'de, D, Bytes>(from: D) -> Result<Bytes, D::Error>
where
    D: Deserializer<'de>,
    Bytes: TryFrom<Vec<u8>>,
{
    let text = String::deserialize(from)?;
    let bytes = STANDARD.decode(text).map_err(D::Error::custom)?;
    Bytes::try_from(bytes).map_err(|_| D::Error::custom("another length was expected"))
}
