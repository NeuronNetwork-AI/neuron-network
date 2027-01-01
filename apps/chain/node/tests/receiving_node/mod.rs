use {
    axum::{
        body::Bytes,
        extract::State,
        http::{HeaderMap, Method, StatusCode, Uri},
        Json, Router,
    },
    serde_json::{json, Value},
    std::{
        collections::VecDeque,
        sync::{Arc, Mutex},
    },
};

pub type Reply = (u16, Value);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Call {
    pub method: String,
    pub address: String,
    pub token: Option<String>,
    /// The sender's name, for a piece sent without the key.
    pub sender: Option<String>,
    pub signed: bool,
    pub body: Vec<u8>,
}

#[derive(Default)]
struct Script {
    replies: VecDeque<Reply>,
    calls: Vec<Call>,
}

#[derive(Clone)]
pub struct ReceivingNode {
    pub url: String,
    script: Arc<Mutex<Script>>,
}

impl ReceivingNode {
    pub async fn that_answers(replies: impl IntoIterator<Item = Reply>) -> ReceivingNode {
        let script = Arc::new(Mutex::new(Script {
            replies: replies.into_iter().collect(),
            calls: Vec::new(),
        }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let app = Router::new().fallback(answer).with_state(script.clone());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        ReceivingNode { url, script }
    }

    pub fn calls(&self) -> Vec<Call> {
        self.script.lock().unwrap().calls.clone()
    }

    pub fn pieces(&self) -> Vec<(String, Vec<u8>)> {
        let calls = self.calls().into_iter();
        calls
            .filter(|call| call.method == "POST")
            .map(|call| (call.address, call.body))
            .collect()
    }
}

async fn answer(
    State(script): State<Arc<Mutex<Script>>>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    body: Bytes,
) -> (StatusCode, Json<Value>) {
    let mut script = script.lock().unwrap();
    let text = |name: &str| {
        headers
            .get(name)
            .map(|value| value.to_str().unwrap().to_string())
    };
    script.calls.push(Call {
        method: method.to_string(),
        address: uri.to_string(),
        token: text("authorization"),
        sender: text("x-neuron-sender"),
        signed: headers.contains_key("x-neuron-signature"),
        body: body.to_vec(),
    });
    let unscripted = (404, json!({"message": "the stand-in has no more answers"}));
    let (status, body) = script.replies.pop_front().unwrap_or(unscripted);
    (StatusCode::from_u16(status).unwrap(), Json(body))
}
