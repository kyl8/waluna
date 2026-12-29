use std::path::Path;

use axum::{
    extract::State,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde_json::{json, Value};

use crate::{
    config::active_browser_config,
    core::CoreState,
    debug_telemetry::{global_debug_telemetry, sanitize_debug_value},
    infra::{
        external::metadata_cache,
        sources::browser_client::is_browser_available,
    },
};

pub fn debug_router(state: CoreState) -> Router {
    Router::new()
        .route("/logs", get(get_logs).delete(clear_logs))
        .route("/profiler", get(get_profiler))
        .route("/metrics", get(get_metrics))
        .route("/cache/clear", post(clear_temp_caches))
        .route("/circuit-breakers/reset", post(reset_circuit_breakers))
        .route("/report", get(export_report))
        .with_state(state)
}

async fn get_logs() -> impl IntoResponse {
    let logs = global_debug_telemetry().list_logs();
    Json(json!({
        "ok": true,
        "count": logs.len(),
        "data": logs,
    }))
}

async fn clear_logs() -> impl IntoResponse {
    global_debug_telemetry().clear_logs();
    Json(json!({ "ok": true }))
}

async fn get_profiler() -> impl IntoResponse {
    let entries = global_debug_telemetry().list_profiler();
    Json(json!({
        "ok": true,
        "count": entries.len(),
        "data": entries,
    }))
}

async fn collect_metrics_value(state: &CoreState) -> Value {
    let snapshot = crate::observability::manager().snapshot();
    let latest_res = snapshot.resources.last();
    let memory_bytes = latest_res
        .and_then(|r| r.working_set_bytes.or(r.private_bytes))
        .unwrap_or(0);
    let cpu_percent = latest_res.and_then(|r| r.cpu_percent).unwrap_or(0.0);

    let sqlite_bytes = std::fs::metadata(&state.paths.database_path)
        .map(|m| m.len())
        .unwrap_or(0);
    let cache_dir = crate::infra::cache::CacheManager::global().paths().base.clone();
    let cache_bytes = dir_size_bytes(&cache_dir.join("images"))
        + dir_size_bytes(&cache_dir.join("tmp"))
        + dir_size_bytes(&cache_dir.join("cache"));

    let cf_clearance_domains: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM cf_clearance_cache",
    )
    .fetch_one(&state.db_pool)
    .await
    .unwrap_or(0);

    let browser_cfg = active_browser_config();
    let browser_backend = if !browser_cfg.enabled {
        "none"
    } else if !browser_cfg.flaresolverr_url.trim().is_empty() {
        "flaresolverr"
    } else if !browser_cfg.cdp_url.trim().is_empty()
        || !browser_cfg.executable_path.trim().is_empty()
    {
        "cdp"
    } else {
        "none"
    };

    let (active_torrents, peers, down_bps, up_bps) = summarize_torrents().await;
    let providers = crate::infra::external::circuit_breaker::circuit_breakers().snapshot();
    let image_stats = crate::infra::image_cache::get_stats_in_pool(&state.db_pool).await;
    let metadata_stats = metadata_cache::get_stats_in_pool(&state.db_pool).await;
    let warmup = crate::infra::cache_pin::warmup_status_snapshot();

    json!({
        "version": env!("CARGO_PKG_VERSION"),
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "uptimeSec": snapshot.uptime_ms / 1000,
        "memoryBytes": memory_bytes,
        "cpuPercent": cpu_percent,
        "sqliteBytes": sqlite_bytes,
        "cacheBytes": cache_bytes,
        "cfClearanceDomains": cf_clearance_domains,
        "providers": providers,
        "cacheStats": {
            "pinnedBytes": image_stats.pinned_bytes + metadata_stats.pinned_bytes,
            "temporaryBytes": image_stats.temporary_bytes + metadata_stats.temporary_bytes,
            "imageCache": image_stats,
            "metadataCache": metadata_stats,
            "warmup": warmup,
        },
        "browser": {
            "enabled": browser_cfg.enabled,
            "available": is_browser_available(),
            "backend": browser_backend,
        },
        "torrents": {
            "active": active_torrents,
            "peers": peers,
            "downloadBps": down_bps,
            "uploadBps": up_bps,
        },
        "dataDir": state.paths.data_dir,
        "logDir": state.paths.plugin_log_dir,
    })
}

async fn get_metrics(State(state): State<CoreState>) -> impl IntoResponse {
    let data = collect_metrics_value(&state).await;
    Json(json!({ "ok": true, "data": data }))
}

async fn clear_temp_caches(State(state): State<CoreState>) -> impl IntoResponse {
    let cleared = metadata_cache::clear_temporary_metadata_in_pool(&state.db_pool)
        .await
        .unwrap_or(0);
    let (removed_images, mut freed_bytes) =
        crate::infra::image_cache::clear_temporary_images_in_pool(&state.db_pool)
            .await
            .unwrap_or((0, 0));

    let cache_dir = crate::infra::cache::CacheManager::global().paths().base.clone();
    let tmp_dir = cache_dir.join("tmp");
    if tmp_dir.exists() {
        freed_bytes += dir_size_bytes(&tmp_dir);
        let _ = tokio::fs::remove_dir_all(&tmp_dir).await;
        let _ = tokio::fs::create_dir_all(&tmp_dir).await;
    }

    Json(json!({
        "ok": true,
        "clearedEntries": cleared,
        "removedImages": removed_images,
        "freedBytes": freed_bytes,
        "pinnedPreserved": true,
    }))
}

async fn reset_circuit_breakers() -> impl IntoResponse {
    let breakers = crate::infra::external::circuit_breaker::circuit_breakers();
    breakers.reset_all();
    Json(json!({
        "ok": true,
        "providers": breakers.snapshot(),
    }))
}

async fn export_report(State(state): State<CoreState>) -> impl IntoResponse {
    let metrics = collect_metrics_value(&state).await;
    let sources: Vec<Value> = state
        .source_manager
        .list_all_sources()
        .await
        .into_iter()
        .map(|s| {
            json!({
                "id": s.id,
                "name": s.name,
                "version": s.version,
                "enabled": s.enabled,
                "status": s.status,
            })
        })
        .collect();
    let plugins: Vec<Value> = state
        .plugin_manager
        .list_plugins()
        .await
        .into_iter()
        .map(|p| {
            json!({
                "id": p.manifest.id,
                "name": p.manifest.name,
                "version": p.manifest.version,
                "enabled": p.manifest.enabled,
                "runtimeStatus": p.runtime_status,
            })
        })
        .collect();
    let all_logs = global_debug_telemetry().list_logs();
    let logs: Vec<_> = all_logs.into_iter().rev().take(100).rev().collect();
    let all_prof = global_debug_telemetry().list_profiler();
    let profiler: Vec<_> = all_prof.into_iter().rev().take(50).rev().collect();

    let raw = json!({
        "generatedAt": chrono::Utc::now().to_rfc3339(),
        "version": env!("CARGO_PKG_VERSION"),
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "metrics": metrics,
        "sources": sources,
        "plugins": plugins,
        "logs": logs,
        "profiler": profiler,
    });

    Json(sanitize_debug_value(&raw))
}

fn dir_size_bytes(dir: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    let mut total = 0u64;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            total += entry.metadata().map(|m| m.len()).unwrap_or(0);
        } else if path.is_dir() {
            total += dir_size_bytes(&path);
        }
    }
    total
}

async fn summarize_torrents() -> (usize, u64, u64, u64) {
    let Ok(client) = crate::api::handlers::torrent::get_client().await else {
        return (0, 0, 0, 0);
    };
    let list = client.list_downloads().await;
    let mut active = 0usize;
    let mut peers = 0u64;
    let mut down = 0u64;
    let mut up = 0u64;
    for t in list {
        active += 1;
        down += t.download_speed;
        up += t.upload_speed;
        peers += u64::from(t.peers);
    }
    (active, peers, down, up)
}
