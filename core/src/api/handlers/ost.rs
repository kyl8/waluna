use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use serde_json::json;
use tokio::io::{AsyncReadExt, AsyncSeekExt, SeekFrom};
use tokio_util::io::ReaderStream;
use tracing::debug;

use crate::infra::ost::{
    self, AnimeTitleHints, OstManager,
};

const OST_STREAM_CHUNK_BYTES: usize = 64 * 1024;

#[derive(Debug, Deserialize)]
pub struct AnimeOstQuery {
    pub romaji: Option<String>,
    pub english: Option<String>,
    pub native: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct StreamOstQuery {
    #[serde(default)]
    pub hardsub: Option<u8>,
    #[serde(default)]
    pub raw: Option<u8>,
}

pub fn ost_router(manager: OstManager) -> Router {
    Router::new()
        .route("/anime/:anime_id", get(get_anime_ost))
        .route("/lyrics/:kid", get(get_ost_lyrics))
        .route("/stream/:kid", get(stream_ost).head(head_ost))
        .route("/cache/stats", get(get_ost_cache_stats))
        .route("/cache", axum::routing::delete(delete_ost_cache))
        .with_state(manager)
}

async fn get_ost_lyrics(
    State(manager): State<OstManager>,
    Path(kid): Path<String>,
) -> impl IntoResponse {
    if !ost::is_valid_kid(&kid) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "Invalid track identifier" })),
        )
            .into_response();
    }
    match manager.get_lyrics(&kid).await {
        Ok(lines) => Json(json!({ "ok": true, "data": lines })).into_response(),
        Err(err) => Json(json!({ "ok": true, "data": [], "warning": err })).into_response(),
    }
}

async fn get_anime_ost(
    State(manager): State<OstManager>,
    Path(anime_id): Path<i64>,
    Query(query): Query<AnimeOstQuery>,
) -> impl IntoResponse {
    let payload = manager
        .get_anime_soundtracks(
            anime_id,
            AnimeTitleHints {
                romaji: query.romaji,
                english: query.english,
                native: query.native,
            },
        )
        .await;
    Json(json!({ "ok": true, "data": payload }))
}

async fn get_ost_cache_stats(State(manager): State<OstManager>) -> impl IntoResponse {
    let stats = manager.cache_stats().await;
    Json(json!({ "ok": true, "data": stats }))
}

async fn delete_ost_cache(State(manager): State<OstManager>) -> impl IntoResponse {
    match manager.clear_cache().await {
        Ok((removed_tracks, freed_bytes)) => Json(json!({
            "ok": true,
            "data": {
                "removedTracks": removed_tracks,
                "freedBytes": freed_bytes,
            }
        }))
        .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": err.to_string() })),
        )
            .into_response(),
    }
}

async fn head_ost(
    State(manager): State<OstManager>,
    Path(kid): Path<String>,
    Query(query): Query<StreamOstQuery>,
    headers: HeaderMap,
) -> Response {
    serve_ost_stream(manager, kid, query, headers, true).await
}

async fn stream_ost(
    State(manager): State<OstManager>,
    Path(kid): Path<String>,
    Query(query): Query<StreamOstQuery>,
    headers: HeaderMap,
) -> Response {
    serve_ost_stream(manager, kid, query, headers, false).await
}

async fn serve_ost_stream(
    manager: OstManager,
    kid: String,
    query: StreamOstQuery,
    headers: HeaderMap,
    head_only: bool,
) -> Response {
    if !ost::is_valid_kid(&kid) {
        return plain_error(StatusCode::BAD_REQUEST, "Invalid track identifier");
    }

    let force_raw = query.raw.unwrap_or(0) == 1;
    let explicit_hardsub = query.hardsub.unwrap_or(0) == 1;
    let wants_hardsub = explicit_hardsub || !force_raw;

    // 1. Check completed local disk cache first (prefer karaoke hardsub when requested, else raw)
    let preferred_keys: Vec<String> = if force_raw {
        vec![kid.clone()]
    } else if explicit_hardsub {
        vec![format!("{kid}_hardsub")]
    } else {
        vec![format!("{kid}_hardsub"), kid.clone()]
    };

    for cache_key in &preferred_keys {
        if let Some(cached) = ost::get_cached_media(manager.db_pool(), cache_key).await {
            if let Ok(meta) = tokio::fs::metadata(&cached.file_path).await {
                if meta.is_file() && meta.len() > 0 {
                    let pool = manager.db_pool().clone();
                    let key_clone = cache_key.clone();
                    tokio::spawn(async move {
                        ost::touch_media_last_played(&pool, &key_clone).await;
                    });
                    return serve_disk_file_with_range(
                        &cached.file_path,
                        &cached.content_type,
                        meta.len(),
                        &headers,
                        head_only,
                    )
                    .await;
                }
            }
        }
    }

    // 2. Cache miss: verify feature toggle before touching network
    let settings = manager.settings().await;
    if !settings.enable_ost_player {
        return plain_error(StatusCode::FORBIDDEN, "OST player is disabled in Settings");
    }

    let hint = match manager.resolve_media_hint(&kid).await {
        Ok(h) => h,
        Err(err) => {
            return plain_error(StatusCode::BAD_GATEWAY, &err);
        }
    };

    let use_hardsub = wants_hardsub && hint.hardsub_file.is_some();
    let cache_key = if use_hardsub {
        format!("{kid}_hardsub")
    } else {
        kid.clone()
    };

    let (upstream_url, ext, fallback_ct) = if use_hardsub {
        (
            ost::upstream_hardsub_url(&kid),
            "mp4".to_string(),
            "video/mp4".to_string(),
        )
    } else {
        let ext = ost::file_extension_or_default(&hint.mediafile);
        let ct = ost::guess_ost_content_type(&hint.mediafile).to_string();
        (ost::upstream_media_url(&hint.mediafile), ext, ct)
    };

    // Spawn non-blocking background disk cache download (only on actual GET playback)
    if !head_only && settings.ost_cache_max_mb > 0 {
        manager.spawn_background_cache_download(
            cache_key,
            upstream_url.clone(),
            ext,
            fallback_ct.clone(),
            settings.ost_cache_max_mb,
        );
    }

    // Proxy-stream immediately forwarding the Range header so playback starts with zero wait
    let mut req = if head_only {
        manager.stream_client().head(&upstream_url)
    } else {
        manager.stream_client().get(&upstream_url)
    };
    if let Some(range) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        req = req.header(header::RANGE, range);
    }

    let upstream_res = match req.send().await {
        Ok(res) => res,
        Err(err) => {
            return plain_error(
                StatusCode::BAD_GATEWAY,
                &format!("Failed to stream from kara.moe: {err}"),
            );
        }
    };

    let status = upstream_res.status();
    if !status.is_success() && status != StatusCode::PARTIAL_CONTENT {
        return plain_error(
            StatusCode::from_u16(status.as_u16()).unwrap_or(StatusCode::BAD_GATEWAY),
            &format!("kara.moe stream returned HTTP {}", status.as_u16()),
        );
    }

    let content_type = upstream_res
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(ToOwned::to_owned)
        .unwrap_or(fallback_ct);

    let mut builder = Response::builder()
        .status(StatusCode::from_u16(status.as_u16()).unwrap_or(StatusCode::OK))
        .header(header::CONTENT_TYPE, content_type)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "public, max-age=3600")
        .header("x-ost-cache", "MISS")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Accept-Ranges, Content-Length, Content-Range, Content-Type, X-OST-Cache",
        );

    if let Some(cl) = upstream_res
        .headers()
        .get(reqwest::header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
    {
        builder = builder.header(header::CONTENT_LENGTH, cl);
    }
    if let Some(cr) = upstream_res
        .headers()
        .get(reqwest::header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
    {
        builder = builder.header(header::CONTENT_RANGE, cr);
    }

    if head_only {
        return builder.body(Body::empty()).unwrap();
    }

    let body = Body::from_stream(upstream_res.bytes_stream());
    builder.body(body).unwrap()
}

async fn serve_disk_file_with_range(
    file_path: &str,
    content_type: &str,
    file_size: u64,
    headers: &HeaderMap,
    head_only: bool,
) -> Response {
    let range_header = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok());

    let (start, end, status) = match range_header {
        Some(value) => match ost::parse_byte_range(value, file_size) {
            Some((start, end)) => (start, end, StatusCode::PARTIAL_CONTENT),
            None => {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header(header::CONTENT_RANGE, format!("bytes */{file_size}"))
                    .body(Body::from("range not satisfiable"))
                    .unwrap();
            }
        },
        None => (0, file_size.saturating_sub(1), StatusCode::OK),
    };

    let content_length = end.saturating_sub(start).saturating_add(1);

    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, content_length.to_string())
        .header(header::CACHE_CONTROL, "public, max-age=86400")
        .header("x-ost-cache", "HIT")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Accept-Ranges, Content-Length, Content-Range, Content-Type, X-OST-Cache",
        );

    if status == StatusCode::PARTIAL_CONTENT {
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{end}/{file_size}"),
        );
    }

    if head_only {
        return builder.body(Body::empty()).unwrap();
    }

    let mut file = match tokio::fs::File::open(file_path).await {
        Ok(f) => f,
        Err(err) => {
            return plain_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to open cached OST file: {err}"),
            );
        }
    };

    if start > 0 {
        if let Err(err) = file.seek(SeekFrom::Start(start)).await {
            return plain_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("Failed to seek cached OST file: {err}"),
            );
        }
    }

    debug!(file_path, start, end, file_size, "Serving cached OST from disk");
    let stream = ReaderStream::with_capacity(file.take(content_length), OST_STREAM_CHUNK_BYTES);
    builder.body(Body::from_stream(stream)).unwrap()
}

fn plain_error(status: StatusCode, msg: &str) -> Response {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(Body::from(msg.to_string()))
        .unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use sqlx::sqlite::SqlitePoolOptions;
    use tower::ServiceExt;

    #[tokio::test]
    async fn disk_cached_ost_serves_206_partial_content_offline() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        crate::db::run_migrations(&pool).await.unwrap();

        let n: u64 = rand::random();
        let temp_dir = std::env::temp_dir().join(format!("waluna_ost_http_{n:016x}"));
        let ost_dir = ost::ost_cache_dir(&temp_dir);
        tokio::fs::create_dir_all(&ost_dir).await.unwrap();

        let sample_bytes: Vec<u8> = (0..1000).map(|i| (i % 251) as u8).collect();
        let part = ost_dir.join("test-kid-1.part");
        let final_p = ost_dir.join("test-kid-1.mp4");
        tokio::fs::write(&part, &sample_bytes).await.unwrap();
        ost::cache::commit_cached_media(
            &pool,
            "test-kid-1",
            &part,
            &final_p,
            "video/mp4",
            sample_bytes.len() as u64,
            500,
        )
        .await
        .unwrap();

        let mgr = OstManager::new(pool, temp_dir.clone());
        let app = ost_router(mgr);

        let req = Request::builder()
            .method("GET")
            .uri("/stream/test-kid-1")
            .header(header::RANGE, "bytes=100-199")
            .body(Body::empty())
            .unwrap();

        let resp = app.oneshot(req).await.unwrap();
        assert_eq!(resp.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(
            resp.headers().get("x-ost-cache").and_then(|v| v.to_str().ok()),
            Some("HIT")
        );
        assert_eq!(
            resp.headers()
                .get(header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok()),
            Some("bytes 100-199/1000")
        );
        let body = resp.into_body().collect().await.unwrap().to_bytes();
        assert_eq!(body.as_ref(), &sample_bytes[100..200]);

        let _ = tokio::fs::remove_dir_all(&temp_dir).await;
    }
}
