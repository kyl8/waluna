use std::time::Duration;

use axum::{
    extract::State,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::core::CoreState;
use crate::infra::sources::demo_offline::{
    DEMO_OFFLINE_ID, DEMO_OFFLINE_JS, DEMO_OFFLINE_LUA, DEMO_OFFLINE_MANIFEST_JSON,
};
use crate::infra::sources::SourceContext;
use crate::plugins::{lua_runtime, PluginContext};

pub fn playground_router(state: CoreState) -> Router {
    Router::new()
        .route("/presets", get(get_presets))
        .route("/source/run", post(run_source))
        .route("/plugin/run", post(run_plugin))
        .with_state(state)
}

async fn get_presets() -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "data": {
            "source": {
                "id": DEMO_OFFLINE_ID,
                "manifest": serde_json::from_str::<Value>(DEMO_OFFLINE_MANIFEST_JSON).unwrap_or(Value::Null),
                "code": DEMO_OFFLINE_JS,
                "method": "search",
                "args": ["Frieren"],
            },
            "plugin": {
                "id": "demo-playground",
                "code": DEMO_OFFLINE_LUA,
                "hook": "on_playground_test",
                "payload": { "query": "Frieren" },
            }
        }
    }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RunSourceRequest {
    #[serde(default)]
    source_id: Option<String>,
    code: String,
    #[serde(default = "default_source_method")]
    method: String,
    #[serde(default)]
    args: Vec<Value>,
    #[serde(default)]
    context: SourceContext,
    #[serde(default)]
    timeout_ms: Option<u64>,
}

fn default_source_method() -> String {
    "search".to_string()
}

async fn run_source(
    State(state): State<CoreState>,
    Json(req): Json<RunSourceRequest>,
) -> impl IntoResponse {
    let source_id = req.source_id.as_deref().unwrap_or("playground");
    let timeout = Duration::from_millis(req.timeout_ms.unwrap_or(5_000).clamp(500, 15_000));
    let (result, logs, elapsed_ms) = state
        .source_manager
        .runtime()
        .eval_ephemeral(source_id, &req.code, &req.method, req.args, req.context, timeout)
        .await;
    crate::api::handlers::ws::socket_hub().emit(
        "playground.log",
        None,
        json!({ "kind": "source", "id": source_id, "elapsedMs": elapsed_ms, "logs": logs }),
    );
    match result {
        Ok(output) => Json(json!({
            "ok": true,
            "output": output,
            "logs": logs,
            "elapsedMs": elapsed_ms,
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "error": err.message,
            "code": err.code,
            "logs": logs,
            "elapsedMs": elapsed_ms,
        }))
        .into_response(),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RunPluginRequest {
    #[serde(default)]
    plugin_id: Option<String>,
    code: String,
    #[serde(default = "default_plugin_hook")]
    hook: String,
    #[serde(default)]
    payload: Value,
}

fn default_plugin_hook() -> String {
    "on_playground_test".to_string()
}

async fn run_plugin(
    State(state): State<CoreState>,
    Json(req): Json<RunPluginRequest>,
) -> impl IntoResponse {
    let plugin_id = req
        .plugin_id
        .unwrap_or_else(|| "playground".to_string());
    let services = state.plugin_manager.services().clone();
    let config = state.plugin_manager.config().clone();
    let hook = req.hook;
    let code = req.code;
    let payload = req.payload;
    let ctx = PluginContext::default_for_test();
    let pid_for_ws = plugin_id.clone();

    let joined = tokio::task::spawn_blocking(move || {
        lua_runtime::eval_ephemeral_plugin(
            &plugin_id,
            &code,
            &hook,
            &ctx,
            &payload,
            &services,
            &config,
        )
    })
    .await;

    match joined {
        Ok((result, logs, elapsed_ms)) => {
            crate::api::handlers::ws::socket_hub().emit(
                "playground.log",
                None,
                json!({ "kind": "plugin", "id": pid_for_ws, "elapsedMs": elapsed_ms, "logs": logs }),
            );
            match result {
                Ok(output) => Json(json!({
                    "ok": true,
                    "output": output,
                    "logs": logs,
                    "elapsedMs": elapsed_ms,
                }))
                .into_response(),
                Err(err) => Json(json!({
                    "ok": false,
                    "error": err,
                    "logs": logs,
                    "elapsedMs": elapsed_ms,
                }))
                .into_response(),
            }
        }
        Err(err) => Json(json!({ "ok": false, "error": err.to_string(), "logs": [] })).into_response(),
    }
}
