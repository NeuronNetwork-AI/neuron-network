use aes_gcm::{aead::Aead, Aes256Gcm, KeyInit};
use hkdf::Hkdf;
use sha2::Sha256;

pub type Key = [u8; 32];

pub fn random_bytes() -> [u8; 32] {
    let mut bytes = [0; 32];
    getrandom::fill(&mut bytes).expect("the system gives random bytes");
    bytes
}

pub fn derive_key(secret: &[u8], salt: &[u8], purpose: &str) -> Key {
    let mut key = [0; 32];
    Hkdf::<Sha256>::new(Some(salt), secret)
        .expand(purpose.as_bytes(), &mut key)
        .expect("32 bytes are never too many");
    key
}

fn nonce_for(count: u64) -> [u8; 12] {
    let mut nonce = [0; 12];
    nonce[4..].copy_from_slice(&count.to_be_bytes());
    nonce
}

pub fn seal(key: &Key, count: u64, plain: &[u8]) -> Vec<u8> {
    Aes256Gcm::new(key.into())
        .encrypt(&nonce_for(count).into(), plain)
        .expect("a piece is never too long to lock")
}

pub fn open(key: &Key, count: u64, sealed: &[u8]) -> Option<Vec<u8>> {
    Aes256Gcm::new(key.into())
        .decrypt(&nonce_for(count).into(), sealed)
        .ok()
}
