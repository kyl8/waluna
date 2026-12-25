use std::time::Duration;

use serde::{de::DeserializeOwned, Serialize};
use tracing::{debug, warn};

use crate::{config::AppConfig, db};

pub const NAMESPACE: &str = "anime_metadata";
pub const RESPONSE_NAMESPACE: &str = "anime_responses";
const CACHE_KEY_VERSION: &str = "v2";
const ANILIST_CACHE_KEY_VERSION: &str = "v3";
const TMDB_CACHE_KEY_VERSION: &str = "v3";
const MERGED_CACHE_KEY_VERSION: &str = "v16";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CachePolicy {
    UseCache,
    Refresh,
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

pub async fn get<T>(key: &str, ttl: Duration) -> Option<T>
where
    T: DeserializeOwned,
{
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
    let value = db::cache_get_json_stale_within(NAMESPACE, key, Some(max_age)).await?;
    let value = serde_json::from_value(value).ok()?;
    debug!(cache_key = key, "cache_stale");
    Some(value)
}

pub async fn set<T>(key: &str, value: &T, ttl: Duration)
where
    T: Serialize,
{
    let Ok(value) = serde_json::to_value(value) else {
        return;
    };
    if let Err(error) = db::cache_set_json(NAMESPACE, key, &value, ttl).await {
        warn!(cache_key = key, %error, "cache write failed");
    } else {
        debug!(
            cache_key = key,
            ttl_seconds = ttl.as_secs(),
            "cache_refresh"
        );
    }
}

pub async fn invalidate_merged(anilist_id: i32, locale: Option<&str>) {
    let result = if let Some(locale) = locale {
        db::cache_delete(NAMESPACE, &merged_anime_cache_key(anilist_id, locale)).await
    } else {
        db::cache_delete_prefix(
            NAMESPACE,
            &format!("{MERGED_CACHE_KEY_VERSION}:anime:merged:{anilist_id}:"),
        )
        .await
    };
    if let Err(error) = result {
        debug!(anilist_id, %error, "derived cache invalidation skipped");
    }
}

pub async fn clear_all() {
    if let Err(error) = db::cache_delete_prefix(NAMESPACE, "").await {
        debug!(%error, "metadata cache clear skipped");
    }
}

pub async fn clear_response_cache() -> anyhow::Result<u64> {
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

/// Invalidates only data whose value can change when the TMDB credential
/// changes. AniList/Ani.zip mappings and unrelated cache namespaces survive.
pub async fn invalidate_tmdb_dependent() -> anyhow::Result<u64> {
    let mut affected = 0;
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

/// Fanart changes affect merged/artwork-bearing responses, but not TMDB text,
/// AniList data or Ani.zip mappings.
pub async fn invalidate_fanarttv_dependent() -> anyhow::Result<u64> {
    let mut affected = 0;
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

    #[test]
    fn keys_are_versioned_and_locale_aware() {
        assert_eq!(anilist_cache_key(21), "v2:anime:anilist:21");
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
            "v13:anime:merged:21:pt-BR"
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
}
