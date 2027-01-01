use super::{
    balance::{Balance, LayerInputs},
    convert::{config_for, pieces_of, Described},
    hf::Hf,
    tokenizer::TextTokenizer,
    write::{model_len, write_model, LayerWeights, Sink, Source},
};
use crate::layout::{Config, Rules};
use std::{format, string::String, vec::Vec};

struct Reader<'a> {
    hf: &'a mut Hf,
    balance: Option<&'a Balance>,
}

impl Source for Reader<'_> {
    fn layer(&mut self, l: usize) -> Result<LayerWeights, String> {
        let mut w = self.hf.layer(l)?;
        if let Some(b) = self.balance {
            b.apply_layer(l, inputs(&mut w));
        }
        Ok(w)
    }

    fn rms_final(&mut self) -> Result<Vec<f32>, String> {
        self.hf.rms_final()
    }

    fn embedding(&mut self, first: usize, n: usize) -> Result<Vec<f32>, String> {
        self.hf.embedding(first, n)
    }

    fn classifier(&mut self, first: usize, n: usize) -> Result<Vec<f32>, String> {
        self.hf.classifier(first, n)
    }
}

fn inputs(w: &mut LayerWeights) -> LayerInputs<'_> {
    LayerInputs {
        rms_att: &mut w.rms_att,
        rms_ffn: &mut w.rms_ffn,
        attention: [&mut w.wq, &mut w.wk, &mut w.wv],
        feed_forward: [&mut w.w1, &mut w.w3],
    }
}

pub struct Streamed {
    pub cfg: Config,
    pub len: usize,
}

pub fn config_of_hf(hf: &mut Hf) -> Result<Config, String> {
    let own_classifier = hf.own_classifier()?;
    let cfg = config_for(&Described {
        shape: hf.shape,
        bos: hf.bos,
        eos: hf.eos,
        qk_norm: hf.qk_norm(),
        own_classifier,
        eps: hf.eps,
    });
    cfg.validate_for(Rules::Machine)
        .map_err(|e| format!("the model's shape doesn't fit a model file: {e:?}"))?;
    Ok(cfg)
}

pub fn convert_hf(
    hf: &mut Hf,
    balance: Option<&Balance>,
    tok: &dyn TextTokenizer,
    sink: &mut dyn Sink,
) -> Result<Streamed, String> {
    if let Some(b) = balance {
        b.fits(hf.shape)?;
    }
    let cfg = config_of_hf(hf)?;
    let pieces = pieces_of(&cfg, tok);
    let (hidden, rope_theta) = (hf.shape.hidden, hf.rope_theta);
    write_model(
        &cfg,
        hidden,
        rope_theta,
        &mut Reader { hf, balance },
        &pieces,
        sink,
    )?;
    Ok(Streamed {
        cfg,
        len: model_len(&cfg, &pieces),
    })
}
