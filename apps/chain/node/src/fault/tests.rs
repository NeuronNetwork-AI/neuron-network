use {super::*, serde_json::json};

const MARKER: &str = "/Users/someone/neuron";

#[test]
fn only_what_went_wrong_on_this_machine_is_a_fault() {
    let model = Pubkey::new_from_array([7; 32]);
    let why = || MARKER.to_string();
    let cases = [
        (
            RunError::ModelFile {
                path: why(),
                why: why(),
            },
            Some("model-file"),
        ),
        (
            RunError::NotAModel { model, why: why() },
            Some("model-refused"),
        ),
        (RunError::NoCopy { model, why: why() }, Some("no-card")),
        (RunError::Engine(why()), Some("engine")),
        (RunError::Capacity(why()), None),
        (RunError::Session(why()), None),
        (RunError::Stopped(9), None),
        (RunError::OtherRequest, None),
        (RunError::Ending(9), None),
        (RunError::NotThisModels, None),
    ];
    for (error, reason) in cases {
        let fault = Fault::of(12, model, &error);
        let told = fault.map(|f| serde_json::to_value(f.told()).unwrap());
        let sent = reason.map(|r| json!({"reason": r, "model": model.to_string(), "slot": 12}));
        assert_eq!(told, sent, "{error:?}");
    }
}

#[test]
fn the_operator_reads_the_whole_reason_on_their_own_screen() {
    let error = RunError::Engine(MARKER.to_string());
    let fault = Fault::of(12, Pubkey::new_from_array([7; 32]), &error).unwrap();
    assert_eq!(
        fault.to_string(),
        "this machine can't check slot 12: the engine: /Users/someone/neuron. That says nothing about the block"
    );
}
