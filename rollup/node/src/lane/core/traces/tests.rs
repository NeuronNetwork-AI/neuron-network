use {super::*, solana_pubkey::Pubkey};

fn request(slot: u64) -> RequestKey {
    (Pubkey::default(), slot)
}

fn step(token: u32) -> TraceStep {
    TraceStep {
        pos: 0,
        token,
        written: true,
        fingerprint: [0; 32],
    }
}

#[test]
fn the_oldest_trace_goes_once_there_are_too_many() {
    let mut traces = Traces::default();
    let newest = TRACES_KEPT as u64;
    for slot in 0..newest {
        traces.keep(request(slot), vec![]);
    }
    assert!(traces.of(&request(0)).is_some());
    traces.keep(request(newest), vec![]);
    assert!(traces.of(&request(0)).is_none());
    assert!(traces.of(&request(1)).is_some());
    assert!(traces.of(&request(newest)).is_some());
}

#[test]
fn the_newest_trace_of_a_request_is_the_one_given() {
    let mut traces = Traces::default();
    traces.keep(request(1), vec![step(4)]);
    traces.keep(request(1), vec![step(5)]);
    assert_eq!(*traces.of(&request(1)).unwrap(), [step(5)]);
}
