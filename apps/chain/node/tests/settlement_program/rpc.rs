use {
    super::{Program, Solana},
    axum::{extract::State, http::StatusCode, routing::post, Json, Router},
    base64::{engine::general_purpose::STANDARD, Engine},
    serde_json::{json, Value},
    solana_keypair::Keypair,
    solana_signer::Signer,
    std::{
        sync::{Arc, Mutex},
        time::Instant,
    },
};

impl Solana {
    pub async fn start(sequencer: &Keypair, latest: (u64, [u8; 32])) -> (Self, String) {
        let solana = Solana(Arc::new(Mutex::new(Program {
            registered: true,
            latest,
            sequencer: sequencer.pubkey().to_bytes(),
            ..Program::default()
        })));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let app = Router::new()
            .route("/", post(answer))
            .with_state(solana.clone());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (solana, url)
    }
}

async fn answer(
    State(solana): State<Solana>,
    Json(call): Json<Value>,
) -> Result<Json<Value>, StatusCode> {
    let mut program = solana.program();
    let in_context = |value: Value| Ok(json!({"context": {"slot": 1}, "value": value}));
    let answered = match call["method"].as_str().unwrap() {
        "getAccountInfo" => {
            program.reads.push(Instant::now());
            if program.unreachable {
                return Err(StatusCode::BAD_GATEWAY);
            }
            in_context(program.account())
        }
        "getLatestBlockhash" => in_context(
            json!({"blockhash": "11111111111111111111111111111111", "lastValidBlockHeight": 100}),
        ),
        "sendTransaction" => {
            let bytes = STANDARD
                .decode(call["params"][0].as_str().unwrap())
                .unwrap();
            program.take(&bincode::deserialize(&bytes).unwrap())
        }
        "getSignatureStatuses" => in_context(json!([
            {"slot": 1, "confirmations": null, "err": null, "status": {"Ok": null},
             "confirmationStatus": "finalized"}
        ])),
        other => panic!("the stand-in for Solana doesn't know {other}"),
    };
    let (field, body) = match answered {
        Ok(result) => ("result", result),
        Err(error) => ("error", error),
    };
    Ok(Json(
        json!({"jsonrpc": "2.0", "id": call["id"], field: body}),
    ))
}
