use axum::{
    extract::{Path, Query, State},
    response::IntoResponse,
    routing::{delete, get, post, put},
    Json, Router,
};
use serde::Deserialize;
use serde_json::json;

use crate::infra::marketplace::{InstallRequest, MarketplaceService};

pub fn marketplace_router(service: MarketplaceService) -> Router {
    Router::new()
        .route("/repos", get(list_repos).post(add_repo))
        .route("/repos/:id", delete(remove_repo))
        .route("/repos/:id/auto-update", put(set_repo_auto_update))
        .route("/catalog", get(get_catalog))
        .route("/install", post(install_item))
        .route("/update/preview", post(preview_update))
        .route("/update", post(apply_update))
        .route("/check-updates", post(check_updates))
        .route("/updates", get(list_pending_updates))
        .route("/settings", get(get_settings).put(save_settings))
        .route("/installed/:kind/:id", delete(uninstall_item))
        .with_state(service)
}

async fn list_repos(State(service): State<MarketplaceService>) -> impl IntoResponse {
    match service.list_repos().await {
        Ok(repos) => Json(json!({ "ok": true, "data": repos })).into_response(),
        Err(err) => Json(json!({ "ok": false, "error": err })).into_response(),
    }
}

#[derive(Debug, Deserialize)]
struct AddRepoRequest {
    url: String,
    #[serde(default)]
    name: Option<String>,
}

async fn add_repo(
    State(service): State<MarketplaceService>,
    Json(req): Json<AddRepoRequest>,
) -> impl IntoResponse {
    match service.add_repo(&req.url, req.name.as_deref()).await {
        Ok(repo) => Json(json!({ "ok": true, "data": repo })).into_response(),
        Err(err) => Json(json!({ "ok": false, "error": err })).into_response(),
    }
}

async fn remove_repo(
    State(service): State<MarketplaceService>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match service.remove_repo(&id).await {
        Ok(deleted) => Json(json!({ "ok": true, "deleted": deleted })).into_response(),
        Err(err) => Json(json!({ "ok": false, "error": err })).into_response(),
    }
}

async fn set_repo_auto_update(
    State(service): State<MarketplaceService>,
    Path(id): Path<String>,
    Json(req): Json<MarketplaceSettingsPayload>,
) -> impl IntoResponse {
    match service.set_repo_auto_update(&id, req.auto_update).await {
        Ok(updated) => Json(json!({ "ok": true, "updated": updated, "autoUpdate": req.auto_update })).into_response(),
        Err(err) => Json(json!({ "ok": false, "error": err })).into_response(),
    }
}

#[derive(Debug, Deserialize)]
struct CatalogQuery {
    #[serde(default)]
    nsfw: bool,
    #[serde(default)]
    kind: Option<String>,
    #[serde(default)]
    language: Option<String>,
    #[serde(default)]
    media: Option<String>,
}

async fn get_catalog(
    State(service): State<MarketplaceService>,
    Query(query): Query<CatalogQuery>,
) -> impl IntoResponse {
    match service
        .fetch_catalog(
            query.nsfw,
            query.kind.as_deref(),
            query.language.as_deref(),
            query.media.as_deref(),
        )
        .await
    {
        Ok(items) => Json(json!({ "ok": true, "count": items.len(), "data": items })).into_response(),
        Err(err) => Json(json!({ "ok": false, "error": err })).into_response(),
    }
}

async fn install_item(
    State(service): State<MarketplaceService>,
    Json(req): Json<InstallRequest>,
) -> impl IntoResponse {
    match service.install_item(req).await {
        Ok(res) => Json(res).into_response(),
        Err(err) => Json(json!({ "ok": false, "error": err })).into_response(),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateRequest {
    kind: String,
    id: String,
    #[serde(default)]
    accept_permissions: bool,
}

async fn preview_update(
    State(service): State<MarketplaceService>,
    Json(req): Json<UpdateRequest>,
) -> impl IntoResponse {
    match service.preview_update(&req.kind, &req.id).await {
        Ok(preview) => Json(json!({ "ok": true, "data": preview })).into_response(),
        Err(err) => Json(json!({ "ok": false, "error": err })).into_response(),
    }
}

async fn apply_update(
    State(service): State<MarketplaceService>,
    Json(req): Json<UpdateRequest>,
) -> impl IntoResponse {
    match service
        .apply_update(&req.kind, &req.id, req.accept_permissions)
        .await
    {
        Ok(res) => Json(res).into_response(),
        Err(err) => Json(json!({ "ok": false, "error": err })).into_response(),
    }
}

async fn check_updates(State(service): State<MarketplaceService>) -> impl IntoResponse {
    let report = service.check_updates_on_startup().await;
    Json(json!({
        "ok": true,
        "updatesFound": report.updates_found,
        "autoUpdated": report.auto_updated,
        "pending": report.pending,
    }))
}

async fn list_pending_updates(State(service): State<MarketplaceService>) -> impl IntoResponse {
    match service.list_pending_updates().await {
        Ok(items) => Json(json!({ "ok": true, "data": items })).into_response(),
        Err(err) => Json(json!({ "ok": false, "error": err })).into_response(),
    }
}

async fn get_settings(State(service): State<MarketplaceService>) -> impl IntoResponse {
    let auto_update = service.is_global_auto_update_enabled().await;
    Json(json!({ "ok": true, "data": { "autoUpdate": auto_update } }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MarketplaceSettingsPayload {
    auto_update: bool,
}

async fn save_settings(
    State(service): State<MarketplaceService>,
    Json(req): Json<MarketplaceSettingsPayload>,
) -> impl IntoResponse {
    match service.set_global_auto_update_enabled(req.auto_update).await {
        Ok(()) => Json(json!({ "ok": true, "data": { "autoUpdate": req.auto_update } })).into_response(),
        Err(err) => Json(json!({ "ok": false, "error": err })).into_response(),
    }
}

async fn uninstall_item(
    State(service): State<MarketplaceService>,
    Path((kind, id)): Path<(String, String)>,
) -> impl IntoResponse {
    match service.uninstall_item(&kind, &id).await {
        Ok(removed) => Json(json!({ "ok": true, "removed": removed })).into_response(),
        Err(err) => Json(json!({ "ok": false, "error": err })).into_response(),
    }
}
