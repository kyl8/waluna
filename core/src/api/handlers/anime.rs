use axum::{
    extract::{Path, Query},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use serde_json::json;
use tracing::{debug, info};

use crate::domain::adapters;
use crate::domain::enrichment::enricher;
use crate::domain::models::*;
use crate::error::{AppError, AppResult};
use crate::infra::external::anilist::AnilistClient;
use crate::infra::external::anizip::AnizipClient;
use crate::infra::external::metadata_cache::{self, CachePolicy};
use crate::infra::external::provider_guard::request_lock;
use crate::infra::external::Pagination;
use crate::infra::SharedHttpClient;
use crate::services::{AnimeSearchService, PRIMARY_CATALOG_PROVIDER};

use chrono::{Datelike, Local};
use std::time::Duration;

// ─── Response Cache ─────────────────────────────────────────────────────────────

// TTLs for single-user local deployment (longer to avoid rate-limiting)
const TTL_TRENDING: Duration = Duration::from_secs(30 * 60);
const TTL_SEASON: Duration = Duration::from_secs(30 * 60);
const TTL_ALLTIME: Duration = Duration::from_secs(60 * 60);
const TTL_UPCOMING: Duration = Duration::from_secs(30 * 60);
const TTL_CALENDAR: Duration = Duration::from_secs(30 * 60);
const TTL_SEARCH: Duration = Duration::from_secs(15 * 60);
const TTL_EPISODES: Duration = Duration::from_secs(60 * 60);
const TTL_GENRES: Duration = Duration::from_secs(6 * 60 * 60);
const TTL_CHARACTER: Duration = Duration::from_secs(24 * 60 * 60);
const ENRICHMENT_CACHE_VERSION: &str = "waluna_v18";
const LEGACY_ENRICHMENT_CACHE_VERSIONS: &[&str] = &[
    "waluna_v17", "waluna_v16", "waluna_v15", "waluna_v14", "waluna_v13", "waluna_v11",
    "waluna_v10", "waluna_v9", "waluna_v8",
];
const OUTAGE_CACHE_TTL: Duration = Duration::from_secs(60);

/// Try to get a cached response. Returns body with cached=true flag.
async fn cache_get(key: &str) -> Option<serde_json::Value> {
    let mut body = metadata_cache::get_response_json(key).await?;
    if let Some(obj) = body.as_object_mut() {
        obj.insert("cached".to_string(), json!(true));
    }
    debug!(cache_key = %key, "response cache hit");
    Some(body)
}

enum ResponseCacheLoad {
    Hit(serde_json::Value),
    Load(tokio::sync::OwnedMutexGuard<()>),
}

/// Coalesces concurrent cache misses for the same render response. The first
/// request performs provider I/O; waiters re-read SQLite after it completes.
async fn cache_get_or_lock(key: &str) -> ResponseCacheLoad {
    if let Some(cached) = cache_get(key).await {
        return ResponseCacheLoad::Hit(cached);
    }
    let lock = request_lock(format!("anime-response:{key}")).await;
    let guard = lock.lock_owned().await;
    if let Some(cached) = cache_get(key).await {
        ResponseCacheLoad::Hit(cached)
    } else {
        ResponseCacheLoad::Load(guard)
    }
}

async fn cache_get_stale(key: &str) -> Option<serde_json::Value> {
    let max_age = metadata_cache::MetadataCacheTtls::load().stale;
    for candidate in stale_cache_candidates(key) {
        let Some(mut body) = metadata_cache::get_response_json_stale(&candidate, max_age).await
        else {
            continue;
        };

        if let Some(obj) = body.as_object_mut() {
            obj.insert("cached".to_string(), json!(true));
            obj.insert("stale".to_string(), json!(true));
        }

        if candidate != key {
            tracing::warn!(
                cache_key = %key,
                legacy_cache_key = %candidate,
                "provider unavailable; recovered compatible legacy response cache"
            );
            // Keep the recovered response briefly under the current key. This
            // prevents every mounted query from retrying an upstream provider
            // that is known to be unavailable, while still refreshing soon.
            if let Err(error) = crate::db::cache_set_json(
                metadata_cache::RESPONSE_NAMESPACE,
                key,
                &body,
                OUTAGE_CACHE_TTL,
            )
            .await
            {
                tracing::warn!(cache_key = %key, %error, "outage cache promotion failed");
            }
        }

        debug!(cache_key = %key, source_cache_key = %candidate, "response stale cache hit");
        return Some(body);
    }

    None
}

fn stale_cache_candidates(key: &str) -> Vec<String> {
    let mut current_shapes = vec![key.to_string()];
    if let Some(unpaginated) = legacy_unpaginated_listing_key(key) {
        current_shapes.push(unpaginated);
    }

    let mut candidates = current_shapes.clone();
    for shape in current_shapes {
        if shape.contains(ENRICHMENT_CACHE_VERSION) {
            candidates.extend(
                LEGACY_ENRICHMENT_CACHE_VERSIONS
                    .iter()
                    .map(|version| shape.replacen(ENRICHMENT_CACHE_VERSION, version, 1)),
            );
        }
    }

    candidates
}

fn legacy_unpaginated_listing_key(key: &str) -> Option<String> {
    let mut parts = key.split(':').collect::<Vec<_>>();
    let is_listing = matches!(
        parts.as_slice(),
        [
            "v2",
            "trending" | "season" | "alltime" | "upcoming",
            _,
            _,
            _,
            _
        ]
    );
    if !is_listing || parts.last()?.parse::<u32>().is_err() {
        return None;
    }

    parts.pop();
    Some(parts.join(":"))
}

/// Store a response in the cache.
async fn cache_set(key: &str, body: &serde_json::Value, ttl: Duration) {
    metadata_cache::set_response_json(key, body, ttl).await;
    debug!(cache_key = %key, ttl_secs = ttl.as_secs(), "response cache store");
}

/// Automatic results from the fallback provider are outage snapshots, not a
/// replacement for the primary catalog. Keeping them briefly lets the UI
/// recover on its own as soon as TMDB is healthy again. A source explicitly
/// selected by the user keeps the regular listing TTL.
fn catalog_cache_ttl(
    forced_source: Option<&str>,
    selected_source: &str,
    regular_ttl: Duration,
) -> Duration {
    if forced_source.is_none() && !selected_source.eq_ignore_ascii_case(PRIMARY_CATALOG_PROVIDER) {
        OUTAGE_CACHE_TTL
    } else {
        regular_ttl
    }
}

/// Build a cache key from path components.
fn cache_key(parts: &[&str]) -> String {
    metadata_cache::response_cache_key(parts)
}

// ─── Cache Admin ────────────────────────────────────────────────────────────────

/// Clear the entire response cache. POST /cache/clear
pub async fn clear_cache() -> impl IntoResponse {
    let count = metadata_cache::clear_response_cache().await.unwrap_or(0);
    metadata_cache::clear_all().await;
    info!(entries = count, "response cache cleared");
    Json(json!({
        "ok": true,
        "cleared": count,
        "message": format!("{} cache entries cleared", count)
    }))
}

/// Get cache stats. GET /cache/stats
pub async fn cache_stats() -> impl IntoResponse {
    let entries = crate::db::cache_namespace_stats(metadata_cache::RESPONSE_NAMESPACE)
        .await
        .unwrap_or_default();
    let total = entries.len();
    let valid = entries.iter().filter(|entry| entry.valid).count();
    let expired = total - valid;

    Json(json!({
        "ok": true,
        "total": total,
        "valid": valid,
        "expired": expired,
        "entries": entries,
    }))
}

// ─── Query Types ────────────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct SearchAnimeQuery {
    pub name: Option<String>,
    pub genre: Option<String>,
    pub source: Option<String>,
    pub page: Option<u32>,
    pub per_page: Option<u32>,
    /// Release year (`seasonYear`).
    pub year: Option<i32>,
    /// AniList MediaSeason (WINTER/SPRING/SUMMER/FALL).
    pub season: Option<String>,
    /// AniList MediaFormat (TV/MOVIE/OVA/ONA/SPECIAL/MUSIC/TV_SHORT).
    pub format: Option<String>,
    /// AniList MediaStatus (RELEASING/FINISHED/NOT_YET_RELEASED/CANCELLED/HIATUS).
    pub status: Option<String>,
    /// AniList MediaSort (POPULARITY_DESC/SCORE_DESC/TRENDING_DESC/...).
    pub sort: Option<String>,
    /// Comma-separated tag list (`tag_in`).
    pub tag: Option<String>,
    /// AniList MediaSource (ORIGINAL/MANGA/LIGHT_NOVEL/...).
    pub source_material: Option<String>,
    /// AniList CountryCode (JP/KR/CN/TW).
    pub country: Option<String>,
    pub episodes_min: Option<i32>,
    pub episodes_max: Option<i32>,
    pub duration_min: Option<i32>,
    pub duration_max: Option<i32>,
    pub locale: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SourceQuery {
    pub source: Option<String>,
    pub page: Option<u32>,
    pub per_page: Option<u32>,
}

#[derive(Debug, Deserialize)]
pub struct CalendarQuery {
    pub season: Option<String>,
    pub year: Option<i32>,
    pub page: Option<u32>,
    pub per_page: Option<u32>,
}

#[derive(Debug, Deserialize)]
pub struct AnimeMetadataQuery {
    pub source: Option<String>,
    pub locale: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct EpisodePathQuery {
    pub source: Option<String>,
}

// ─── Handlers ───────────────────────────────────────────────────────────────────

/// GET /anime/search
pub async fn search_anime(Query(params): Query<SearchAnimeQuery>) -> AppResult<impl IntoResponse> {
    let locale = metadata_cache::normalize_locale(params.locale.as_deref());
    let key = cache_key(&[
        "search_anime",
        ENRICHMENT_CACHE_VERSION,
        &locale,
        params.name.as_deref().unwrap_or(""),
        params.genre.as_deref().unwrap_or(""),
        params.source.as_deref().unwrap_or("auto"),
        &params.page.unwrap_or(1).to_string(),
        &params.per_page.unwrap_or(20).to_string(),
        &params.year.map(|y| y.to_string()).unwrap_or_default(),
        params.season.as_deref().unwrap_or(""),
        params.format.as_deref().unwrap_or(""),
        params.status.as_deref().unwrap_or(""),
        params.sort.as_deref().unwrap_or(""),
        params.tag.as_deref().unwrap_or(""),
        params.source_material.as_deref().unwrap_or(""),
        params.country.as_deref().unwrap_or(""),
        &params
            .episodes_min
            .map(|v| v.to_string())
            .unwrap_or_default(),
        &params
            .episodes_max
            .map(|v| v.to_string())
            .unwrap_or_default(),
        &params
            .duration_min
            .map(|v| v.to_string())
            .unwrap_or_default(),
        &params
            .duration_max
            .map(|v| v.to_string())
            .unwrap_or_default(),
    ]);

    let _cache_guard = match cache_get_or_lock(&key).await {
        ResponseCacheLoad::Hit(cached) => return Ok(Json(cached)),
        ResponseCacheLoad::Load(guard) => guard,
    };

    let service = AnimeSearchService::new().await;

    let genres: Vec<String> = params
        .genre
        .as_deref()
        .unwrap_or("")
        .split(',')
        .map(|g| g.trim().to_string())
        .filter(|g| !g.is_empty())
        .collect();

    let tags: Vec<String> = params
        .tag
        .as_deref()
        .unwrap_or("")
        .split(',')
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .collect();

    let forced_source = params.source.as_deref();
    let pagination = Pagination::new(params.page, params.per_page);

    let filters = crate::infra::external::SearchFilters {
        search: params.name.clone(),
        genres,
        tags,
        year: params.year,
        season: params.season.clone(),
        format: params.format.clone(),
        status: params.status.clone(),
        source_material: params.source_material.clone(),
        country: params.country.clone(),
        episodes_min: params.episodes_min,
        episodes_max: params.episodes_max,
        duration_min: params.duration_min,
        duration_max: params.duration_max,
        sort: params.sort.clone(),
    };

    // No constraints at all → fall back to the popular listing for a full catalog.
    let search_result = if filters.is_empty() {
        service.get_popular(forced_source, pagination).await
    } else {
        service
            .advanced_search_with_locale(&filters, forced_source, pagination, &locale)
            .await
    };
    match search_result {
        Ok(ok_val) => {
            finish_catalog_response_with_locale(
                &key,
                pagination,
                forced_source,
                "search",
                TTL_SEARCH,
                &locale,
                Ok(ok_val),
            )
            .await
        }
        Err(err) => {
            if let Some(stale) = cache_get_stale(&key).await {
                return Ok(Json(stale));
            }
            if let Some(pool) = crate::db::get_global_pool() {
                let offline_items = metadata_cache::search_local_offline_in_pool(
                    pool,
                    filters.search.as_deref(),
                    &filters.genres,
                    filters.year,
                    pagination.per_page as usize,
                )
                .await;
                let data = enricher::prepare_catalog_summaries_locale(offline_items, &locale);
                let response = PaginatedAnimeResponse {
                    ok: true,
                    cached: true,
                    page: pagination.page,
                    per_page: pagination.per_page,
                    count: data.len(),
                    total: Some(data.len()),
                    data,
                    source: ResponseSource {
                        primary: "offline_cache".into(),
                        strategy: "local_offline_fallback".into(),
                    },
                };
                return Ok(Json(
                    serde_json::to_value(&response).unwrap_or(json!({"ok": false})),
                ));
            }
            Err(err)
        }
    }
}

async fn finish_catalog_response(
    key: &str,
    pagination: Pagination,
    forced_source: Option<&str>,
    strategy: &str,
    ttl: Duration,
    result: AppResult<(Vec<AnimeSummary>, &'static str)>,
) -> AppResult<Json<serde_json::Value>> {
    finish_catalog_response_with_locale(
        key,
        pagination,
        forced_source,
        strategy,
        ttl,
        "pt-BR",
        result,
    )
    .await
}

async fn finish_catalog_response_with_locale(
    key: &str,
    pagination: Pagination,
    forced_source: Option<&str>,
    strategy: &str,
    ttl: Duration,
    locale: &str,
    result: AppResult<(Vec<AnimeSummary>, &'static str)>,
) -> AppResult<Json<serde_json::Value>> {
    let (mut results, provider) = match result {
        Ok(value) => value,
        Err(error) => return cache_get_stale(key).await.map(Json).ok_or(error),
    };
    if provider != "tmdb" {
        enricher::hydrate_cached_pt_br_summaries(&mut results, locale).await;
    }
    let data = enricher::prepare_catalog_summaries_locale(results, locale);
    let response = PaginatedAnimeResponse {
        ok: true,
        cached: false,
        page: pagination.page,
        per_page: pagination.per_page,
        count: data.len(),
        total: None,
        data,
        source: ResponseSource { primary: provider.into(), strategy: strategy.into() },
    };
    let json = serde_json::to_value(&response).unwrap_or(json!({"ok": false}));
    cache_set(key, &json, catalog_cache_ttl(forced_source, provider, ttl)).await;
    Ok(Json(json))
}

enum CatalogShelf {
    Trending,
    Season,
    Alltime,
    Upcoming,
}

async fn get_catalog_shelf(params: SourceQuery, shelf: CatalogShelf) -> AppResult<Json<serde_json::Value>> {
    let (strategy, ttl) = match shelf {
        CatalogShelf::Trending => ("trending", TTL_TRENDING),
        CatalogShelf::Season => ("season", TTL_SEASON),
        CatalogShelf::Alltime => ("alltime", TTL_ALLTIME),
        CatalogShelf::Upcoming => ("upcoming", TTL_UPCOMING),
    };
    let pagination = Pagination::new(params.page, params.per_page);
    let source = params.source.as_deref();
    let key = cache_key(&[
        strategy,
        ENRICHMENT_CACHE_VERSION,
        source.unwrap_or("auto"),
        &pagination.page.to_string(),
        &pagination.per_page.to_string(),
    ]);
    let _cache_guard = match cache_get_or_lock(&key).await {
        ResponseCacheLoad::Hit(cached) => return Ok(Json(cached)),
        ResponseCacheLoad::Load(guard) => guard,
    };
    let service = AnimeSearchService::new().await;
    let result = match shelf {
        CatalogShelf::Trending => service.get_trending_now(source, pagination).await,
        CatalogShelf::Season => service.get_popular_this_season(source, pagination).await,
        CatalogShelf::Alltime => service.get_popular(source, pagination).await,
        CatalogShelf::Upcoming => service.get_upcoming_next_season(source, pagination).await,
    };
    finish_catalog_response(&key, pagination, source, strategy, ttl, result).await
}

pub async fn get_trending(Query(params): Query<SourceQuery>) -> AppResult<impl IntoResponse> {
    get_catalog_shelf(params, CatalogShelf::Trending).await
}

pub async fn get_season(Query(params): Query<SourceQuery>) -> AppResult<impl IntoResponse> {
    get_catalog_shelf(params, CatalogShelf::Season).await
}

pub async fn get_alltime(Query(params): Query<SourceQuery>) -> AppResult<impl IntoResponse> {
    get_catalog_shelf(params, CatalogShelf::Alltime).await
}

pub async fn get_upcoming(Query(params): Query<SourceQuery>) -> AppResult<impl IntoResponse> {
    get_catalog_shelf(params, CatalogShelf::Upcoming).await
}

/// GET /anime/calendar
///
/// External airing schedule from AniList only. It is intentionally independent
/// from sources, streams, library, downloads and watch progress.
pub async fn get_calendar(Query(params): Query<CalendarQuery>) -> AppResult<impl IntoResponse> {
    let (default_season, default_year) = current_calendar_season();
    let season = normalize_calendar_season(params.season.as_deref())
        .map(str::to_string)
        .unwrap_or_else(|| default_season.to_string());
    let year = params.year.unwrap_or(default_year);
    let page = params.page.unwrap_or(1).clamp(1, 10);
    let per_page = params.per_page.unwrap_or(50).clamp(1, 50);

    let key = cache_key(&[
        "calendar",
        "v2",
        &season,
        &year.to_string(),
        &page.to_string(),
        &per_page.to_string(),
    ]);

    let _cache_guard = match cache_get_or_lock(&key).await {
        ResponseCacheLoad::Hit(cached) => return Ok(Json(cached)),
        ResponseCacheLoad::Load(guard) => guard,
    };

    let http = SharedHttpClient::global().await;
    let gql = r#"
query AiringCalendar($page: Int, $perPage: Int, $season: MediaSeason, $year: Int) {
  Page(page: $page, perPage: $perPage) {
    pageInfo { total currentPage hasNextPage perPage }
    media(
      type: ANIME
      season: $season
      seasonYear: $year
      sort: [POPULARITY_DESC]
    ) {
      id
      title { romaji english native }
      status
      format
      season
      seasonYear
      episodes
      duration
      genres
      siteUrl
      coverImage { extraLarge large medium color }
      bannerImage
      nextAiringEpisode { airingAt timeUntilAiring episode }
      airingSchedule(page: 1, perPage: 24) {
        nodes {
          id
          airingAt
          timeUntilAiring
          episode
        }
      }
    }
  }
}"#;

    let response = match http
        .post("https://graphql.anilist.co")
        .json(&json!({
            "query": gql,
            "variables": {
                "page": page,
                "perPage": per_page,
                "season": season,
                "year": year,
            }
        }))
        .send()
        .await
    {
        Ok(response) => response,
        Err(error) => {
            if let Some(stale) = cache_get_stale(&key).await {
                return Ok(Json(stale));
            }
            return Err(error.into());
        }
    };

    if !response.status().is_success() {
        if let Some(stale) = cache_get_stale(&key).await {
            return Ok(Json(stale));
        }
        return Err(AppError::ExternalApi(
            "AniList calendar fetch failed".into(),
        ));
    }

    let body: serde_json::Value = match response.json().await {
        Ok(body) => body,
        Err(error) => {
            if let Some(stale) = cache_get_stale(&key).await {
                return Ok(Json(stale));
            }
            return Err(error.into());
        }
    };
    let mut releases = body
        .pointer("/data/Page/media")
        .and_then(|value| value.as_array())
        .map(|items| {
            items
                .iter()
                .flat_map(calendar_releases_from_media)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    // Hydrate cached PT-BR titles onto AniList calendar releases when available
    let ttls = metadata_cache::MetadataCacheTtls::load();
    let mut cached_titles = std::collections::HashMap::<i64, String>::new();
    for item in &mut releases {
        if let Some(aid) = item.get("animeId").and_then(|v| v.as_i64()) {
            let pt_title = if let Some(found) = cached_titles.get(&aid) {
                Some(found.clone())
            } else {
                let mkey = metadata_cache::merged_anime_cache_key(aid as i32, "pt-BR");
                let fetched = metadata_cache::get::<AnimeDetailResponse>(&mkey, ttls.merged)
                    .await
                    .and_then(|r| r.data.titles.portuguese)
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                if let Some(ref title) = fetched {
                    cached_titles.insert(aid, title.clone());
                }
                fetched
            };
            if let Some(pt_title) = pt_title {
                if let Some(obj) = item.as_object_mut() {
                    obj.insert("displayTitle".to_string(), json!(pt_title));
                }
            }
        }
    }

    releases.sort_by_key(|item| {
        item.get("airingAt")
            .and_then(|value| value.as_i64())
            .unwrap_or(i64::MAX)
    });

    let page_info = body
        .pointer("/data/Page/pageInfo")
        .cloned()
        .unwrap_or_else(|| json!({}));

    let response = json!({
        "ok": true,
        "cached": false,
        "season": season,
        "year": year,
        "timezone": "America/Sao_Paulo",
        "page": page,
        "perPage": per_page,
        "pageInfo": page_info,
        "data": releases,
        "source": {
            "primary": "anilist",
            "strategy": "calendar"
        }
    });

    cache_set(&key, &response, TTL_CALENDAR).await;
    Ok(Json(response))
}

fn calendar_releases_from_media(media: &serde_json::Value) -> Vec<serde_json::Value> {
    let Some(id) = media.get("id").and_then(|value| value.as_i64()) else {
        return Vec::new();
    };
    let nodes = media
        .pointer("/airingSchedule/nodes")
        .and_then(|value| value.as_array())
        .cloned()
        .unwrap_or_else(|| {
            media
                .get("nextAiringEpisode")
                .cloned()
                .map(|value| vec![value])
                .unwrap_or_default()
        });

    nodes
        .iter()
        .filter_map(|schedule| {
            let schedule_id = schedule.get("id").and_then(|value| value.as_i64());
            let airing_at = schedule.get("airingAt")?.as_i64()?;
            let episode = schedule.get("episode").and_then(|value| value.as_i64())?;

            Some(json!({
                "id": schedule_id
                    .map(|value| format!("anilist-schedule:{}", value))
                    .unwrap_or_else(|| format!("anilist:{}:{}", id, episode)),
                "animeId": id,
                "title": media.get("title").cloned().unwrap_or_else(|| json!({})),
                "displayTitle": media.pointer("/title/english")
                    .or_else(|| media.pointer("/title/romaji"))
                    .or_else(|| media.pointer("/title/native"))
                    .and_then(|value| value.as_str())
                    .unwrap_or("Anime"),
                "episode": episode,
                "airingAt": airing_at,
                "timeUntilAiring": schedule.get("timeUntilAiring").and_then(|value| value.as_i64()).unwrap_or(0),
                "format": media.get("format").cloned().unwrap_or(serde_json::Value::Null),
                "season": media.get("season").cloned().unwrap_or(serde_json::Value::Null),
                "seasonYear": media.get("seasonYear").cloned().unwrap_or(serde_json::Value::Null),
                "episodes": media.get("episodes").cloned().unwrap_or(serde_json::Value::Null),
                "duration": media.get("duration").cloned().unwrap_or(serde_json::Value::Null),
                "genres": media
                    .get("genres")
                    .and_then(|value| value.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|g| g.as_str())
                            .map(crate::domain::enrichment::localization::localize_genre)
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default(),
                "siteUrl": media.get("siteUrl").cloned().unwrap_or(serde_json::Value::Null),
                "coverImage": media.get("coverImage").cloned().unwrap_or_else(|| json!({})),
                "bannerImage": media.get("bannerImage").cloned().unwrap_or(serde_json::Value::Null),
            }))
        })
        .collect()
}

fn normalize_calendar_season(value: Option<&str>) -> Option<&'static str> {
    match value?.trim().to_ascii_uppercase().as_str() {
        "WINTER" | "INVERNO" => Some("WINTER"),
        "SPRING" | "PRIMAVERA" => Some("SPRING"),
        "SUMMER" | "VERAO" | "VERÃO" => Some("SUMMER"),
        "FALL" | "AUTUMN" | "OUTONO" => Some("FALL"),
        _ => None,
    }
}

fn current_calendar_season() -> (&'static str, i32) {
    let now = Local::now();
    let season = match now.month() {
        1..=3 => "WINTER",
        4..=6 => "SPRING",
        7..=9 => "SUMMER",
        _ => "FALL",
    };
    (season, now.year())
}

/// GET /anime/genres
pub async fn get_genres(Query(params): Query<SourceQuery>) -> AppResult<impl IntoResponse> {
    let key = cache_key(&["genres", "v2", params.source.as_deref().unwrap_or("auto")]);

    let _cache_guard = match cache_get_or_lock(&key).await {
        ResponseCacheLoad::Hit(cached) => return Ok(Json(cached)),
        ResponseCacheLoad::Load(guard) => guard,
    };

    let http = SharedHttpClient::global().await;

    debug!("Fetching genres from AniList (GraphQL)");

    let gql = r#"{
  GenreCollection
  MediaTagCollection {
    name
    description
    category
    isAdult
  }
}"#;

    let response = match http
        .post("https://graphql.anilist.co")
        .json(&json!({ "query": gql }))
        .send()
        .await
    {
        Ok(response) => response,
        Err(error) => {
            if let Some(stale) = cache_get_stale(&key).await {
                return Ok(Json(stale));
            }
            return Err(error.into());
        }
    };

    if !response.status().is_success() {
        if let Some(stale) = cache_get_stale(&key).await {
            return Ok(Json(stale));
        }
        return Err(AppError::ExternalApi("AniList genres fetch failed".into()));
    }

    let body: serde_json::Value = match response.json().await {
        Ok(body) => body,
        Err(error) => {
            if let Some(stale) = cache_get_stale(&key).await {
                return Ok(Json(stale));
            }
            return Err(error.into());
        }
    };
    let genres = body
        .pointer("/data/GenreCollection")
        .cloned()
        .unwrap_or(json!([]));
    let tags = body
        .pointer("/data/MediaTagCollection")
        .cloned()
        .unwrap_or(json!([]));

    let response = json!({
        "ok": true,
        "cached": false,
        "data": {
            "genres": genres,
            "tags": tags
        }
    });

    cache_set(&key, &response, TTL_GENRES).await;
    Ok(Json(response))
}

#[derive(Debug, Deserialize)]
pub struct CharacterDetailQuery {
    #[serde(alias = "mediaId", alias = "media_id")]
    pub media_id: Option<i32>,
}

/// GET /anime/character/:id
pub async fn get_character_detail(
    Path(id): Path<i32>,
    Query(params): Query<CharacterDetailQuery>,
) -> AppResult<impl IntoResponse> {
    if id <= 0 {
        return Err(AppError::BadRequest("Invalid character id".into()));
    }
    let media_id = params.media_id.filter(|&m| m > 0);
    let key = format!("v2:character:{}:{}", id, media_id.unwrap_or(0));

    let _guard = match cache_get_or_lock(&key).await {
        ResponseCacheLoad::Hit(cached) => return Ok(Json(cached)),
        ResponseCacheLoad::Load(guard) => guard,
    };

    let gql = if media_id.is_some() {
        r#"
        query ($id: Int!, $mediaId: Int!) {
          Character(id: $id) {
            id
            name { full native alternative }
            image { large medium }
            description(asHtml: false)
            gender
            age
            bloodType
            dateOfBirth { year month day }
            favourites
            siteUrl
            media(sort: [START_DATE_DESC], type: ANIME, perPage: 30) {
              edges {
                characterRole
                node {
                  id
                  format
                  seasonYear
                  startDate { year }
                  title { romaji english userPreferred }
                  coverImage { large medium }
                }
                voiceActors(language: JAPANESE) {
                  id
                  name { full native }
                  image { large medium }
                  languageV2
                }
              }
            }
          }
          Media(id: $mediaId) {
            characters(page: 1, perPage: 50, sort: [ROLE, RELEVANCE]) {
              edges {
                role
                node {
                  id
                  name { full native alternative }
                  image { large medium }
                }
              }
            }
          }
        }
        "#
    } else {
        r#"
        query ($id: Int!) {
          Character(id: $id) {
            id
            name { full native alternative }
            image { large medium }
            description(asHtml: false)
            gender
            age
            bloodType
            dateOfBirth { year month day }
            favourites
            siteUrl
            media(sort: [START_DATE_DESC], type: ANIME, perPage: 30) {
              edges {
                characterRole
                node {
                  id
                  format
                  seasonYear
                  startDate { year }
                  title { romaji english userPreferred }
                  coverImage { large medium }
                }
                voiceActors(language: JAPANESE) {
                  id
                  name { full native }
                  image { large medium }
                  languageV2
                }
              }
            }
          }
        }
        "#
    };

    let variables = if let Some(mid) = media_id {
        json!({ "id": id, "mediaId": mid })
    } else {
        json!({ "id": id })
    };

    let http = SharedHttpClient::global().await;
    let res = http
        .post("https://graphql.anilist.co")
        .json(&json!({ "query": gql, "variables": variables }))
        .send()
        .await
        .map_err(|e| AppError::ExternalApi(format!("AniList character request failed: {e}")))?;

    if !res.status().is_success() {
        return Err(AppError::ExternalApi(format!(
            "AniList character fetch failed ({})",
            res.status()
        )));
    }

    let payload: serde_json::Value = res
        .json()
        .await
        .map_err(|e| AppError::ExternalApi(format!("Invalid AniList character JSON: {e}")))?;

    let Some(ch) = payload.pointer("/data/Character").filter(|v| !v.is_null()) else {
        return Err(AppError::NotFound(format!("Character {id} not found")));
    };

    let mut role: Option<String> = None;
    let mut voice_actor: Option<serde_json::Value> = None;
    let mut appearances: Vec<serde_json::Value> = Vec::new();
    let mut seen_appearance_ids = std::collections::HashSet::new();
    if let Some(edges) = ch.pointer("/media/edges").and_then(|v| v.as_array()) {
        let pick_edge = media_id
            .and_then(|mid| {
                edges
                    .iter()
                    .find(|e| e.pointer("/node/id").and_then(|v| v.as_i64()) == Some(mid as i64))
            })
            .or_else(|| {
                edges.iter().find(|e| {
                    e.pointer("/voiceActors")
                        .and_then(|v| v.as_array())
                        .map(|a| !a.is_empty())
                        .unwrap_or(false)
                })
            })
            .or_else(|| edges.first());
        if let Some(edge) = pick_edge {
            role = edge
                .get("characterRole")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let va_opt = edge
                .pointer("/voiceActors")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.first())
                .or_else(|| {
                    edges.iter().find_map(|e| {
                        e.pointer("/voiceActors")
                            .and_then(|v| v.as_array())
                            .and_then(|arr| arr.first())
                    })
                });
            if let Some(va) = va_opt {
                voice_actor = Some(json!({
                    "id": va.get("id").and_then(|v| v.as_i64()),
                    "name": va.pointer("/name/full").and_then(|v| v.as_str()).unwrap_or(""),
                    "nativeName": va.pointer("/name/native").and_then(|v| v.as_str()),
                    "image": va.pointer("/image/large").or_else(|| va.pointer("/image/medium")).and_then(|v| v.as_str()),
                    "language": va.get("languageV2").and_then(|v| v.as_str()),
                }));
            }
        }

        for edge in edges {
            let Some(node) = edge.get("node") else {
                continue;
            };
            if node
                .get("format")
                .and_then(|v| v.as_str())
                .map(|f| f.eq_ignore_ascii_case("MUSIC"))
                .unwrap_or(false)
            {
                continue;
            }
            let Some(mid) = node.get("id").and_then(|v| v.as_i64()) else {
                continue;
            };
            if !seen_appearance_ids.insert(mid) {
                continue;
            }
            let title = node
                .pointer("/title/userPreferred")
                .or_else(|| node.pointer("/title/english"))
                .or_else(|| node.pointer("/title/romaji"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if title.is_empty() {
                continue;
            }
            let year = node
                .get("seasonYear")
                .and_then(|v| v.as_i64())
                .or_else(|| node.pointer("/startDate/year").and_then(|v| v.as_i64()));
            appearances.push(json!({
                "id": mid,
                "title": title,
                "cover": node
                    .pointer("/coverImage/large")
                    .or_else(|| node.pointer("/coverImage/medium"))
                    .and_then(|v| v.as_str()),
                "year": year,
                "role": edge.get("characterRole").and_then(|v| v.as_str()),
            }));
        }
    }

    let mut related_characters: Vec<serde_json::Value> = Vec::new();
    if let Some(edges) = payload
        .pointer("/data/Media/characters/edges")
        .and_then(|v| v.as_array())
    {
        for edge in edges {
            let Some(node) = edge.get("node") else {
                continue;
            };
            let Some(cid) = node.get("id").and_then(|v| v.as_i64()) else {
                continue;
            };
            let name = node
                .pointer("/name/full")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            if name.is_empty() {
                continue;
            }
            let alt: Vec<String> = node
                .pointer("/name/alternative")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|item| item.as_str())
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect()
                })
                .unwrap_or_default();
            related_characters.push(json!({
                "id": cid,
                "name": name,
                "nativeName": node.pointer("/name/native").and_then(|v| v.as_str()),
                "alternativeNames": alt,
                "image": node.pointer("/image/large").or_else(|| node.pointer("/image/medium")).and_then(|v| v.as_str()),
                "role": edge.get("role").and_then(|v| v.as_str()),
            }));
        }
    }

    let alternative_names: Vec<String> = ch
        .pointer("/name/alternative")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();

    let birthday = format_character_birthday(
        ch.pointer("/dateOfBirth/year").and_then(|v| v.as_i64()),
        ch.pointer("/dateOfBirth/month").and_then(|v| v.as_i64()),
        ch.pointer("/dateOfBirth/day").and_then(|v| v.as_i64()),
    );

    let response = json!({
        "ok": true,
        "data": {
            "id": ch.get("id").and_then(|v| v.as_i64()).unwrap_or(id as i64),
            "name": ch.pointer("/name/full").and_then(|v| v.as_str()).unwrap_or(""),
            "nativeName": ch.pointer("/name/native").and_then(|v| v.as_str()),
            "alternativeNames": alternative_names,
            "image": ch.pointer("/image/large").or_else(|| ch.pointer("/image/medium")).and_then(|v| v.as_str()),
            "description": ch.get("description").and_then(|v| v.as_str()),
            "gender": ch.get("gender").and_then(|v| v.as_str()),
            "age": ch.get("age").and_then(|v| v.as_str()),
            "bloodType": ch.get("bloodType").and_then(|v| v.as_str()),
            "birthday": birthday,
            "favourites": ch.get("favourites").and_then(|v| v.as_i64()),
            "siteUrl": ch.get("siteUrl").and_then(|v| v.as_str()),
            "role": role,
            "voiceActor": voice_actor,
            "relatedCharacters": related_characters,
            "appearances": appearances,
        }
    });

    cache_set(&key, &response, TTL_CHARACTER).await;
    Ok(Json(response))
}

/// GET /anime/staff/:id
pub async fn get_staff_detail(
    Path(id): Path<i32>,
) -> AppResult<impl IntoResponse> {
    if id <= 0 {
        return Err(AppError::BadRequest("Invalid staff id".into()));
    }
    let key = format!("v3:staff:{id}");

    let _guard = match cache_get_or_lock(&key).await {
        ResponseCacheLoad::Hit(cached) => return Ok(Json(cached)),
        ResponseCacheLoad::Load(guard) => guard,
    };

    let gql = r#"
        query ($id: Int!) {
          Staff(id: $id) {
            id
            name { full native alternative }
            image { large medium }
            description(asHtml: false)
            languageV2
            gender
            age
            dateOfBirth { year month day }
            dateOfDeath { year month day }
            homeTown
            primaryOccupations
            favourites
            siteUrl
            characterMedia(sort: [START_DATE_DESC], perPage: 50) {
              edges {
                characterRole
                node {
                  id
                  type
                  format
                  seasonYear
                  startDate { year }
                  title { romaji english userPreferred }
                  coverImage { large medium }
                }
                characters {
                  id
                  name { full native }
                  image { large medium }
                }
              }
            }
            staffMedia(sort: [START_DATE_DESC], type: ANIME, perPage: 50) {
              edges {
                staffRole
                node {
                  id
                  format
                  seasonYear
                  startDate { year }
                  title { romaji english userPreferred }
                  coverImage { large medium }
                }
              }
            }
          }
        }
    "#;

    let http = SharedHttpClient::global().await;
    let res = http
        .post("https://graphql.anilist.co")
        .json(&json!({ "query": gql, "variables": { "id": id } }))
        .send()
        .await
        .map_err(|e| AppError::ExternalApi(format!("AniList staff request failed: {e}")))?;

    if !res.status().is_success() {
        return Err(AppError::ExternalApi(format!(
            "AniList staff fetch failed ({})",
            res.status()
        )));
    }

    let payload: serde_json::Value = res
        .json()
        .await
        .map_err(|e| AppError::ExternalApi(format!("Invalid AniList staff JSON: {e}")))?;

    let Some(st) = payload.pointer("/data/Staff").filter(|v| !v.is_null()) else {
        return Err(AppError::NotFound(format!("Staff {id} not found")));
    };

    let birthday = format_character_birthday(
        st.pointer("/dateOfBirth/year").and_then(|v| v.as_i64()),
        st.pointer("/dateOfBirth/month").and_then(|v| v.as_i64()),
        st.pointer("/dateOfBirth/day").and_then(|v| v.as_i64()),
    );
    let occupations: Vec<String> = st
        .get("primaryOccupations")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();

    let mut works: Vec<serde_json::Value> = Vec::new();
    let mut seen_ids = std::collections::HashSet::new();
    if let Some(edges) = st.pointer("/staffMedia/edges").and_then(|v| v.as_array()) {
        for edge in edges {
            let Some(node) = edge.get("node") else {
                continue;
            };
            if node
                .get("format")
                .and_then(|v| v.as_str())
                .map(|f| f.eq_ignore_ascii_case("MUSIC"))
                .unwrap_or(false)
            {
                continue;
            }
            let Some(mid) = node.get("id").and_then(|v| v.as_i64()) else {
                continue;
            };
            if !seen_ids.insert(mid) {
                continue;
            }
            let title = node
                .pointer("/title/userPreferred")
                .or_else(|| node.pointer("/title/english"))
                .or_else(|| node.pointer("/title/romaji"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if title.is_empty() {
                continue;
            }
            let year = node
                .get("seasonYear")
                .and_then(|v| v.as_i64())
                .or_else(|| node.pointer("/startDate/year").and_then(|v| v.as_i64()));
            works.push(json!({
                "id": mid,
                "title": title,
                "cover": node.pointer("/coverImage/large").or_else(|| node.pointer("/coverImage/medium")).and_then(|v| v.as_str()),
                "role": edge.get("staffRole").and_then(|v| v.as_str()),
                "year": year,
            }));
        }
    }

    let mut voiced_characters: Vec<serde_json::Value> = Vec::new();
    let mut seen_char_media = std::collections::HashSet::new();
    if let Some(edges) = st
        .pointer("/characterMedia/edges")
        .and_then(|v| v.as_array())
    {
        for edge in edges {
            let Some(media) = edge.get("node") else {
                continue;
            };
            if media.get("type").and_then(|v| v.as_str()) != Some("ANIME") {
                continue;
            }
            if media
                .get("format")
                .and_then(|v| v.as_str())
                .map(|f| f.eq_ignore_ascii_case("MUSIC"))
                .unwrap_or(false)
            {
                continue;
            }
            let anime_id = media.get("id").and_then(|v| v.as_i64());
            let anime_title = media
                .pointer("/title/userPreferred")
                .or_else(|| media.pointer("/title/english"))
                .or_else(|| media.pointer("/title/romaji"))
                .and_then(|v| v.as_str());
            let anime_cover = media
                .pointer("/coverImage/large")
                .or_else(|| media.pointer("/coverImage/medium"))
                .and_then(|v| v.as_str());
            let year = media
                .get("seasonYear")
                .and_then(|v| v.as_i64())
                .or_else(|| media.pointer("/startDate/year").and_then(|v| v.as_i64()));
            let role = edge.get("characterRole").and_then(|v| v.as_str());

            let Some(chars) = edge.get("characters").and_then(|v| v.as_array()) else {
                continue;
            };
            for ch in chars {
                let Some(cid) = ch.get("id").and_then(|v| v.as_i64()) else {
                    continue;
                };
                if !seen_char_media.insert((cid, anime_id.unwrap_or(0))) {
                    continue;
                }
                let name = ch
                    .pointer("/name/full")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                if name.is_empty() {
                    continue;
                }
                voiced_characters.push(json!({
                    "id": cid,
                    "name": name,
                    "nativeName": ch.pointer("/name/native").and_then(|v| v.as_str()),
                    "image": ch.pointer("/image/large").or_else(|| ch.pointer("/image/medium")).and_then(|v| v.as_str()),
                    "role": role,
                    "animeId": anime_id,
                    "animeTitle": anime_title,
                    "animeCover": anime_cover,
                    "year": year,
                }));
            }
        }
    }

    let response = json!({
        "ok": true,
        "data": {
            "id": st.get("id").and_then(|v| v.as_i64()).unwrap_or(id as i64),
            "name": st.pointer("/name/full").and_then(|v| v.as_str()).unwrap_or(""),
            "nativeName": st.pointer("/name/native").and_then(|v| v.as_str()),
            "image": st.pointer("/image/large").or_else(|| st.pointer("/image/medium")).and_then(|v| v.as_str()),
            "description": st.get("description").and_then(|v| v.as_str()),
            "language": st.get("languageV2").and_then(|v| v.as_str()),
            "gender": st.get("gender").and_then(|v| v.as_str()),
            "age": st.get("age").and_then(|v| v.as_i64()),
            "birthday": birthday,
            "homeTown": st.get("homeTown").and_then(|v| v.as_str()),
            "occupations": occupations,
            "favourites": st.get("favourites").and_then(|v| v.as_i64()),
            "siteUrl": st.get("siteUrl").and_then(|v| v.as_str()),
            "works": works,
            "voicedCharacters": voiced_characters,
        }
    });

    cache_set(&key, &response, TTL_CHARACTER).await;
    Ok(Json(response))
}

/// GET /anime/studio/:id
pub async fn get_studio_detail(
    Path(id): Path<i32>,
) -> AppResult<impl IntoResponse> {
    if id <= 0 {
        return Err(AppError::BadRequest("Invalid studio id".into()));
    }
    let key = format!("v2:studio:{id}");

    let _guard = match cache_get_or_lock(&key).await {
        ResponseCacheLoad::Hit(cached) => return Ok(Json(cached)),
        ResponseCacheLoad::Load(guard) => guard,
    };

    let gql = r#"
        query ($id: Int!) {
          Studio(id: $id) {
            id
            name
            isAnimationStudio
            favourites
            siteUrl
            media(sort: [START_DATE_DESC], perPage: 50) {
              nodes {
                id
                type
                format
                seasonYear
                startDate { year }
                title { romaji english userPreferred }
                coverImage { large medium }
              }
            }
          }
        }
    "#;

    let http = SharedHttpClient::global().await;
    let res = http
        .post("https://graphql.anilist.co")
        .json(&json!({ "query": gql, "variables": { "id": id } }))
        .send()
        .await
        .map_err(|e| AppError::ExternalApi(format!("AniList studio request failed: {e}")))?;

    if !res.status().is_success() {
        return Err(AppError::ExternalApi(format!(
            "AniList studio fetch failed ({})",
            res.status()
        )));
    }

    let payload: serde_json::Value = res
        .json()
        .await
        .map_err(|e| AppError::ExternalApi(format!("Invalid AniList studio JSON: {e}")))?;

    let Some(studio) = payload.pointer("/data/Studio").filter(|v| !v.is_null()) else {
        return Err(AppError::NotFound(format!("Studio {id} not found")));
    };

    let mut works: Vec<serde_json::Value> = Vec::new();
    let mut seen_ids = std::collections::HashSet::new();
    if let Some(nodes) = studio.pointer("/media/nodes").and_then(|v| v.as_array()) {
        for node in nodes {
            if node.get("type").and_then(|v| v.as_str()) != Some("ANIME") {
                continue;
            }
            if node
                .get("format")
                .and_then(|v| v.as_str())
                .map(|f| f.eq_ignore_ascii_case("MUSIC"))
                .unwrap_or(false)
            {
                continue;
            }
            let Some(mid) = node.get("id").and_then(|v| v.as_i64()) else {
                continue;
            };
            if !seen_ids.insert(mid) {
                continue;
            }
            let title = node
                .pointer("/title/userPreferred")
                .or_else(|| node.pointer("/title/english"))
                .or_else(|| node.pointer("/title/romaji"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if title.is_empty() {
                continue;
            }
            let year = node
                .get("seasonYear")
                .and_then(|v| v.as_i64())
                .or_else(|| node.pointer("/startDate/year").and_then(|v| v.as_i64()));
            works.push(json!({
                "id": mid,
                "title": title,
                "cover": node
                    .pointer("/coverImage/large")
                    .or_else(|| node.pointer("/coverImage/medium"))
                    .and_then(|v| v.as_str()),
                "year": year,
                "format": node.get("format").and_then(|v| v.as_str()),
            }));
        }
    }

    let response = json!({
        "ok": true,
        "data": {
            "id": studio.get("id").and_then(|v| v.as_i64()).unwrap_or(id as i64),
            "name": studio.get("name").and_then(|v| v.as_str()).unwrap_or(""),
            "isAnimationStudio": studio.get("isAnimationStudio").and_then(|v| v.as_bool()).unwrap_or(true),
            "favourites": studio.get("favourites").and_then(|v| v.as_i64()),
            "siteUrl": studio.get("siteUrl").and_then(|v| v.as_str()),
            "works": works,
        }
    });

    cache_set(&key, &response, TTL_CHARACTER).await;
    Ok(Json(response))
}

/// GET /anime/media-preview/:id
pub async fn get_anime_preview(
    Path(id): Path<i32>,
) -> AppResult<impl IntoResponse> {
    if id <= 0 {
        return Err(AppError::BadRequest("Invalid anime id".into()));
    }
    let key = format!("v1:media_preview:{id}");

    let _guard = match cache_get_or_lock(&key).await {
        ResponseCacheLoad::Hit(cached) => return Ok(Json(cached)),
        ResponseCacheLoad::Load(guard) => guard,
    };

    let gql = r#"
        query ($id: Int!) {
          Media(id: $id, type: ANIME) {
            id
            format
            seasonYear
            episodes
            averageScore
            title { romaji english userPreferred }
            coverImage { large medium }
          }
        }
    "#;

    let http = SharedHttpClient::global().await;
    let res = http
        .post("https://graphql.anilist.co")
        .json(&json!({ "query": gql, "variables": { "id": id } }))
        .send()
        .await
        .map_err(|e| AppError::ExternalApi(format!("AniList preview request failed: {e}")))?;

    if !res.status().is_success() {
        return Err(AppError::ExternalApi(format!(
            "AniList preview fetch failed ({})",
            res.status()
        )));
    }

    let payload: serde_json::Value = res
        .json()
        .await
        .map_err(|e| AppError::ExternalApi(format!("Invalid AniList preview JSON: {e}")))?;

    let Some(media) = payload.pointer("/data/Media").filter(|v| !v.is_null()) else {
        return Err(AppError::NotFound(format!("Anime {id} not found")));
    };

    let title = media
        .pointer("/title/userPreferred")
        .or_else(|| media.pointer("/title/english"))
        .or_else(|| media.pointer("/title/romaji"))
        .and_then(|v| v.as_str())
        .unwrap_or("");

    let response = json!({
        "ok": true,
        "data": {
            "id": media.get("id").and_then(|v| v.as_i64()).unwrap_or(id as i64),
            "title": title,
            "cover": media
                .pointer("/coverImage/large")
                .or_else(|| media.pointer("/coverImage/medium"))
                .and_then(|v| v.as_str()),
            "year": media.get("seasonYear").and_then(|v| v.as_i64()),
            "format": media.get("format").and_then(|v| v.as_str()),
            "episodes": media.get("episodes").and_then(|v| v.as_i64()),
            "score": media.get("averageScore").and_then(|v| v.as_i64()),
        }
    });

    cache_set(&key, &response, TTL_CHARACTER).await;
    Ok(Json(response))
}

fn format_character_birthday(
    year: Option<i64>,
    month: Option<i64>,
    day: Option<i64>,
) -> Option<String> {
    match (year, month, day) {
        (Some(y), Some(m), Some(d)) => Some(format!("{d:02}/{m:02}/{y}")),
        (None, Some(m), Some(d)) => Some(format!("{d:02}/{m:02}")),
        (Some(y), None, None) => Some(y.to_string()),
        _ => None,
    }
}

/// GET /anime/:id
pub async fn get_anime_detail(
    Path(id): Path<i32>,
    Query(params): Query<AnimeMetadataQuery>,
) -> AppResult<impl IntoResponse> {
    let locale = metadata_cache::normalize_locale(params.locale.as_deref());
    let key = metadata_cache::merged_anime_cache_key(id, &locale);
    let ttls = metadata_cache::MetadataCacheTtls::load();

    if let Some(mut cached) = metadata_cache::get::<AnimeDetailResponse>(&key, ttls.merged).await {
        cached.cached = true;
        let json_value = serde_json::to_value(&cached).unwrap_or(json!({"ok": false}));
        return Ok(Json(apply_metadata_filter(id, json_value).await));
    }

    let lock = request_lock(format!("merged-anime:{key}")).await;
    let _guard = lock.lock().await;
    if let Some(mut cached) = metadata_cache::get::<AnimeDetailResponse>(&key, ttls.merged).await {
        cached.cached = true;
        let json_value = serde_json::to_value(&cached).unwrap_or(json!({"ok": false}));
        return Ok(Json(apply_metadata_filter(id, json_value).await));
    }

    let client = AnilistClient::new().await;
    let raw_data = client
        .fetch_full_media_with_policy(id, CachePolicy::UseCache)
        .await
        .unwrap_or(None);

    let Some(raw_json) = raw_data else {
        if let Some(mut stale) =
            metadata_cache::get_stale::<AnimeDetailResponse>(&key, ttls.stale).await
        {
            stale.cached = true;
            return Ok(Json(
                serde_json::to_value(stale).unwrap_or(json!({"ok": false})),
            ));
        }
        if let Some(summary) = crate::infra::external::tmdb::load_tmdb_fallback_summary(id).await {
            let detail =
                enrich_detail_with_timeout(anime_detail_from_summary(&summary), &locale, id).await;
            let response = AnimeDetailResponse {
                ok: true,
                cached: true,
                data: detail,
                source: ResponseSource {
                    primary: "tmdb".to_string(),
                    strategy: "detail_fallback".to_string(),
                },
            };
            metadata_cache::set(&key, &response, OUTAGE_CACHE_TTL).await;
            return Ok(Json(
                serde_json::to_value(response).unwrap_or(json!({"ok": false})),
            ));
        }
        // Fallback 2: Jikan via cached id_mappings_cache (when AniList is down)
        if let Some(detail) = load_jikan_fallback_detail(id, &locale).await {
            let response = AnimeDetailResponse {
                ok: true,
                cached: false,
                data: detail,
                source: ResponseSource {
                    primary: "jikan".to_string(),
                    strategy: "detail_fallback".to_string(),
                },
            };
            metadata_cache::set(&key, &response, OUTAGE_CACHE_TTL).await;
            return Ok(Json(
                serde_json::to_value(response).unwrap_or(json!({"ok": false})),
            ));
        }
        // Fallback 3: Local library / watch history snapshot so /info/:id NEVER breaks offline
        if let Some(detail) = load_local_library_fallback_detail(id, &locale).await {
            let response = AnimeDetailResponse {
                ok: true,
                cached: true,
                data: detail,
                source: ResponseSource {
                    primary: "local_library".to_string(),
                    strategy: "offline_library_fallback".to_string(),
                },
            };
            return Ok(Json(
                serde_json::to_value(response).unwrap_or(json!({"ok": false})),
            ));
        }
        return Err(AppError::NotFound(format!("Anime {} not found", id)));
    };

    let Some(detail) = adapters::anilist::to_anime_detail(&raw_json) else {
        return Err(AppError::ExternalApi(
            "Failed to parse AniList media".into(),
        ));
    };

    let detail = enrich_detail_with_timeout(detail, &locale, id).await;

    let response = AnimeDetailResponse {
        ok: true,
        cached: false,
        data: detail,
        source: ResponseSource {
            primary: "anilist".to_string(),
            strategy: "detail".to_string(),
        },
    };

    metadata_cache::set(&key, &response, ttls.merged).await;
    let json_val = serde_json::to_value(&response).unwrap_or(json!({"ok": false}));
    Ok(Json(apply_metadata_filter(id, json_val).await))
}

/// GET /anime/:id/episodes
pub async fn get_episodes(
    Path(id): Path<i32>,
    Query(_params): Query<EpisodePathQuery>,
) -> AppResult<impl IntoResponse> {
    let key = cache_key(&["episodes_v2", ENRICHMENT_CACHE_VERSION, &id.to_string()]);

    let _cache_guard = match cache_get_or_lock(&key).await {
        ResponseCacheLoad::Hit(cached) => return Ok(Json(cached)),
        ResponseCacheLoad::Load(guard) => guard,
    };

    let anizip_client = AnizipClient::new().await;

    let (results, metadata) = match anizip_client.fetch_anime_data(id).await {
        Ok(value) => value,
        Err(error) => {
            if let Some(stale) = cache_get_stale(&key).await {
                return Ok(Json(stale));
            }
            if let Some(local_eps) = load_local_library_fallback_episodes(id).await {
                let response = EpisodesResponse {
                    ok: true,
                    cached: true,
                    anime_id: EpisodeAnimeId {
                        anilist: id,
                        tvdb: None,
                    },
                    count: local_eps.len(),
                    data: local_eps,
                };
                return Ok(Json(
                    serde_json::to_value(&response).unwrap_or(json!({"ok": false})),
                ));
            }
            return Err(error);
        }
    };

    let tvdb_id = metadata
        .as_ref()
        .and_then(|m| m.mappings.as_ref())
        .and_then(|m| m.thetvdb_id);

    let tmdb_id_owned = metadata
        .as_ref()
        .and_then(|m| m.mappings.as_ref())
        .and_then(|m| m.themoviedb_id.clone());

    let anime_type_hint = metadata
        .as_ref()
        .and_then(|m| m.mappings.as_ref())
        .and_then(|m| m.anime_type.as_deref())
        .unwrap_or("TV");

    // Convert old episodes to normalized format
    let legacy_episodes: Vec<crate::domain::episode::Episode> =
        results.into_iter().flat_map(|r| r.data.episodes).collect();

    let mut episodes = adapters::anizip::to_episodes(legacy_episodes, id, tvdb_id);

    // Enrich with TMDB translations (plus TVDB/cache TMDB ID fallback & PT-BR fallback).
    enricher::enrich_episodes_with_tvdb(
        &mut episodes,
        id,
        tmdb_id_owned.as_deref(),
        tvdb_id,
        anime_type_hint,
    )
    .await;

    // Each AniList ID represents a single anime entry (continuous episodes 1..N).
    // Normalize AniZip's TVDB arc-based season splits so long-running anime
    // (e.g. Naruto Shippuden, One Piece) use continuous episode numbers (1..N)
    // instead of resetting to 1 on every arc/season tab.
    normalize_continuous_anime_episodes(&mut episodes, anime_type_hint);

    let episodes_ttl = if episodes.iter().any(|ep| ep.source.translated) {
        TTL_EPISODES
    } else {
        OUTAGE_CACHE_TTL
    };

    let response = EpisodesResponse {
        ok: true,
        cached: false,
        anime_id: EpisodeAnimeId {
            anilist: id,
            tvdb: tvdb_id,
        },
        count: episodes.len(),
        data: episodes,
    };

    let json_val = serde_json::to_value(&response).unwrap_or(json!({"ok": false}));
    cache_set(&key, &json_val, episodes_ttl).await;
    Ok(Json(apply_episodes_filter(id, json_val).await))
}

async fn apply_metadata_filter(anime_id: i32, payload: serde_json::Value) -> serde_json::Value {
    let Some(bus) = crate::plugins::global_hook_bus() else {
        return payload;
    };
    if !bus.has_interceptors("filter_metadata") {
        return payload;
    }
    let mut ctx = crate::plugins::PluginContext::default_for_test();
    ctx.anime = Some(json!({ "anilistId": anime_id }));
    match bus
        .intercept(
            "filter_metadata",
            ctx,
            payload.clone(),
            crate::plugins::hook_bus::DEFAULT_INTERCEPT_TIMEOUT_MS,
        )
        .await
    {
        crate::plugins::InterceptResult::Continue(next) => next,
        crate::plugins::InterceptResult::Cancelled => payload,
    }
}

async fn apply_episodes_filter(anime_id: i32, payload: serde_json::Value) -> serde_json::Value {
    let Some(bus) = crate::plugins::global_hook_bus() else {
        return payload;
    };
    if !bus.has_interceptors("filter_episodes") {
        return payload;
    }
    let mut ctx = crate::plugins::PluginContext::default_for_test();
    ctx.anime = Some(json!({ "anilistId": anime_id }));
    match bus
        .intercept(
            "filter_episodes",
            ctx,
            payload.clone(),
            crate::plugins::hook_bus::DEFAULT_INTERCEPT_TIMEOUT_MS,
        )
        .await
    {
        crate::plugins::InterceptResult::Continue(next) => next,
        crate::plugins::InterceptResult::Cancelled => payload,
    }
}

fn normalize_continuous_anime_episodes(
    episodes: &mut [crate::domain::models::Episode],
    anime_type_hint: &str,
) {
    let mut seasons = std::collections::HashSet::new();
    let mut seen_numbers = std::collections::HashSet::new();
    let mut has_duplicate_numbers = false;

    for ep in episodes.iter() {
        if let Some(season) = ep.season_number.filter(|&s| s > 0) {
            seasons.insert(season);
        }
        if ep.number > 0 && !seen_numbers.insert(ep.number) {
            has_duplicate_numbers = true;
        }
    }

    let spans_multiple_seasons = seasons.len() > 1;
    let has_absolute_numbers = episodes
        .iter()
        .any(|ep| ep.absolute_number.is_some_and(|abs| abs > 0));

    if (spans_multiple_seasons || has_duplicate_numbers) && has_absolute_numbers {
        for ep in episodes.iter_mut() {
            if let Some(abs) = ep.absolute_number.filter(|&abs| abs > 0) {
                ep.number = abs;
            }
        }
    }

    for ep in episodes.iter_mut() {
        ep.season_number = Some(1);
    }

    episodes.sort_by(|a, b| {
        a.number
            .cmp(&b.number)
            .then_with(|| a.absolute_number.cmp(&b.absolute_number))
    });

    let is_standalone_short = !anime_type_hint.eq_ignore_ascii_case("TV") || episodes.len() <= 3;
    if is_standalone_short && episodes.first().is_some_and(|first| first.number > 1) {
        for (idx, ep) in episodes.iter_mut().enumerate() {
            ep.number = (idx + 1) as i32;
        }
    }
}

fn anime_detail_from_summary(summary: &AnimeSummary) -> AnimeDetail {
    let tmdb_url = summary.ids.tmdb.as_deref().and_then(|value| {
        let value = value.trim();
        if value.is_empty() {
            return None;
        }
        let normalized = if value.contains('/') {
            value.to_string()
        } else if summary.format == AnimeFormat::Movie {
            format!("movie/{value}")
        } else {
            format!("tv/{value}")
        };
        Some(format!("https://www.themoviedb.org/{normalized}"))
    });

    AnimeDetail {
        id: summary.id.clone(),
        kind: summary.kind.clone(),
        ids: summary.ids.clone(),
        titles: summary.titles.clone(),
        format: summary.format,
        format_label: summary.format_label.clone(),
        status: summary.status,
        status_label: summary.status_label.clone(),
        season: summary.season,
        season_label: summary.season_label.clone(),
        year: summary.year,
        episodes: summary.episodes,
        score: summary.score,
        popularity: summary.popularity,
        synopsis: summary.synopsis.clone(),
        genres: summary.genres.clone(),
        artwork: summary.artwork.clone(),
        trailer: summary.trailer.clone(),
        meta: summary.meta.clone(),
        description: summary.synopsis.clone(),
        duration: None,
        source_material: None,
        source_url: None,
        source_title: None,
        country_of_origin: None,
        start_date: summary.start_date.clone(),
        end_date: None,
        next_airing_episode: None,
        synonyms: Vec::new(),
        characters: Vec::new(),
        staff: Vec::new(),
        studios: Vec::new(),
        relations: Vec::new(),
        favourites: None,
        site_url: tmdb_url,
    }
}

async fn enrich_detail_with_timeout(detail: AnimeDetail, locale: &str, id: i32) -> AnimeDetail {
    let unenriched = detail.clone();
    match tokio::time::timeout(
        std::time::Duration::from_secs(10),
        enricher::enrich_detail_locale(detail, locale, CachePolicy::UseCache),
    )
    .await
    {
        Ok(enriched) => enriched,
        Err(_) => {
            tracing::warn!(
                "TMDB enrichment timed out for anime {}, returning unenriched",
                id
            );
            unenriched
        }
    }
}

async fn load_jikan_fallback_detail(anilist_id: i32, locale: &str) -> Option<AnimeDetail> {
    let pool = crate::db::get_global_pool()?;
    let mapping_json: Option<String> = sqlx::query_scalar(
        "SELECT payload_json FROM id_mappings_cache WHERE anilist_id = ? LIMIT 1",
    )
    .bind(anilist_id as i64)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();
    let resolved = mapping_json
        .as_deref()
        .and_then(|raw| serde_json::from_str::<crate::infra::id_resolver::ResolvedIds>(raw).ok())?;
    let mal_id = resolved.mal_id?;

    let client = SharedHttpClient::global().await;
    let url = format!("https://api.jikan.moe/v4/anime/{mal_id}");
    let resp = client
        .get(&url)
        .timeout(crate::infra::external::circuit_breaker::PROVIDER_REQUEST_TIMEOUT)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let body: serde_json::Value = resp.json().await.ok()?;
    let data = body.get("data")?;
    let title = data
        .get("title_english")
        .and_then(serde_json::Value::as_str)
        .or_else(|| data.get("title").and_then(serde_json::Value::as_str))?
        .to_string();
    let cover = data
        .get("images")
        .and_then(|i| i.get("jpg"))
        .and_then(|j| j.get("large_image_url").or_else(|| j.get("image_url")))
        .and_then(serde_json::Value::as_str)
        .map(ToOwned::to_owned);
    let synopsis = data
        .get("synopsis")
        .and_then(serde_json::Value::as_str)
        .map(ToOwned::to_owned);
    let genres: Vec<String> = data
        .get("genres")
        .and_then(serde_json::Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|g| g.get("name").and_then(serde_json::Value::as_str))
                .map(ToOwned::to_owned)
                .collect()
        })
        .unwrap_or_default();
    let year = data
        .get("year")
        .and_then(serde_json::Value::as_i64)
        .map(|y| y as i32);
    let episodes = data
        .get("episodes")
        .and_then(serde_json::Value::as_i64)
        .map(|e| e as i32);
    let score = data
        .get("score")
        .and_then(serde_json::Value::as_f64)
        .map(|s| s * 10.0);

    let summary = AnimeSummary {
        id: anilist_id.to_string(),
        kind: "anime".to_string(),
        ids: AnimeIds {
            anilist: anilist_id,
            mal: Some(mal_id as i32),
            tvdb: resolved.tvdb_id.map(|v| v as i32),
            tmdb: resolved.tmdb_id.map(|v| v.to_string()),
            anidb: resolved.anidb_id.map(|v| v as i32),
            kitsu: resolved.kitsu_id.map(|v| v as i32),
            anime_planet: None,
        },
        titles: Titles {
            display: title.clone(),
            romaji: data
                .get("title")
                .and_then(serde_json::Value::as_str)
                .map(ToOwned::to_owned),
            english: data
                .get("title_english")
                .and_then(serde_json::Value::as_str)
                .map(ToOwned::to_owned),
            native: data
                .get("title_japanese")
                .and_then(serde_json::Value::as_str)
                .map(ToOwned::to_owned),
            portuguese: None,
        },
        format: AnimeFormat::Tv,
        format_label: "Série".to_string(),
        status: AnimeStatus::Unknown,
        status_label: "Desconhecido".to_string(),
        season: None,
        season_label: None,
        year,
        start_date: None,
        episodes,
        score,
        popularity: None,
        synopsis,
        genres,
        artwork: Artwork {
            cover: cover.clone(),
            poster: cover,
            ..Default::default()
        },
        trailer: None,
        meta: AnimeMeta {
            source: "jikan".to_string(),
            enriched_from: vec!["jikan".to_string()],
            language: locale.to_string(),
            translation_validated: false,
            localized_fields: Vec::new(),
        },
    };
    Some(anime_detail_from_summary(&summary))
}

async fn load_local_library_fallback_detail(anilist_id: i32, locale: &str) -> Option<AnimeDetail> {
    let pool = crate::db::get_global_pool()?;
    let row: Option<(String, Option<String>, Option<String>, Option<i64>)> = sqlx::query_as(
        "SELECT title, cover_url, banner_url, total_episodes
         FROM library_entries
         WHERE anilist_id = ?
         ORDER BY updated_at DESC
         LIMIT 1",
    )
    .bind(anilist_id as i64)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();

    let (title, cover, banner, total_eps) = match row {
        Some(found) => found,
        None => sqlx::query_as(
            "SELECT title, poster, banner, total_episodes
             FROM library_items
             WHERE anilist_id = ?
             ORDER BY updated_at DESC
             LIMIT 1",
        )
        .bind(anilist_id as i64)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten()?,
    };

    let summary = AnimeSummary {
        id: anilist_id.to_string(),
        kind: "anime".to_string(),
        ids: AnimeIds {
            anilist: anilist_id,
            ..Default::default()
        },
        titles: Titles {
            display: title.clone(),
            romaji: Some(title),
            ..Default::default()
        },
        format: AnimeFormat::Tv,
        format_label: "Série".to_string(),
        status: AnimeStatus::Unknown,
        status_label: "Salvo na biblioteca".to_string(),
        season: None,
        season_label: None,
        year: None,
        start_date: None,
        episodes: total_eps.map(|e| e as i32),
        score: None,
        popularity: None,
        synopsis: None,
        genres: Vec::new(),
        artwork: Artwork {
            cover: cover.clone(),
            poster: cover,
            banner,
            ..Default::default()
        },
        trailer: None,
        meta: AnimeMeta {
            source: "local_library".to_string(),
            enriched_from: vec!["library".to_string()],
            language: locale.to_string(),
            translation_validated: false,
            localized_fields: Vec::new(),
        },
    };
    Some(anime_detail_from_summary(&summary))
}

async fn load_local_library_fallback_episodes(anilist_id: i32) -> Option<Vec<Episode>> {
    let pool = crate::db::get_global_pool()?;
    let lib_eps: Option<(Option<i64>, i64)> = sqlx::query_as(
        "SELECT total_episodes, progress FROM library_entries WHERE anilist_id = ? ORDER BY updated_at DESC LIMIT 1",
    )
    .bind(anilist_id as i64)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();

    let max_watched: i64 = sqlx::query_scalar(
        "SELECT COALESCE(CAST(MAX(episode_number) AS INTEGER), 0) FROM watch_progress WHERE anilist_id = ?",
    )
    .bind(anilist_id as i64)
    .fetch_one(pool)
    .await
    .unwrap_or(0);

    let count = lib_eps
        .map(|(tot, prog)| tot.unwrap_or(0).max(prog))
        .unwrap_or(0)
        .max(max_watched);
    if count <= 0 {
        return None;
    }

    let capped = count.min(2000) as i32;
    let eps = (1..=capped)
        .map(|num| Episode {
            id: format!("local-{anilist_id}-{num}"),
            anime_id: EpisodeAnimeId {
                anilist: anilist_id,
                tvdb: None,
            },
            number: num,
            absolute_number: Some(num),
            season_number: Some(1),
            titles: EpisodeTitles {
                display: format!("Episódio {num}"),
                english: None,
                portuguese: Some(format!("Episódio {num}")),
                native: None,
            },
            synopsis: None,
            air_date: None,
            runtime: None,
            aired: true,
            artwork: EpisodeArtwork { thumbnail: None },
            source: EpisodeSource {
                provider: "local_library".to_string(),
                translated: true,
            },
        })
        .collect();
    Some(eps)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stale_cache_candidates_include_compatible_response_versions() {
        assert_eq!(
            stale_cache_candidates("v2:trending:waluna_v17:auto:1:12"),
            vec![
                "v2:trending:waluna_v17:auto:1:12",
                "v2:trending:waluna_v17:auto:1",
                "v2:trending:waluna_v16:auto:1:12",
                "v2:trending:waluna_v15:auto:1:12",
                "v2:trending:waluna_v14:auto:1:12",
                "v2:trending:waluna_v13:auto:1:12",
                "v2:trending:waluna_v11:auto:1:12",
                "v2:trending:waluna_v10:auto:1:12",
                "v2:trending:waluna_v9:auto:1:12",
                "v2:trending:waluna_v8:auto:1:12",
                "v2:trending:waluna_v16:auto:1",
                "v2:trending:waluna_v15:auto:1",
                "v2:trending:waluna_v14:auto:1",
                "v2:trending:waluna_v13:auto:1",
                "v2:trending:waluna_v11:auto:1",
                "v2:trending:waluna_v10:auto:1",
                "v2:trending:waluna_v9:auto:1",
                "v2:trending:waluna_v8:auto:1",
            ]
        );
    }

    #[test]
    fn continuous_long_anime_promotes_absolute_numbers_across_tvdb_seasons() {
        use crate::domain::models::{Episode, EpisodeAnimeId, EpisodeArtwork, EpisodeSource, EpisodeTitles};

        let mk_ep = |season: i32, number: i32, abs: i32, title: &str| Episode {
            id: format!("ep-{abs}"),
            anime_id: EpisodeAnimeId { anilist: 21, tvdb: Some(81797) },
            number,
            absolute_number: Some(abs),
            season_number: Some(season),
            titles: EpisodeTitles {
                display: title.into(),
                english: Some(title.into()),
                portuguese: None,
                native: None,
            },
            synopsis: None,
            air_date: None,
            runtime: None,
            aired: true,
            artwork: EpisodeArtwork { thumbnail: None },
            source: EpisodeSource { provider: "anizip".into(), translated: true },
        };

        let mut eps = vec![
            mk_ep(1, 1, 1, "Ep 1"),
            mk_ep(2, 1, 9, "Usopp"),
            mk_ep(3, 1, 31, "Arlong"),
            mk_ep(1, 2, 2, "Ep 2"),
        ];

        normalize_continuous_anime_episodes(&mut eps, "TV");

        let numbers: Vec<i32> = eps.iter().map(|ep| ep.number).collect();
        assert_eq!(numbers, vec![1, 2, 9, 31]);
        assert!(eps.iter().all(|ep| ep.season_number == Some(1)));
    }

    #[test]
    fn automatic_fallback_catalog_cache_expires_quickly() {
        assert_eq!(
            catalog_cache_ttl(None, "anilist", TTL_TRENDING),
            OUTAGE_CACHE_TTL
        );
        assert_eq!(catalog_cache_ttl(None, "tmdb", TTL_TRENDING), TTL_TRENDING);
    }

    #[test]
    fn explicitly_selected_fallback_keeps_regular_cache_ttl() {
        assert_eq!(
            catalog_cache_ttl(Some("anilist"), "anilist", TTL_TRENDING),
            TTL_TRENDING
        );
    }

    #[test]
    fn stale_cache_candidates_do_not_rewrite_unversioned_keys() {
        assert_eq!(
            stale_cache_candidates("v2:genres:v2:auto"),
            vec!["v2:genres:v2:auto"]
        );
    }

    #[test]
    fn formats_character_birthday_variants() {
        assert_eq!(
            format_character_birthday(Some(1998), Some(5), Some(4)),
            Some("04/05/1998".into())
        );
        assert_eq!(
            format_character_birthday(None, Some(12), Some(25)),
            Some("25/12".into())
        );
        assert_eq!(format_character_birthday(None, None, None), None);
    }
}
