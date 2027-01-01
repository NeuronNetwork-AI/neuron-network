use super::{Config, Cursor, Layout, Mat};

pub const OWN_CLASSIFIER: u32 = 2;

impl Config {
    pub fn own_classifier(&self) -> bool {
        self.features & OWN_CLASSIFIER != 0
    }
}

pub(super) fn place(g: &mut Cursor, c: &Config) -> usize {
    if c.own_classifier() {
        g.blocks(c).w
    } else {
        0
    }
}

impl Layout {
    pub fn cls_block(&self, b: usize) -> Mat {
        let e = self.emb_block(b);
        if self.cls == 0 {
            return e;
        }
        let shift = self.cls - self.emb.w;
        Mat {
            w: e.w + shift,
            m: e.m + shift,
            s: e.s + shift,
            ..e
        }
    }

    pub fn all_blocks(self) -> impl Iterator<Item = Mat> {
        let own = if self.cls == 0 { 0 } else { self.n_emb };
        let cls = move |b| self.cls_block(b);
        (0..self.n_emb)
            .map(move |b| self.emb_block(b))
            .chain((0..own).map(cls))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::Rules;

    fn config(features: u32, emb_block_cols: u32) -> Config {
        Config {
            dim: 64,
            hidden: 128,
            n_layers: 2,
            n_heads: 4,
            n_kv_heads: 2,
            vocab: 300,
            seq_len: 32,
            attn_mult: 1,
            bos: 1,
            eos: 2,
            emb_block_cols,
            head_dim: 0,
            features,
            eps_q32: 0,
            emb_blocks_per_unit: 0,
        }
    }

    #[test]
    fn a_model_without_its_own_classifier_classifies_with_the_embedding() {
        let lay = Layout::new(&config(0, 128));
        assert_eq!(lay.cls, 0);
        assert!((0..lay.n_emb).all(|b| lay.cls_block(b) == lay.emb_block(b)));
        assert_eq!(lay.all_blocks().count(), lay.n_emb);
    }

    #[test]
    fn its_own_classifier_sits_after_the_embedding_in_blocks_of_the_same_shape() {
        let (plain, own) = (
            Layout::new(&config(0, 128)),
            Layout::new(&config(OWN_CLASSIFIER, 128)),
        );
        assert_eq!(own.cls, plain.rope);
        assert_eq!(own.rope - own.cls, plain.rope - plain.emb.w);
        for b in 0..own.n_emb {
            let (e, c) = (own.emb_block(b), own.cls_block(b));
            assert_eq!((c.k, c.n), (e.k, e.n));
            assert!(c.w >= e.s + e.n * 4);
        }
        assert_eq!(own.emb, plain.emb);
    }

    #[test]
    fn the_chain_refuses_its_own_classifier_and_a_machine_takes_it() {
        let c = config(OWN_CLASSIFIER, 0);
        assert!(c.validate_for(Rules::Chain).is_err());
        assert!(c.validate_for(Rules::Machine).is_ok());
    }
}
