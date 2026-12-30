mod card_reporting;
mod common;
mod scratch;
mod work_desk;

use {
    card_reporting::*,
    common::*,
    neuron_node::{
        card_reports::{route::*, CardReport, Found, NamedCard, MOST_ROWS},
        outside::Signed,
    },
    work_desk::{post, served, Served},
};

async fn says(served: &Served, report: CardReport) -> (u16, String) {
    let listed = keypair(46);
    let (body, signature) = Signed::new(&served.genesis, report).sign(CARDS, &listed);
    post(served, PATH, &listed, body, signature).await
}

fn passed(card: NamedCard) -> CardReport {
    report(vec![row(card, Found::Passed)])
}

#[tokio::test(flavor = "multi_thread")]
async fn a_report_a_page_could_not_show_is_refused_and_a_plain_one_is_taken() {
    let Some(served) = served(&keypair(46)).await else {
        return;
    };
    let plain = passed(card("RTX 3060", "580.2"));
    let no_model = {
        let mut report = plain.clone();
        report.checks[0].model = "the big one".into();
        report
    };
    let no_card = {
        let mut report = plain.clone();
        report.checks[0].cards.clear();
        report
    };
    let refused = (400, "call".to_string());

    assert_eq!(says(&served, plain.clone()).await, (200, String::new()));
    assert_eq!(says(&served, no_model).await, refused);
    assert_eq!(says(&served, no_card).await, refused);
    for name in ["x".repeat(121), "RTX\n3060".into()] {
        assert_eq!(says(&served, passed(card(&name, "1"))).await, refused);
    }
    let many = report(vec![plain.checks[0].clone(); MOST_ROWS + 1]);
    assert_eq!(says(&served, many).await, refused);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_machine_that_is_not_let_in_cannot_report() {
    let Some(served) = served(&keypair(47)).await else {
        return;
    };

    let said = says(&served, passed(card("RTX 3060", "580.2"))).await;

    assert_eq!(said, (403, "key".into()));
}
