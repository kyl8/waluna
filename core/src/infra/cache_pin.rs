use std::collections::HashSet;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;
use sqlx::SqlitePool;
use tracing::{debug, info, warn};

use crate::db;
use crate::infra::external::circuit_breaker::circuit_breakers;
use crate::infra::external::metadata_cache;
use crate::infra::image_cache;

const WARMUP_STEP_DELAY: Duration = Duration::from_millis(2500);

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WarmupStatus {
    pub running: bool,
    pub paused_by_circuit_breaker: bool,
    pub total: usize,
    pub completed: usize,
    pub failed: usize,
    pub current_title: Option<String>,
    pub last_finished_at: Option<i64>,
}

static WARMUP_STATUS: OnceLock<Mutex<WarmupStatus>> = OnceLock::new();

fn status_lock() -> &'static Mutex<WarmupStatus> {
    WARMUP_STATUS.get_or_init(|| Mutex::new(WarmupStatus::default()))
}

pub fn warmup_status_snapshot() -> WarmupStatus {
    status_lock()
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .clone()
}

/// Collects every `anilist_id` referenced across ALL profiles in:
/// - `library_entries` (Library + Favorites)
/// - `library_items` (legacy table)
/// - `watch_history` / `watch_progress`
/// - `profiles.top_favorites_json` (Top 5)
pub async fn collect_all_referenced_anilist_ids(pool: &SqlitePool) -> HashSet<i64> {
    let mut ids = HashSet::new();

    for sql in [
        "SELECT DISTINCT anilist_id FROM library_entries WHERE anilist_id > 0",
        "SELECT DISTINCT anilist_id FROM library_items WHERE anilist_id > 0",
        "SELECT DISTINCT anilist_id FROM watch_history WHERE anilist_id > 0",
        "SELECT DISTINCT anilist_id FROM watch_progress WHERE anilist_id > 0",
    ] {
        if let Ok(rows) = sqlx::query_scalar::<_, i64>(sql).fetch_all(pool).await {
            ids.extend(rows);
        }
    }

    if let Ok(rows) =
        sqlx::query_scalar::<_, String>("SELECT top_favorites_json FROM profiles")
            .fetch_all(pool)
            .await
    {
        for raw in rows {
            if let Ok(Value::Array(items)) = serde_json::from_str::<Value>(&raw) {
                for item in items {
                    if let Some(id) = item
                        .as_i64()
                        .or_else(|| item.get("anilistId").and_then(Value::as_i64))
                        .or_else(|| item.get("id").and_then(Value::as_i64))
                    {
                        if id > 0 {
                            ids.insert(id);
                        }
                    }
                }
            }
        }
    }

    ids
}

/// Collects known artwork URLs (cover, banner, logo) for an anime from local DB + cached detail.
pub async fn collect_artwork_urls_for_anime(pool: &SqlitePool, anilist_id: i64) -> Vec<String> {
    let mut urls = Vec::new();
    let mut push = |url: Option<String>| {
        if let Some(u) = url {
            let trimmed = u.trim();
            if (trimmed.starts_with("https://") || trimmed.starts_with("http://"))
                && !urls.iter().any(|existing| existing == trimmed)
            {
                urls.push(trimmed.to_string());
            }
        }
    };

    if let Ok(rows) = sqlx::query_as::<_, (Option<String>, Option<String>)>(
        "SELECT cover_url, banner_url FROM library_entries WHERE anilist_id = ?",
    )
    .bind(anilist_id)
    .fetch_all(pool)
    .await
    {
        for (cover, banner) in rows {
            push(cover);
            push(banner);
        }
    }

    if let Ok(rows) = sqlx::query_scalar::<_, String>(
        "SELECT payload_json FROM metadata_cache WHERE anilist_id = ? AND kind = 'anime_detail'",
    )
    .bind(anilist_id)
    .fetch_all(pool)
    .await
    {
        for raw in rows {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                let data = val.get("data").unwrap_or(&val);
                if let Some(art) = data.get("artwork") {
                    for key in ["cover", "coverLarge", "poster", "banner", "logo", "fanartNoLogo"] {
                        push(art.get(key).and_then(Value::as_str).map(ToOwned::to_owned));
                    }
                }
                if let Some(media) = val.get("media") {
                    push(
                        media
                            .get("coverImage")
                            .and_then(|c| c.get("extraLarge").or_else(|| c.get("large")))
                            .and_then(Value::as_str)
                            .map(ToOwned::to_owned),
                    );
                    push(
                        media
                            .get("bannerImage")
                            .and_then(Value::as_str)
                            .map(ToOwned::to_owned),
                    );
                }
            }
        }
    }

    urls
}

/// Checks whether `anilist_id` is still referenced by ANY profile; updates `pinned` accordingly
/// in both `metadata_cache` and `image_cache`.
pub async fn sync_pin_for_anime_in_pool(pool: &SqlitePool, anilist_id: i64) {
    if anilist_id <= 0 {
        return;
    }
    let referenced = collect_all_referenced_anilist_ids(pool)
        .await
        .contains(&anilist_id);
    let urls = collect_artwork_urls_for_anime(pool, anilist_id).await;
    if let Err(err) =
        metadata_cache::set_pinned_for_anilist_in_pool(pool, anilist_id, referenced).await
    {
        debug!(anilist_id, %err, "metadata pin sync failed");
    }
    if let Err(err) =
        image_cache::set_pinned_for_anilist_in_pool(pool, anilist_id, &urls, referenced).await
    {
        debug!(anilist_id, %err, "image pin sync failed");
    }
}

pub fn spawn_sync_pin_for_anime(anilist_id: i64) {
    if anilist_id <= 0 {
        return;
    }
    tokio::spawn(async move {
        if let Some(pool) = db::get_global_pool() {
            sync_pin_for_anime_in_pool(pool, anilist_id).await;
        }
    });
}

/// Reconciles pinned flags across ALL entries in `metadata_cache` and `image_cache`.
pub async fn reconcile_all_pins_in_pool(pool: &SqlitePool) -> usize {
    let referenced = collect_all_referenced_anilist_ids(pool).await;
    for &aid in &referenced {
        let urls = collect_artwork_urls_for_anime(pool, aid).await;
        let _ = metadata_cache::set_pinned_for_anilist_in_pool(pool, aid, true).await;
        let _ = image_cache::set_pinned_for_anilist_in_pool(pool, aid, &urls, true).await;
    }
    referenced.len()
}

/// Starts a gentle background warm-up pass (at most 1 anime every 2.5s, pausing automatically if
/// any external provider circuit breaker is open). Safe to call multiple times: if already running,
/// returns the current status without spawning duplicate work.
pub fn trigger_library_warmup(pool: SqlitePool) -> WarmupStatus {
    {
        let mut status = status_lock().lock().unwrap_or_else(|p| p.into_inner());
        if status.running {
            return status.clone();
        }
        status.running = true;
        status.paused_by_circuit_breaker = false;
        status.completed = 0;
        status.failed = 0;
        status.current_title = None;
    }

    tokio::spawn(async move {
        run_library_warmup_pass(&pool).await;
    });

    warmup_status_snapshot()
}

/// Periodic background worker spawned at core startup: waits 45s after boot, then gently warms up
/// any incomplete pinned library entries once per startup and every 6 hours.
pub fn spawn_background_warmup_worker(pool: SqlitePool) {
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(45)).await;
        loop {
            if !circuit_breakers().any_open() {
                let _ = trigger_library_warmup(pool.clone());
            }
            tokio::time::sleep(Duration::from_secs(6 * 60 * 60)).await;
        }
    });
}

async fn run_library_warmup_pass(pool: &SqlitePool) {
    let pinned_count = reconcile_all_pins_in_pool(pool).await;
    let ids: Vec<i64> = collect_all_referenced_anilist_ids(pool)
        .await
        .into_iter()
        .collect();

    // Determine which entries are still missing either merged metadata or cached cover image
    let mut incomplete = Vec::new();
    for aid in ids {
        let merged_key = metadata_cache::merged_anime_cache_key(aid as i32, "pt-BR");
        let has_meta = metadata_cache::read_stale_in_pool(pool, &merged_key, None)
            .await
            .is_some();
        let urls = collect_artwork_urls_for_anime(pool, aid).await;
        let mut missing_art = urls.is_empty();
        if !missing_art {
            for u in urls.iter().take(2) {
                let hash = image_cache::url_sha256(u);
                if image_cache::lookup_record_in_pool(pool, &hash)
                    .await
                    .is_none()
                {
                    missing_art = true;
                    break;
                }
            }
        }
        if !has_meta || missing_art {
            incomplete.push(aid);
        }
    }

    {
        let mut status = status_lock().lock().unwrap_or_else(|p| p.into_inner());
        status.total = incomplete.len();
    }

    info!(
        pinned_count,
        incomplete = incomplete.len(),
        "Starting gentle offline library cache warm-up"
    );

    for aid in incomplete {
        if circuit_breakers().any_open() {
            warn!("Pausing library warm-up: an external provider circuit breaker is open");
            let mut status = status_lock().lock().unwrap_or_else(|p| p.into_inner());
            status.paused_by_circuit_breaker = true;
            status.running = false;
            status.current_title = None;
            return;
        }

        let title: Option<String> = sqlx::query_scalar(
            "SELECT title FROM library_entries WHERE anilist_id = ? LIMIT 1",
        )
        .bind(aid)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten();

        {
            let mut status = status_lock().lock().unwrap_or_else(|p| p.into_inner());
            status.current_title = title.clone();
        }

        let ok = warm_single_anime(pool, aid).await;
        {
            let mut status = status_lock().lock().unwrap_or_else(|p| p.into_inner());
            status.completed += 1;
            if !ok {
                status.failed += 1;
            }
        }

        tokio::time::sleep(WARMUP_STEP_DELAY).await;
    }

    let mut status = status_lock().lock().unwrap_or_else(|p| p.into_inner());
    status.running = false;
    status.current_title = None;
    status.last_finished_at = Some(chrono::Utc::now().timestamp());
    info!(
        completed = status.completed,
        failed = status.failed,
        "Offline library cache warm-up pass completed"
    );
}

async fn warm_single_anime(pool: &SqlitePool, anilist_id: i64) -> bool {
    let aid32 = anilist_id as i32;
    let merged_key = metadata_cache::merged_anime_cache_key(aid32, "pt-BR");

    if metadata_cache::read_fresh_in_pool(pool, &merged_key)
        .await
        .is_none()
    {
        let client = crate::infra::external::anilist::AnilistClient::new().await;
        if let Ok(Some(raw_json)) = client
            .fetch_full_media_with_policy(
                aid32,
                crate::infra::external::metadata_cache::CachePolicy::UseCache,
            )
            .await
        {
            if let Some(detail) = crate::domain::adapters::anilist::to_anime_detail(&raw_json) {
                let enriched = crate::domain::enrichment::enricher::enrich_detail_locale(
                    detail,
                    "pt-BR",
                    crate::infra::external::metadata_cache::CachePolicy::UseCache,
                )
                .await;
                let response = crate::domain::models::AnimeDetailResponse {
                    ok: true,
                    cached: false,
                    data: enriched,
                    source: crate::domain::models::ResponseSource {
                        primary: "anilist".to_string(),
                        strategy: "warmup".to_string(),
                    },
                };
                let ttls = metadata_cache::MetadataCacheTtls::load();
                metadata_cache::set(&merged_key, &response, ttls.merged).await;
            }
        }
    }

    // Pin metadata + download and pin cover/banner/logo into disk image_cache
    let _ = metadata_cache::set_pinned_for_anilist_in_pool(pool, anilist_id, true).await;
    let urls = collect_artwork_urls_for_anime(pool, anilist_id).await;
    let mut all_ok = true;
    for url in urls.into_iter().take(4) {
        if circuit_breakers().any_open() {
            break;
        }
        if let Err(err) = image_cache::ensure_image_cached(&url, Some(anilist_id), true).await {
            debug!(anilist_id, %url, %err, "warm-up image preload failed");
            all_ok = false;
        }
    }
    all_ok
}
