use axum::{
    extract::{Path, Query, State},
    http::{header, StatusCode},
    response::IntoResponse,
    routing::{delete, get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::json;

use crate::{
    db::repositories::library::{LibraryPageKind, LibrarySort},
    error::{AppError, AppResult},
    infra::library::{
        backup::{
            ExportFormat, ImportAnilistRequest, ImportFileRequest, PreviewAnilistRequest,
            UpdateBackupConfigRequest,
        },
        types::{
            LibraryPageCursor, LibraryProgressRequest, PatchLibraryEntryRequest,
            UpsertLibraryAnimeRequest,
        },
        LibraryManager,
    },
};

pub fn library_router(manager: LibraryManager) -> Router {
    Router::new()
        .route("/", get(get_library))
        .route("/continue-watching", get(get_continue_watching))
        .route("/continue-watching/:id", delete(dismiss_continue_watching))
        .route("/history", get(get_history))
        .route("/history/:id", delete(delete_history_entry))
        .route("/favorites", get(get_favorites))
        .route("/planned", get(get_planned))
        .route("/counts", get(get_counts))
        .route("/stats", get(get_stats))
        .route("/calendar-state", post(get_calendar_state))
        .route("/page", get(get_page))
        .route("/anime", post(upsert_anime))
        .route(
            "/anime/:id",
            get(get_anime).patch(patch_anime).delete(delete_anime),
        )
        .route("/anime/:id/increment", post(increment_anime_episode))
        .route("/progress", post(save_progress))
        .route("/export", get(export_library))
        .route("/clear", delete(clear_library))
        .route("/import/anilist/preview", post(preview_anilist))
        .route("/import/anilist", post(import_anilist))
        .route("/import/file", post(import_file))
        .route(
            "/backup/config",
            get(get_backup_config).put(update_backup_config),
        )
        .route("/backup/run", post(run_backup_now))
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

async fn dismiss_continue_watching(
    State(manager): State<LibraryManager>,
    Path(id): Path<i32>,
) -> AppResult<impl IntoResponse> {
    let dismissed = manager
        .dismiss_continue_watching(id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "dismissed": dismissed,
    })))
}

async fn get_history(State(manager): State<LibraryManager>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "data": manager.history().await,
    }))
}

async fn delete_history_entry(
    State(manager): State<LibraryManager>,
    Path(id): Path<i64>,
) -> AppResult<impl IntoResponse> {
    let deleted = manager
        .delete_history_entry(id)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "deleted": deleted,
    })))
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

async fn get_stats(State(manager): State<LibraryManager>) -> AppResult<impl IntoResponse> {
    let stats = manager
        .stats()
        .await
        .map_err(|error| AppError::Internal(error.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "data": stats,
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
    if payload.releases.len() > 2500 {
        return Err(AppError::BadRequest(
            "calendar-state aceita no maximo 2500 releases".into(),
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
    limit: Option<i64>,
    search: Option<String>,
    sort: Option<String>,
    cursor_sort: Option<i64>,
    cursor_id: Option<String>,
}

async fn get_page(
    State(manager): State<LibraryManager>,
    Query(query): Query<LibraryPageQuery>,
) -> AppResult<impl IntoResponse> {
    let limit = query.limit.unwrap_or(80).clamp(1, 200);
    let search = query.search.unwrap_or_default();
    let sort = LibrarySort::parse(query.sort.as_deref());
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

    let (items, next_cursor, total) = if query.kind.eq_ignore_ascii_case("history") {
        let (items, next_cursor, total) = manager
            .history_cursor_page(cursor.as_ref(), limit, &search)
            .await
            .map_err(|error| AppError::Internal(error.to_string()))?;
        (json!(items), next_cursor, total)
    } else {
        let kind = match query.kind.trim().to_ascii_lowercase().as_str() {
            "continue" | "continue_watching" | "continue-watching" => LibraryPageKind::Continue,
            "watching" | "current" => LibraryPageKind::Watching,
            "planned" | "planning" => LibraryPageKind::Planned,
            "completed" => LibraryPageKind::Completed,
            "paused" | "on-hold" => LibraryPageKind::Paused,
            "dropped" => LibraryPageKind::Dropped,
            "favorites" => LibraryPageKind::Favorites,
            "all" => LibraryPageKind::All,
            _ => {
                return Err(AppError::BadRequest(
                    "kind inválido para /library/page".into(),
                ));
            }
        };
        let (items, next_cursor, total) = manager
            .anime_cursor_page(kind, sort, cursor.as_ref(), limit, &search)
            .await
            .map_err(|error| AppError::Internal(error.to_string()))?;
        (json!(items), next_cursor, total)
    };

    Ok(Json(json!({
        "ok": true,
        "data": {
            "kind": query.kind,
            "items": items,
            "total": total,
            "limit": limit,
            "nextCursor": next_cursor,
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
    Json(payload): Json<PatchLibraryEntryRequest>,
) -> AppResult<impl IntoResponse> {
    let anime = manager
        .patch_entry(id, payload)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?
        .ok_or_else(|| AppError::NotFound(format!("Anime {} não está na biblioteca", id)))?;

    Ok(Json(json!({
        "ok": true,
        "data": anime,
    })))
}

async fn increment_anime_episode(
    State(manager): State<LibraryManager>,
    Path(id): Path<i32>,
) -> AppResult<impl IntoResponse> {
    let anime = manager
        .increment_episode(id)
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
    let result = manager
        .scrobble_progress(payload)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;

    Ok(Json(json!({
        "ok": true,
        "scrobbled": result.scrobbled,
        "episode": result.episode,
        "status": result.status,
        "progress": result.progress,
        "entry": result.entry,
        "data": result.entry,
    })))
}

#[derive(Debug, Deserialize)]
struct ExportQuery {
    format: Option<String>,
}

async fn export_library(
    State(manager): State<LibraryManager>,
    Query(query): Query<ExportQuery>,
) -> AppResult<impl IntoResponse> {
    let format = ExportFormat::parse(query.format.as_deref())
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    let (bytes, content_type, filename) = manager
        .export(format)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;

    let disposition = format!("attachment; filename=\"{filename}\"");
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, content_type.to_string()),
            (header::CONTENT_DISPOSITION, disposition),
        ],
        bytes,
    ))
}

async fn clear_library(State(manager): State<LibraryManager>) -> AppResult<impl IntoResponse> {
    let (deleted_entries, deleted_history) = manager
        .clear_all()
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "data": {
            "deletedEntries": deleted_entries,
            "deletedHistory": deleted_history,
        },
    })))
}

async fn preview_anilist(
    State(manager): State<LibraryManager>,
    Json(payload): Json<PreviewAnilistRequest>,
) -> AppResult<impl IntoResponse> {
    let preview = manager
        .preview_anilist(&payload.username)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "data": preview,
    })))
}

async fn import_anilist(
    State(manager): State<LibraryManager>,
    Json(payload): Json<ImportAnilistRequest>,
) -> AppResult<impl IntoResponse> {
    let report = manager
        .import_anilist(payload)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "data": report,
    })))
}

async fn import_file(
    State(manager): State<LibraryManager>,
    Json(payload): Json<ImportFileRequest>,
) -> AppResult<impl IntoResponse> {
    let report = manager
        .import_file(payload)
        .await
        .map_err(|err| AppError::BadRequest(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "data": report,
    })))
}

async fn get_backup_config(State(manager): State<LibraryManager>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "data": manager.get_backup_config().await,
    }))
}

async fn update_backup_config(
    State(manager): State<LibraryManager>,
    Json(payload): Json<UpdateBackupConfigRequest>,
) -> AppResult<impl IntoResponse> {
    let updated = manager
        .update_backup_config(payload)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "data": updated,
    })))
}

async fn run_backup_now(State(manager): State<LibraryManager>) -> AppResult<impl IntoResponse> {
    let result = manager
        .run_backup(true)
        .await
        .map_err(|err| AppError::Internal(err.to_string()))?;
    Ok(Json(json!({
        "ok": true,
        "data": result,
    })))
}
