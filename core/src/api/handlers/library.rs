use axum::{
    extract::{Path, Query, State},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::json;

use crate::{
    error::{AppError, AppResult},
    infra::library::{
        types::{
            LibraryPageCursor, LibraryProgressRequest, PatchLibraryAnimeRequest,
            UpsertLibraryAnimeRequest,
        },
        LibraryManager,
    },
};

pub fn library_router(manager: LibraryManager) -> Router {
    Router::new()
        .route("/", get(get_library))
        .route("/continue-watching", get(get_continue_watching))
        .route("/history", get(get_history))
        .route("/favorites", get(get_favorites))
        .route("/planned", get(get_planned))
        .route("/counts", get(get_counts))
        .route("/calendar-state", post(get_calendar_state))
        .route("/page", get(get_page))
        .route("/anime", post(upsert_anime))
        .route(
            "/anime/:id",
            get(get_anime).patch(patch_anime).delete(delete_anime),
        )
        .route("/progress", post(save_progress))
        .with_state(manager)
}

async fn get_library(State(manager): State<LibraryManager>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "data": manager.snapshot().await,
    }))
}

async fn get_continue_watching(State(manager): State<LibraryManager>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "data": manager.continue_watching().await,
    }))
}

async fn get_history(State(manager): State<LibraryManager>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "data": manager.history().await,
    }))
}

async fn get_favorites(State(manager): State<LibraryManager>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "data": manager.favorites().await,
    }))
}

async fn get_planned(State(manager): State<LibraryManager>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "data": manager.planned().await,
    }))
}

async fn get_counts(State(manager): State<LibraryManager>) -> AppResult<impl IntoResponse> {
    let counts = manager
        .counts()
        .await
        .map_err(|error| AppError::Internal(error.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "data": counts,
    })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LibraryCalendarStateRequest {
    releases: Vec<LibraryCalendarReleaseRequest>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LibraryCalendarReleaseRequest {
    anilist_id: i64,
    episode_number: f64,
}

async fn get_calendar_state(
    State(manager): State<LibraryManager>,
    Json(payload): Json<LibraryCalendarStateRequest>,
) -> AppResult<impl IntoResponse> {
    if payload.releases.len() > 200 {
        return Err(AppError::BadRequest(
            "calendar-state aceita no maximo 200 releases".into(),
        ));
    }
    let pairs = payload
        .releases
        .into_iter()
        .filter(|release| release.anilist_id > 0 && release.episode_number.is_finite())
        .map(|release| (release.anilist_id, release.episode_number))
        .collect::<Vec<_>>();
    let state = manager
        .calendar_state(&pairs)
        .await
        .map_err(|error| AppError::Internal(error.to_string()))?;
    Ok(Json(json!({ "ok": true, "data": state })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LibraryPageQuery {
    kind: String,
    offset: Option<i64>,
    limit: Option<i64>,
    search: Option<String>,
    cursor_sort: Option<i64>,
    cursor_id: Option<String>,
}

async fn get_page(
    State(manager): State<LibraryManager>,
    Query(query): Query<LibraryPageQuery>,
) -> AppResult<impl IntoResponse> {
    let limit = query.limit.unwrap_or(80).clamp(1, 200);
    let search = query.search.unwrap_or_default();
    let cursor = match (query.cursor_sort, query.cursor_id.as_ref()) {
        (Some(sort_value), Some(tie_breaker)) => Some(LibraryPageCursor {
            sort_value,
            tie_breaker: tie_breaker.clone(),
        }),
        (None, None) => None,
        _ => {
            return Err(AppError::BadRequest(
                "cursorSort e cursorId devem ser enviados juntos".into(),
            ));
        }
    };

    // Ausencia de offset seleciona a API cursor-based. `offset` continua
    // aceito para clientes antigos durante a migracao.
    if query.offset.is_none() {
        let (items, next_cursor, total) = match query.kind.as_str() {
            "favorites" => {
                let (items, next_cursor, total) = manager
                    .favorites_cursor_page(cursor.as_ref(), limit, &search)
                    .await
                    .map_err(|error| AppError::Internal(error.to_string()))?;
                (json!(items), next_cursor, total)
            }
            "planned" => {
                let (items, next_cursor, total) = manager
                    .planned_cursor_page(cursor.as_ref(), limit, &search)
                    .await
                    .map_err(|error| AppError::Internal(error.to_string()))?;
                (json!(items), next_cursor, total)
            }
            "history" => {
                let (items, next_cursor, total) = manager
                    .history_cursor_page(cursor.as_ref(), limit, &search)
                    .await
                    .map_err(|error| AppError::Internal(error.to_string()))?;
                (json!(items), next_cursor, total)
            }
            _ => {
                return Err(AppError::BadRequest(
                    "kind deve ser favorites, planned ou history".into(),
                ));
            }
        };

        return Ok(Json(json!({
            "ok": true,
            "data": {
                "kind": query.kind,
                "items": items,
                "total": total,
                "offset": 0,
                "limit": limit,
                "nextCursor": next_cursor,
            },
        })));
    }

    let offset = query.offset.unwrap_or(0).max(0);
    let (items, total) = match query.kind.as_str() {
        "favorites" => {
            let (items, total) = manager
                .favorites_page(offset, limit, &search)
                .await
                .map_err(|error| AppError::Internal(error.to_string()))?;
            (json!(items), total)
        }
        "planned" => {
            let (items, total) = manager
                .planned_page(offset, limit, &search)
                .await
                .map_err(|error| AppError::Internal(error.to_string()))?;
            (json!(items), total)
        }
        "history" => {
            let (items, total) = manager
                .history_page(offset, limit, &search)
                .await
                .map_err(|error| AppError::Internal(error.to_string()))?;
            (json!(items), total)
        }
        _ => {
            return Err(AppError::BadRequest(
                "kind deve ser favorites, planned ou history".into(),
            ));
        }
    };

    Ok(Json(json!({
        "ok": true,
        "data": {
            "kind": query.kind,
            "items": items,
            "total": total,
            "offset": offset,
            "limit": limit,
            "nextCursor": null,
        },
    })))
}

async fn get_anime(
    State(manager): State<LibraryManager>,
    Path(id): Path<i32>,
) -> AppResult<impl IntoResponse> {
    let anime = manager
        .get_anime(id)
        .await
        .ok_or_else(|| AppError::NotFound(format!("Anime {} não está na biblioteca", id)))?;

    Ok(Json(json!({
        "ok": true,
        "data": anime,
    })))
}

async fn upsert_anime(
    State(manager): State<LibraryManager>,
    Json(payload): Json<UpsertLibraryAnimeRequest>,
) -> AppResult<impl IntoResponse> {
    let anime = manager
        .upsert_anime(payload)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "data": anime,
    })))
}

async fn patch_anime(
    State(manager): State<LibraryManager>,
    Path(id): Path<i32>,
    Json(payload): Json<PatchLibraryAnimeRequest>,
) -> AppResult<impl IntoResponse> {
    let anime = manager
        .patch_anime(id, payload)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?
        .ok_or_else(|| AppError::NotFound(format!("Anime {} não está na biblioteca", id)))?;

    Ok(Json(json!({
        "ok": true,
        "data": anime,
    })))
}

async fn delete_anime(
    State(manager): State<LibraryManager>,
    Path(id): Path<i32>,
) -> AppResult<impl IntoResponse> {
    let deleted = manager
        .delete_anime(id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "deleted": deleted,
    })))
}

async fn save_progress(
    State(manager): State<LibraryManager>,
    Json(payload): Json<LibraryProgressRequest>,
) -> AppResult<impl IntoResponse> {
    let anime = manager
        .update_progress(payload)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "data": anime,
    })))
}
