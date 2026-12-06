use async_trait::async_trait;
use chrono::Datelike;
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tracing::{debug, info, warn};

use crate::domain::adapters::anilist::{to_anime_summary, AnilistMediaRaw};
use crate::domain::models::AnimeSummary;
use crate::error::{AppError, AppResult};
use crate::infra::SharedHttpClient;

use super::metadata_cache::{self, CachePolicy};
use super::provider_guard::{
    acquire_permit, backoff_remaining, default_backoff_for_status, log_cache, mark_backoff,
    request_lock, retry_after,
};
use super::AnimeProvider;
use super::Pagination;

const ENDPOINT: &str = "https://graphql.anilist.co";
const ANILIST_PROVIDER: &str = "anilist";
const ANILIST_MAX_CONCURRENT: usize = 2;
const ANILIST_DETAILS_MAX_BYTES: usize = 8 * 1024 * 1024;

pub struct AnilistClient {
    http: SharedHttpClient,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "status", content = "media", rename_all = "snake_case")]
enum CachedAnilistMedia {
    Found(serde_json::Value),
    NotFound,
}

impl CachedAnilistMedia {
    fn into_media(self) -> Option<serde_json::Value> {
        match self {
            Self::Found(media) => Some(media),
            Self::NotFound => None,
        }
    }
}

impl AnilistClient {
    pub async fn new() -> Self {
        Self {
            http: SharedHttpClient::global().await,
        }
    }

    /// Fetch full media details from AniList by ID (returns raw JSON value)
    pub async fn fetch_full_media(&self, id: i32) -> AppResult<Option<serde_json::Value>> {
        self.fetch_full_media_with_policy(id, CachePolicy::UseCache)
            .await
    }

    pub async fn fetch_full_media_with_policy(
        &self,
        id: i32,
        policy: CachePolicy,
    ) -> AppResult<Option<serde_json::Value>> {
        let ttls = metadata_cache::MetadataCacheTtls::load();
        let cache_key = metadata_cache::anilist_cache_key(id);
        if policy == CachePolicy::UseCache {
            if let Some(cached) =
                metadata_cache::get::<CachedAnilistMedia>(&cache_key, ttls.anilist).await
            {
                log_cache(ANILIST_PROVIDER, &cache_key, "hit");
                if matches!(cached, CachedAnilistMedia::NotFound) {
                    debug!(id, "cache_negative_hit");
                }
                return Ok(cached.into_media());
            }
        }

        let request_lock = request_lock(format!("{}:{}", ANILIST_PROVIDER, cache_key)).await;
        let _request_guard = request_lock.lock().await;

        if policy == CachePolicy::UseCache {
            if let Some(cached) =
                metadata_cache::get::<CachedAnilistMedia>(&cache_key, ttls.anilist).await
            {
                log_cache(ANILIST_PROVIDER, &cache_key, "dedup_hit");
                return Ok(cached.into_media());
            }
        }

        if let Some(remaining) = backoff_remaining(ANILIST_PROVIDER).await {
            if let Some(stale) = stale_anilist_media(&cache_key, ttls.stale).await {
                log_cache(ANILIST_PROVIDER, &cache_key, "stale_backoff");
                return Ok(Some(stale));
            }
            warn!(
                id,
                ?remaining,
                "AniList backoff active and no stale full media cache available"
            );
            return Ok(None);
        }

        let Some(_permit) = acquire_permit(ANILIST_PROVIDER, ANILIST_MAX_CONCURRENT).await else {
            return Err(AppError::ExternalApi(
                "AniList concurrency limiter closed".into(),
            ));
        };

        debug!(id, "provider_request");
        let request_tracker =
            crate::observability::RequestTracker::new(ANILIST_PROVIDER, "POST", ENDPOINT);

        let gql = r#"
            query GetFullMediaSafe(
              $id: Int
              $charPage: Int = 1
              $charPerPage: Int = 25
              $staffPage: Int = 1
              $staffPerPage: Int = 25
            ) {
              Media(id: $id) {
                id
                title {
                  romaji
                  english
                  native
                }
                type
                format
                status
                description(asHtml: false)

                startDate { year month day }
                endDate { year month day }
                season
                seasonYear

                episodes
                duration
                chapters
                volumes
                countryOfOrigin
                isLicensed
                source
                hashtag
                updatedAt

                coverImage {
                  extraLarge
                  large
                  medium
                  color
                }

                bannerImage
                genres
                synonyms

                averageScore
                meanScore
                popularity
                trending
                favourites
                isLocked
                isAdult

                characters(page: $charPage, perPage: $charPerPage, sort: [ROLE, RELEVANCE]) {
                  pageInfo { total currentPage hasNextPage }
                  edges {
                    role
                    node {
                      id
                      name { full native }
                      image { large }
                    }
                  }
                }

                staff(page: $staffPage, perPage: $staffPerPage, sort: [RELEVANCE]) {
                  edges {
                    role
                    node {
                      id
                      name { full native }
                      image { large }
                    }
                  }
                }

                studios(sort: [FAVOURITES_DESC]) {
                  edges {
                    isMain
                    node {
                      id
                      name
                    }
                  }
                }

                nextAiringEpisode {
                  episode
                  timeUntilAiring
                }

                siteUrl
                trailer {
                  site
                  thumbnail
                  id
                }
              }
            }
        "#;

        let response = match self
            .http
            .post(ENDPOINT)
            .json(&json!({
                "query": gql,
                "variables": {
                    "id": id,
                    "charPage": 1,
                    "charPerPage": 25,
                    "staffPage": 1,
                    "staffPerPage": 25
                }
            }))
            .send()
            .await
        {
            Ok(response) => response,
            Err(error) => {
                warn!(id, %error, "provider_error");
                request_tracker.fail(error.to_string());
                return Ok(stale_anilist_media(&cache_key, ttls.stale).await);
            }
        };

        if !response.status().is_success() {
            let status = response.status();
            if status == reqwest::StatusCode::NOT_FOUND {
                metadata_cache::set(&cache_key, &CachedAnilistMedia::NotFound, ttls.negative).await;
                request_tracker.finish(
                    status.as_u16(),
                    response.content_length(),
                    Some("negative_miss"),
                    0,
                    None,
                );
                return Ok(None);
            }
            if status.as_u16() == 429 || status.is_server_error() {
                let delay = retry_after(response.headers())
                    .unwrap_or_else(|| default_backoff_for_status(status));
                mark_backoff(ANILIST_PROVIDER, delay, "full_media_http_error").await;
                warn!(id, %status, ?delay, "AniList full media fetch failed");
            } else {
                warn!(id, %status, "AniList full media fetch returned client error");
            }
            request_tracker.finish(
                status.as_u16(),
                response.content_length(),
                Some("stale"),
                0,
                Some(format!("HTTP {status}")),
            );
            return Ok(stale_anilist_media(&cache_key, ttls.stale).await);
        }

        let status = response.status();
        let (json, response_bytes): (serde_json::Value, u64) =
            match read_json_limited(response).await {
                Ok(payload) => payload,
                Err(error) => {
                    warn!(id, %error, "provider_error");
                    request_tracker.finish(
                        status.as_u16(),
                        None,
                        Some("miss"),
                        0,
                        Some(error.to_string()),
                    );
                    return Ok(stale_anilist_media(&cache_key, ttls.stale).await);
                }
            };
        request_tracker.finish(status.as_u16(), Some(response_bytes), Some("miss"), 0, None);
        let media = json
            .get("data")
            .and_then(|d| d.get("Media"))
            .filter(|value| !value.is_null())
            .cloned();

        if media.is_none() && !anilist_not_found(&json) && json.get("errors").is_some() {
            warn!(
                id,
                "provider_error: AniList GraphQL response contained errors"
            );
            return Ok(stale_anilist_media(&cache_key, ttls.stale).await);
        }

        if let Some(media_value) = media.as_ref() {
            metadata_cache::set(
                &cache_key,
                &CachedAnilistMedia::Found(media_value.clone()),
                ttls.anilist,
            )
            .await;
            metadata_cache::invalidate_merged(id, None).await;
            info!(id, "AniList full media fetched");
        } else {
            metadata_cache::set(&cache_key, &CachedAnilistMedia::NotFound, ttls.negative).await;
        }

        Ok(media)
    }
}

async fn stale_anilist_media(
    cache_key: &str,
    max_age: std::time::Duration,
) -> Option<serde_json::Value> {
    metadata_cache::get_stale::<CachedAnilistMedia>(cache_key, max_age)
        .await
        .and_then(CachedAnilistMedia::into_media)
}

fn anilist_not_found(payload: &serde_json::Value) -> bool {
    payload
        .get("errors")
        .and_then(serde_json::Value::as_array)
        .is_some_and(|errors| {
            errors.iter().any(|error| {
                error.get("status").and_then(serde_json::Value::as_i64) == Some(404)
                    || error
                        .get("message")
                        .and_then(serde_json::Value::as_str)
                        .is_some_and(|message| {
                            message
                                .trim()
                                .trim_end_matches('.')
                                .eq_ignore_ascii_case("not found")
                        })
            })
        })
}

async fn read_json_limited(response: reqwest::Response) -> AppResult<(serde_json::Value, u64)> {
    if response
        .content_length()
        .is_some_and(|length| length > ANILIST_DETAILS_MAX_BYTES as u64)
    {
        return Err(AppError::ExternalApi(
            "AniList response exceeded safety limit".into(),
        ));
    }

    let mut body = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        if body.len().saturating_add(chunk.len()) > ANILIST_DETAILS_MAX_BYTES {
            return Err(AppError::ExternalApi(
                "AniList response exceeded safety limit".into(),
            ));
        }
        body.extend_from_slice(&chunk);
    }
    let size = body.len() as u64;
    serde_json::from_slice(&body)
        .map(|value| (value, size))
        .map_err(|error| AppError::ExternalApi(format!("Invalid AniList response: {error}")))
}

const MEDIA_FRAGMENT: &str = r#"
    id
    title { romaji english native }
    coverImage { extraLarge large medium }
    bannerImage
    trailer { site thumbnail id }
    description
    episodes
    genres
    averageScore
    popularity
    status
    format
    season
    seasonYear
    startDate { year month day }
"#;

#[async_trait]
impl AnimeProvider for AnilistClient {
    fn name(&self) -> &'static str {
        "anilist"
    }

    async fn search(&self, query: &str, pagination: Pagination) -> AppResult<Vec<AnimeSummary>> {
        debug!(
            "Searching AniList for: {} (page={}, per_page={})",
            query, pagination.page, pagination.per_page
        );

        let gql = format!(
            r#"
            query ($search: String, $page: Int, $perPage: Int) {{
                Page(page: $page, perPage: $perPage) {{
                    media(search: $search, type: ANIME, sort: POPULARITY_DESC) {{
                        {}
                    }}
                }}
            }}
            "#,
            MEDIA_FRAGMENT
        );

        let response = self
            .http
            .post(ENDPOINT)
            .json(&json!({
                "query": gql,
                "variables": { "search": query, "page": pagination.page, "perPage": pagination.per_page }
            }))
            .send()
            .await?;

        if !response.status().is_success() {
            return Err(AppError::ExternalApi("AniList search failed".into()));
        }

        let json: AnilistResponse = response.json().await?;
        let media = json
            .data
            .and_then(|d| d.page)
            .and_then(|p| p.media)
            .unwrap_or_default();

        info!("AniList returned {} results", media.len());

        Ok(media.into_iter().map(to_anime_summary).collect())
    }

    async fn search_by_genre(
        &self,
        genres: &[String],
        pagination: Pagination,
    ) -> AppResult<Vec<AnimeSummary>> {
        let gql = format!(
            r#"
            query ($genres: [String], $page: Int, $perPage: Int) {{
                Page(page: $page, perPage: $perPage) {{
                    media(type: ANIME, isAdult: false, genre_in: $genres, sort: POPULARITY_DESC) {{
                        {}
                    }}
                }}
            }}
            "#,
            MEDIA_FRAGMENT
        );

        let response = self
            .http
            .post(ENDPOINT)
            .json(&json!({
                "query": gql,
                "variables": { "genres": genres, "page": pagination.page, "perPage": pagination.per_page }
            }))
            .send()
            .await?;

        if !response.status().is_success() {
            return Err(AppError::ExternalApi("AniList genre search failed".into()));
        }

        let json: AnilistResponse = response.json().await?;
        let media = json
            .data
            .and_then(|d| d.page)
            .and_then(|p| p.media)
            .unwrap_or_default();

        info!(
            "AniList returned {} results for genres {:?}",
            media.len(),
            genres
        );

        Ok(media.into_iter().map(to_anime_summary).collect())
    }

    async fn advanced_search(
        &self,
        filters: &super::SearchFilters,
        pagination: Pagination,
    ) -> AppResult<Vec<AnimeSummary>> {
        debug!(
            "AniList advanced search: {:?} (page={}, per_page={})",
            filters, pagination.page, pagination.per_page
        );

        // Single flexible query: AniList ignores arguments whose variable is null,
        // so we only populate the variables the caller actually set.
        let gql = format!(
            r#"
            query (
                $page: Int, $perPage: Int, $search: String, $genres: [String],
                $tags: [String], $year: Int, $season: MediaSeason, $format: MediaFormat,
                $status: MediaStatus, $source: MediaSource, $country: CountryCode,
                $epGreater: Int, $epLesser: Int, $durGreater: Int, $durLesser: Int,
                $sort: [MediaSort]
            ) {{
                Page(page: $page, perPage: $perPage) {{
                    media(
                        type: ANIME,
                        isAdult: false,
                        search: $search,
                        genre_in: $genres,
                        tag_in: $tags,
                        seasonYear: $year,
                        season: $season,
                        format: $format,
                        status: $status,
                        source: $source,
                        countryOfOrigin: $country,
                        episodes_greater: $epGreater,
                        episodes_lesser: $epLesser,
                        duration_greater: $durGreater,
                        duration_lesser: $durLesser,
                        sort: $sort
                    ) {{
                        {}
                    }}
                }}
            }}
            "#,
            MEDIA_FRAGMENT
        );

        let trimmed_search = filters
            .search
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        // Default sort: relevance when searching by text, otherwise popularity.
        let sort = match filters.sort.as_deref().filter(|s| !s.is_empty()) {
            Some(s) => s.to_string(),
            None if trimmed_search.is_some() => "SEARCH_MATCH".to_string(),
            None => "POPULARITY_DESC".to_string(),
        };

        let mut variables = json!({
            "page": pagination.page,
            "perPage": pagination.per_page,
            "sort": [sort],
        });
        let obj = variables.as_object_mut().unwrap();
        if let Some(search) = trimmed_search {
            obj.insert("search".into(), json!(search));
        }
        if !filters.genres.is_empty() {
            obj.insert("genres".into(), json!(filters.genres));
        }
        if !filters.tags.is_empty() {
            obj.insert("tags".into(), json!(filters.tags));
        }
        if let Some(year) = filters.year {
            obj.insert("year".into(), json!(year));
        }
        if let Some(season) = filters.season.as_deref().filter(|s| !s.is_empty()) {
            obj.insert("season".into(), json!(season));
        }
        if let Some(format) = filters.format.as_deref().filter(|s| !s.is_empty()) {
            obj.insert("format".into(), json!(format));
        }
        if let Some(status) = filters.status.as_deref().filter(|s| !s.is_empty()) {
            obj.insert("status".into(), json!(status));
        }
        if let Some(source) = filters.source_material.as_deref().filter(|s| !s.is_empty()) {
            obj.insert("source".into(), json!(source));
        }
        if let Some(country) = filters.country.as_deref().filter(|s| !s.is_empty()) {
            obj.insert("country".into(), json!(country));
        }
        // episodes_greater/lesser are exclusive bounds on AniList; widen the
        // user's inclusive range by one so the endpoints are included.
        if let Some(min) = filters.episodes_min {
            obj.insert("epGreater".into(), json!((min - 1).max(0)));
        }
        if let Some(max) = filters.episodes_max {
            obj.insert("epLesser".into(), json!(max + 1));
        }
        if let Some(min) = filters.duration_min {
            obj.insert("durGreater".into(), json!((min - 1).max(0)));
        }
        if let Some(max) = filters.duration_max {
            obj.insert("durLesser".into(), json!(max + 1));
        }

        let response = self
            .http
            .post(ENDPOINT)
            .json(&json!({ "query": gql, "variables": variables }))
            .send()
            .await?;

        if !response.status().is_success() {
            return Err(AppError::ExternalApi(
                "AniList advanced search failed".into(),
            ));
        }

        let json: AnilistResponse = response.json().await?;
        let media = json
            .data
            .and_then(|d| d.page)
            .and_then(|p| p.media)
            .unwrap_or_default();

        info!("AniList advanced search returned {} results", media.len());

        Ok(media.into_iter().map(to_anime_summary).collect())
    }

    async fn popular(&self, pagination: Pagination) -> AppResult<Vec<AnimeSummary>> {
        debug!(
            "Fetching popular anime from AniList (page={}, per_page={})",
            pagination.page, pagination.per_page
        );

        let gql = format!(
            r#"
            query ($page: Int, $perPage: Int) {{
                Page(page: $page, perPage: $perPage) {{
                    media(type: ANIME, sort: POPULARITY_DESC) {{
                        {}
                    }}
                }}
            }}
            "#,
            MEDIA_FRAGMENT
        );

        let response = self
            .http
            .post(ENDPOINT)
            .json(&json!({
                "query": gql,
                "variables": { "page": pagination.page, "perPage": pagination.per_page }
            }))
            .send()
            .await?;

        if !response.status().is_success() {
            return Err(AppError::ExternalApi("AniList popular fetch failed".into()));
        }

        let json: AnilistResponse = response.json().await?;
        let media = json
            .data
            .and_then(|d| d.page)
            .and_then(|p| p.media)
            .unwrap_or_default();

        info!("AniList returned {} popular anime", media.len());

        Ok(media.into_iter().map(to_anime_summary).collect())
    }

    async fn trending_now(&self, pagination: Pagination) -> AppResult<Vec<AnimeSummary>> {
        debug!(
            "Fetching trending now anime from AniList (page={}, per_page={})",
            pagination.page, pagination.per_page
        );

        let gql = format!(
            r#"
            query ($page: Int, $perPage: Int) {{
                Page(page: $page, perPage: $perPage) {{
                    media(type: ANIME, isAdult: false, countryOfOrigin: JP, status_in: [RELEASING, FINISHED], sort: TRENDING_DESC) {{
                        {}
                    }}
                }}
            }}
            "#,
            MEDIA_FRAGMENT
        );

        let response = self
            .http
            .post(ENDPOINT)
            .json(&json!({
                "query": gql,
                "variables": { "page": pagination.page, "perPage": pagination.per_page }
            }))
            .send()
            .await?;

        if !response.status().is_success() {
            return Err(AppError::ExternalApi(
                "AniList trending fetch failed".into(),
            ));
        }

        let json: AnilistResponse = response.json().await?;
        let media = json
            .data
            .and_then(|d| d.page)
            .and_then(|p| p.media)
            .unwrap_or_default();

        info!("AniList returned {} trending anime", media.len());

        Ok(media.into_iter().map(to_anime_summary).collect())
    }

    async fn popular_this_season(&self, pagination: Pagination) -> AppResult<Vec<AnimeSummary>> {
        debug!(
            "Fetching popular this season anime from AniList (page={}, per_page={})",
            pagination.page, pagination.per_page
        );

        let gql = format!(
            r#"
            query ($page: Int, $perPage: Int, $season: MediaSeason, $year: Int) {{
                Page(page: $page, perPage: $perPage) {{
                    media(type: ANIME, isAdult: false, countryOfOrigin: JP, season: $season, seasonYear: $year, status_in: [RELEASING, FINISHED], sort: POPULARITY_DESC) {{
                        {}
                    }}
                }}
            }}
            "#,
            MEDIA_FRAGMENT
        );

        let current_month = chrono::Local::now().month();
        let year = chrono::Local::now().year();
        let season = match current_month {
            1..=3 => "WINTER",
            4..=6 => "SPRING",
            7..=9 => "SUMMER",
            _ => "FALL",
        };

        let response = self
            .http
            .post(ENDPOINT)
            .json(&json!({
                "query": gql,
                "variables": { "page": pagination.page, "perPage": pagination.per_page, "season": season, "year": year }
            }))
            .send()
            .await?;

        if !response.status().is_success() {
            return Err(AppError::ExternalApi("AniList season fetch failed".into()));
        }

        let json: AnilistResponse = response.json().await?;
        let media = json
            .data
            .and_then(|d| d.page)
            .and_then(|p| p.media)
            .unwrap_or_default();

        info!("AniList returned {} popular this season anime", media.len());

        Ok(media.into_iter().map(to_anime_summary).collect())
    }

    async fn upcoming_next_season(&self, pagination: Pagination) -> AppResult<Vec<AnimeSummary>> {
        debug!(
            "Fetching upcoming next season anime from AniList (page={}, per_page={})",
            pagination.page, pagination.per_page
        );

        let gql = format!(
            r#"
            query ($page: Int, $perPage: Int) {{
                Page(page: $page, perPage: $perPage) {{
                    media(type: ANIME, status: NOT_YET_RELEASED, sort: POPULARITY_DESC) {{
                        {}
                    }}
                }}
            }}
            "#,
            MEDIA_FRAGMENT
        );

        let response = self
            .http
            .post(ENDPOINT)
            .json(&json!({
                "query": gql,
                "variables": { "page": pagination.page, "perPage": pagination.per_page }
            }))
            .send()
            .await?;

        if !response.status().is_success() {
            return Err(AppError::ExternalApi(
                "AniList upcoming fetch failed".into(),
            ));
        }

        let json: AnilistResponse = response.json().await?;
        let media = json
            .data
            .and_then(|d| d.page)
            .and_then(|p| p.media)
            .unwrap_or_default();

        info!("AniList returned {} upcoming anime", media.len());

        Ok(media.into_iter().map(to_anime_summary).collect())
    }
}

#[derive(Debug, Deserialize)]
struct AnilistResponse {
    data: Option<AnilistData>,
}

#[derive(Debug, Deserialize)]
struct AnilistData {
    #[serde(rename = "Page")]
    page: Option<AnilistPage>,
}

#[derive(Debug, Deserialize)]
struct AnilistPage {
    media: Option<Vec<AnilistMediaRaw>>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn graphql_not_found_is_negative_cacheable() {
        let payload = serde_json::json!({
            "data": { "Media": null },
            "errors": [{ "message": "Not Found.", "status": 404 }]
        });
        assert!(anilist_not_found(&payload));
        assert!(serde_json::to_value(CachedAnilistMedia::NotFound).is_ok());
    }

    #[test]
    fn transient_graphql_errors_are_not_misclassified_as_not_found() {
        let payload = serde_json::json!({
            "data": { "Media": null },
            "errors": [{ "message": "Internal error", "status": 500 }]
        });
        assert!(!anilist_not_found(&payload));
    }
}
