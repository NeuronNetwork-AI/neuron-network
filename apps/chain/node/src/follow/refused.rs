use reqwest::StatusCode;

#[derive(Debug, thiserror::Error)]
#[error("{address} answered {status}{said}")]
pub struct Refused {
    pub address: String,
    pub status: StatusCode,
    pub said: String,
}

pub(crate) fn may_pass(failure: &anyhow::Error) -> bool {
    failure.chain().any(|cause| {
        let is_down = |refused: &Refused| refused.status.is_server_error();
        cause.is::<reqwest::Error>() || cause.downcast_ref::<Refused>().is_some_and(is_down)
    })
}
