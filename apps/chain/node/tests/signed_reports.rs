use {
    neuron_node::{
        difference::{AnswerNamed, Told, WordsPart},
        fault::ToldFault,
        follow::{AnswersChecked, AnswersMode, Report, SignedReport, ToldDisagreement},
        lane::FaultKind,
    },
    solana_keypair::Keypair,
    solana_signer::Signer,
};

const MODEL: &str = "GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB";
const START: &str = r#"Neuron Network: an operator's report
{"v":5,"genesis":"2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B","key":"GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB","day":"2026-12-28","slot":1200,"blockhash":"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin","stateRoot":"abababababababababababababababababababababababababababababababab","since":"2026-12-11","from":1000,"checked":200,"#;
const END: &str = r#","software":"neuron-node 0.2.0"}"#;

fn key() -> Keypair {
    Keypair::new_from_array([7; 32])
}

fn report() -> Report {
    Report {
        v: 5,
        genesis: "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B".into(),
        key: key().pubkey().to_string(),
        day: "2026-12-28".into(),
        slot: 1_200,
        blockhash: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin".into(),
        state_root: "ab".repeat(32),
        since: "2026-12-11".into(),
        from: 1_000,
        checked: 200,
        solana: None,
        disagrees: None,
        fault: None,
        answers: None,
        software: "neuron-node 0.2.0".into(),
    }
}

#[test]
fn a_fault_is_signed_as_the_server_reads_it() {
    let faulty = Report {
        fault: Some(ToldFault {
            reason: FaultKind::ModelFile,
            model: MODEL.into(),
        }),
        ..report()
    };

    let signed = faulty.sign(&key());

    let fault =
        r#""fault":{"reason":"model-file","model":"GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB"}"#;
    assert_eq!(signed.message, format!("{START}{fault}{END}"));
    assert_eq!(
        signed.signature,
        "OIx8ZhOPxdh+wZ6z3YiceJPpfEJ32SmkgwR8NKe1RUMuAQBo+0Qkk/4elIYIsjGXJwX2tVE4zSpps5/YNArcCA=="
    );
    assert_eq!(signed.verify().unwrap(), faulty);
}

#[test]
fn an_ordinary_report_is_signed_as_the_server_reads_it() {
    let ordinary = Report {
        solana: Some(1_200),
        answers: Some(AnswersChecked {
            mode: AnswersMode::Picked,
            from: Some(1_100),
            seen: 81_200,
            run: 4_060,
            taken: None,
            recorded: vec![],
        }),
        ..report()
    };

    let signed = ordinary.sign(&key());

    let rest = r#""solana":1200,"answers":{"mode":"picked","from":1100,"seen":81200,"run":4060}"#;
    assert_eq!(signed.message, format!("{START}{rest}{END}"));
    assert_eq!(
        signed.signature,
        "Wkva+zhKQu0Fbfq4FleS0BNYgDAn8o0c/XztqqMxReFpJDKRlggKAAq8krIrk1W0Mba+6j1oqIxcG6X5GPQZBg=="
    );
    assert_eq!(signed.verify().unwrap(), ordinary);
}

#[test]
fn a_report_changed_or_signed_by_another_key_is_no_report() {
    let signed = report().sign(&key());
    let message = signed.message.replace("\"slot\":1200", "\"slot\":1201");
    let changed = SignedReport {
        message,
        ..signed.clone()
    };
    let forged = report().sign(&Keypair::new_from_array([8; 32]));
    let bare = SignedReport {
        message: signed.message.split_once('\n').unwrap().1.to_string(),
        ..signed
    };

    for bad in [changed, forged, bare] {
        assert!(bad.verify().is_err(), "{bad:?}");
    }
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
        "TY3TNLJpsc8vox9/LoZXqmL/SL9N0h0433aRrIpgIwm0qYSM6K1eitqxehCv6cqoZiYiwtA49cPhBewmcmDMCw=="
    );
    assert_eq!(signed.verify().unwrap(), differing);
}
