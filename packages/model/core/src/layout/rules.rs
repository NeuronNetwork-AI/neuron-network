use super::{Config, Error, Model, OWN_CLASSIFIER, QK_NORM};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Rules {
    Chain,
    Machine,
}

impl Rules {
    fn features(self) -> u32 {
        match self {
            Rules::Chain => QK_NORM,
            Rules::Machine => QK_NORM | OWN_CLASSIFIER,
        }
    }
}

impl Config {
    pub fn validate_for(&self, rules: Rules) -> Result<(), Error> {
        let shape = match rules {
            Rules::Chain => self.shape_fits(),
            Rules::Machine => self.sizes_fit(),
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
}
