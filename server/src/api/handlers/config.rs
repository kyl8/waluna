use axum::{http::StatusCode, response::IntoResponse, Json};
use serde_json::{json, Value};

use crate::config::{get_default_subtitle_template, AppConfig};
use reqwest::Client;
use std::time::Duration;

use crate::infra::external::{fanarttv::FanartTvClient, tmdb::TmdbClient};

pub async fn get_config() -> impl IntoResponse {
    let config = AppConfig::active();
    Json(config.full_config_json())
}

pub async fn get_subtitles_config() -> impl IntoResponse {
    let config = AppConfig::active();
    Json(json!({
        "ok": true,
        "data": config.libass_config_json()
    }))
}

pub async fn get_media_config() -> impl IntoResponse {
    let config = AppConfig::active();
    Json(json!({
        "ok": true,
        "data": config.media_config_json()
    }))
}

pub async fn get_cache_config() -> impl IntoResponse {
    let config = AppConfig::active();
    Json(json!({
        "ok": true,
        "data": config.cache_config_json()
    }))
}

pub async fn get_subtitle_template() -> impl IntoResponse {
    let template = get_default_subtitle_template();

    (
        StatusCode::OK,
        [("Content-Type", "text/plain; charset=utf-8")],
        template,
    )
}

pub async fn init_cache() -> impl IntoResponse {
    let config = AppConfig::active();

    match config.init_cache_dirs() {
        Ok(_) => Json(json!({
            "ok": true,
            "message": "Cache directories initialized successfully",
            "paths": {
                "downloads": config.cache.downloads_dir,
                "hls": config.cache.hls_dir,
                "subtitles": config.cache.subtitles_dir,
            }
        }))
        .into_response(),
        Err(e) => Json(json!({
            "ok": false,
            "error": format!("Failed to initialize cache directories: {}", e)
        }))
        .into_response(),
    }
}

pub async fn health_check() -> impl IntoResponse {
    let config = AppConfig::active();

    Json(json!({
        "ok": true,
        "message": "Waluna Backend v2 is running",
        "version": "2.0.0",
        "server": {
            "host": config.server.host,
            "port": config.server.port
        },
        "features": {
            "anime_search": true,
            "torrent_downloads": true,
            "hls_streaming": true,
            "subtitle_extraction": true,
            "multiple_sources": true
        }
    }))
}

pub async fn get_api_key_status() -> impl IntoResponse {
    let tmdb = TmdbClient::new().await;
    let fanarttv = FanartTvClient::new().await;

    Json(json!({
        "ok": true,
        "data": {
            "tmdb": tmdb.is_enabled(),
            "fanartTv": fanarttv.is_enabled(),
        }
    }))
}

pub async fn test_api_key(Json(payload): Json<Value>) -> impl IntoResponse {
    let provider = payload
        .get("provider")
        .and_then(Value::as_str)
        .unwrap_or("");
    let key = payload.get("key").and_then(Value::as_str).unwrap_or("");

    if provider.is_empty() || key.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "provider and key required" })),
        );
    }

    let client = Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .unwrap_or_else(|_| Client::new());

    let trimmed_key = key.trim();
    let request = match provider.to_ascii_lowercase().as_str() {
        "tmdb" => {
            let req = client.get("https://api.themoviedb.org/3/configuration");
            if trimmed_key.split('.').count() == 3 && trimmed_key.len() > 60 {
                req.bearer_auth(trimmed_key)
            } else {
                req.query(&[("api_key", trimmed_key)])
            }
        }
        "fanarttv" | "fanart" => client
            .get("https://webservice.fanart.tv/v3/movies/550")
            .query(&[("api_key", trimmed_key)]),
        other => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "ok": false, "error": format!("unknown provider {}", other) })),
            );
        }
    };

    match request.send().await {
        Ok(resp) => {
            let status = resp.status().as_u16();
            (
                StatusCode::OK,
                Json(json!({
                    "ok": resp.status().is_success(),
                    "status": status,
                })),
            )
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({
                "ok": false,
                "error": "provider connection failed",
                "kind": if err.is_timeout() { "timeout" } else { "network" }
            })),
        ),
    }
}
