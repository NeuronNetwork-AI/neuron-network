use super::{p4, MAX_HEAD};
use neuron_llm_core::layout::Config;

#[derive(Clone, Copy, Debug)]
pub(crate) struct Reach {
    pub largest_buffer: u64,
    pub most_groups: u64,
}

const MOST_WORDS: u64 = u32::MAX as u64;

pub(crate) fn covers(c: &Config, max_rows: usize, reach: Reach) -> Result<(), String> {
    let hs = c.head_size();
    if hs % 4 != 0 || hs > MAX_HEAD {
        return Err(format!(
            "a head of {hs} values: the GPU engine takes multiples of 4 up to {MAX_HEAD}"
        ));
    }
    let buffer = largest_weight_words(c) * 4;
    let buffer_limit = reach.largest_buffer.min(MOST_WORDS * 4);
    if buffer > buffer_limit {
        return Err(format!(
            "{buffer} bytes of weights in one product: the card's kernels read at most {buffer_limit}"
        ));
    }
    let groups = [
        ("rows in a round", max_rows as u64),
        ("heads", c.n_heads as u64),
        (
            "keys and values",
            (max_rows * c.n_kv_heads).div_ceil(64) as u64,
        ),
        ("logits", c.vocab.div_ceil(256) as u64),
    ];
    match groups.iter().find(|(_, n)| *n > reach.most_groups) {
        Some((what, n)) => Err(format!(
            "{n} workgroups for the {what}: the card starts at most {}",
            reach.most_groups
        )),
        None => Ok(()),
    }
}

pub(crate) fn most_cache_bytes(binding: u64) -> usize {
    binding.min(u32::MAX as u64) as usize
}

fn largest_weight_words(c: &Config) -> u64 {
    let (dim, hid, qd, kvd) = (c.dim, c.hidden, c.q_dim(), c.kv_dim());
    let (kw_dim, kw_qd, kw_hid) = (dim.div_ceil(4), qd.div_ceil(4), hid.div_ceil(4));
    let layer =
        kw_dim * p4(qd + 2 * kvd) + kw_qd * p4(dim) + kw_dim * p4(2 * hid) + kw_hid * p4(dim);
    let classifier = kw_dim * p4(c.vocab);
    layer.max(classifier) as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shape(dim: usize, heads: usize, kv_heads: usize, head_dim: u32) -> Config {
        Config {
            dim,
            hidden: 4 * dim,
            n_layers: 2,
            n_heads: heads,
            n_kv_heads: kv_heads,
            vocab: 1000,
            seq_len: 64,
            attn_mult: 1,
            bos: 1,
            eos: 2,
            emb_block_cols: 0,
            head_dim,
            features: 0,
            eps_q32: 0,
            emb_blocks_per_unit: 0,
        }
    }

    const ROOMY: Reach = Reach {
        largest_buffer: 1 << 40,
        most_groups: 65535,
    };

    #[test]
    fn more_heads_than_a_row_has_threads_are_covered() {
        assert_eq!(covers(&shape(8192, 64, 8, 128), 256, ROOMY), Ok(()));
    }

    #[test]
    fn a_head_wider_than_attention_holds_is_refused() {
        let why = covers(&shape(4096, 16, 8, 256), 256, ROOMY).unwrap_err();
        assert!(why.contains("a head of 256 values"), "{why}");
    }

    #[test]
    fn a_product_bigger_than_the_card_binds_is_refused() {
        let small = Reach {
            largest_buffer: 1 << 20,
            most_groups: 65535,
        };
        let why = covers(&shape(1024, 8, 8, 0), 256, small).unwrap_err();
        assert!(why.contains("bytes of weights in one product"), "{why}");
    }

    #[test]
    fn more_rows_than_the_card_starts_workgroups_for_are_refused() {
        let why = covers(&shape(256, 4, 4, 0), 70_000, ROOMY).unwrap_err();
        assert!(why.contains("rows in a round"), "{why}");
    }

    #[test]
    fn caches_stop_where_their_offsets_do() {
        assert_eq!(most_cache_bytes(1 << 40), u32::MAX as usize);
        assert_eq!(most_cache_bytes(1 << 30), 1 << 30);
    }
}
