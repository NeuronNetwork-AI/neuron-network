mod common;

use common::zero_model;
use neuron_llm_core::layout::{regions, Model};

fn ordered_regions(blob: &[u8]) -> Vec<(usize, usize)> {
    let model = Model::parse(blob).unwrap();
    let mut spans: Vec<_> = regions(&model.cfg, &model.lay, blob.len()).collect();
    spans.sort();
    spans
}

#[test]
fn no_two_regions_of_a_model_overlap() {
    let spans = ordered_regions(&zero_model());

    assert!(spans.len() > 6, "{spans:?}");
    for pair in spans.windows(2) {
        assert!(pair[0].0 + pair[0].1 <= pair[1].0, "{pair:?}");
    }
}

#[test]
fn the_regions_cover_the_model_from_its_first_byte_to_its_last() {
    let blob = zero_model();

    let spans = ordered_regions(&blob);

    assert_eq!(spans.first().unwrap().0, 0);
    let last = spans.last().unwrap();
    assert_eq!(last.0 + last.1, blob.len());
    for pair in spans.windows(2) {
        assert!(pair[1].0 - (pair[0].0 + pair[0].1) < 8, "{pair:?}");
    }
}
