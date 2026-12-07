use std::collections::HashSet;

use axum::{extract::Json as ExtractJson, response::IntoResponse, Json};
use serde_json::json;

use crate::infra::cache::{CacheCleanupRequest, CacheManager};

pub async fn get_cache_debug() -> impl IntoResponse {
    let cache = CacheManager::global();
    let torrents = super::torrent::try_list_all_torrents().await;
    let active = torrents.iter().filter(|torrent| !torrent.finished).count();
    let complete = torrents.iter().filter(|torrent| torrent.finished).count();

    Json(json!({
        "ok": true,
        "cache": cache.debug_report(active, complete),
    }))
}

pub async fn cleanup_cache(body: Option<ExtractJson<CacheCleanupRequest>>) -> impl IntoResponse {
    let cache = CacheManager::global();
    let options = body.map(|ExtractJson(value)| value).unwrap_or_default();

    let active_torrents = super::torrent::try_list_all_torrents()
        .await
        .into_iter()
        .map(|torrent| torrent.download_id)
        .collect::<HashSet<_>>();
    let active_hls = HashSet::new();
    let report = cache.cleanup(&options, &active_torrents, &active_hls);

    Json(json!({
        "ok": true,
        "cleanup": report,
    }))
}
