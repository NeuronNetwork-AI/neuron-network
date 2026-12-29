use {
    neuron_node::{
        difference::{AnswerNamed, Told, WordsPart},
        fault::ToldFault,
        follow::{Report, ToldDisagreement},
        lane::FaultKind,
    },
    solana_keypair::Keypair,
    solana_signer::Signer,
};

const MODEL: &str = "GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB";
const START: &str = r#"Neuron Network: an operator's report
{"v":5,"genesis":"2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B","key":"GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB","slot":1200,"blockhash":"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin","stateRoot":"abababababababababababababababababababababababababababababababab","since":1797000000,"from":1000,"checked":200,"#;
const END: &str = r#","software":"neuron-node 0.2.0","at":1797000600}"#;

fn key() -> Keypair {
    Keypair::new_from_array([7; 32])
}

fn report() -> Report {
    Report {
        v: 5,
        genesis: "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B".into(),
        key: key().pubkey().to_string(),
        slot: 1_200,
        blockhash: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin".into(),
        state_root: "ab".repeat(32),
        since: 1_797_000_000,
        from: 1_000,
        checked: 200,
        solana: None,
        disagrees: None,
        fault: None,
        answers: None,
        software: "neuron-node 0.2.0".into(),
        at: 1_797_000_600,
    }
}

#[test]
fn a_fault_is_signed_as_the_server_reads_it() {
    let faulty = Report {
        fault: Some(ToldFault {
            reason: FaultKind::ModelFile,
            model: MODEL.into(),
            slot: 1_201,
        }),
        ..report()
    };

    let signed = faulty.sign(&key());

    let fault = r#""fault":{"reason":"model-file","model":"GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB","slot":1201}"#;
    assert_eq!(signed.message, format!("{START}{fault}{END}"));
    assert_eq!(
        signed.signature,
        "On/0hoJO4BHxxd41T2Rv/A/Bc1lV3yZtv0eyiUeONMkAiGYyMCSN39JGotDd+l+iDUKb+ttPWApjqjPj+BMSCw=="
    );
    assert_eq!(signed.verify().unwrap(), faulty);
}

#[test]
fn a_difference_is_signed_as_the_server_reads_it() {
    let answer = AnswerNamed {
        index: Some(0),
        conversation: MODEL.into(),
        request_slot: 1_190,
    };
    let words = WordsPart {
        at: Some(2),
        recorded: Some(17),
        ran: Some(16),
    };
    let root = Told::StateRoot {
        recorded: Some("cd".repeat(32)),
        ran: "ab".repeat(32),
    };
    let parts = vec![Told::Answer { answer, words }, root, Told::Blockhash];
    let differing = Report {
        disagrees: Some(ToldDisagreement { slot: 1_201, parts }),
        ..report()
    };

    let signed = differing.sign(&key());

    let disagrees = r#""disagrees":{"slot":1201,"parts":[{"what":"answer","index":0,"conversation":"GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB","requestSlot":1190,"at":2,"recorded":17,"ran":16},{"what":"state-root","recorded":"cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd","ran":"abababababababababababababababababababababababababababababababab"},{"what":"blockhash"}]}"#;
    assert_eq!(signed.message, format!("{START}{disagrees}{END}"));
    assert_eq!(
        signed.signature,
        "1r1uGuqorAvjwkOdTPfjjrrPpsBQsyOMEoUYfXVnRjIxFjh5cCJrT1up3IjX+LSivzBf9TR9+bKzYb7M/eH+Cw=="
    );
    assert_eq!(signed.verify().unwrap(), differing);
}
