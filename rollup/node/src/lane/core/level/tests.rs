use {super::*, crate::lane::core::fixtures};

fn asked_at(request_slot: Slot, level: Option<u8>) -> Conversation {
    Conversation {
        request_slot,
        level,
        ..fixtures::waiting()
    }
}

#[test]
fn a_conversation_that_names_a_level_has_it_whatever_the_slot() {
    for from in [None, Some(10)] {
        assert_eq!(effective_level(&asked_at(5, Some(0)), from), Some(0));
        assert_eq!(effective_level(&asked_at(50, Some(0)), from), Some(0));
        assert_eq!(effective_level(&asked_at(5, Some(1)), from), Some(1));
    }
}

#[test]
fn one_that_names_none_has_none_before_the_levels_slot_and_level_1_from_it() {
    assert_eq!(effective_level(&asked_at(9, None), Some(10)), None);
    assert_eq!(effective_level(&asked_at(10, None), Some(10)), Some(1));
    assert_eq!(effective_level(&asked_at(11, None), Some(10)), Some(1));
    assert_eq!(effective_level(&asked_at(500, None), None), None);
}
