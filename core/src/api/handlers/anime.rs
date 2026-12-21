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
const ENRICHMENT_CACHE_VERSION: &str = "waluna_v17";
const LEGACY_ENRICHMENT_CACHE_VERSIONS: &[&str] = &[
    "waluna_v16", "waluna_v15", "waluna_v14", "waluna_v13", "waluna_v11", "waluna_v10",
    "waluna_v9", "waluna_v8",
];
const OUTAGE_CACHE_TTL: Duration = Duration::from_secs(60);

/// Try to get a cached response. Returns body with cached=true flag.
async fn cache_get(key: &str) -> Option<serde_json::Value> {
    let mut body = crate::db::cache_get_json(metadata_cache::RESPONSE_NAMESPACE, key, None).await?;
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
        let Some(mut body) = crate::db::cache_get_json_stale_within(
            metadata_cache::RESPONSE_NAMESPACE,
            &candidate,
            Some(max_age),
        )
        .await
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
    match crate::db::cache_set_json(metadata_cache::RESPONSE_NAMESPACE, key, body, ttl).await {
        Ok(()) => debug!(cache_key = %key, ttl_secs = ttl.as_secs(), "response cache store"),
        Err(error) => tracing::warn!(cache_key = %key, %error, "response cache store failed"),
    }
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
    finish_catalog_response_with_locale(
        &key,
        pagination,
        forced_source,
        "search",
        TTL_SEARCH,
        &locale,
        search_result,
    )
    .await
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
    let (results, provider) = match result {
        Ok(value) => value,
        Err(error) => return cache_get_stale(key).await.map(Json).ok_or(error),
    };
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
                "genres": media.get("genres").cloned().unwrap_or_else(|| json!([])),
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

    // Enrich with TMDB translations using raw AniZip/TVDB season numbers first.
    enricher::enrich_episodes(&mut episodes, id, tmdb_id_owned.as_deref(), anime_type_hint).await;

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
        std::time::Duration::from_secs(7),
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
}
