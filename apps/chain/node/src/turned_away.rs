use {
    crate::{
        node::Node, sync::refuse, util::now_unix, version::Version, version_news::too_old_for_work,
    },
    axum::{
        http::{header::USER_AGENT, HeaderMap, StatusCode},
        response::Response,
    },
};

pub(crate) fn turned_away(node: &Node, headers: &HeaderMap) -> Option<Response> {
    let version = headers
        .get(USER_AGENT)
        .and_then(|said| said.to_str().ok())
        .and_then(Version::of_software);
    let oldest = node.options.lane.oldest.as_ref();
    oldest
        .filter(|oldest| oldest.turns_away(version, now_unix()))
        .map(|oldest| {
            refuse(
                StatusCode::FORBIDDEN,
                "old",
                too_old_for_work(version, oldest),
            )
        })
}
