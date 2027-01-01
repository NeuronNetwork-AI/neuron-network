use super::Wgpu;
use neuron_llm_core::layout::{Model, SessionLayout};
use std::ops::Range;

pub enum Gpu {
    Wgpu(Wgpu),
    #[cfg(feature = "cuda")]
    Cuda(super::cuda::Cuda),
}

macro_rules! on_either {
    ($gpu:expr, $card:ident => $work:expr) => {
        match $gpu {
            Gpu::Wgpu($card) => $work,
            #[cfg(feature = "cuda")]
            Gpu::Cuda($card) => $work,
        }
    };
}

impl Gpu {
    pub fn new(
        model: &Model,
        max_rows: usize,
        card: Option<usize>,
        share: Range<usize>,
    ) -> Result<Gpu, String> {
        #[cfg(feature = "cuda")]
        if super::cuda::is_taken() {
            return super::cuda::Cuda::new(model, max_rows, card, share).map(Gpu::Cuda);
        }
        Wgpu::new(model, max_rows, card, share).map(Gpu::Wgpu)
    }

    pub fn name(&self) -> &str {
        on_either!(self, card => &card.name)
    }

    pub fn weight_bytes(&self) -> usize {
        on_either!(self, card => card.weight_bytes())
    }

    pub fn lose(&self) {
        on_either!(self, card => card.lose())
    }

    pub fn limit_pieces(&mut self, secs: f64) {
        on_either!(self, card => card.limit_pieces(secs))
    }

    pub fn pieces_sent(&self) -> usize {
        on_either!(self, card => card.pieces_sent())
    }

    pub fn begin(&self, sessions: &[&mut [u8]], lays: &[SessionLayout]) -> Result<(), String> {
        on_either!(self, card => card.begin(sessions, lays))
    }

    pub fn begin_empty(&self, lays: &[SessionLayout], picks: usize) -> Result<(), String> {
        on_either!(self, card => card.begin_empty(lays, picks))
    }

    pub fn forget(&self) {
        on_either!(self, card => card.forget())
    }

    pub fn end(&self, sessions: &mut [&mut [u8]], lays: &[SessionLayout]) {
        on_either!(self, card => card.end(sessions, lays))
    }

    pub fn layers(&self, x0: &[i32], rows: &[(usize, usize)]) -> Vec<i32> {
        on_either!(self, card => card.layers(x0, rows))
    }

    pub fn logits(&self, x: &[i32], n: usize) -> Vec<i32> {
        on_either!(self, card => card.logits(x, n))
    }
}
