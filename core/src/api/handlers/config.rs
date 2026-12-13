use axum::{response::IntoResponse, Json};
use serde_json::json;

use crate::config::AppConfig;

use crate::infra::external::{fanarttv::FanartTvClient, tmdb::TmdbClient};

pub async fn get_config() -> impl IntoResponse {
    let config = AppConfig::active();
    Json(config.full_config_json())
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
