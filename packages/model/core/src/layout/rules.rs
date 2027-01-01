use super::{Config, Error, Model, MAX_PARTS, OWN_CLASSIFIER, QK_NORM};
use alloc::vec::Vec;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Rules {
    Chain,
    Bigger,
    Machine,
}

impl Rules {
    fn features(self) -> u32 {
        match self {
            Rules::Chain => QK_NORM,
            Rules::Bigger | Rules::Machine => QK_NORM | OWN_CLASSIFIER,
        }
    }
}

impl Config {
    pub fn validate_for(&self, rules: Rules) -> Result<(), Error> {
        let shape = match rules {
            Rules::Chain => self.shape_fits(),
            Rules::Bigger | Rules::Machine => self.sizes_fit(),
        };
        if self.features & !rules.features() == 0 && shape {
            Ok(())
        } else {
            Err(Error::BadConfig)
        }
    }

    pub fn read_for(b: &[u8], rules: Rules) -> Result<Config, Error> {
        let cfg = Self::fields(b)?;
        cfg.validate_for(rules)?;
        Ok(cfg)
    }
}

impl<'a> Model<'a> {
    pub fn parse_for(blob: &'a [u8], rules: Rules) -> Result<Model<'a>, Error> {
        Self::parse_parts_for(&[blob], rules)
    }

    pub fn parse_final_for(blob: &'a [u8], rules: Rules) -> Result<Model<'a>, Error> {
        Self::assemble(&[blob], rules)
    }

    pub fn parse_present_for(
        mut parts: Vec<(usize, &'a [u8])>,
        total: usize,
        rules: Rules,
    ) -> Result<Model<'a>, Error> {
        if parts.len() > MAX_PARTS {
            return Err(Error::BadParts);
        }
        parts.sort_unstable_by_key(|p| p.0);
        for w in parts.windows(2) {
            if w[0].0 + w[0].1.len() > w[1].0 {
                return Err(Error::BadParts);
            }
        }
        Self::from_list(parts, total, rules)
    }
}

#[cfg(test)]
mod tests {
    use super::super::MAX_INPUTS;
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

    #[test]
    fn the_rules_for_bigger_models_take_qwen3_8b_14b_and_32b_and_the_chains_do_not() {
        for c in [
            qwen3(4096, 12288, 36, 32),
            qwen3(5120, 17408, 40, 40),
            qwen3(5120, 25600, 64, 64),
        ] {
            assert_eq!(c.validate_for(Rules::Bigger), Ok(()));
            assert!(c.validate_for(Rules::Chain).is_err());
        }
    }

    #[test]
    fn the_rules_for_bigger_models_take_what_the_chains_took() {
        let c = Config {
            features: QK_NORM,
            ..qwen3(2560, 9728, 36, 32)
        };
        assert_eq!(c.validate_for(Rules::Chain), Ok(()));
        assert_eq!(c.validate_for(Rules::Bigger), Ok(()));
    }

    #[test]
    fn the_rules_for_bigger_models_keep_the_sizes_and_features_they_started_with() {
        let c = qwen3(5120, 25600, 64, 64);
        let widest = Config {
            hidden: MAX_INPUTS,
            ..c
        };
        assert_eq!(widest.validate_for(Rules::Bigger), Ok(()));
        for wrong in [
            Config {
                hidden: MAX_INPUTS + 1,
                ..c
            },
            Config {
                n_layers: u32::MAX as usize,
                ..c
            },
            Config {
                features: QK_NORM | OWN_CLASSIFIER | 4,
                ..c
            },
        ] {
            assert!(wrong.validate_for(Rules::Bigger).is_err());
        }
    }

    #[test]
    fn some_parts_of_a_model_are_read_under_the_rules_given() {
        let c = qwen3(5120, 25600, 64, 64);
        let mut header = [0u8; super::super::MODEL_HEADER];
        c.write(&mut header);
        let total = super::super::Layout::new(&c).vocab_bytes;
        let parts = || Vec::from([(0, &header[..])]);
        assert!(Model::parse_present(parts(), total).is_err());
        let m = Model::parse_present_for(parts(), total, Rules::Bigger).unwrap();
        assert_eq!(m.cfg, c);
    }
}
