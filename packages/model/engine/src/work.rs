use crate::Pick;
use sha2::{Digest, Sha256};

pub fn fingerprint_step(before: &[u8; 32], pick: &Pick) -> [u8; 32] {
    let residual: Vec<u8> = pick.residual.iter().flat_map(|v| v.to_le_bytes()).collect();
    let mut hash = Sha256::new();
    hash.update(before);
    hash.update((pick.pos as u32).to_le_bytes());
    hash.update(pick.token.to_le_bytes());
    hash.update(&residual);
    hash.finalize().into()
}
