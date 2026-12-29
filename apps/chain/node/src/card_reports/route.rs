use {
    super::report::CardReport,
    crate::{
        node::Node,
        outside::{signed, Who},
        sync::refuse,
        util::now_unix,
    },
    axum::{
        extract::{Request, State},
        http::StatusCode,
        response::{IntoResponse, Response},
        Json,
    },
    log::warn,
    std::sync::Arc,
};

pub const CARDS: &str = "Neuron Network: what a machine's card check found";
pub const PATH: &str = "/sync/work/cards";
const LONGEST_CALL: usize = 64 << 10;

pub async fn cards(State(node): State<Arc<Node>>, request: Request) -> Response {
    let (_, outside, key, report, _) =
        match signed::<CardReport>(&node, request, CARDS, LONGEST_CALL, Who::Writer).await {
            Ok(call) => call,
            Err(refused) => return refused,
        };
    if let Err(why) = report.check() {
        return refuse(StatusCode::BAD_REQUEST, "call", why.to_string());
    }
    match outside.hear_cards(&key, report, now_unix()) {
        Ok(refused) => Json(refused).into_response(),
        Err(e) => {
            warn!("lane: couldn't keep what {key} said of its cards: {e:#}");
            refuse(
                StatusCode::INTERNAL_SERVER_ERROR,
                "disk",
                "The report couldn't be kept. Send it again later.",
            )
        }
    }
}
