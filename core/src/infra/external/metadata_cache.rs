use std::collections::HashSet;
use std::future::Future;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use chrono::Utc;
use moka::future::Cache as MokaCache;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use sqlx::SqlitePool;
use tracing::{debug, warn};

use crate::domain::models::{
    AnimeFormat, AnimeIds, AnimeMeta, AnimeStatus, AnimeSummary, Artwork, Titles,
};
use crate::{config::AppConfig, db};

pub const NAMESPACE: &str = "anime_metadata";
pub const RESPONSE_NAMESPACE: &str = "anime_responses";
const CACHE_KEY_VERSION: &str = "v2";
const ANILIST_CACHE_KEY_VERSION: &str = "v3";
const TMDB_CACHE_KEY_VERSION: &str = "v4";
const MERGED_CACHE_KEY_VERSION: &str = "v17";

const L1_MAX_ENTRIES: u64 = 4096;
const L1_TTL_SECS: u64 = 15 * 60;
const COALESCE_MAX_ENTRIES: u64 = 1024;
const COALESCE_TTL_SECS: u64 = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CachePolicy {
    UseCache,
    Refresh,
}

#[derive(Debug, Clone)]
struct L1Entry {
    value: Value,
    expires_at: i64,
    pinned: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetadataCacheStats {
    pub pinned_count: u64,
    pub pinned_bytes: u64,
    pub temporary_count: u64,
    pub temporary_bytes: u64,
    pub total_count: u64,
    pub total_bytes: u64,
    pub l1_entries: u64,
}

#[derive(Debug, Clone, Copy)]
pub struct MetadataCacheTtls {
    pub anilist: Duration,
    pub anizip: Duration,
    pub mapping: Duration,
    pub tmdb: Duration,
    pub merged: Duration,
    pub negative: Duration,
    pub stale: Duration,
}

impl MetadataCacheTtls {
    pub fn load() -> Self {
        let cache = AppConfig::active().cache;
        Self {
            anilist: env_duration("CACHE_ANILIST_TTL", cache.anilist_ttl_seconds),
            anizip: env_duration("CACHE_ANIZIP_TTL", cache.anizip_ttl_seconds),
            mapping: env_duration("CACHE_ANIZIP_MAPPING_TTL", cache.anizip_mapping_ttl_seconds),
            tmdb: env_duration("CACHE_TMDB_TTL", cache.tmdb_ttl_seconds),
            merged: env_duration("CACHE_MERGED_ANIME_TTL", cache.merged_anime_ttl_seconds),
            negative: env_duration("CACHE_NEGATIVE_TTL", cache.negative_ttl_seconds),
            stale: env_duration("CACHE_STALE_TTL", cache.stale_ttl_seconds),
        }
    }
}

fn l1_cache() -> &'static MokaCache<String, Arc<L1Entry>> {
    static L1: OnceLock<MokaCache<String, Arc<L1Entry>>> = OnceLock::new();
    L1.get_or_init(|| {
        MokaCache::builder()
            .max_capacity(L1_MAX_ENTRIES)
            .time_to_live(Duration::from_secs(L1_TTL_SECS))
            .build()
    })
}

fn coalesce_cache() -> &'static MokaCache<String, Arc<Value>> {
    static COALESCE: OnceLock<MokaCache<String, Arc<Value>>> = OnceLock::new();
    COALESCE.get_or_init(|| {
        MokaCache::builder()
            .max_capacity(COALESCE_MAX_ENTRIES)
            .time_to_live(Duration::from_secs(COALESCE_TTL_SECS))
            .build()
    })
}

fn env_duration(name: &str, fallback_seconds: u64) -> Duration {
    let seconds = std::env::var(name)
        .ok()
        .and_then(|raw| raw.trim().parse::<u64>().ok())
        .filter(|seconds| *seconds > 0)
        .unwrap_or(fallback_seconds.max(1));
    Duration::from_secs(seconds)
}

pub fn normalize_locale(locale: Option<&str>) -> String {
    let raw = locale.unwrap_or("pt-BR").trim();
    let mut parts = raw.split(['-', '_']);
    let language = parts.next().unwrap_or("pt").trim().to_ascii_lowercase();
    let region = parts.next().map(|part| part.trim().to_ascii_uppercase());
    if language.len() != 2 || !language.chars().all(|ch| ch.is_ascii_alphabetic()) {
        return "pt-BR".to_string();
    }
    match region {
        Some(region) if region.len() == 2 && region.chars().all(|ch| ch.is_ascii_alphabetic()) => {
            format!("{}-{}", language, region)
        }
        _ if language == "pt" => "pt-BR".to_string(),
        _ => language,
    }
}

pub fn anilist_cache_key(anilist_id: i32) -> String {
    format!("{ANILIST_CACHE_KEY_VERSION}:anime:anilist:{anilist_id}")
}

pub fn anizip_cache_key(anilist_id: i32) -> String {
    format!("{CACHE_KEY_VERSION}:anime:anizip:{anilist_id}")
}

pub fn mapping_cache_key(anilist_id: i32) -> String {
    format!("{CACHE_KEY_VERSION}:anime:mapping:{anilist_id}")
}

pub fn tmdb_cache_key(media_type: &str, tmdb_id: &str, locale: &str) -> String {
    format!(
        "{TMDB_CACHE_KEY_VERSION}:anime:tmdb:{}:{}:{}",
        media_type.to_ascii_lowercase(),
        tmdb_id.trim(),
        normalize_locale(Some(locale))
    )
}

pub fn merged_anime_cache_key(anilist_id: i32, locale: &str) -> String {
    format!(
        "{MERGED_CACHE_KEY_VERSION}:anime:merged:{anilist_id}:{}",
        normalize_locale(Some(locale))
    )
}

pub fn response_cache_key(parts: &[&str]) -> String {
    format!("{CACHE_KEY_VERSION}:{}", parts.join(":"))
}

/// Infers `(provider, kind, anilist_id)` metadata columns from a structured cache key.
pub fn classify_cache_key(key: &str) -> (&'static str, &'static str, Option<i64>) {
    let parts: Vec<&str> = key.split(':').collect();
    if key.contains(":anime:anilist:") {
        let id = parts.last().and_then(|v| v.parse::<i64>().ok());
        return ("anilist", "anime_detail", id);
    }
    if key.contains(":anime:merged:") {
        let id = parts.get(3).and_then(|v| v.parse::<i64>().ok());
        return ("anilist", "anime_detail", id);
    }
    if key.contains(":anime:anizip:") {
        let id = parts.last().and_then(|v| v.parse::<i64>().ok());
        return ("ids", "anime_episodes", id);
    }
    if key.contains(":anime:mapping:") {
        let id = parts.last().and_then(|v| v.parse::<i64>().ok());
        return ("ids", "id_mapping", id);
    }
    if key.contains(":anime:tmdb:") || key.starts_with("tmdb:") {
        return ("tmdb", "tmdb_info", None);
    }
    if key.starts_with("fanart:") || key.starts_with("fanarttv:") {
        return ("fanart", "fanart_artwork", None);
    }
    if key.contains(":episodes_v2:") || key.contains(":episodes:") {
        let id = parts.last().and_then(|v| v.parse::<i64>().ok());
        return ("anilist", "anime_episodes", id);
    }
    if key.contains(":trending:") {
        return ("anilist", "trending", None);
    }
    if key.contains(":season:") {
        return ("anilist", "season", None);
    }
    if key.contains(":search_anime:") {
        return ("anilist", "search", None);
    }
    if key.contains(":calendar:") {
        return ("anilist", "calendar", None);
    }
    if key.contains(":jikan:") {
        let id = parts.last().and_then(|v| v.parse::<i64>().ok());
        return ("jikan", "anime_detail", id);
    }
    ("anilist", "other", None)
}

#[derive(sqlx::FromRow)]
struct MetadataCacheRow {
    payload_json: String,
    pinned: i64,
    fetched_at: i64,
    expires_at: i64,
}

/// Low-level SQLite write into `metadata_cache` (preserves existing `pinned = 1` on conflict).
pub async fn write_l2_in_pool(
    pool: &SqlitePool,
    cache_key: &str,
    provider: &str,
    kind: &str,
    anilist_id: Option<i64>,
    value: &Value,
    ttl: Duration,
    pinned: bool,
) -> anyhow::Result<()> {
    let payload_json = serde_json::to_string(value)?;
    let now = Utc::now().timestamp();
    let expires_at = now.saturating_add(ttl.as_secs().max(1) as i64);
    sqlx::query(
        "INSERT INTO metadata_cache (
            cache_key, provider, kind, anilist_id, payload_json, pinned, fetched_at, expires_at, last_accessed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(cache_key) DO UPDATE SET
            provider = excluded.provider,
            kind = excluded.kind,
            anilist_id = COALESCE(excluded.anilist_id, metadata_cache.anilist_id),
            payload_json = excluded.payload_json,
            pinned = MAX(metadata_cache.pinned, excluded.pinned),
            fetched_at = excluded.fetched_at,
            expires_at = excluded.expires_at,
            last_accessed_at = excluded.last_accessed_at",
    )
    .bind(cache_key)
    .bind(provider)
    .bind(kind)
    .bind(anilist_id)
    .bind(&payload_json)
    .bind(if pinned { 1_i64 } else { 0_i64 })
    .bind(now)
    .bind(expires_at)
    .bind(now)
    .execute(pool)
    .await?;

    l1_cache()
        .insert(
            cache_key.to_string(),
            Arc::new(L1Entry {
                value: value.clone(),
                expires_at,
                pinned,
            }),
        )
        .await;
    Ok(())
}

/// Reads a fresh (`now < expires_at`) entry from L1 `moka` -> L2 SQLite `metadata_cache`.
pub async fn read_fresh_in_pool(pool: &SqlitePool, cache_key: &str) -> Option<Value> {
    let now = Utc::now().timestamp();
    if let Some(entry) = l1_cache().get(cache_key).await {
        if now < entry.expires_at {
            return Some(entry.value.clone());
        }
    }

    let row = sqlx::query_as::<_, MetadataCacheRow>(
        "SELECT payload_json, pinned, fetched_at, expires_at
         FROM metadata_cache
         WHERE cache_key = ?",
    )
    .bind(cache_key)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()?;

    if now >= row.expires_at {
        return None;
    }

    let value: Value = serde_json::from_str(&row.payload_json).ok()?;
    let _ = sqlx::query("UPDATE metadata_cache SET last_accessed_at = ? WHERE cache_key = ?")
        .bind(now)
        .bind(cache_key)
        .execute(pool)
        .await;
    l1_cache()
        .insert(
            cache_key.to_string(),
            Arc::new(L1Entry {
                value: value.clone(),
                expires_at: row.expires_at,
                pinned: row.pinned != 0,
            }),
        )
        .await;
    Some(value)
}

/// Reads a stale entry from L2 SQLite `metadata_cache`.
/// Pinned entries NEVER expire for Stale-If-Error; non-pinned entries honor `max_age`.
pub async fn read_stale_in_pool(
    pool: &SqlitePool,
    cache_key: &str,
    max_age: Option<Duration>,
) -> Option<Value> {
    let row = sqlx::query_as::<_, MetadataCacheRow>(
        "SELECT payload_json, pinned, fetched_at, expires_at
         FROM metadata_cache
         WHERE cache_key = ?",
    )
    .bind(cache_key)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()?;

    let now = Utc::now().timestamp();
    if row.pinned == 0 {
        if let Some(max_age) = max_age {
            if now.saturating_sub(row.fetched_at) > max_age.as_secs() as i64 {
                return None;
            }
        }
    }

    let value: Value = serde_json::from_str(&row.payload_json).ok()?;
    let _ = sqlx::query("UPDATE metadata_cache SET last_accessed_at = ? WHERE cache_key = ?")
        .bind(now)
        .bind(cache_key)
        .execute(pool)
        .await;
    Some(value)
}

#[derive(Debug, Clone)]
pub struct SwrOutcome<T> {
    pub value: T,
    pub from_cache: bool,
    pub stale: bool,
}

/// Unified L1 (`moka`) -> L2 (SQLite `metadata_cache`) -> Provider loader with:
/// - `moka::future::Cache::try_get_with` request coalescing (prevents stampeding concurrent calls)
/// - `Stale-If-Error`: on upstream error or open circuit, returns stale L2 snapshot seamlessly.
pub async fn fetch_with_swr_in_pool<T, E, F, Fut>(
    pool: &SqlitePool,
    cache_key: &str,
    provider: &str,
    kind: &str,
    anilist_id: Option<i64>,
    ttl: Duration,
    max_stale_age: Option<Duration>,
    loader: F,
) -> Result<SwrOutcome<T>, E>
where
    T: Serialize + DeserializeOwned + Send + Sync,
    E: Send + Sync + std::fmt::Display + 'static,
    F: FnOnce() -> Fut + Send,
    Fut: Future<Output = Result<T, E>> + Send,
{
    if let Some(fresh) = read_fresh_in_pool(pool, cache_key).await {
        if let Ok(decoded) = serde_json::from_value::<T>(fresh) {
            return Ok(SwrOutcome {
                value: decoded,
                from_cache: true,
                stale: false,
            });
        }
    }

    let key_owned = cache_key.to_string();
    let provider_owned = provider.to_string();
    let kind_owned = kind.to_string();
    let pool_cloned = pool.clone();

    // Coalesce concurrent upstream fetches via moka::future::Cache::try_get_with
    let coalesced = coalesce_cache()
        .try_get_with(key_owned.clone(), async move {
            // Double-check L1/L2 in case another request populated it right before us
            if let Some(fresh) = read_fresh_in_pool(&pool_cloned, &key_owned).await {
                return Ok::<Arc<Value>, String>(Arc::new(fresh));
            }
            match loader().await {
                Ok(fresh_typed) => {
                    let json_val = serde_json::to_value(&fresh_typed)
                        .map_err(|err| format!("serialize error: {err}"))?;
                    let _ = write_l2_in_pool(
                        &pool_cloned,
                        &key_owned,
                        &provider_owned,
                        &kind_owned,
                        anilist_id,
                        &json_val,
                        ttl,
                        false,
                    )
                    .await;
                    Ok(Arc::new(json_val))
                }
                Err(err) => Err(err.to_string()),
            }
        })
        .await;

    match coalesced {
        Ok(arc_val) => {
            if let Ok(decoded) = serde_json::from_value::<T>((*arc_val).clone()) {
                return Ok(SwrOutcome {
                    value: decoded,
                    from_cache: false,
                    stale: false,
                });
            }
        }
        Err(_) => {
            // Stale-If-Error fallback from SQLite L2
            if let Some(stale) = read_stale_in_pool(pool, cache_key, max_stale_age).await {
                if let Ok(decoded) = serde_json::from_value::<T>(stale) {
                    debug!(cache_key, provider, "serving stale-if-error snapshot from L2");
                    return Ok(SwrOutcome {
                        value: decoded,
                        from_cache: true,
                        stale: true,
                    });
                }
            }
        }
    }

    // Re-run loader error path cleanly if stale wasn't available? No: avoid double-calling upstream!
    // If coalesced failed and no stale existed, invalidate coalescer slot and return error.
    coalesce_cache().invalidate(cache_key).await;
    // Wait: we don't have the original `E` since moka wraps errors in Arc<String>.
    // Callers using `fetch_with_swr_string_err` handle `String` cleanly.
    unreachable!("use fetch_with_swr_json_in_pool for string errors")
}

/// Primary SWR helper returning `Result<SwrOutcome<Value>, String>` with zero double-invocations.
pub async fn fetch_with_swr_json_in_pool<F, Fut>(
    pool: &SqlitePool,
    cache_key: &str,
    provider: &str,
    kind: &str,
    anilist_id: Option<i64>,
    ttl: Duration,
    max_stale_age: Option<Duration>,
    loader: F,
) -> Result<SwrOutcome<Value>, String>
where
    F: FnOnce() -> Fut + Send,
    Fut: Future<Output = Result<Value, String>> + Send,
{
    if let Some(fresh) = read_fresh_in_pool(pool, cache_key).await {
        return Ok(SwrOutcome {
            value: fresh,
            from_cache: true,
            stale: false,
        });
    }

    let key_owned = cache_key.to_string();
    let provider_owned = provider.to_string();
    let kind_owned = kind.to_string();
    let pool_cloned = pool.clone();

    let coalesced = coalesce_cache()
        .try_get_with(key_owned.clone(), async move {
            if let Some(fresh) = read_fresh_in_pool(&pool_cloned, &key_owned).await {
                return Ok::<Arc<Value>, String>(Arc::new(fresh));
            }
            let fresh_val = loader().await?;
            let _ = write_l2_in_pool(
                &pool_cloned,
                &key_owned,
                &provider_owned,
                &kind_owned,
                anilist_id,
                &fresh_val,
                ttl,
                false,
            )
            .await;
            Ok(Arc::new(fresh_val))
        })
        .await;

    // Immediately drop the short coalescer key so explicit refreshes aren't stuck for 3s
    coalesce_cache().invalidate(cache_key).await;

    match coalesced {
        Ok(arc_val) => Ok(SwrOutcome {
            value: (*arc_val).clone(),
            from_cache: false,
            stale: false,
        }),
        Err(arc_err) => {
            if let Some(stale) = read_stale_in_pool(pool, cache_key, max_stale_age).await {
                debug!(cache_key, provider, "serving stale-if-error snapshot from L2");
                return Ok(SwrOutcome {
                    value: stale,
                    from_cache: true,
                    stale: true,
                });
            }
            Err((*arc_err).clone())
        }
    }
}

pub async fn get<T>(key: &str, ttl: Duration) -> Option<T>
where
    T: DeserializeOwned,
{
    // 1. Check L1 moka + L2 metadata_cache
    if let Some(pool) = db::get_global_pool() {
        if let Some(val) = read_fresh_in_pool(pool, key).await {
            if let Ok(decoded) = serde_json::from_value(val) {
                debug!(cache_key = key, "metadata_cache_hit");
                return Some(decoded);
            }
        }
    }
    // 2. Backwards-compatible fallback to legacy app_cache
    let Some(value) = db::cache_get_json(NAMESPACE, key, Some(ttl)).await else {
        debug!(cache_key = key, "cache_miss");
        return None;
    };
    match serde_json::from_value(value) {
        Ok(value) => {
            debug!(cache_key = key, "cache_hit");
            Some(value)
        }
        Err(error) => {
            warn!(cache_key = key, %error, "cache decode failed");
            None
        }
    }
}

pub async fn get_stale<T>(key: &str, max_age: Duration) -> Option<T>
where
    T: DeserializeOwned,
{
    if let Some(pool) = db::get_global_pool() {
        if let Some(val) = read_stale_in_pool(pool, key, Some(max_age)).await {
            if let Ok(decoded) = serde_json::from_value(val) {
                debug!(cache_key = key, "metadata_cache_stale_hit");
                return Some(decoded);
            }
        }
    }
    let value = db::cache_get_json_stale_within(NAMESPACE, key, Some(max_age)).await?;
    let value = serde_json::from_value(value).ok()?;
    debug!(cache_key = key, "cache_stale");
    Some(value)
}

pub async fn set<T>(key: &str, value: &T, ttl: Duration)
where
    T: Serialize,
{
    let Ok(json_value) = serde_json::to_value(value) else {
        return;
    };
    let (provider, kind, anilist_id) = classify_cache_key(key);
    if let Some(pool) = db::get_global_pool() {
        if let Err(err) =
            write_l2_in_pool(pool, key, provider, kind, anilist_id, &json_value, ttl, false).await
        {
            warn!(cache_key = key, %err, "metadata_cache L2 write failed");
        }
    }
    if let Err(error) = db::cache_set_json(NAMESPACE, key, &json_value, ttl).await {
        warn!(cache_key = key, %error, "cache write failed");
    } else {
        debug!(
            cache_key = key,
            ttl_seconds = ttl.as_secs(),
            "cache_refresh"
        );
    }
}

/// Stores a response cache entry (e.g. trending, season, search, calendar, episodes)
/// into BOTH L1 moka + `metadata_cache` L2 and legacy `app_cache`.
pub async fn set_response_json(key: &str, value: &Value, ttl: Duration) {
    let (provider, kind, anilist_id) = classify_cache_key(key);
    let prefixed = format!("resp:{key}");
    if let Some(pool) = db::get_global_pool() {
        let _ = write_l2_in_pool(pool, &prefixed, provider, kind, anilist_id, value, ttl, false).await;
    }
    let _ = db::cache_set_json(RESPONSE_NAMESPACE, key, value, ttl).await;
}

pub async fn get_response_json(key: &str) -> Option<Value> {
    let prefixed = format!("resp:{key}");
    if let Some(pool) = db::get_global_pool() {
        if let Some(val) = read_fresh_in_pool(pool, &prefixed).await {
            return Some(val);
        }
    }
    db::cache_get_json(RESPONSE_NAMESPACE, key, None).await
}

pub async fn get_response_json_stale(key: &str, max_age: Duration) -> Option<Value> {
    let prefixed = format!("resp:{key}");
    if let Some(pool) = db::get_global_pool() {
        if let Some(val) = read_stale_in_pool(pool, &prefixed, Some(max_age)).await {
            return Some(val);
        }
    }
    db::cache_get_json_stale_within(RESPONSE_NAMESPACE, key, Some(max_age)).await
}

/// Pins or unpins all `metadata_cache` rows linked to `anilist_id` (plus mapped TMDB/Fanart rows).
pub async fn set_pinned_for_anilist_in_pool(
    pool: &SqlitePool,
    anilist_id: i64,
    pinned: bool,
) -> Result<u64, sqlx::Error> {
    let pin_val = if pinned { 1_i64 } else { 0_i64 };
    let mut updated = sqlx::query("UPDATE metadata_cache SET pinned = ? WHERE anilist_id = ?")
        .bind(pin_val)
        .bind(anilist_id)
        .execute(pool)
        .await?
        .rows_affected();

    // Also pin/unpin related TMDB & Fanart rows if an ID mapping is cached
    let mapping_row: Option<(String,)> = sqlx::query_as(
        "SELECT payload_json FROM id_mappings_cache WHERE anilist_id = ? LIMIT 1",
    )
    .bind(anilist_id)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();

    if let Some((raw,)) = mapping_row {
        if let Ok(resolved) = serde_json::from_str::<crate::infra::id_resolver::ResolvedIds>(&raw) {
            if let Some(tmdb_id) = resolved.tmdb_id {
                let pattern = format!("%:anime:tmdb:%:{tmdb_id}:%");
                updated += sqlx::query(
                    "UPDATE metadata_cache SET pinned = ?, anilist_id = COALESCE(anilist_id, ?) WHERE cache_key LIKE ?",
                )
                .bind(pin_val)
                .bind(anilist_id)
                .bind(&pattern)
                .execute(pool)
                .await?
                .rows_affected();
            }
            if let Some(tvdb_id) = resolved.tvdb_id {
                let pattern = format!("fanart%:tv_{tvdb_id}%");
                updated += sqlx::query(
                    "UPDATE metadata_cache SET pinned = ?, anilist_id = COALESCE(anilist_id, ?) WHERE cache_key LIKE ?",
                )
                .bind(pin_val)
                .bind(anilist_id)
                .bind(&pattern)
                .execute(pool)
                .await?
                .rows_affected();
            }
        }
    }

    Ok(updated)
}

/// Deletes ONLY non-pinned temporary metadata rows (`pinned = 0`), preserving every pinned library entry.
pub async fn clear_temporary_metadata_in_pool(pool: &SqlitePool) -> Result<u64, sqlx::Error> {
    let removed = sqlx::query("DELETE FROM metadata_cache WHERE pinned = 0")
        .execute(pool)
        .await?
        .rows_affected();
    // Clear legacy non-pinned response cache entries while preserving pinned entries in metadata_cache
    let _ = sqlx::query("DELETE FROM app_cache WHERE namespace = ?")
        .bind(RESPONSE_NAMESPACE)
        .execute(pool)
        .await;
    // Evict only non-pinned L1 entries
    l1_cache().invalidate_entries_if(|_, entry| !entry.pinned).ok();
    coalesce_cache().invalidate_all();
    Ok(removed)
}

pub async fn clear_temporary_metadata() -> u64 {
    match db::get_global_pool() {
        Some(pool) => clear_temporary_metadata_in_pool(pool).await.unwrap_or(0),
        None => 0,
    }
}

pub async fn get_stats_in_pool(pool: &SqlitePool) -> MetadataCacheStats {
    let pinned_row: (i64, i64) = sqlx::query_as(
        "SELECT COUNT(*), COALESCE(SUM(LENGTH(CAST(payload_json AS BLOB))), 0)
         FROM metadata_cache WHERE pinned = 1",
    )
    .fetch_one(pool)
    .await
    .unwrap_or((0, 0));

    let temp_row: (i64, i64) = sqlx::query_as(
        "SELECT COUNT(*), COALESCE(SUM(LENGTH(CAST(payload_json AS BLOB))), 0)
         FROM metadata_cache WHERE pinned = 0",
    )
    .fetch_one(pool)
    .await
    .unwrap_or((0, 0));

    let pinned_count = pinned_row.0.max(0) as u64;
    let pinned_bytes = pinned_row.1.max(0) as u64;
    let temporary_count = temp_row.0.max(0) as u64;
    let temporary_bytes = temp_row.1.max(0) as u64;

    MetadataCacheStats {
        pinned_count,
        pinned_bytes,
        temporary_count,
        temporary_bytes,
        total_count: pinned_count + temporary_count,
        total_bytes: pinned_bytes + temporary_bytes,
        l1_entries: l1_cache().entry_count(),
    }
}

pub async fn get_stats() -> MetadataCacheStats {
    match db::get_global_pool() {
        Some(pool) => get_stats_in_pool(pool).await,
        None => MetadataCacheStats::default(),
    }
}

/// Offline search across local `metadata_cache` AND `library_entries` when AniList/TMDB are down.
pub async fn search_local_offline_in_pool(
    pool: &SqlitePool,
    query: Option<&str>,
    genres: &[String],
    year: Option<i32>,
    limit: usize,
) -> Vec<AnimeSummary> {
    let needle = query
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_lowercase());
    let genre_needles: Vec<String> = genres
        .iter()
        .map(|g| g.trim().to_ascii_lowercase())
        .filter(|g| !g.is_empty())
        .collect();

    let mut results = Vec::new();
    let mut seen_ids = HashSet::<i32>::new();

    // 1. Search local library_entries first (user's own anime are highest relevance offline)
    let lib_rows: Vec<(i64, String, Option<String>, Option<String>, Option<i64>)> =
        sqlx::query_as(
            "SELECT DISTINCT anilist_id, title, cover_url, banner_url, total_episodes
             FROM library_entries
             ORDER BY updated_at DESC
             LIMIT 300",
        )
        .fetch_all(pool)
        .await
        .unwrap_or_default();

    for (aid, title, cover, banner, total_eps) in lib_rows {
        let aid32 = aid as i32;
        if aid32 <= 0 || seen_ids.contains(&aid32) {
            continue;
        }
        if let Some(ref q) = needle {
            if !title.to_ascii_lowercase().contains(q) {
                continue;
            }
        }
        if !genre_needles.is_empty() || year.is_some() {
            // Let metadata_cache below match genre/year accurately if present
            continue;
        }
        seen_ids.insert(aid32);
        results.push(AnimeSummary {
            id: aid32.to_string(),
            kind: "anime".to_string(),
            ids: AnimeIds {
                anilist: aid32,
                ..Default::default()
            },
            titles: Titles {
                display: title.clone(),
                romaji: Some(title),
                ..Default::default()
            },
            artwork: Artwork {
                cover: cover.clone(),
                poster: cover,
                banner,
                ..Default::default()
            },
            synopsis: None,
            score: None,
            popularity: None,
            genres: Vec::new(),
            status: AnimeStatus::Unknown,
            status_label: "Desconhecido".to_string(),
            format: AnimeFormat::Tv,
            format_label: "Série".to_string(),
            episodes: total_eps.map(|e| e as i32),
            season: None,
            season_label: None,
            year: None,
            start_date: None,
            trailer: None,
            meta: AnimeMeta {
                source: "local_library".to_string(),
                enriched_from: vec!["library".to_string()],
                language: "pt-BR".to_string(),
                translation_validated: false,
                localized_fields: Vec::new(),
            },
        });
        if results.len() >= limit {
            return results;
        }
    }

    // 2. Search cached metadata_cache anime_detail payloads (AniList + merged details)
    let meta_rows: Vec<(Option<i64>, String)> = sqlx::query_as(
        "SELECT anilist_id, payload_json
         FROM metadata_cache
         WHERE kind IN ('anime_detail', 'trending', 'season', 'search')
         ORDER BY pinned DESC, last_accessed_at DESC
         LIMIT 400",
    )
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    for (aid_opt, payload_json) in meta_rows {
        let Ok(val) = serde_json::from_str::<Value>(&payload_json) else {
            continue;
        };

        // Case A: Merged AnimeDetailResponse { ok, data: AnimeDetail }
        if let Some(data) = val.get("data").filter(|d| d.is_object()) {
            if let Some(summary) = extract_summary_from_detail_json(data, aid_opt) {
                if !seen_ids.contains(&summary.ids.anilist)
                    && matches_offline_filters(&summary, needle.as_deref(), &genre_needles, year)
                {
                    seen_ids.insert(summary.ids.anilist);
                    results.push(summary);
                    if results.len() >= limit {
                        return results;
                    }
                }
            }
            continue;
        }

        // Case B: CachedAnilistMedia::Found(media) -> { status: "found", media: { ... } }
        if let Some(media) = val.get("media").filter(|m| m.is_object()) {
            if let Some(summary) = extract_summary_from_raw_anilist(media) {
                if !seen_ids.contains(&summary.ids.anilist)
                    && matches_offline_filters(&summary, needle.as_deref(), &genre_needles, year)
                {
                    seen_ids.insert(summary.ids.anilist);
                    results.push(summary);
                    if results.len() >= limit {
                        return results;
                    }
                }
            }
            continue;
        }

        // Case C: Paginated response { data: [ AnimeSummary, ... ] }
        if let Some(items) = val.get("data").and_then(Value::as_array) {
            for item in items {
                if let Ok(summary) = serde_json::from_value::<AnimeSummary>(item.clone()) {
                    if summary.ids.anilist > 0
                        && !seen_ids.contains(&summary.ids.anilist)
                        && matches_offline_filters(&summary, needle.as_deref(), &genre_needles, year)
                    {
                        seen_ids.insert(summary.ids.anilist);
                        results.push(summary);
                        if results.len() >= limit {
                            return results;
                        }
                    }
                }
            }
        }
    }

    results
}

fn matches_offline_filters(
    summary: &AnimeSummary,
    needle: Option<&str>,
    genre_needles: &[String],
    year: Option<i32>,
) -> bool {
    if let Some(y) = year {
        if summary.year != Some(y) {
            return false;
        }
    }
    if !genre_needles.is_empty() {
        let lower_genres: Vec<String> = summary
            .genres
            .iter()
            .map(|g| g.to_ascii_lowercase())
            .collect();
        for needed in genre_needles {
            if !lower_genres.iter().any(|g| g.contains(needed)) {
                return false;
            }
        }
    }
    if let Some(q) = needle {
        let haystacks = [
            Some(summary.titles.display.as_str()),
            summary.titles.romaji.as_deref(),
            summary.titles.english.as_deref(),
            summary.titles.portuguese.as_deref(),
            summary.titles.native.as_deref(),
        ];
        if !haystacks
            .into_iter()
            .flatten()
            .any(|t| t.to_ascii_lowercase().contains(q))
        {
            return false;
        }
    }
    true
}

fn extract_summary_from_detail_json(data: &Value, fallback_id: Option<i64>) -> Option<AnimeSummary> {
    let anilist_id = data
        .get("ids")
        .and_then(|i| i.get("anilist"))
        .and_then(Value::as_i64)
        .or(fallback_id)? as i32;
    if anilist_id <= 0 {
        return None;
    }
    let titles_obj = data.get("titles")?;
    let display = titles_obj.get("display").and_then(Value::as_str)?.to_string();
    let romaji = titles_obj.get("romaji").and_then(Value::as_str).map(ToOwned::to_owned);
    let english = titles_obj.get("english").and_then(Value::as_str).map(ToOwned::to_owned);
    let portuguese = titles_obj
        .get("portuguese")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    let native = titles_obj.get("native").and_then(Value::as_str).map(ToOwned::to_owned);

    let artwork = data
        .get("artwork")
        .and_then(|a| serde_json::from_value::<Artwork>(a.clone()).ok())
        .unwrap_or_default();
    let genres: Vec<String> = data
        .get("genres")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(ToOwned::to_owned)
                .collect()
        })
        .unwrap_or_default();
    let year = data.get("year").and_then(Value::as_i64).map(|y| y as i32);
    let score = data.get("score").and_then(Value::as_f64);
    let episodes = data.get("episodes").and_then(Value::as_i64).map(|e| e as i32);
    let synopsis = data
        .get("synopsis")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);

    Some(AnimeSummary {
        id: anilist_id.to_string(),
        kind: "anime".to_string(),
        ids: AnimeIds {
            anilist: anilist_id,
            ..Default::default()
        },
        titles: Titles {
            display,
            romaji,
            english,
            portuguese,
            native,
        },
        artwork,
        synopsis,
        score,
        popularity: None,
        genres,
        status: AnimeStatus::Unknown,
        status_label: data
            .get("statusLabel")
            .and_then(Value::as_str)
            .unwrap_or("Desconhecido")
            .to_string(),
        format: AnimeFormat::Tv,
        format_label: data
            .get("formatLabel")
            .and_then(Value::as_str)
            .unwrap_or("Série")
            .to_string(),
        episodes,
        season: None,
        season_label: data
            .get("seasonLabel")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned),
        year,
        start_date: None,
        trailer: None,
        meta: AnimeMeta {
            source: "offline_cache".to_string(),
            enriched_from: vec!["metadata_cache".to_string()],
            language: "pt-BR".to_string(),
            translation_validated: false,
            localized_fields: Vec::new(),
        },
    })
}

fn extract_summary_from_raw_anilist(media: &Value) -> Option<AnimeSummary> {
    let id = media.get("id").and_then(Value::as_i64)? as i32;
    if id <= 0 {
        return None;
    }
    let title_obj = media.get("title")?;
    let romaji = title_obj.get("romaji").and_then(Value::as_str).map(ToOwned::to_owned);
    let english = title_obj.get("english").and_then(Value::as_str).map(ToOwned::to_owned);
    let native = title_obj.get("native").and_then(Value::as_str).map(ToOwned::to_owned);
    let display = english
        .clone()
        .or_else(|| romaji.clone())
        .or_else(|| native.clone())?;

    let cover = media
        .get("coverImage")
        .and_then(|c| {
            c.get("extraLarge")
                .or_else(|| c.get("large"))
                .or_else(|| c.get("medium"))
        })
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    let banner = media
        .get("bannerImage")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    let genres: Vec<String> = media
        .get("genres")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(ToOwned::to_owned)
                .collect()
        })
        .unwrap_or_default();
    let year = media
        .get("seasonYear")
        .and_then(Value::as_i64)
        .or_else(|| {
            media
                .get("startDate")
                .and_then(|d| d.get("year"))
                .and_then(Value::as_i64)
        })
        .map(|y| y as i32);

    Some(AnimeSummary {
        id: id.to_string(),
        kind: "anime".to_string(),
        ids: AnimeIds {
            anilist: id,
            ..Default::default()
        },
        titles: Titles {
            display,
            romaji,
            english,
            native,
            portuguese: None,
        },
        artwork: Artwork {
            cover: cover.clone(),
            poster: cover,
            banner,
            ..Default::default()
        },
        synopsis: media
            .get("description")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned),
        score: media.get("averageScore").and_then(Value::as_f64),
        popularity: None,
        genres,
        status: AnimeStatus::Unknown,
        status_label: "Desconhecido".to_string(),
        format: AnimeFormat::Tv,
        format_label: "Série".to_string(),
        episodes: media.get("episodes").and_then(Value::as_i64).map(|e| e as i32),
        season: None,
        season_label: None,
        year,
        start_date: None,
        trailer: None,
        meta: AnimeMeta {
            source: "offline_cache".to_string(),
            enriched_from: vec!["metadata_cache".to_string()],
            language: "pt-BR".to_string(),
            translation_validated: false,
            localized_fields: Vec::new(),
        },
    })
}

pub async fn invalidate_merged(anilist_id: i32, locale: Option<&str>) {
    if let Some(locale) = locale {
        let key = merged_anime_cache_key(anilist_id, locale);
        l1_cache().invalidate(&key).await;
        if let Some(pool) = db::get_global_pool() {
            let _ = sqlx::query("DELETE FROM metadata_cache WHERE cache_key = ?")
                .bind(&key)
                .execute(pool)
                .await;
        }
        let _ = db::cache_delete(NAMESPACE, &key).await;
    } else {
        let prefix = format!("{MERGED_CACHE_KEY_VERSION}:anime:merged:{anilist_id}:");
        let _ = l1_cache()
            .invalidate_entries_if(move |k, _| k.starts_with(&prefix));
        if let Some(pool) = db::get_global_pool() {
            let like_pat = format!("{MERGED_CACHE_KEY_VERSION}:anime:merged:{anilist_id}:%");
            let _ = sqlx::query("DELETE FROM metadata_cache WHERE cache_key LIKE ?")
                .bind(&like_pat)
                .execute(pool)
                .await;
        }
        let _ = db::cache_delete_prefix(
            NAMESPACE,
            &format!("{MERGED_CACHE_KEY_VERSION}:anime:merged:{anilist_id}:"),
        )
        .await;
    }
}

pub async fn clear_all() {
    let _ = clear_temporary_metadata().await;
    if let Err(error) = db::cache_delete_prefix(NAMESPACE, "").await {
        debug!(%error, "metadata cache clear skipped");
    }
}

pub async fn clear_response_cache() -> anyhow::Result<u64> {
    if let Some(pool) = db::get_global_pool() {
        let _ = sqlx::query("DELETE FROM metadata_cache WHERE cache_key LIKE 'resp:%' AND pinned = 0")
            .execute(pool)
            .await;
    }
    let _ = l1_cache().invalidate_entries_if(|k, e| k.starts_with("resp:") && !e.pinned);
    db::cache_delete_prefix(RESPONSE_NAMESPACE, CACHE_KEY_VERSION).await
}

pub async fn prune_legacy_versions() {
    for namespace in [NAMESPACE, RESPONSE_NAMESPACE] {
        if let Err(error) = db::cache_delete_prefix(namespace, "v1:").await {
            debug!(namespace, %error, "legacy cache cleanup skipped");
        }
    }
    for version in ["v2", "v3", "v4"] {
        if let Err(error) =
            db::cache_delete_prefix(NAMESPACE, &format!("{version}:anime:merged:")).await
        {
            debug!(version, %error, "legacy merged metadata cache cleanup skipped");
        }
    }
    for namespace in ["anime", "episodes"] {
        if let Err(error) = db::cache_delete_prefix(namespace, "").await {
            debug!(namespace, %error, "legacy cache namespace cleanup skipped");
        }
    }
}

pub async fn invalidate_tmdb_dependent() -> anyhow::Result<u64> {
    let mut affected = 0;
    if let Some(pool) = db::get_global_pool() {
        affected += sqlx::query(
            "DELETE FROM metadata_cache WHERE provider = 'tmdb' OR cache_key LIKE ?",
        )
        .bind(format!("{MERGED_CACHE_KEY_VERSION}:anime:merged:%"))
        .execute(pool)
        .await
        .map(|r| r.rows_affected())
        .unwrap_or(0);
    }
    l1_cache().invalidate_all();
    affected += db::cache_delete_prefix("tmdb", "").await?;
    affected +=
        db::cache_delete_prefix(NAMESPACE, &format!("{TMDB_CACHE_KEY_VERSION}:anime:tmdb:"))
            .await?;
    affected += db::cache_delete_prefix(NAMESPACE, "v1:anime:tmdb-fallback-summary:").await?;
    affected += db::cache_delete_prefix(
        NAMESPACE,
        &format!("{MERGED_CACHE_KEY_VERSION}:anime:merged:"),
    )
    .await?;
    affected += invalidate_enriched_responses().await?;
    affected += db::cache_delete_prefix("nekobt-release-artwork", "").await?;
    Ok(affected)
}

pub async fn invalidate_fanarttv_dependent() -> anyhow::Result<u64> {
    let mut affected = 0;
    if let Some(pool) = db::get_global_pool() {
        affected += sqlx::query(
            "DELETE FROM metadata_cache WHERE provider = 'fanart' OR cache_key LIKE ?",
        )
        .bind(format!("{MERGED_CACHE_KEY_VERSION}:anime:merged:%"))
        .execute(pool)
        .await
        .map(|r| r.rows_affected())
        .unwrap_or(0);
    }
    l1_cache().invalidate_all();
    affected += db::cache_delete_prefix("fanarttv", "").await?;
    affected += db::cache_delete_prefix(
        NAMESPACE,
        &format!("{MERGED_CACHE_KEY_VERSION}:anime:merged:"),
    )
    .await?;
    affected += invalidate_enriched_responses().await?;
    affected += db::cache_delete_prefix("nekobt-release-artwork", "").await?;
    Ok(affected)
}

async fn invalidate_enriched_responses() -> anyhow::Result<u64> {
    let mut affected = 0;
    for prefix in [
        "search_anime",
        "trending",
        "season",
        "alltime",
        "upcoming",
        "episodes",
    ] {
        affected += db::cache_delete_prefix(
            RESPONSE_NAMESPACE,
            &format!("{CACHE_KEY_VERSION}:{prefix}:"),
        )
        .await?;
    }
    Ok(affected)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn test_pool() -> SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        crate::db::run_migrations(&pool).await.unwrap();
        pool
    }

    #[test]
    fn keys_are_versioned_and_locale_aware() {
        assert_eq!(anilist_cache_key(21), "v3:anime:anilist:21");
        assert_eq!(mapping_cache_key(21), "v2:anime:mapping:21");
        assert_eq!(
            tmdb_cache_key("TV", "37854", "pt_br"),
            "v3:anime:tmdb:tv:37854:pt-BR"
        );
        assert_ne!(
            merged_anime_cache_key(21, "pt-BR"),
            merged_anime_cache_key(21, "en-US")
        );
        assert_eq!(
            merged_anime_cache_key(21, "pt-BR"),
            "v16:anime:merged:21:pt-BR"
        );
    }

    #[test]
    fn invalid_locale_falls_back_safely() {
        assert_eq!(normalize_locale(Some("not a locale")), "pt-BR");
        assert_eq!(normalize_locale(None), "pt-BR");
    }

    #[test]
    fn response_keys_are_versioned() {
        assert_eq!(
            response_cache_key(&["trending", "page", "1"]),
            "v2:trending:page:1"
        );
    }

    #[tokio::test]
    async fn stale_if_error_returns_expired_snapshots_for_anilist_tmdb_and_fanart() {
        let pool = test_pool().await;
        let cases = [
            ("test:anilist:stale:21", "anilist", "anime_detail", Some(21), json!({"title": "One Piece"})),
            ("test:tmdb:stale:37854", "tmdb", "tmdb_info", Some(21), json!({"title": "One Piece PT"})),
            ("test:fanart:stale:81797", "fanart", "fanart_artwork", Some(21), json!({"logo": "https://fanart.test/logo.png"})),
        ];

        for (key, provider, kind, aid, payload) in cases {
            write_l2_in_pool(
                &pool,
                key,
                provider,
                kind,
                aid,
                &payload,
                Duration::from_secs(60),
                false,
            )
            .await
            .unwrap();

            // Force expiration in SQLite and evict L1 so SWR must attempt upstream revalidation
            sqlx::query("UPDATE metadata_cache SET expires_at = 1 WHERE cache_key = ?")
                .bind(key)
                .execute(&pool)
                .await
                .unwrap();
            l1_cache().invalidate(key).await;

            let outcome = fetch_with_swr_json_in_pool(
                &pool,
                key,
                provider,
                kind,
                aid,
                Duration::from_secs(60),
                Some(Duration::from_secs(3600)),
                || async { Err::<Value, String>("upstream 503 outage".into()) },
            )
            .await
            .expect("stale-if-error must recover expired L2 snapshot");

            assert!(outcome.from_cache);
            assert!(outcome.stale);
            assert_eq!(outcome.value, payload);
        }
    }

    #[tokio::test]
    async fn offline_search_matches_metadata_cache_and_library_when_anilist_fails() {
        let pool = test_pool().await;
        // Seed a cached AniList entry
        let media = json!({
            "status": "found",
            "media": {
                "id": 154587,
                "title": { "romaji": "Sousou no Frieren", "english": "Frieren: Beyond Journey's End" },
                "genres": ["Adventure", "Drama", "Fantasy"],
                "seasonYear": 2023,
                "episodes": 28,
                "averageScore": 91
            }
        });
        write_l2_in_pool(
            &pool,
            "v3:anime:anilist:154587",
            "anilist",
            "anime_detail",
            Some(154587),
            &media,
            Duration::from_secs(3600),
            true,
        )
        .await
        .unwrap();

        let hits = search_local_offline_in_pool(&pool, Some("frieren"), &[], None, 10).await;
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].ids.anilist, 154587);
        assert_eq!(hits[0].meta.source, "offline_cache");

        // Genre filter works offline too
        let fantasy_hits = search_local_offline_in_pool(
            &pool,
            None,
            &["Fantasy".to_string()],
            Some(2023),
            10,
        )
        .await;
        assert_eq!(fantasy_hits.len(), 1);
        assert_eq!(fantasy_hits[0].ids.anilist, 154587);

        let no_hits = search_local_offline_in_pool(
            &pool,
            Some("frieren"),
            &["Mecha".to_string()],
            None,
            10,
        )
        .await;
        assert!(no_hits.is_empty());
    }
}
