use super::{Config, MAX_HEAD_SIZE, MODEL_HEADER, SESSION_HEADER};

pub const MAX_INPUTS: usize = (1 << 17) - 1;

pub const MOST_BYTES: u64 = 1 << 48;

impl Config {
    pub(super) fn sizes_fit(&self) -> bool {
        self.parts_agree()
            && [self.dim, self.q_dim(), self.hidden]
                .iter()
                .all(|&k| k <= MAX_INPUTS)
            && self.bytes().is_some_and(|b| b <= MOST_BYTES)
    }

    fn parts_agree(&self) -> bool {
        self.dim > 0
            && self.hidden > 0
            && self.n_layers > 0
            && self.n_heads > 0
            && self.n_kv_heads > 0
            && (self.head_dim != 0 || self.dim % self.n_heads == 0)
            && self.n_heads % self.n_kv_heads == 0
            && self.head_size() > 0
            && self.head_size() % 2 == 0
            && self.head_size() <= MAX_HEAD_SIZE
            && self.vocab > 2
            && self.seq_len > 0
            && (self.bos as usize) < self.vocab
            && (self.eos as usize) < self.vocab
            && (self.emb_block_cols == 0
                || (self.emb_block_cols % 8 == 0 && (self.emb_block_cols as usize) < self.vocab))
            && self.attn_mult > 0
    }

    fn bytes(&self) -> Option<u64> {
        let model = self.model_bytes()?;
        let session = self.session_bytes()?;
        model.checked_add(session)
    }

    fn model_bytes(&self) -> Option<u64> {
        let u = |v: usize| v as u64;
        let (dim, hid, q, kv) = (
            u(self.dim),
            u(self.hidden),
            u(self.q_dim()),
            u(self.kv_dim()),
        );
        let mat = |k: u64, n: u64| sum(&[k.checked_mul(n)?, n.checked_mul(8)?, 24]);
        let layer = sum(&[
            dim.checked_mul(8)?,
            mat(dim, q)?,
            mat(dim, kv)?.checked_mul(2)?,
            mat(q, dim)?,
            mat(dim, hid)?.checked_mul(2)?,
            mat(hid, dim)?,
            u(self.head_size()).checked_mul(8)?,
            32,
        ])?;
        let blocks = u(self.emb_blocks());
        let embedding = sum(&[mat(dim, u(self.vocab))?, blocks.checked_mul(24)?])?;
        sum(&[
            u(MODEL_HEADER),
            u(self.n_layers).checked_mul(layer)?,
            dim.checked_mul(4)?,
            embedding.checked_mul(2)?,
            self.rope_bytes()?,
            u(self.vocab).checked_add(1)?.checked_mul(4)?,
            64,
        ])
    }

    fn rope_bytes(&self) -> Option<u64> {
        (self.seq_len as u64)
            .checked_mul(self.head_size() as u64 / 2)?
            .checked_mul(8)
    }

    fn session_bytes(&self) -> Option<u64> {
        let u = |v: usize| v as u64;
        let seq = u(self.seq_len);
        let slot = u(self.head_size()).checked_mul(2)?.checked_add(12)?;
        let cache = u(self.n_kv_heads)
            .checked_mul(seq)?
            .checked_mul(slot)?
            .checked_add(8)?;
        sum(&[
            u(SESSION_HEADER),
            u(self.dim).checked_mul(4)?,
            seq.checked_mul(4)?,
            u(self.vocab).checked_mul(4)?,
            u(self.n_layers).checked_mul(cache)?,
            32,
        ])
    }
}

fn sum(parts: &[u64]) -> Option<u64> {
    parts.iter().try_fold(0u64, |a, &b| a.checked_add(b))
}

#[cfg(test)]
mod tests {
    use super::super::{Layout, Rules, SessionLayout, OWN_CLASSIFIER, QK_NORM};
    use super::*;

    fn qwen3(dim: usize, hidden: usize, layers: usize, heads: usize) -> Config {
        Config {
            dim,
            hidden,
            n_layers: layers,
            n_heads: heads,
            n_kv_heads: 8,
            vocab: 151_936,
            seq_len: 2048,
            attn_mult: 1,
            bos: 151_643,
            eos: 151_645,
            emb_block_cols: 4096,
            head_dim: 128,
            features: QK_NORM | OWN_CLASSIFIER,
            eps_q32: 4295,
            emb_blocks_per_unit: 0,
        }
    }

    fn stories() -> Config {
        Config {
            dim: 64,
            hidden: 172,
            n_layers: 5,
            n_heads: 8,
            n_kv_heads: 4,
            vocab: 512,
            seq_len: 512,
            attn_mult: 1,
            bos: 1,
            eos: 0,
            emb_block_cols: 0,
            head_dim: 0,
            features: 0,
            eps_q32: 0,
            emb_blocks_per_unit: 0,
        }
    }

    #[test]
    fn the_machine_takes_qwen3_14b_and_32b_and_the_chain_does_not() {
        for c in [qwen3(5120, 17408, 40, 40), qwen3(5120, 25600, 64, 64)] {
            assert_eq!(c.validate_for(Rules::Machine), Ok(()));
            let chain = Config {
                features: QK_NORM,
                ..c
            };
            assert!(chain.validate_for(Rules::Chain).is_err());
            let lay = Layout::new(&c);
            assert!((lay.vocab_bytes as u64) < c.bytes().unwrap());
            let s = SessionLayout::new(&c, c.seq_len).unwrap();
            assert!((s.len as u64) < c.bytes().unwrap());
        }
    }

    #[test]
    fn what_the_chain_takes_the_machine_takes() {
        let small = stories();
        let widest = Config {
            dim: 4096,
            hidden: 16384,
            n_layers: 64,
            n_heads: 64,
            n_kv_heads: 64,
            vocab: 1 << 18,
            seq_len: 4096,
            emb_block_cols: 4096,
            emb_blocks_per_unit: 64,
            head_dim: 128,
            features: QK_NORM,
            ..small
        };
        for c in [small, widest, qwen3(2560, 9728, 36, 32)] {
            let c = Config {
                features: c.features & QK_NORM,
                ..c
            };
            assert_eq!(c.validate_for(Rules::Chain), Ok(()));
            assert_eq!(c.validate_for(Rules::Machine), Ok(()));
        }
    }

    #[test]
    fn sizes_that_overflow_are_refused_without_a_panic() {
        let top = u32::MAX as usize;
        let c = qwen3(5120, 25600, 64, 64);
        for wrong in [
            Config { n_layers: top, ..c },
            Config { seq_len: top, ..c },
            Config {
                n_kv_heads: top,
                n_heads: top,
                ..c
            },
            Config {
                dim: MAX_INPUTS,
                hidden: MAX_INPUTS,
                n_layers: top,
                ..c
            },
        ] {
            assert!(wrong.validate_for(Rules::Machine).is_err());
        }
    }

    #[test]
    fn a_product_longer_than_an_int32_sum_holds_is_refused() {
        let c = qwen3(5120, 25600, 64, 64);
        let fits = Config {
            hidden: MAX_INPUTS,
            ..c
        };
        assert_eq!(fits.validate_for(Rules::Machine), Ok(()));
        for wrong in [
            Config {
                hidden: MAX_INPUTS + 1,
                ..c
            },
            Config {
                dim: MAX_INPUTS + 1,
                ..c
            },
            Config { n_heads: 1032, ..c },
        ] {
            assert!(wrong.validate_for(Rules::Machine).is_err());
        }
        let largest_term = 128 * 128;
        assert!(MAX_INPUTS as i64 * largest_term <= i32::MAX as i64);
        assert!((MAX_INPUTS as i64 + 1) * largest_term > i32::MAX as i64);
    }

    #[test]
    fn the_rules_that_are_not_sizes_still_hold() {
        let c = qwen3(5120, 25600, 64, 64);
        for wrong in [
            Config { head_dim: 256, ..c },
            Config { head_dim: 127, ..c },
            Config { n_kv_heads: 7, ..c },
            Config { bos: 151_936, ..c },
            Config {
                emb_block_cols: 4100,
                ..c
            },
            Config { attn_mult: 0, ..c },
            Config { vocab: 2, ..c },
            Config { seq_len: 0, ..c },
            Config { features: 4, ..c },
        ] {
            assert!(wrong.validate_for(Rules::Machine).is_err());
        }
    }
}
