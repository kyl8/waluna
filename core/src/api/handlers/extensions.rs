use axum::{
    extract::{Path, State},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::json;

use crate::infra::extension_logs::global_extension_logs;
use crate::infra::marketplace::{BackupBundle, MarketplaceService};

pub fn extensions_router(marketplace: MarketplaceService) -> Router {
    Router::new()
        .route(
            "/:kind/:id/logs",
            get(get_extension_logs).delete(clear_extension_logs),
        )
        .route("/backup/export", get(export_backup))
        .route("/backup/restore", post(restore_backup))
        .with_state(marketplace)
}

async fn get_extension_logs(Path((kind, id)): Path<(String, String)>) -> impl IntoResponse {
    let entries = global_extension_logs().list(&kind, &id);
    Json(json!({
        "ok": true,
        "kind": kind,
        "id": id,
        "count": entries.len(),
        "data": entries,
    }))
}

async fn clear_extension_logs(Path((kind, id)): Path<(String, String)>) -> impl IntoResponse {
    global_extension_logs().clear(&kind, &id);
    Json(json!({
        "ok": true,
        "kind": kind,
        "id": id,
    }))
}

async fn export_backup(State(marketplace): State<MarketplaceService>) -> impl IntoResponse {
    match marketplace.export_backup().await {
        Ok(bundle) => Json(json!({ "ok": true, "data": bundle })).into_response(),
        Err(err) => Json(json!({ "ok": false, "error": err })).into_response(),
    }
}

#[derive(Debug, Deserialize)]
struct RestoreRequest {
    backup: BackupBundle,
    #[serde(default)]
    preview: bool,
}

async fn restore_backup(
    State(marketplace): State<MarketplaceService>,
    Json(req): Json<RestoreRequest>,
) -> impl IntoResponse {
    match marketplace.restore_backup(req.backup, req.preview).await {
        Ok(res) => Json(res).into_response(),
        Err(err) => Json(json!({ "ok": false, "error": err })).into_response(),
    }
}
