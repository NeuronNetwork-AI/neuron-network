use {
    neuron_node::announce::{
        lead_for, lead_in_words, pace_points, refused_at, BiggerModels, Pace, Picked,
    },
    serde_json::json,
    std::time::Duration,
};

const T: i64 = 1_800_000_000;
const HOUR: Duration = Duration::from_secs(3_600);

fn steady(from: u64, to: u64, seconds_a_block: i64) -> Vec<(u64, i64)> {
    (from..=to)
        .step_by(10)
        .map(|slot| (slot, T + seconds_a_block * slot as i64))
        .collect()
}

#[test]
fn a_file_that_downloads_in_under_half_an_hour_gets_the_hour() {
    assert_eq!(lead_for(313_751), HOUR);
    assert_eq!(lead_for(18_000_000_000), HOUR);
}

#[test]
fn a_bigger_file_gets_twice_its_download_time_at_ten_megabytes_a_second() {
    assert_eq!(lead_for(33_000_000_000), Duration::from_secs(6_600));
    let largest = lead_for(64 << 30);
    assert!(
        (Duration::from_secs(13_743)..Duration::from_secs(13_744)).contains(&largest),
        "{largest:?}"
    );
}

#[test]
fn the_slot_is_the_lead_at_the_chain_s_pace_past_its_tip() {
    let pace = Pace {
        tip: 1_000,
        tip_time: T,
        slots_a_second: 2.5,
    };

    let small = pace.pick(313_751);
    let big = pace.pick(33_000_000_000);

    let expected_small = Picked {
        slot: 1_000 + 9_000,
        at: T + 3_600,
        lead: HOUR,
    };
    let expected_big = Picked {
        slot: 1_000 + 16_500,
        at: T + 6_600,
        lead: Duration::from_secs(6_600),
    };
    assert_eq!((small, big), (expected_small, expected_big));
}

#[test]
fn a_slow_chain_still_gets_a_slot_after_its_tip() {
    let crawling = Pace {
        tip: 7,
        tip_time: T,
        slots_a_second: 1e-9,
    };

    assert_eq!(crawling.pick(1).slot, 8);
}

#[test]
fn the_pace_is_read_from_the_blocks_times() {
    let pace = Pace::fastest_of(&steady(1, 1_001, 2)).unwrap();

    assert_eq!(
        pace,
        Pace {
            tip: 1_001,
            tip_time: T + 2_002,
            slots_a_second: 0.5,
        }
    );
}

#[test]
fn a_stop_in_the_chain_does_not_slow_the_pace_it_is_given() {
    let mut blocks = steady(1, 501, 2);
    let after_a_day = steady(511, 1_001, 2)
        .into_iter()
        .map(|(slot, time)| (slot, time + 86_400));
    blocks.extend(after_a_day);

    let pace = Pace::fastest_of(&blocks).unwrap();

    assert_eq!(pace.slots_a_second, 0.5);
    assert_eq!(pace.tip, 1_001);
}

#[test]
fn the_fastest_stretch_sets_the_pace() {
    let mut blocks = steady(1, 501, 2);
    let (last_slot, last_time) = *blocks.last().unwrap();
    blocks.extend((1..=50).map(|n| (last_slot + 10 * n, last_time + 4 * n as i64)));

    let pace = Pace::fastest_of(&blocks).unwrap();

    assert_eq!(pace.slots_a_second, 2.5);
}

#[test]
fn blocks_made_in_the_same_second_tell_no_pace() {
    let blocks: Vec<(u64, i64)> = (1..=20).map(|slot| (slot, T)).collect();

    let why = Pace::fastest_of(&blocks).unwrap_err();

    assert_eq!(
        why,
        "its blocks from slot 1 to slot 20 were made 0 seconds apart, too short a time to tell"
    );
}

#[test]
fn one_block_or_none_tells_no_pace() {
    assert!(Pace::fastest_of(&[(5, T)]).is_err());
    assert_eq!(
        Pace::fastest_of(&[]).unwrap_err(),
        "it gave no blocks to time"
    );
}

#[test]
fn the_pace_is_timed_over_the_last_thousand_blocks_held() {
    let long_chain = pace_points(0, 5_000);
    let pruned = pace_points(4_500, 5_000);
    let young = pace_points(0, 5);
    let new = pace_points(0, 0);

    assert_eq!(
        long_chain,
        (4_000..=5_000).step_by(100).collect::<Vec<u64>>()
    );
    assert_eq!(
        pruned,
        (0..=10).map(|i| 4_500 + 50 * i).collect::<Vec<u64>>()
    );
    assert_eq!(young, vec![1, 2, 3, 4, 5]);
    assert_eq!(new, vec![0]);
}

#[test]
fn the_chain_says_when_it_takes_bigger_models() {
    let said =
        |value: serde_json::Value| BiggerModels::of(&json!({ "context": {}, "value": value }));

    assert_eq!(
        said(json!({ "biggerModelsFrom": 42 })),
        BiggerModels::From(42)
    );
    assert_eq!(said(json!({ "biggerModelsFrom": null })), BiggerModels::Off);
    assert_eq!(said(json!({ "authority": null })), BiggerModels::Unsaid);
}

#[test]
fn a_file_that_needs_bigger_models_is_refused_before_the_chain_takes_them() {
    let later = refused_at(BiggerModels::From(9_000), 5_000).unwrap();
    let never = refused_at(BiggerModels::Off, 5_000).unwrap();
    let unsaid = refused_at(BiggerModels::Unsaid, 5_000).unwrap();

    assert_eq!(later, "this file needs the rules for bigger models, and that chain takes them on at slot 9000: it refuses the file at slot 5000, so the model goes live from slot 9000 at the earliest");
    assert_eq!(never, "this file needs the rules for bigger models, and that chain doesn't have them: it refuses the file at slot 5000, and the model waits until the chain takes them on ([upgrades] bigger_models)");
    assert_eq!(unsaid, "this file needs the rules for bigger models, and that chain's node doesn't say whether it has them: if it doesn't, it refuses the file at slot 5000, and the model waits until it does");
}

#[test]
fn a_file_that_needs_bigger_models_is_taken_from_the_slot_they_start() {
    assert_eq!(refused_at(BiggerModels::From(5_000), 5_000), None);
    assert_eq!(refused_at(BiggerModels::From(0), 5_000), None);
}

#[test]
fn the_lead_is_said_in_hours_and_minutes() {
    assert_eq!(lead_in_words(HOUR), "1 h 00 min");
    assert_eq!(lead_in_words(Duration::from_secs(6_600)), "1 h 50 min");
    assert_eq!(lead_in_words(Duration::from_secs(13_744)), "3 h 50 min");
}
