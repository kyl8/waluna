use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use chrono::{Datelike, Local, NaiveDate};
use futures::StreamExt;
use reqwest::header::RETRY_AFTER;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use tracing::{debug, warn};

use crate::domain::anime::AnimeMappings;
use crate::domain::models::{
    AnimeFormat, AnimeIds, AnimeMeta, AnimeSeason, AnimeStatus, AnimeSummary, Artwork, DateParts,
    Titles, Trailer,
};
use crate::error::{AppError, AppResult};
use crate::{db, infra::SharedHttpClient};

use super::anizip::AnizipClient;
use super::circuit_breaker::{circuit_breakers, PROVIDER_REQUEST_TIMEOUT};
use super::metadata_cache::{self, CachePolicy};
use super::provider_guard::request_lock;
use super::user_keys::read_user_keys;
use super::{AnimeProvider, Pagination, SearchFilters};

const TMDB_API_BASE: &str = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE: &str = "https://image.tmdb.org/t/p/original";
const TMDB_IMAGES_CACHE_TTL_SECS: u64 = 30 * 24 * 60 * 60;
const TMDB_DETAILS_CACHE_TTL_SECS: u64 = 7 * 24 * 60 * 60;
const TMDB_SEASON_CACHE_TTL_SECS: u64 = 7 * 24 * 60 * 60;
const TMDB_RATE_LIMIT_COOLDOWN_SECS: u64 = 90;
const TMDB_DETAILS_MAX_BYTES: usize = 2 * 1024 * 1024;
const TMDB_FALLBACK_SUMMARY_VERSION: &str = "v1";
static TMDB_BACKOFF_UNTIL: OnceLock<tokio::sync::Mutex<Option<Instant>>> = OnceLock::new();
static TMDB_DISABLED_LOGGED: OnceLock<()> = OnceLock::new();

#[derive(Clone)]
enum TmdbAuth {
    ApiKeys(Vec<String>),
    Bearer(String),
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TmdbMediaType {
    Tv,
    Movie,
}

impl TmdbMediaType {
    pub fn as_str(self) -> &'static str {
        match self {
            TmdbMediaType::Tv => "tv",
            TmdbMediaType::Movie => "movie",
        }
    }

    fn opposite(self) -> Self {
        match self {
            TmdbMediaType::Tv => TmdbMediaType::Movie,
            TmdbMediaType::Movie => TmdbMediaType::Tv,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "status", content = "metadata", rename_all = "snake_case")]
enum CachedLocalizedMetadata {
    Found(TmdbLocalizedMetadata),
    NotFound,
    MissingTranslation,
}

impl CachedLocalizedMetadata {
    fn into_metadata(self) -> Option<TmdbLocalizedMetadata> {
        match self {
            Self::Found(metadata) => Some(metadata),
            Self::NotFound | Self::MissingTranslation => None,
        }
    }
}

enum ExactDetailsResult {
    Found(Box<TmdbDetailsResponse>),
    NotFound,
    Transient,
}

pub struct TmdbClient {
    http: SharedHttpClient,
    auth: TmdbAuth,
}

#[derive(Debug, Clone, Default)]
pub struct TmdbResolvedIds {
    pub tmdb_id: Option<String>,
    pub tvdb_id: Option<i32>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TmdbLocalizedMetadata {
    pub title: Option<String>,
    pub validation_title: Option<String>,
    #[serde(default)]
    pub validation_titles: Vec<String>,
    pub overview: Option<String>,
    pub genres: Vec<String>,
    pub year: Option<i32>,
    #[serde(default)]
    pub studios: Vec<TmdbStudioMetadata>,
    #[serde(default)]
    pub has_portuguese_title: bool,
    #[serde(default)]
    pub has_portuguese_overview: bool,
    #[serde(default)]
    pub number_of_seasons: Option<i32>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TmdbStudioMetadata {
    pub name: String,
    pub logo: Option<String>,
    pub country_code: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct TmdbEpisodeMetadata {
    pub title: Option<String>,
    pub overview: Option<String>,
    pub air_date: Option<String>,
    pub title_is_portuguese: bool,
    pub overview_is_portuguese: bool,
}

impl TmdbClient {
    pub async fn new() -> Self {
        let http = SharedHttpClient::global().await;

        let bearer_auth = std::env::var("TMDB_READ_ACCESS_TOKEN")
            .ok()
            .filter(|v| !v.trim().is_empty());

        let auth = if let Some(token) = bearer_auth {
            TmdbAuth::Bearer(token)
        } else {
            let keys = collect_tmdb_api_keys();
            if keys.is_empty() {
                TmdbAuth::None
            } else {
                TmdbAuth::ApiKeys(keys)
            }
        };

        if matches!(&auth, TmdbAuth::None) && TMDB_DISABLED_LOGGED.set(()).is_ok() {
            warn!("[metadata:tmdb] enriquecimento PT-BR desativado: configure uma API key do TMDB");
        }

        Self { http, auth }
    }

    pub fn is_enabled(&self) -> bool {
        !matches!(self.auth, TmdbAuth::None)
    }

    async fn fetch_anime_listing(
        &self,
        mode: TmdbListingMode,
        filters: Option<&SearchFilters>,
        pagination: Pagination,
    ) -> AppResult<Vec<AnimeSummary>> {
        if !self.is_enabled() {
            return Err(AppError::ExternalApi(
                "TMDB catalog provider requires an API key".into(),
            ));
        }

        let requested_type = filters
            .and_then(|value| value.format.as_deref())
            .map(AnimeFormat::from_str_loose)
            .unwrap_or(AnimeFormat::Tv);
        let default_media_type = if requested_type == AnimeFormat::Movie {
            TmdbMediaType::Movie
        } else {
            TmdbMediaType::Tv
        };
        let search = filters
            .and_then(|value| value.search.as_deref())
            .map(str::trim)
            .filter(|value| !value.is_empty());
        if let Some(filters) = filters {
            if search.is_some() {
                let has_extra_filters = !filters.genres.is_empty()
                    || !filters.tags.is_empty()
                    || filters.year.is_some()
                    || filters.season.as_deref().is_some_and(|s| !s.trim().is_empty())
                    || filters.format.as_deref().is_some_and(|s| !s.trim().is_empty())
                    || filters.status.as_deref().is_some_and(|s| !s.trim().is_empty())
                    || filters.source_material.as_deref().is_some_and(|s| !s.trim().is_empty())
                    || filters.country.as_deref().is_some_and(|s| !s.trim().is_empty())
                    || filters.episodes_min.is_some()
                    || filters.episodes_max.is_some()
                    || filters.duration_min.is_some()
                    || filters.duration_max.is_some()
                    || filters.sort.as_deref().is_some_and(|s| !s.trim().is_empty());
                if has_extra_filters {
                    return Err(AppError::ExternalApi(
                        "TMDB text search does not support combined filters".into(),
                    ));
                }
            } else if !supports_tmdb_filters(filters, default_media_type) {
                return Err(AppError::ExternalApi(
                    "TMDB does not support one or more requested anime filters".into(),
                ));
            }
        }
        let endpoint = if search.is_some() {
            format!("{TMDB_API_BASE}/search/multi")
        } else {
            format!("{TMDB_API_BASE}/discover/{}", default_media_type.as_str())
        };
        let params = tmdb_listing_params(mode, filters, pagination, default_media_type);
        let payload = self.request_listing(&endpoint, &params).await?;
        let anizip = std::sync::Arc::new(AnizipClient::new().await);

        let mut mapped: Vec<(usize, AnimeSummary)> = futures::stream::iter(
            payload
                .results
                .into_iter()
                .enumerate()
                .filter(|(_, item)| is_anime_listing_result(item)),
        )
        .map(|(index, item)| {
            let anizip = anizip.clone();
            async move {
                let media_type = item
                    .media_type
                    .as_deref()
                    .and_then(parse_tmdb_media_type)
                    .unwrap_or(default_media_type);
                let tmdb_id = item.id?;
                let mapping = anizip
                    .resolve_mapping_by_tmdb_id(tmdb_id)
                    .await
                    .ok()
                    .flatten()?;
                let summary = anime_summary_from_tmdb(item, mapping, media_type, mode)?;
                cache_tmdb_fallback_summary(&summary).await;
                Some((index, summary))
            }
        })
        .buffer_unordered(6)
        .filter_map(|item| async move { item })
        .collect()
        .await;

        mapped.sort_by_key(|(index, summary)| {
            let missing_backdrop = matches!(mode, TmdbListingMode::Trending | TmdbListingMode::Season)
                && summary.artwork.banner.is_none();
            (missing_backdrop, *index)
        });
        let mut seen = HashSet::new();
        let mut seen_titles = HashSet::new();
        let summaries: Vec<_> = mapped
            .into_iter()
            .map(|(_, summary)| summary)
            .filter(|summary| {
                if matches!(mode, TmdbListingMode::Trending | TmdbListingMode::Season)
                    && summary.status == AnimeStatus::NotYetReleased
                {
                    return false;
                }
                seen.insert(summary.id.clone())
                    && seen_titles.insert(normalize_listing_title(&summary.titles.display))
            })
            .take(pagination.per_page as usize)
            .collect();
        if summaries.is_empty() {
            return Err(AppError::ExternalApi(
                "TMDB catalog provider returned no mapped anime".into(),
            ));
        }
        Ok(summaries)
    }

    async fn request_listing(
        &self,
        endpoint: &str,
        params: &[(String, String)],
    ) -> AppResult<TmdbListingResponse> {
        if tmdb_backoff_active().await {
            return Err(AppError::ExternalApi(
                "TMDB catalog provider is temporarily rate limited".into(),
            ));
        }

        match &self.auth {
            TmdbAuth::Bearer(token) => {
                self.request_listing_with_auth(endpoint, params, None, Some(token))
                    .await
            }
            TmdbAuth::ApiKeys(keys) => {
                let mut last_error = None;
                for key in keys.iter().take(3) {
                    match self
                        .request_listing_with_auth(endpoint, params, Some(key), None)
                        .await
                    {
                        Ok(payload) => return Ok(payload),
                        Err(error) => last_error = Some(error),
                    }
                }
                Err(last_error.unwrap_or_else(|| {
                    AppError::ExternalApi("TMDB catalog provider has no usable API key".into())
                }))
            }
            TmdbAuth::None => Err(AppError::ExternalApi(
                "TMDB catalog provider requires an API key".into(),
            )),
        }
    }

    async fn request_listing_with_auth(
        &self,
        endpoint: &str,
        params: &[(String, String)],
        api_key: Option<&str>,
        bearer: Option<&str>,
    ) -> AppResult<TmdbListingResponse> {
        let cb_permit = circuit_breakers().tmdb.try_acquire().map_err(|retry_in| {
            AppError::ExternalApi(format!(
                "TMDB circuit breaker open (retry in {retry_in}s)"
            ))
        })?;
        let mut request = self
            .http
            .get(endpoint)
            .timeout(PROVIDER_REQUEST_TIMEOUT)
            .query(params);
        if let Some(api_key) = api_key {
            request = request.query(&[("api_key", api_key)]);
        }
        if let Some(token) = bearer {
            request = request.bearer_auth(token);
        }
        let response = match request.send().await {
            Ok(response) => response,
            Err(err) => {
                cb_permit.record_failure(err.to_string(), None);
                return Err(err.into());
            }
        };
        let status = response.status();
        if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
            mark_tmdb_backoff(parse_retry_after(response.headers().get(RETRY_AFTER))).await;
        }
        if !status.is_success() {
            cb_permit.record_status(status, response.headers());
            return Err(AppError::ExternalApi(format!(
                "TMDB listing returned HTTP {status}"
            )));
        }
        match read_tmdb_json_limited(response).await {
            Ok(parsed) => {
                cb_permit.record_success();
                Ok(parsed)
            }
            Err(error) => {
                cb_permit.record_failure(error.clone(), None);
                Err(AppError::ExternalApi(format!("Invalid TMDB listing: {error}")))
            }
        }
    }

    pub async fn resolve_ids_by_title(
        &self,
        titles: &[String],
        year: Option<i32>,
        anime_type_hint: &str,
    ) -> Option<TmdbResolvedIds> {
        if !self.is_enabled() {
            return None;
        }

        let primary_type = if anime_type_hint.eq_ignore_ascii_case("movie") {
            TmdbMediaType::Movie
        } else {
            TmdbMediaType::Tv
        };
        let attempts = if primary_type == TmdbMediaType::Movie {
            vec![TmdbMediaType::Movie, TmdbMediaType::Tv]
        } else {
            vec![TmdbMediaType::Tv, TmdbMediaType::Movie]
        };

        for title in titles {
            let title = title.trim();
            if title.len() < 2 {
                continue;
            }

            for media_type in &attempts {
                let Some(payload) = self.send_search_request(*media_type, title, year).await else {
                    continue;
                };
                let Some(result) = select_best_search_result(&payload, title, year) else {
                    continue;
                };
                let Some(id) = result.id else {
                    continue;
                };

                let tvdb_id = if *media_type == TmdbMediaType::Tv {
                    self.fetch_tv_external_ids(&id.to_string()).await
                } else {
                    None
                };

                return Some(TmdbResolvedIds {
                    tmdb_id: Some(format!("{}/{}", media_type.as_str(), id)),
                    tvdb_id,
                });
            }
        }

        None
    }

    pub async fn find_tv_id_by_tvdb(&self, tvdb_id: i32) -> Option<String> {
        if !self.is_enabled() || tvdb_id <= 0 {
            return None;
        }
        let endpoint = format!("{}/find/{}", TMDB_API_BASE, tvdb_id);
        let cache_key = format!("find_tvdb_{}", tvdb_id);
        let payload: Option<TmdbFindResponse> = match &self.auth {
            TmdbAuth::Bearer(token) => {
                let req = self
                    .http
                    .get(&endpoint)
                    .query(&[("external_source", "tvdb_id")])
                    .bearer_auth(token);
                self.send_cached_json(
                    req,
                    &cache_key,
                    Duration::from_secs(TMDB_DETAILS_CACHE_TTL_SECS),
                    &format!("find tvdb {}", tvdb_id),
                )
                .await
            }
            TmdbAuth::ApiKeys(keys) => {
                let mut found = None;
                for key in keys.iter().take(3) {
                    let req = self
                        .http
                        .get(&endpoint)
                        .query(&[("external_source", "tvdb_id"), ("api_key", key)]);
                    if let Some(res) = self
                        .send_cached_json::<TmdbFindResponse>(
                            req,
                            &cache_key,
                            Duration::from_secs(TMDB_DETAILS_CACHE_TTL_SECS),
                            &format!("find tvdb {}", tvdb_id),
                        )
                        .await
                    {
                        found = Some(res);
                        break;
                    }
                }
                found
            }
            TmdbAuth::None => None,
        };
        payload?
            .tv_results
            .into_iter()
            .filter_map(|item| item.id)
            .next()
            .map(|id| id.to_string())
    }

    pub async fn fetch_best_fanarts(
        &self,
        tmdb_mapping_id: Option<&str>,
        anime_type_hint: &str,
    ) -> Vec<String> {
        self.fetch_best_fanarts_for_season(tmdb_mapping_id, anime_type_hint, None)
            .await
    }

    pub async fn fetch_best_fanarts_for_season(
        &self,
        tmdb_mapping_id: Option<&str>,
        anime_type_hint: &str,
        season: Option<i32>,
    ) -> Vec<String> {
        if !self.is_enabled() {
            return Vec::new();
        }

        let Some((primary_type, tmdb_id, explicit_type)) =
            parse_tmdb_mapping_id(tmdb_mapping_id.unwrap_or(""), anime_type_hint)
        else {
            return Vec::new();
        };

        let mut attempts = vec![primary_type];
        if !explicit_type {
            attempts.push(primary_type.opposite());
        }

        for media_type in attempts {
            let urls = self
                .fetch_best_fanarts_for_with_season(media_type, &tmdb_id, season)
                .await;
            if !urls.is_empty() {
                return urls;
            }
        }

        Vec::new()
    }

    pub async fn fetch_clean_backdrops(
        &self,
        tmdb_mapping_id: &str,
        anime_type_hint: &str,
        count: usize,
    ) -> Vec<String> {
        if !self.is_enabled() {
            return Vec::new();
        }

        let Some((primary_type, tmdb_id, explicit_type)) =
            parse_tmdb_mapping_id(tmdb_mapping_id, anime_type_hint)
        else {
            return Vec::new();
        };

        let mut attempts = vec![primary_type];
        if !explicit_type {
            attempts.push(primary_type.opposite());
        }

        for media_type in attempts {
            let endpoint = format!(
                "{}/{}/{}/images",
                TMDB_API_BASE,
                media_type.as_str(),
                tmdb_id
            );
            let payload = match &self.auth {
                TmdbAuth::Bearer(token) => {
                    self.send_images_request(&endpoint, media_type, &tmdb_id, None, Some(token))
                        .await
                }
                TmdbAuth::ApiKeys(keys) => {
                    let mut found = None;
                    for key in keys.iter().take(3) {
                        if let Some(res) = self
                            .send_images_request(&endpoint, media_type, &tmdb_id, Some(key), None)
                            .await
                        {
                            found = Some(res);
                            break;
                        }
                    }
                    found
                }
                TmdbAuth::None => None,
            };
            if let Some(payload) = payload {
                let urls = select_best_backdrop_urls(&payload, count);
                if !urls.is_empty() {
                    return urls;
                }
            }
        }

        Vec::new()
    }

    pub async fn fetch_best_poster(
        &self,
        tmdb_mapping_id: Option<&str>,
        anime_type_hint: &str,
    ) -> Option<String> {
        if !self.is_enabled() {
            return None;
        }

        let (primary_type, tmdb_id, explicit_type) =
            parse_tmdb_mapping_id(tmdb_mapping_id?, anime_type_hint)?;

        let mut attempts = vec![primary_type];
        if !explicit_type {
            attempts.push(primary_type.opposite());
        }

        for media_type in attempts {
            if let Some(url) = self.fetch_best_poster_for(media_type, &tmdb_id).await {
                return Some(url);
            }
        }

        None
    }

    pub async fn fetch_best_textless_poster(
        &self,
        tmdb_mapping_id: Option<&str>,
        anime_type_hint: &str,
    ) -> Option<String> {
        if !self.is_enabled() {
            return None;
        }

        let (primary_type, tmdb_id, explicit_type) =
            parse_tmdb_mapping_id(tmdb_mapping_id?, anime_type_hint)?;

        let mut attempts = vec![primary_type];
        if !explicit_type {
            attempts.push(primary_type.opposite());
        }

        for media_type in attempts {
            if let Some(url) = self
                .fetch_best_textless_poster_for(media_type, &tmdb_id)
                .await
            {
                return Some(url);
            }
        }

        None
    }

    pub async fn fetch_best_logo(
        &self,
        tmdb_mapping_id: Option<&str>,
        anime_type_hint: &str,
    ) -> Option<String> {
        self.fetch_best_logo_for_locale(tmdb_mapping_id, anime_type_hint, "pt-BR")
            .await
            .map(|candidate| candidate.url)
    }

    pub async fn fetch_best_logo_for_locale(
        &self,
        tmdb_mapping_id: Option<&str>,
        anime_type_hint: &str,
        locale: &str,
    ) -> Option<TmdbLogoCandidate> {
        if !self.is_enabled() {
            return None;
        }

        let (primary_type, tmdb_id, explicit_type) =
            parse_tmdb_mapping_id(tmdb_mapping_id?, anime_type_hint)?;

        let mut attempts = vec![primary_type];
        if !explicit_type {
            attempts.push(primary_type.opposite());
        }

        for media_type in attempts {
            if let Some(candidate) = self
                .fetch_best_logo_for(media_type, &tmdb_id, locale)
                .await
            {
                return Some(candidate);
            }
        }

        None
    }

    pub async fn search_localized_titles(
        &self,
        query: &str,
        locale: &str,
    ) -> Vec<TmdbLocalizedSearchHit> {
        if !self.is_enabled() {
            return Vec::new();
        }
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return Vec::new();
        }
        let locale = metadata_cache::normalize_locale(Some(locale));
        let endpoint = format!("{TMDB_API_BASE}/search/multi");
        let cache_key = format!(
            "multi_search_v1_{}_{}",
            sanitize_tmdb_cache_key(trimmed),
            sanitize_tmdb_cache_key(&locale)
        );
        let payload: Option<TmdbListingResponse> = match &self.auth {
            TmdbAuth::Bearer(token) => {
                let req = self.http.get(&endpoint).query(&[
                    ("query", trimmed),
                    ("language", locale.as_str()),
                    ("include_adult", "false"),
                    ("page", "1"),
                ]).bearer_auth(token);
                self.send_cached_json(
                    req,
                    &cache_key,
                    Duration::from_secs(TMDB_DETAILS_CACHE_TTL_SECS),
                    &format!("multi search {trimmed} {locale}"),
                )
                .await
            }
            TmdbAuth::ApiKeys(keys) => {
                let mut res = None;
                for key in keys.iter().take(3) {
                    let req = self.http.get(&endpoint).query(&[
                        ("query", trimmed),
                        ("language", locale.as_str()),
                        ("include_adult", "false"),
                        ("page", "1"),
                        ("api_key", key.as_str()),
                    ]);
                    if let Some(found) = self
                        .send_cached_json(
                            req,
                            &cache_key,
                            Duration::from_secs(TMDB_DETAILS_CACHE_TTL_SECS),
                            &format!("multi search {trimmed} {locale}"),
                        )
                        .await
                    {
                        res = Some(found);
                        break;
                    }
                }
                res
            }
            TmdbAuth::None => None,
        };

        let Some(payload) = payload else {
            return Vec::new();
        };

        payload
            .results
            .into_iter()
            .filter(is_anime_listing_result)
            .filter_map(|item| {
                let id = item.id?;
                let media_type = item
                    .media_type
                    .as_deref()
                    .and_then(parse_tmdb_media_type)
                    .unwrap_or(TmdbMediaType::Tv);
                let title = item
                    .name
                    .as_deref()
                    .or(item.title.as_deref())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())?
                    .to_string();
                let original_title = item
                    .original_name
                    .as_deref()
                    .or(item.original_title.as_deref())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToString::to_string);
                let year = item
                    .first_air_date
                    .as_deref()
                    .or(item.release_date.as_deref())
                    .and_then(|d| d.split('-').next())
                    .and_then(|y| y.parse::<i32>().ok());
                Some(TmdbLocalizedSearchHit {
                    id,
                    media_type,
                    title,
                    original_title,
                    year,
                })
            })
            .collect()
    }

    pub async fn fetch_best_trailer(
        &self,
        tmdb_mapping_id: Option<&str>,
        anime_type_hint: &str,
    ) -> Option<Trailer> {
        if !self.is_enabled() {
            return None;
        }

        let (primary_type, tmdb_id, explicit_type) =
            parse_tmdb_mapping_id(tmdb_mapping_id?, anime_type_hint)?;

        let mut attempts = vec![primary_type];
        if !explicit_type {
            attempts.push(primary_type.opposite());
        }

        for media_type in attempts {
            if let Some(trailer) = self.fetch_best_trailer_for(media_type, &tmdb_id).await {
                return Some(trailer);
            }
        }

        None
    }

    /// Loads localized text for the exact Ani.zip mapping. This path never searches by
    /// title and never probes the opposite media type.
    pub async fn fetch_localized_metadata_exact(
        &self,
        tmdb_mapping_id: &str,
        media_type: TmdbMediaType,
        locale: &str,
        policy: CachePolicy,
    ) -> Option<TmdbLocalizedMetadata> {
        let tmdb_id = numeric_tmdb_id(tmdb_mapping_id)?;
        let locale = metadata_cache::normalize_locale(Some(locale));
        let ttls = metadata_cache::MetadataCacheTtls::load();
        let key = metadata_cache::tmdb_cache_key(media_type.as_str(), &tmdb_id, &locale);

        if policy == CachePolicy::UseCache {
            if let Some(cached) =
                metadata_cache::get::<CachedLocalizedMetadata>(&key, ttls.tmdb).await
            {
                if !matches!(cached, CachedLocalizedMetadata::Found(_)) {
                    debug!(tmdb_id, %locale, "cache_negative_hit");
                }
                return cached.into_metadata();
            }
        }

        let lock = request_lock(format!("tmdb-localized:{key}")).await;
        let _guard = lock.lock().await;
        if policy == CachePolicy::UseCache {
            if let Some(cached) =
                metadata_cache::get::<CachedLocalizedMetadata>(&key, ttls.tmdb).await
            {
                return cached.into_metadata();
            }
        }

        if policy == CachePolicy::UseCache {
            // The existing artwork path may already have loaded this exact localized
            // details response. Reuse it instead of issuing a duplicate PT-BR request.
            let raw_cache_key =
                format!("details_v3_{}_{}_{}", media_type.as_str(), tmdb_id, locale);
            let raw_cached =
                read_tmdb_sqlite_cache::<TmdbDetailsResponse>(&raw_cache_key, Some(ttls.tmdb))
                    .await;
            if let Some(payload) = raw_cached {
                let metadata = localized_metadata_from_locale(payload, &locale);
                let cached = if !metadata.has_useful_content() {
                    CachedLocalizedMetadata::MissingTranslation
                } else {
                    CachedLocalizedMetadata::Found(metadata.clone())
                };
                let ttl = if matches!(cached, CachedLocalizedMetadata::Found(_)) {
                    ttls.tmdb
                } else {
                    ttls.negative
                };
                metadata_cache::set(&key, &cached, ttl).await;
                return cached.into_metadata();
            }
        }

        if !self.is_enabled() || tmdb_backoff_active().await {
            return stale_localized_metadata(&key, ttls.stale).await;
        }

        debug!(tmdb_id, media_type = media_type.as_str(), %locale, "provider_request");
        match self
            .request_exact_details(media_type, &tmdb_id, &locale)
            .await
        {
            ExactDetailsResult::Found(payload) => {
                let metadata = localized_metadata_from_locale(*payload, &locale);
                let cached = if !metadata.has_useful_content() {
                    CachedLocalizedMetadata::MissingTranslation
                } else {
                    CachedLocalizedMetadata::Found(metadata.clone())
                };
                let ttl = if matches!(cached, CachedLocalizedMetadata::Found(_)) {
                    ttls.tmdb
                } else {
                    ttls.negative
                };
                metadata_cache::set(&key, &cached, ttl).await;
                cached.into_metadata()
            }
            ExactDetailsResult::NotFound => {
                metadata_cache::set(&key, &CachedLocalizedMetadata::NotFound, ttls.negative).await;
                None
            }
            ExactDetailsResult::Transient => {
                warn!(tmdb_id, media_type = media_type.as_str(), %locale, "provider_error");
                stale_localized_metadata(&key, ttls.stale).await
            }
        }
    }

    async fn request_exact_details(
        &self,
        media_type: TmdbMediaType,
        tmdb_id: &str,
        locale: &str,
    ) -> ExactDetailsResult {
        let endpoint = tmdb_details_endpoint(media_type, tmdb_id);
        match &self.auth {
            TmdbAuth::Bearer(token) => {
                self.request_exact_details_with_auth(&endpoint, locale, None, Some(token.as_str()))
                    .await
            }
            TmdbAuth::ApiKeys(keys) => {
                for key in keys.iter().take(3) {
                    let outcome = self
                        .request_exact_details_with_auth(
                            &endpoint,
                            locale,
                            Some(key.as_str()),
                            None,
                        )
                        .await;
                    if !matches!(outcome, ExactDetailsResult::Transient) {
                        return outcome;
                    }
                }
                ExactDetailsResult::Transient
            }
            TmdbAuth::None => ExactDetailsResult::Transient,
        }
    }

    async fn request_exact_details_with_auth(
        &self,
        endpoint: &str,
        locale: &str,
        api_key: Option<&str>,
        bearer: Option<&str>,
    ) -> ExactDetailsResult {
        let Ok(cb_permit) = circuit_breakers().tmdb.try_acquire() else {
            return ExactDetailsResult::Transient;
        };
        let mut request = self
            .http
            .get(endpoint)
            .timeout(PROVIDER_REQUEST_TIMEOUT)
            .query(&[
                ("language", locale),
                ("append_to_response", "translations"),
            ]);
        if let Some(api_key) = api_key {
            request = request.query(&[("api_key", api_key)]);
        }
        if let Some(token) = bearer {
            request = request.bearer_auth(token);
        }

        let response = match request.send().await {
            Ok(response) => response,
            Err(error) => {
                cb_permit.record_failure(error.to_string(), None);
                debug!(%error, "TMDB localized request failed");
                return ExactDetailsResult::Transient;
            }
        };
        let status = response.status();
        if status == reqwest::StatusCode::NOT_FOUND {
            cb_permit.record_success();
            return ExactDetailsResult::NotFound;
        }
        if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
            cb_permit.record_status(status, response.headers());
            mark_tmdb_backoff(parse_retry_after(response.headers().get(RETRY_AFTER))).await;
            return ExactDetailsResult::Transient;
        }
        if !status.is_success() {
            cb_permit.record_status(status, response.headers());
            return ExactDetailsResult::Transient;
        }

        match read_tmdb_json_limited::<TmdbDetailsResponse>(response).await {
            Ok(payload) => {
                cb_permit.record_success();
                ExactDetailsResult::Found(Box::new(payload))
            }
            Err(error) => {
                cb_permit.record_failure(error.clone(), None);
                debug!(%error, "TMDB localized response decode failed");
                ExactDetailsResult::Transient
            }
        }
    }

    pub async fn fetch_localized_season_metadata(
        &self,
        tmdb_mapping_id: Option<&str>,
        anime_type_hint: &str,
        season_number: i32,
        locale: &str,
    ) -> Option<TmdbSeasonMetadata> {
        if !self.is_enabled() || season_number <= 0 {
            return None;
        }
        let raw_tmdb_id = tmdb_mapping_id?;
        let (media_type, tmdb_id, explicit_type) =
            parse_tmdb_mapping_id(raw_tmdb_id, anime_type_hint)?;
        if media_type == TmdbMediaType::Movie && explicit_type {
            return None;
        }

        let locale = metadata_cache::normalize_locale(Some(locale));
        let endpoint = format!("{}/tv/{}/season/{}", TMDB_API_BASE, tmdb_id, season_number);
        let localized = self
            .send_season_request(&endpoint, &tmdb_id, season_number, &locale)
            .await;
        let is_pt = crate::domain::enrichment::localization::is_portuguese_locale(&locale);
        let localized_has_overview = localized
            .as_ref()
            .and_then(|s| s.overview.as_deref())
            .is_some_and(|s| !s.trim().is_empty());
        // If pt-BR season overview is empty on TMDB, fall back to pt-PT before giving up
        let pt_pt = if is_pt && !localized_has_overview && !locale.eq_ignore_ascii_case("pt-PT") {
            self.send_season_request(&endpoint, &tmdb_id, season_number, "pt-PT")
                .await
        } else {
            None
        };
        let english = if locale.eq_ignore_ascii_case("en-US") || locale.eq_ignore_ascii_case("en") {
            None
        } else {
            self.send_season_request(&endpoint, &tmdb_id, season_number, "en-US")
                .await
        };

        let name = first_non_empty([
            localized.as_ref().and_then(|s| s.name.clone()),
            pt_pt.as_ref().and_then(|s| s.name.clone()),
        ]);
        let overview = first_non_empty([
            localized.as_ref().and_then(|s| s.overview.clone()),
            pt_pt.as_ref().and_then(|s| s.overview.clone()),
        ]);
        let poster = localized
            .as_ref()
            .and_then(|s| s.poster_path.as_deref())
            .or_else(|| pt_pt.as_ref().and_then(|s| s.poster_path.as_deref()))
            .or_else(|| english.as_ref().and_then(|s| s.poster_path.as_deref()))
            .map(str::trim)
            .filter(|p| !p.is_empty())
            .map(|path| format!("https://image.tmdb.org/t/p/w780{path}"));

        if name.is_none() && overview.is_none() && poster.is_none() {
            None
        } else {
            Some(TmdbSeasonMetadata {
                name,
                overview,
                poster,
            })
        }
    }

    pub async fn fetch_localized_episodes(
        &self,
        tmdb_mapping_id: Option<&str>,
        anime_type_hint: &str,
        season_numbers: &[i32],
    ) -> HashMap<(i32, i32), TmdbEpisodeMetadata> {
        let mut episodes = HashMap::new();
        if !self.is_enabled() {
            return episodes;
        }

        let Some(raw_tmdb_id) = tmdb_mapping_id else {
            return episodes;
        };

        let Some((media_type, tmdb_id, explicit_type)) =
            parse_tmdb_mapping_id(raw_tmdb_id, anime_type_hint)
        else {
            return episodes;
        };

        if media_type == TmdbMediaType::Movie && explicit_type {
            return episodes;
        }

        let mut seasons: Vec<i32> = season_numbers
            .iter()
            .copied()
            .map(|season| season.max(1))
            .collect();
        if seasons.is_empty() {
            seasons.push(1);
        }
        // Always include season 1 when mapping Season 2+ so absolute-number fallback
        // (common when TMDB stores all cours in Season 1 while TVDB splits seasons) works.
        if seasons.iter().any(|&s| s > 1) {
            seasons.push(1);
        }
        seasons.sort_unstable();
        seasons.dedup();
        seasons.truncate(8);

        for season_number in seasons {
            if let Some(season_episodes) = self
                .fetch_localized_season_episodes(&tmdb_id, season_number)
                .await
            {
                for (episode_number, metadata) in season_episodes {
                    episodes.insert((season_number, episode_number), metadata);
                }
            }
        }

        episodes
    }

    async fn fetch_best_fanarts_for_with_season(
        &self,
        media_type: TmdbMediaType,
        tmdb_id: &str,
        season: Option<i32>,
    ) -> Vec<String> {
        let endpoint = format!(
            "{}/{}/{}/images",
            TMDB_API_BASE,
            media_type.as_str(),
            tmdb_id
        );
        match &self.auth {
            TmdbAuth::Bearer(token) => self
                .send_images_request(&endpoint, media_type, tmdb_id, None, Some(token))
                .await
                .map(|p| select_best_backdrop_urls_for_season(&p, 2, season))
                .unwrap_or_default(),
            TmdbAuth::ApiKeys(keys) => {
                for (index, key) in keys.iter().enumerate().take(3) {
                    let payload = self
                        .send_images_request(&endpoint, media_type, tmdb_id, Some(key), None)
                        .await;

                    if let Some(payload) = payload {
                        let urls = select_best_backdrop_urls_for_season(&payload, 2, season);
                        if !urls.is_empty() {
                            return urls;
                        }

                        debug!(
                            "TMDB returned no suitable backdrop for {} {} using API key #{}",
                            media_type.as_str(),
                            tmdb_id,
                            index + 1
                        );
                    }
                }

                Vec::new()
            }
            TmdbAuth::None => Vec::new(),
        }
    }

    async fn fetch_best_poster_for(
        &self,
        media_type: TmdbMediaType,
        tmdb_id: &str,
    ) -> Option<String> {
        let endpoint = format!(
            "{}/{}/{}/images",
            TMDB_API_BASE,
            media_type.as_str(),
            tmdb_id
        );
        match &self.auth {
            TmdbAuth::Bearer(token) => self
                .send_images_request(&endpoint, media_type, tmdb_id, None, Some(token))
                .await
                .and_then(select_best_poster_url),
            TmdbAuth::ApiKeys(keys) => {
                for key in keys {
                    if let Some(payload) = self
                        .send_images_request(&endpoint, media_type, tmdb_id, Some(key), None)
                        .await
                    {
                        if let Some(best_url) = select_best_poster_url(payload) {
                            return Some(best_url);
                        }
                    }
                }
                None
            }
            TmdbAuth::None => None,
        }
    }

    async fn fetch_best_textless_poster_for(
        &self,
        media_type: TmdbMediaType,
        tmdb_id: &str,
    ) -> Option<String> {
        let endpoint = format!(
            "{}/{}/{}/images",
            TMDB_API_BASE,
            media_type.as_str(),
            tmdb_id
        );
        match &self.auth {
            TmdbAuth::Bearer(token) => self
                .send_images_request(&endpoint, media_type, tmdb_id, None, Some(token))
                .await
                .and_then(|payload| select_best_textless_poster_url(&payload)),
            TmdbAuth::ApiKeys(keys) => {
                for key in keys.iter().take(3) {
                    if let Some(payload) = self
                        .send_images_request(&endpoint, media_type, tmdb_id, Some(key), None)
                        .await
                    {
                        if let Some(best_url) = select_best_textless_poster_url(&payload) {
                            return Some(best_url);
                        }
                    }
                }
                None
            }
            TmdbAuth::None => None,
        }
    }

    async fn fetch_best_logo_for(
        &self,
        media_type: TmdbMediaType,
        tmdb_id: &str,
        locale: &str,
    ) -> Option<TmdbLogoCandidate> {
        let endpoint = format!(
            "{}/{}/{}/images",
            TMDB_API_BASE,
            media_type.as_str(),
            tmdb_id
        );
        match &self.auth {
            TmdbAuth::Bearer(token) => self
                .send_images_request(&endpoint, media_type, tmdb_id, None, Some(token))
                .await
                .and_then(|payload| select_best_logo_for_locale(payload, locale)),
            TmdbAuth::ApiKeys(keys) => {
                for key in keys.iter().take(3) {
                    if let Some(payload) = self
                        .send_images_request(&endpoint, media_type, tmdb_id, Some(key), None)
                        .await
                    {
                        if let Some(candidate) = select_best_logo_for_locale(payload, locale) {
                            return Some(candidate);
                        }
                    }
                }
                None
            }
            TmdbAuth::None => None,
        }
    }

    async fn fetch_best_trailer_for(
        &self,
        media_type: TmdbMediaType,
        tmdb_id: &str,
    ) -> Option<Trailer> {
        let endpoint = format!(
            "{}/{}/{}/videos",
            TMDB_API_BASE,
            media_type.as_str(),
            tmdb_id
        );
        match &self.auth {
            TmdbAuth::Bearer(token) => {
                let (portuguese, english) = tokio::join!(
                    self.send_videos_request(
                        &endpoint,
                        media_type,
                        tmdb_id,
                        Some("pt-BR"),
                        None,
                        Some(token),
                    ),
                    self.send_videos_request(
                        &endpoint,
                        media_type,
                        tmdb_id,
                        Some("en-US"),
                        None,
                        Some(token),
                    ),
                );
                if let Some(trailer) = select_best_trailer(portuguese, english) {
                    return Some(trailer);
                }
                let all_languages = self
                    .send_videos_request(&endpoint, media_type, tmdb_id, None, None, Some(token))
                    .await;
                select_best_trailer(all_languages, None)
            }
            TmdbAuth::ApiKeys(keys) => {
                for key in keys.iter().take(3) {
                    let (portuguese, english) = tokio::join!(
                        self.send_videos_request(
                            &endpoint,
                            media_type,
                            tmdb_id,
                            Some("pt-BR"),
                            Some(key),
                            None,
                        ),
                        self.send_videos_request(
                            &endpoint,
                            media_type,
                            tmdb_id,
                            Some("en-US"),
                            Some(key),
                            None,
                        ),
                    );
                    if let Some(trailer) = select_best_trailer(portuguese, english) {
                        return Some(trailer);
                    }
                    let all_languages = self
                        .send_videos_request(&endpoint, media_type, tmdb_id, None, Some(key), None)
                        .await;
                    if let Some(trailer) = select_best_trailer(all_languages, None) {
                        return Some(trailer);
                    }
                }
                None
            }
            TmdbAuth::None => None,
        }
    }

    async fn fetch_tv_external_ids(&self, tmdb_id: &str) -> Option<i32> {
        let endpoint = format!("{}/tv/{}/external_ids", TMDB_API_BASE, tmdb_id);
        match &self.auth {
            TmdbAuth::Bearer(token) => self
                .send_external_ids_request(&endpoint, tmdb_id, None, Some(token))
                .await
                .and_then(|payload| payload.tvdb_id),
            TmdbAuth::ApiKeys(keys) => {
                for key in keys.iter().take(3) {
                    if let Some(payload) = self
                        .send_external_ids_request(&endpoint, tmdb_id, Some(key), None)
                        .await
                    {
                        return payload.tvdb_id;
                    }
                }
                None
            }
            TmdbAuth::None => None,
        }
    }

    async fn send_search_request(
        &self,
        media_type: TmdbMediaType,
        query: &str,
        year: Option<i32>,
    ) -> Option<TmdbSearchResponse> {
        let endpoint = format!("{}/search/{}", TMDB_API_BASE, media_type.as_str());
        match &self.auth {
            TmdbAuth::Bearer(token) => {
                self.send_search_request_with_auth(
                    &endpoint,
                    media_type,
                    query,
                    year,
                    None,
                    Some(token),
                )
                .await
            }
            TmdbAuth::ApiKeys(keys) => {
                for key in keys.iter().take(3) {
                    if let Some(payload) = self
                        .send_search_request_with_auth(
                            &endpoint,
                            media_type,
                            query,
                            year,
                            Some(key),
                            None,
                        )
                        .await
                    {
                        return Some(payload);
                    }
                }
                None
            }
            TmdbAuth::None => None,
        }
    }

    async fn send_search_request_with_auth(
        &self,
        endpoint: &str,
        media_type: TmdbMediaType,
        query: &str,
        year: Option<i32>,
        api_key: Option<&str>,
        bearer: Option<&str>,
    ) -> Option<TmdbSearchResponse> {
        let mut request = self.http.get(endpoint).query(&[
            ("query", query),
            ("language", "en-US"),
            ("include_adult", "false"),
        ]);
        let year_string;
        if let Some(year) = year {
            year_string = year.to_string();
            let year_key = if media_type == TmdbMediaType::Tv {
                "first_air_date_year"
            } else {
                "year"
            };
            request = request.query(&[(year_key, year_string.as_str())]);
        }
        if let Some(api_key) = api_key {
            request = request.query(&[("api_key", api_key)]);
        }
        if let Some(token) = bearer {
            request = request.bearer_auth(token);
        }

        self.send_cached_json(
            request,
            &format!(
                "search_{}_{}_{}",
                media_type.as_str(),
                sanitize_tmdb_cache_key(query),
                year.unwrap_or_default()
            ),
            Duration::from_secs(TMDB_DETAILS_CACHE_TTL_SECS),
            &format!("search {} {}", media_type.as_str(), query),
        )
        .await
    }

    async fn send_external_ids_request(
        &self,
        endpoint: &str,
        tmdb_id: &str,
        api_key: Option<&str>,
        bearer: Option<&str>,
    ) -> Option<TmdbExternalIdsResponse> {
        let mut request = self.http.get(endpoint);
        if let Some(api_key) = api_key {
            request = request.query(&[("api_key", api_key)]);
        }
        if let Some(token) = bearer {
            request = request.bearer_auth(token);
        }

        self.send_cached_json(
            request,
            &format!("external_ids_tv_{}", tmdb_id),
            Duration::from_secs(TMDB_DETAILS_CACHE_TTL_SECS),
            &format!("external ids tv {}", tmdb_id),
        )
        .await
    }

    async fn fetch_localized_season_episodes(
        &self,
        tmdb_id: &str,
        season_number: i32,
    ) -> Option<HashMap<i32, TmdbEpisodeMetadata>> {
        let endpoint = format!("{}/tv/{}/season/{}", TMDB_API_BASE, tmdb_id, season_number);
        let portuguese = self
            .send_season_request(&endpoint, tmdb_id, season_number, "pt-BR")
            .await;

        let needs_pt_pt = portuguese.as_ref().is_none_or(|p| {
            p.episodes.as_deref().unwrap_or_default().iter().any(|ep| {
                let num = ep.episode_number.unwrap_or(0);
                let title_missing = ep
                    .name
                    .as_deref()
                    .is_none_or(|t| is_generic_episode_title(t, num));
                let overview_missing = ep
                    .overview
                    .as_deref()
                    .is_none_or(|o| o.trim().is_empty());
                title_missing || overview_missing
            })
        });
        let pt_pt = if needs_pt_pt {
            self.send_season_request(&endpoint, tmdb_id, season_number, "pt-PT")
                .await
        } else {
            None
        };
        let english = self
            .send_season_request(&endpoint, tmdb_id, season_number, "en-US")
            .await;

        merge_season_episodes(portuguese, pt_pt, english)
    }

    async fn send_images_request(
        &self,
        endpoint: &str,
        media_type: TmdbMediaType,
        tmdb_id: &str,
        api_key: Option<&str>,
        bearer: Option<&str>,
    ) -> Option<TmdbImagesResponse> {
        let mut request = self
            .http
            .get(endpoint)
            .query(&[("include_image_language", "pt-BR,pt,en,ja,null")]);

        if let Some(api_key) = api_key {
            request = request.query(&[("api_key", api_key)]);
        }

        if let Some(token) = bearer {
            request = request.bearer_auth(token);
        }

        let cache_key = format!("images_v2_{}_{}", media_type.as_str(), tmdb_id);
        let lock = request_lock(format!("tmdb-images:{cache_key}")).await;
        let _guard = lock.lock().await;

        self.send_cached_json(
            request,
            &cache_key,
            Duration::from_secs(TMDB_IMAGES_CACHE_TTL_SECS),
            &format!("images {} {}", media_type.as_str(), tmdb_id),
        )
        .await
    }

    async fn send_videos_request(
        &self,
        endpoint: &str,
        media_type: TmdbMediaType,
        tmdb_id: &str,
        language: Option<&str>,
        api_key: Option<&str>,
        bearer: Option<&str>,
    ) -> Option<TmdbVideosResponse> {
        let mut request = self.http.get(endpoint);
        if let Some(language) = language {
            request = request.query(&[("language", language)]);
        }

        if let Some(api_key) = api_key {
            request = request.query(&[("api_key", api_key)]);
        }

        if let Some(token) = bearer {
            request = request.bearer_auth(token);
        }

        let cache_lang = language.unwrap_or("all");
        self.send_cached_json(
            request,
            &format!("videos_v1_{}_{}_{}", media_type.as_str(), tmdb_id, cache_lang),
            Duration::from_secs(TMDB_DETAILS_CACHE_TTL_SECS),
            &format!("videos {} {} {}", media_type.as_str(), tmdb_id, cache_lang),
        )
        .await
    }

    async fn send_season_request(
        &self,
        endpoint: &str,
        tmdb_id: &str,
        season_number: i32,
        language: &str,
    ) -> Option<TmdbSeasonResponse> {
        match &self.auth {
            TmdbAuth::Bearer(token) => {
                self.send_season_request_with_auth(
                    endpoint,
                    tmdb_id,
                    season_number,
                    language,
                    None,
                    Some(token),
                )
                .await
            }
            TmdbAuth::ApiKeys(keys) => {
                for (index, key) in keys.iter().enumerate() {
                    let payload = self
                        .send_season_request_with_auth(
                            endpoint,
                            tmdb_id,
                            season_number,
                            language,
                            Some(key),
                            None,
                        )
                        .await;

                    if payload.is_some() {
                        return payload;
                    }

                    debug!(
                        "TMDB season returned no payload for tv {} season {} language {} using API key #{}",
                        tmdb_id,
                        season_number,
                        language,
                        index + 1
                    );
                }

                None
            }
            TmdbAuth::None => None,
        }
    }

    async fn send_season_request_with_auth(
        &self,
        endpoint: &str,
        tmdb_id: &str,
        season_number: i32,
        language: &str,
        api_key: Option<&str>,
        bearer: Option<&str>,
    ) -> Option<TmdbSeasonResponse> {
        let mut request = self.http.get(endpoint).query(&[("language", language)]);

        if let Some(api_key) = api_key {
            request = request.query(&[("api_key", api_key)]);
        }

        if let Some(token) = bearer {
            request = request.bearer_auth(token);
        }

        self.send_cached_json(
            request,
            &format!("season_tv_v2_{}_{}_{}", tmdb_id, season_number, language),
            Duration::from_secs(TMDB_SEASON_CACHE_TTL_SECS),
            &format!("season tv {} {} {}", tmdb_id, season_number, language),
        )
        .await
    }

    async fn send_cached_json<T>(
        &self,
        request: reqwest::RequestBuilder,
        cache_key: &str,
        ttl: Duration,
        label: &str,
    ) -> Option<T>
    where
        T: DeserializeOwned + Serialize,
    {
        let request_endpoint = request
            .try_clone()
            .and_then(|builder| builder.build().ok())
            .map(|request| request.url().as_str().to_string())
            .unwrap_or_else(|| "https://api.themoviedb.org".to_string());
        let request_tracker =
            crate::observability::RequestTracker::new("tmdb", "GET", request_endpoint);
        if let Some(cached) = read_tmdb_sqlite_cache(cache_key, Some(ttl)).await {
            request_tracker.finish(200, None, Some("hit"), 0, None);
            return Some(cached);
        }

        let cb_permit = match circuit_breakers().tmdb.try_acquire() {
            Ok(permit) => permit,
            Err(_) => {
                request_tracker.finish(200, None, Some("stale"), 0, Some("circuit open".into()));
                return read_stale_tmdb_cache(cache_key).await;
            }
        };

        if tmdb_backoff_active().await {
            drop(cb_permit);
            if let Some(stale) = read_stale_tmdb_cache(cache_key).await {
                debug!("TMDB backoff active, using stale cache for {}", label);
                request_tracker.finish(200, None, Some("stale"), 0, None);
                return Some(stale);
            }
            return None;
        }

        let response = match request.timeout(PROVIDER_REQUEST_TIMEOUT).send().await {
            Ok(response) => response,
            Err(err) => {
                cb_permit.record_failure(err.to_string(), None);
                debug!("TMDB request failed for {}: {}", label, err);
                request_tracker.finish(0, None, Some("stale"), 0, Some(err.to_string()));
                return read_stale_tmdb_cache(cache_key).await;
            }
        };

        let status = response.status();

        if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
            cb_permit.record_status(status, response.headers());
            let retry_after = parse_retry_after(response.headers().get(RETRY_AFTER));
            mark_tmdb_backoff(retry_after).await;
            warn!(
                "TMDB rate limit hit for {}; using stale cache when available",
                label
            );
            request_tracker.finish(
                status.as_u16(),
                response.content_length(),
                Some("stale"),
                0,
                Some("rate limited".to_string()),
            );
            return read_stale_tmdb_cache(cache_key).await;
        }

        if !status.is_success() {
            cb_permit.record_status(status, response.headers());
            debug!("TMDB non-success status for {}: {}", label, status);
            request_tracker.finish(
                status.as_u16(),
                response.content_length(),
                Some("stale"),
                0,
                Some(format!("HTTP {status}")),
            );
            return read_stale_tmdb_cache(cache_key).await;
        }
        cb_permit.record_success();

        let bytes = match response.bytes().await {
            Ok(b) => b,
            Err(err) => {
                debug!("TMDB read body failed for {}: {}", label, err);
                request_tracker.finish(
                    status.as_u16(),
                    None,
                    Some("stale"),
                    0,
                    Some(err.to_string()),
                );
                return read_stale_tmdb_cache(cache_key).await;
            }
        };

        if bytes.is_empty() || bytes[0] != b'{' && bytes[0] != b'[' {
            debug!("TMDB returned empty/non-JSON body for {}", label);
            request_tracker.finish(
                status.as_u16(),
                Some(bytes.len() as u64),
                Some("miss"),
                0,
                Some("non-JSON response".to_string()),
            );
            return read_stale_tmdb_cache(cache_key).await;
        }

        match serde_json::from_slice::<T>(&bytes) {
            Ok(payload) => {
                request_tracker.finish(
                    status.as_u16(),
                    Some(bytes.len() as u64),
                    Some("miss"),
                    0,
                    None,
                );
                write_tmdb_sqlite_cache(cache_key, &payload, ttl).await;
                Some(payload)
            }
            Err(err) => {
                debug!("TMDB decode failed for {}: {}", label, err);
                request_tracker.finish(
                    status.as_u16(),
                    Some(bytes.len() as u64),
                    Some("miss"),
                    0,
                    Some(err.to_string()),
                );
                read_stale_tmdb_cache(cache_key).await
            }
        }
    }
}

#[async_trait]
impl AnimeProvider for TmdbClient {
    fn name(&self) -> &'static str {
        "tmdb"
    }

    async fn search(&self, query: &str, pagination: Pagination) -> AppResult<Vec<AnimeSummary>> {
        let filters = SearchFilters {
            search: Some(query.to_string()),
            ..SearchFilters::default()
        };
        self.fetch_anime_listing(TmdbListingMode::Popular, Some(&filters), pagination)
            .await
    }

    async fn advanced_search(
        &self,
        filters: &SearchFilters,
        pagination: Pagination,
    ) -> AppResult<Vec<AnimeSummary>> {
        self.fetch_anime_listing(TmdbListingMode::Popular, Some(filters), pagination)
            .await
    }

    async fn popular(&self, pagination: Pagination) -> AppResult<Vec<AnimeSummary>> {
        self.fetch_anime_listing(TmdbListingMode::Popular, None, pagination)
            .await
    }

    async fn trending_now(&self, pagination: Pagination) -> AppResult<Vec<AnimeSummary>> {
        self.fetch_anime_listing(TmdbListingMode::Trending, None, pagination)
            .await
    }

    async fn popular_this_season(&self, pagination: Pagination) -> AppResult<Vec<AnimeSummary>> {
        self.fetch_anime_listing(TmdbListingMode::Season, None, pagination)
            .await
    }

    async fn upcoming_next_season(&self, pagination: Pagination) -> AppResult<Vec<AnimeSummary>> {
        self.fetch_anime_listing(TmdbListingMode::Upcoming, None, pagination)
            .await
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TmdbListingMode {
    Popular,
    Trending,
    Season,
    Upcoming,
}

fn tmdb_listing_params(
    mode: TmdbListingMode,
    filters: Option<&SearchFilters>,
    pagination: Pagination,
    media_type: TmdbMediaType,
) -> Vec<(String, String)> {
    let mut params = vec![
        ("language".into(), "pt-BR".into()),
        ("include_adult".into(), "false".into()),
        ("page".into(), pagination.page.to_string()),
    ];
    if let Some(search) = filters
        .and_then(|value| value.search.as_deref())
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        params.push(("query".into(), search.to_string()));
        return params;
    }

    params.push(("with_genres".into(), tmdb_genre_filter(filters, media_type)));
    if !requests_kids_genre(filters) {
        params.push(("without_genres".into(), "10762,10766,10767,10763,10764".into()));
    }
    let curated_home =
        filters.is_none() && matches!(mode, TmdbListingMode::Trending | TmdbListingMode::Season);
    if curated_home {
        params.push(("with_origin_country".into(), "JP".into()));
        params.push(("with_original_language".into(), "ja".into()));
    } else {
        params.push(("with_origin_country".into(), "JP|KR|CN|TW".into()));
    }
    params.push(("include_null_first_air_dates".into(), "false".into()));
    let sort = filters
        .and_then(|value| value.sort.as_deref())
        .map(str::to_ascii_uppercase)
        .filter(|value| value.contains("SCORE"))
        .map(|_| "vote_average.desc")
        .unwrap_or("popularity.desc");
    params.push(("sort_by".into(), sort.into()));
    if sort == "vote_average.desc" {
        params.push(("vote_count.gte".into(), "40".into()));
    } else if mode == TmdbListingMode::Popular && filters.is_none() {
        params.push(("vote_count.gte".into(), "150".into()));
    } else if mode == TmdbListingMode::Season && filters.is_none() {
        params.push(("vote_count.gte".into(), "5".into()));
    } else if mode != TmdbListingMode::Upcoming {
        params.push(("vote_count.gte".into(), "25".into()));
    }

    let now = Local::now().date_naive();
    let explicit_year = filters.and_then(|value| value.year);
    let explicit_season = filters
        .and_then(|value| value.season.as_deref())
        .and_then(AnimeSeason::from_str_loose);
    let date_range = match (explicit_year, explicit_season) {
        (Some(year), Some(season)) => season_date_range(year, season),
        (Some(year), None) => year_date_range(year),
        _ => match mode {
            TmdbListingMode::Season => season_for_date(now)
                .and_then(|season| season_date_range(now.year(), season))
                .map(|(start, end)| {
                    let effective_start = if now.signed_duration_since(start).num_days() < 21 {
                        now.checked_sub_days(chrono::Days::new(45)).unwrap_or(start)
                    } else {
                        start
                    };
                    (effective_start, end.min(now))
                }),
            TmdbListingMode::Upcoming => Some((
                now,
                now.checked_add_days(chrono::Days::new(270)).unwrap_or(now),
            )),
            TmdbListingMode::Trending if media_type == TmdbMediaType::Tv => {
                let lookback = now.checked_sub_days(chrono::Days::new(90)).unwrap_or(now);
                params.push(("air_date.gte".into(), lookback.to_string()));
                params.push(("air_date.lte".into(), now.to_string()));
                let recent_floor = NaiveDate::from_ymd_opt(now.year() - 5, 1, 1).unwrap_or(now);
                Some((recent_floor, now))
            }
            TmdbListingMode::Trending => {
                let lookback = now.checked_sub_days(chrono::Days::new(365)).unwrap_or(now);
                Some((lookback, now))
            }
            TmdbListingMode::Popular => None,
        },
    };
    if let Some((start, end)) = date_range {
        let prefix = if media_type == TmdbMediaType::Movie {
            "primary_release_date"
        } else {
            "first_air_date"
        };
        params.push((format!("{prefix}.gte"), start.to_string()));
        params.push((format!("{prefix}.lte"), end.to_string()));
    }
    params
}

fn tmdb_genre_id(media_type: TmdbMediaType, genre: &str) -> Option<i32> {
    let normalized = genre.trim().to_ascii_lowercase();
    match (media_type, normalized.as_str()) {
        (TmdbMediaType::Movie, "action" | "ação") => Some(28),
        (TmdbMediaType::Movie, "adventure" | "aventura") => Some(12),
        (TmdbMediaType::Movie, "comedy" | "comédia") => Some(35),
        (TmdbMediaType::Movie, "drama") => Some(18),
        (TmdbMediaType::Movie, "fantasy" | "fantasia") => Some(14),
        (TmdbMediaType::Movie, "mystery" | "mistério") => Some(9648),
        (TmdbMediaType::Movie, "romance") => Some(10749),
        (TmdbMediaType::Movie, "sci-fi" | "science fiction" | "ficção científica") => Some(878),
        (TmdbMediaType::Tv, "action" | "ação" | "adventure" | "aventura") => Some(10759),
        (TmdbMediaType::Tv, "comedy" | "comédia") => Some(35),
        (TmdbMediaType::Tv, "drama") => Some(18),
        (TmdbMediaType::Tv, "fantasy" | "fantasia" | "sci-fi" | "science fiction") => Some(10765),
        (TmdbMediaType::Tv, "mystery" | "mistério") => Some(9648),
        _ => None,
    }
}

fn supports_tmdb_filters(filters: &SearchFilters, media_type: TmdbMediaType) -> bool {
    if !filters.tags.is_empty()
        || filters.status.is_some()
        || filters.source_material.is_some()
        || filters.episodes_min.is_some()
        || filters.episodes_max.is_some()
        || filters.duration_min.is_some()
        || filters.duration_max.is_some()
        || filters
            .country
            .as_deref()
            .is_some_and(|country| !country.trim().is_empty())
    {
        return false;
    }

    if let Some(sort) = filters.sort.as_deref().filter(|s| !s.trim().is_empty()) {
        if !matches!(
            sort.trim().to_ascii_uppercase().as_str(),
            "POPULARITY_DESC" | "SCORE_DESC"
        ) {
            return false;
        }
    }

    filters
        .genres
        .iter()
        .all(|genre| tmdb_genre_id(media_type, genre).is_some())
}

fn requests_kids_genre(filters: Option<&SearchFilters>) -> bool {
    filters.is_some_and(|value| {
        value.genres.iter().any(|genre| {
            matches!(
                genre.trim().to_ascii_lowercase().as_str(),
                "kids" | "infantil"
            )
        })
    })
}

fn normalize_listing_title(title: &str) -> String {
    title
        .trim()
        .to_ascii_lowercase()
        .chars()
        .filter(|ch| ch.is_alphanumeric() || ch.is_whitespace())
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn tmdb_genre_filter(filters: Option<&SearchFilters>, media_type: TmdbMediaType) -> String {
    let mut ids = vec![16];
    for genre in filters.into_iter().flat_map(|value| value.genres.iter()) {
        if let Some(id) = tmdb_genre_id(media_type, genre) {
            ids.push(id);
        }
    }
    ids.sort_unstable();
    ids.dedup();
    ids.into_iter()
        .map(|id| id.to_string())
        .collect::<Vec<_>>()
        .join(",")
}

fn is_anime_listing_result(item: &TmdbListingResult) -> bool {
    if item.media_type.as_deref() == Some("person") || item.adult.unwrap_or(false) {
        return false;
    }
    let animated = item.genre_ids.contains(&16);
    let asian_origin = item
        .origin_country
        .iter()
        .any(|country| matches!(country.as_str(), "JP" | "KR" | "CN" | "TW"))
        || item
            .original_language
            .as_deref()
            .is_some_and(|language| matches!(language, "ja" | "ko" | "zh"));
    animated && asian_origin
}

fn parse_tmdb_media_type(value: &str) -> Option<TmdbMediaType> {
    match value.trim().to_ascii_lowercase().as_str() {
        "tv" => Some(TmdbMediaType::Tv),
        "movie" => Some(TmdbMediaType::Movie),
        _ => None,
    }
}

fn anime_summary_from_tmdb(
    item: TmdbListingResult,
    mapping: AnimeMappings,
    media_type: TmdbMediaType,
    mode: TmdbListingMode,
) -> Option<AnimeSummary> {
    let anilist_id = mapping.anilist_id?;
    let display = item
        .name
        .clone()
        .or_else(|| item.title.clone())
        .or_else(|| item.original_name.clone())
        .or_else(|| item.original_title.clone())?;
    let original = item
        .original_name
        .clone()
        .or_else(|| item.original_title.clone());
    let date = item
        .first_air_date
        .as_deref()
        .or(item.release_date.as_deref())
        .and_then(parse_tmdb_date);
    let format = mapping
        .anime_type
        .as_deref()
        .map(AnimeFormat::from_str_loose)
        .filter(|value| *value != AnimeFormat::Unknown)
        .unwrap_or(if media_type == TmdbMediaType::Movie {
            AnimeFormat::Movie
        } else {
            AnimeFormat::Tv
        });
    let today = Local::now().date_naive();
    let is_future_release = date.is_some_and(|d| d > today);
    let (status, status_label) = if is_future_release || mode == TmdbListingMode::Upcoming {
        (AnimeStatus::NotYetReleased, "Em breve")
    } else {
        match mode {
            TmdbListingMode::Season | TmdbListingMode::Trending => {
                (AnimeStatus::Releasing, "Em lançamento")
            }
            TmdbListingMode::Popular => (AnimeStatus::Unknown, "Desconhecido"),
            TmdbListingMode::Upcoming => (AnimeStatus::NotYetReleased, "Em breve"),
        }
    };
    let poster = item
        .poster_path
        .as_deref()
        .map(|path| format!("https://image.tmdb.org/t/p/w780{path}"));
    let banner = item
        .backdrop_path
        .as_deref()
        .map(|path| format!("{TMDB_IMAGE_BASE}{path}"));
    let season = date.and_then(season_for_date);
    let year = date.map(|value| value.year());
    let genres = item
        .genre_ids
        .iter()
        .filter_map(|id| tmdb_genre_label(*id))
        .map(str::to_string)
        .collect();

    Some(AnimeSummary {
        id: anilist_id.to_string(),
        kind: "ANIME".into(),
        ids: AnimeIds {
            anilist: anilist_id,
            mal: mapping.mal_id,
            tvdb: mapping.thetvdb_id,
            tmdb: mapping
                .themoviedb_id
                .or_else(|| item.id.map(|id| format!("{}/{id}", media_type.as_str()))),
            anidb: mapping.anidb_id,
            kitsu: mapping.kitsu_id,
            anime_planet: mapping.animeplanet_id,
        },
        titles: Titles {
            display: display.clone(),
            romaji: original.clone(),
            english: None,
            native: original,
            portuguese: Some(display),
        },
        format,
        format_label: if format == AnimeFormat::Movie {
            "FILME".into()
        } else {
            "SÉRIE".into()
        },
        status,
        status_label: status_label.into(),
        season,
        season_label: season.map(tmdb_season_label).map(str::to_string),
        year,
        start_date: date.map(|value| DateParts {
            year: Some(value.year()),
            month: Some(value.month() as i32),
            day: Some(value.day() as i32),
        }),
        episodes: None,
        score: item
            .vote_average
            .map(|score| (score * 10.0).clamp(0.0, 100.0)),
        popularity: item
            .popularity
            .map(|value| value.round().clamp(0.0, i32::MAX as f64) as i32),
        synopsis: item.overview.filter(|value| !value.trim().is_empty()),
        genres,
        artwork: Artwork {
            cover: poster.clone(),
            cover_small: poster.clone(),
            cover_medium: poster.clone(),
            cover_large: poster.clone(),
            banner: banner.clone(),
            poster,
            poster_no_logo: None,
            fanart: banner,
            fanart_no_logo: None,
            fanart_no_logo_2: None,
            logo: None,
            color: None,
        },
        trailer: None,
        meta: AnimeMeta {
            source: "tmdb".into(),
            enriched_from: vec!["tmdb".into(), "anizip".into()],
            language: "pt-BR".into(),
            translation_validated: true,
            localized_fields: vec!["title".into(), "synopsis".into(), "genres".into()],
        },
    })
}

async fn cache_tmdb_fallback_summary(summary: &AnimeSummary) {
    let key = tmdb_fallback_summary_key(summary.ids.anilist);
    metadata_cache::set(
        &key,
        summary,
        metadata_cache::MetadataCacheTtls::load().tmdb,
    )
    .await;
}

pub async fn load_tmdb_fallback_summary(anilist_id: i32) -> Option<AnimeSummary> {
    let ttls = metadata_cache::MetadataCacheTtls::load();
    metadata_cache::get_stale(&tmdb_fallback_summary_key(anilist_id), ttls.stale).await
}

fn tmdb_fallback_summary_key(anilist_id: i32) -> String {
    format!("{TMDB_FALLBACK_SUMMARY_VERSION}:anime:tmdb-fallback-summary:{anilist_id}")
}

fn parse_tmdb_date(value: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").ok()
}

fn year_date_range(year: i32) -> Option<(NaiveDate, NaiveDate)> {
    Some((
        NaiveDate::from_ymd_opt(year, 1, 1)?,
        NaiveDate::from_ymd_opt(year, 12, 31)?,
    ))
}

fn season_date_range(year: i32, season: AnimeSeason) -> Option<(NaiveDate, NaiveDate)> {
    let (start_month, end_month, end_day) = match season {
        AnimeSeason::Winter => (1, 3, 31),
        AnimeSeason::Spring => (4, 6, 30),
        AnimeSeason::Summer => (7, 9, 30),
        AnimeSeason::Fall => (10, 12, 31),
    };
    Some((
        NaiveDate::from_ymd_opt(year, start_month, 1)?,
        NaiveDate::from_ymd_opt(year, end_month, end_day)?,
    ))
}

fn season_for_date(date: NaiveDate) -> Option<AnimeSeason> {
    match date.month() {
        1..=3 => Some(AnimeSeason::Winter),
        4..=6 => Some(AnimeSeason::Spring),
        7..=9 => Some(AnimeSeason::Summer),
        10..=12 => Some(AnimeSeason::Fall),
        _ => None,
    }
}

fn tmdb_season_label(season: AnimeSeason) -> &'static str {
    match season {
        AnimeSeason::Winter => "Inverno",
        AnimeSeason::Spring => "Primavera",
        AnimeSeason::Summer => "Verão",
        AnimeSeason::Fall => "Outono",
    }
}

fn tmdb_genre_label(id: i32) -> Option<&'static str> {
    match id {
        12 => Some("Aventura"),
        14 => Some("Fantasia"),
        16 => Some("Animação"),
        18 => Some("Drama"),
        27 => Some("Terror"),
        28 => Some("Ação"),
        35 => Some("Comédia"),
        36 => Some("História"),
        37 => Some("Faroeste"),
        53 => Some("Suspense"),
        80 => Some("Crime"),
        99 => Some("Documentário"),
        878 => Some("Ficção Científica"),
        9648 => Some("Mistério"),
        10402 => Some("Música"),
        10749 => Some("Romance"),
        10751 => Some("Família"),
        10752 => Some("Guerra"),
        10759 => Some("Ação e Aventura"),
        10762 => Some("Infantil"),
        10765 => Some("Ficção Científica e Fantasia"),
        10768 => Some("Guerra e Política"),
        _ => None,
    }
}

async fn read_tmdb_json_limited<T>(response: reqwest::Response) -> Result<T, String>
where
    T: DeserializeOwned,
{
    if response
        .content_length()
        .is_some_and(|length| length > TMDB_DETAILS_MAX_BYTES as u64)
    {
        return Err("response exceeded safety limit".into());
    }

    let mut bytes = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|error| error.to_string())?;
        if bytes.len().saturating_add(chunk.len()) > TMDB_DETAILS_MAX_BYTES {
            return Err("response exceeded safety limit".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|error| error.to_string())
}

fn tmdb_backoff_lock() -> &'static tokio::sync::Mutex<Option<Instant>> {
    TMDB_BACKOFF_UNTIL.get_or_init(|| tokio::sync::Mutex::new(None))
}

async fn tmdb_backoff_active() -> bool {
    if circuit_breakers().tmdb.is_open() {
        return true;
    }
    let guard = tmdb_backoff_lock().lock().await;
    guard
        .as_ref()
        .map(|until| Instant::now() < *until)
        .unwrap_or(false)
}

async fn mark_tmdb_backoff(retry_after: Option<Duration>) {
    let cooldown =
        retry_after.unwrap_or_else(|| Duration::from_secs(TMDB_RATE_LIMIT_COOLDOWN_SECS));
    let mut guard = tmdb_backoff_lock().lock().await;
    *guard = Some(Instant::now() + cooldown);
}

fn parse_retry_after(value: Option<&reqwest::header::HeaderValue>) -> Option<Duration> {
    let seconds = value?.to_str().ok()?.trim().parse::<u64>().ok()?;
    Some(Duration::from_secs(seconds.clamp(1, 10 * 60)))
}

async fn read_tmdb_sqlite_cache<T>(cache_key: &str, max_age: Option<Duration>) -> Option<T>
where
    T: DeserializeOwned,
{
    let value = db::cache_get_json("tmdb", cache_key, max_age).await?;
    serde_json::from_value(value).ok()
}

async fn read_stale_tmdb_cache<T>(cache_key: &str) -> Option<T>
where
    T: DeserializeOwned,
{
    let stale_ttl = metadata_cache::MetadataCacheTtls::load().stale;
    let value = db::cache_get_json_stale_within("tmdb", cache_key, Some(stale_ttl)).await?;
    serde_json::from_value(value).ok()
}

async fn write_tmdb_sqlite_cache<T>(cache_key: &str, payload: &T, ttl: Duration)
where
    T: Serialize,
{
    let value: Value = match serde_json::to_value(payload) {
        Ok(value) => value,
        Err(_) => return,
    };
    if let Err(err) = db::cache_set_json("tmdb", cache_key, &value, ttl).await {
        debug!("TMDB SQLite cache write failed for {}: {}", cache_key, err);
    }
}

fn sanitize_tmdb_cache_key(cache_key: &str) -> String {
    cache_key
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch
            } else {
                '_'
            }
        })
        .collect()
}

fn collect_tmdb_api_keys() -> Vec<String> {
    let mut keys = Vec::new();
    let user_keys = read_user_keys();

    if let Some(user_key) = read_user_key(&user_keys, "tmdb", &["apiKey", "api_key", "apikey"]) {
        keys.extend(split_api_keys(&user_key));
    }

    if let Ok(raw_keys) = std::env::var("TMDB_API_KEYS") {
        keys.extend(split_api_keys(&raw_keys));
    }

    if let Ok(raw_key) = std::env::var("TMDB_API_KEY") {
        keys.extend(split_api_keys(&raw_key));
    }

    let mut seen = HashSet::new();
    keys.into_iter()
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty() && seen.insert(k.clone()))
        .collect()
}

fn read_user_key(config: &Option<Value>, section: &str, field_names: &[&str]) -> Option<String> {
    let root = config.as_ref()?;
    let section = root.get(section).unwrap_or(root);

    for field in field_names {
        if let Some(value) = section.get(*field).and_then(Value::as_str) {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }

    None
}

fn split_api_keys(raw: &str) -> Vec<String> {
    raw.split([',', ';', ' ', '\n', '\r', '\t'])
        .map(|part| part.trim())
        .filter(|part| !part.is_empty())
        .map(ToString::to_string)
        .collect()
}

fn is_textless_language(iso_639_1: Option<&str>) -> bool {
    iso_639_1
        .map(str::trim)
        .filter(|lang| !lang.is_empty() && !lang.eq_ignore_ascii_case("xx"))
        .is_none()
}

fn select_best_backdrop_urls(payload: &TmdbImagesResponse, count: usize) -> Vec<String> {
    select_best_backdrop_urls_for_season(payload, count, None)
}

fn select_best_backdrop_urls_for_season(
    payload: &TmdbImagesResponse,
    count: usize,
    season: Option<i32>,
) -> Vec<String> {
    let mut scored: Vec<(f64, String)> = payload
        .backdrops
        .as_ref()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        // Only textless backdrops (iso_639_1 == null) belong in fanart_no_logo;
        // language-tagged TMDB backdrops have title logos baked into the image.
        .filter(|backdrop| is_textless_language(backdrop.iso_639_1.as_deref()))
        .filter_map(|backdrop| {
            let score = score_backdrop(&backdrop);
            let file_path = backdrop.file_path?;
            Some((score, format!("{}{}", TMDB_IMAGE_BASE, file_path)))
        })
        .collect();

    scored.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(Ordering::Equal));
    let urls: Vec<String> = scored.into_iter().take(12).map(|(_, url)| url).collect();
    if urls.is_empty() {
        return urls;
    }
    if let Some(target) = season.filter(|&s| s > 1) {
        let offset = ((target - 1) as usize) % urls.len();
        return urls
            .iter()
            .cycle()
            .skip(offset)
            .take(count.min(urls.len()))
            .cloned()
            .collect();
    }
    urls.into_iter().take(count).collect()
}

fn select_best_poster_url(payload: TmdbImagesResponse) -> Option<String> {
    payload
        .posters
        .unwrap_or_default()
        .into_iter()
        .filter_map(|poster| {
            let score = score_poster(&poster);
            let file_path = poster.file_path?;
            Some((score, file_path))
        })
        .max_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(Ordering::Equal))
        .map(|(_, path)| format!("{}{}", TMDB_IMAGE_BASE, path))
}

fn select_best_textless_poster_url(payload: &TmdbImagesResponse) -> Option<String> {
    payload
        .posters
        .as_ref()?
        .iter()
        .filter(|poster| is_textless_language(poster.iso_639_1.as_deref()))
        .filter_map(|poster| {
            let width = poster.width.unwrap_or(0) as f64;
            let height = poster.height.unwrap_or(0) as f64;
            if width < 400.0 || height <= width {
                return None;
            }
            let file_path = poster.file_path.as_ref()?;
            let quality_score = ((width * height) / (1000.0 * 1500.0)).min(4.0) * 20.0;
            let vote_score = poster.vote_average.unwrap_or(0.0) * 8.0
                + (poster.vote_count.unwrap_or(0) as f64).min(120.0) * 0.25;
            Some((quality_score + vote_score, file_path.clone()))
        })
        .max_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(Ordering::Equal))
        .map(|(_, path)| format!("{}{}", TMDB_IMAGE_BASE, path))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TmdbLogoCandidate {
    pub url: String,
    pub matches_preferred_language: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TmdbLocalizedSearchHit {
    pub id: i64,
    pub media_type: TmdbMediaType,
    pub title: String,
    pub original_title: Option<String>,
    pub year: Option<i32>,
}

fn select_best_logo_for_locale(payload: TmdbImagesResponse, locale: &str) -> Option<TmdbLogoCandidate> {
    payload
        .logos
        .unwrap_or_default()
        .into_iter()
        .filter_map(|logo| {
            let (score, matches_preferred_language) = score_logo_for_locale(&logo, locale);
            let file_path = logo.file_path?;
            Some((score, matches_preferred_language, file_path))
        })
        .max_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(Ordering::Equal))
        .map(|(_, matches_preferred_language, path)| TmdbLogoCandidate {
            url: format!("{}{}", TMDB_IMAGE_BASE, path),
            matches_preferred_language,
        })
}

#[cfg(test)]
fn select_best_logo_url(payload: TmdbImagesResponse) -> Option<String> {
    select_best_logo_for_locale(payload, "pt-BR").map(|candidate| candidate.url)
}

fn select_best_trailer(
    portuguese: Option<TmdbVideosResponse>,
    english: Option<TmdbVideosResponse>,
) -> Option<Trailer> {
    portuguese
        .into_iter()
        .flat_map(|payload| payload.results)
        .chain(english.into_iter().flat_map(|payload| payload.results))
        .filter(|video| {
            video
                .site
                .as_deref()
                .is_some_and(|site| site.eq_ignore_ascii_case("youtube"))
                && video
                    .key
                    .as_deref()
                    .is_some_and(|key| !key.trim().is_empty())
                && video.kind.as_deref().is_some_and(|kind| {
                    kind.eq_ignore_ascii_case("trailer") || kind.eq_ignore_ascii_case("teaser")
                })
        })
        .map(|video| (score_video(&video), video))
        .max_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(Ordering::Equal))
        .and_then(|(_, video)| {
            let id = video.key?.trim().to_string();
            Some(Trailer {
                site: "youtube".to_string(),
                thumbnail: Some(format!("https://img.youtube.com/vi/{id}/hqdefault.jpg")),
                id,
            })
        })
}

fn select_best_search_result(
    payload: &TmdbSearchResponse,
    query: &str,
    year: Option<i32>,
) -> Option<TmdbSearchResult> {
    payload
        .results
        .iter()
        .filter(|result| result.id.is_some())
        .filter_map(|result| {
            let title_score = [
                result.name.as_deref(),
                result.title.as_deref(),
                result.original_name.as_deref(),
                result.original_title.as_deref(),
            ]
            .into_iter()
            .flatten()
            .map(|title| title_similarity(query, title))
            .fold(0.0, f64::max);

            if title_score < 0.55 {
                return None;
            }

            let result_year = first_year([
                result.first_air_date.as_deref(),
                result.release_date.as_deref(),
            ]);
            let year_penalty = match (year, result_year) {
                (Some(expected), Some(actual)) => ((expected - actual).abs() as f64).min(8.0) * 4.0,
                (Some(_), None) => 4.0,
                _ => 0.0,
            };
            let popularity = result.popularity.unwrap_or(0.0).min(200.0) * 0.04;
            let votes = result.vote_count.unwrap_or(0).min(500) as f64 * 0.01;

            Some((
                title_score * 100.0 + popularity + votes - year_penalty,
                result.clone(),
            ))
        })
        .max_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(Ordering::Equal))
        .map(|(_, result)| result)
}

fn first_year<const N: usize>(dates: [Option<&str>; N]) -> Option<i32> {
    dates
        .into_iter()
        .flatten()
        .find_map(|date| date.get(0..4)?.parse::<i32>().ok())
}

fn title_similarity(left: &str, right: &str) -> f64 {
    let left_norm = normalize_title_for_match(left);
    let right_norm = normalize_title_for_match(right);
    if left_norm.is_empty() || right_norm.is_empty() {
        return 0.0;
    }
    if left_norm == right_norm {
        return 1.0;
    }
    if left_norm.contains(&right_norm) || right_norm.contains(&left_norm) {
        return 0.82;
    }

    let left_tokens: HashSet<&str> = left_norm.split_whitespace().collect();
    let right_tokens: HashSet<&str> = right_norm.split_whitespace().collect();
    if left_tokens.is_empty() || right_tokens.is_empty() {
        return 0.0;
    }
    let shared = left_tokens.intersection(&right_tokens).count() as f64;
    let total = left_tokens.union(&right_tokens).count() as f64;
    shared / total
}

fn normalize_title_for_match(value: &str) -> String {
    value
        .to_ascii_lowercase()
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() { ch } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .filter(|token| !matches!(*token, "the" | "a" | "an"))
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
fn localized_metadata_from(payload: TmdbDetailsResponse) -> TmdbLocalizedMetadata {
    localized_metadata_from_locale(payload, "pt-BR")
}

fn localized_metadata_from_locale(
    payload: TmdbDetailsResponse,
    locale: &str,
) -> TmdbLocalizedMetadata {
    let is_pt = crate::domain::enrichment::localization::is_portuguese_locale(locale);
    let translations = payload
        .translations
        .as_ref()
        .map(|wrap| wrap.translations.as_slice())
        .unwrap_or(&[]);

    let find_translation = |lang: &str, country: Option<&str>| {
        translations.iter().find(|entry| {
            let lang_ok = entry
                .iso_639_1
                .as_deref()
                .is_some_and(|v| v.eq_ignore_ascii_case(lang));
            let country_ok = match country {
                Some(cc) => entry
                    .iso_3166_1
                    .as_deref()
                    .is_some_and(|v| v.eq_ignore_ascii_case(cc)),
                None => true,
            };
            lang_ok && country_ok
        })
    };

    let pt_br_entry = find_translation("pt", Some("BR"));
    let pt_any_entry = pt_br_entry
        .or_else(|| find_translation("pt", Some("PT")))
        .or_else(|| find_translation("pt", None));
    let en_entry = find_translation("en", Some("US")).or_else(|| find_translation("en", None));

    let payload_title = first_non_empty([payload.title()]);
    let payload_overview = first_non_empty([payload.overview.clone()]);
    let orig_title = first_non_empty([payload.original_title()]);
    let en_title = en_entry.and_then(|e| e.data.as_ref()?.title());

    let pt_br_title = pt_br_entry.and_then(|e| e.data.as_ref()?.title());
    let pt_any_title = pt_any_entry.and_then(|e| e.data.as_ref()?.title());
    let pt_br_overview = pt_br_entry.and_then(|e| e.data.as_ref()?.clean_overview());
    let pt_any_overview = pt_any_entry.and_then(|e| e.data.as_ref()?.clean_overview());

    let (title, has_portuguese_title) = if is_pt {
        // Prefer explicit pt-BR translation > direct payload title > pt-PT translation
        if let Some(t) = pt_br_title {
            (Some(t), true)
        } else if let Some(t) = payload_title {
            let differs_from_orig = orig_title
                .as_deref()
                .is_none_or(|orig| !orig.eq_ignore_ascii_case(&t));
            if let Some(pt_fallback) = pt_any_title.filter(|_| !differs_from_orig) {
                (Some(pt_fallback), true)
            } else {
                (Some(t), differs_from_orig)
            }
        } else if let Some(t) = pt_any_title {
            (Some(t), true)
        } else {
            (None, false)
        }
    } else {
        (payload_title, false)
    };

    let (overview, has_portuguese_overview) = if is_pt {
        if let Some(ov) = payload_overview {
            (Some(ov), true)
        } else if let Some(ov) = pt_br_overview.or(pt_any_overview) {
            (Some(ov), true)
        } else {
            (None, false)
        }
    } else {
        (payload_overview, false)
    };

    let mut validation_titles = Vec::new();
    for cand in [orig_title.clone(), en_title, title.clone()]
        .into_iter()
        .flatten()
    {
        if !validation_titles
            .iter()
            .any(|existing: &String| existing.eq_ignore_ascii_case(&cand))
        {
            validation_titles.push(cand);
        }
    }

    let genres = payload
        .genres()
        .unwrap_or_default()
        .into_iter()
        .map(|g| {
            if is_pt {
                crate::domain::enrichment::localization::localize_genre(&g)
            } else {
                g
            }
        })
        .collect();

    TmdbLocalizedMetadata {
        title: title.clone(),
        validation_title: first_non_empty([orig_title, title]),
        validation_titles,
        overview,
        genres,
        year: payload.year(),
        studios: payload.studios(),
        has_portuguese_title,
        has_portuguese_overview,
        number_of_seasons: payload.number_of_seasons,
    }
}

fn tmdb_company_logo_url(path: &str) -> Option<String> {
    let path = path.trim();
    (!path.is_empty()).then(|| format!("https://image.tmdb.org/t/p/w185{}", path))
}

async fn stale_localized_metadata(key: &str, max_age: Duration) -> Option<TmdbLocalizedMetadata> {
    metadata_cache::get_stale::<CachedLocalizedMetadata>(key, max_age)
        .await
        .and_then(CachedLocalizedMetadata::into_metadata)
}

fn numeric_tmdb_id(raw_id: &str) -> Option<String> {
    let id = raw_id
        .trim()
        .trim_matches('/')
        .split(['/', ':', '|'])
        .next_back()?
        .trim();
    (!id.is_empty() && id.chars().all(|character| character.is_ascii_digit()))
        .then(|| id.to_string())
}

fn tmdb_details_endpoint(media_type: TmdbMediaType, tmdb_id: &str) -> String {
    format!("{}/{}/{}", TMDB_API_BASE, media_type.as_str(), tmdb_id)
}

fn merge_season_episodes(
    portuguese_br: Option<TmdbSeasonResponse>,
    portuguese_pt: Option<TmdbSeasonResponse>,
    english: Option<TmdbSeasonResponse>,
) -> Option<HashMap<i32, TmdbEpisodeMetadata>> {
    let mut episodes: HashMap<
        i32,
        (
            Option<TmdbSeasonEpisodeResponse>,
            Option<TmdbSeasonEpisodeResponse>,
            Option<TmdbSeasonEpisodeResponse>,
        ),
    > = HashMap::new();

    if let Some(payload) = portuguese_br {
        for episode in payload.episodes.unwrap_or_default() {
            if let Some(episode_number) = episode.episode_number {
                episodes.entry(episode_number).or_default().0 = Some(episode);
            }
        }
    }

    if let Some(payload) = portuguese_pt {
        for episode in payload.episodes.unwrap_or_default() {
            if let Some(episode_number) = episode.episode_number {
                episodes.entry(episode_number).or_default().1 = Some(episode);
            }
        }
    }

    if let Some(payload) = english {
        for episode in payload.episodes.unwrap_or_default() {
            if let Some(episode_number) = episode.episode_number {
                episodes.entry(episode_number).or_default().2 = Some(episode);
            }
        }
    }

    let merged: HashMap<i32, TmdbEpisodeMetadata> = episodes
        .into_iter()
        .filter_map(|(episode_number, (pt_br, pt_pt, en))| {
            let pt_br_title = pt_br
                .as_ref()
                .and_then(|ep| ep.name.clone())
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty() && !is_generic_episode_title(v, episode_number));
            let pt_pt_title = pt_pt
                .as_ref()
                .and_then(|ep| ep.name.clone())
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty() && !is_generic_episode_title(v, episode_number));
            let en_title = en
                .as_ref()
                .and_then(|ep| ep.name.clone())
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty() && !is_generic_episode_title(v, episode_number));

            // Treat a TMDB pt-BR/pt-PT title as genuinely Portuguese when it exists AND
            // either differs from the English title or already looks Portuguese (TMDB
            // silently returns the English title under language=pt-BR when untranslated).
            let pt_candidate = pt_br_title.or(pt_pt_title);
            let title_is_portuguese = pt_candidate.as_deref().is_some_and(|pt_t| {
                en_title
                    .as_deref()
                    .is_none_or(|en_t| !pt_t.eq_ignore_ascii_case(en_t))
                    || crate::infra::external::translator::looks_already_portuguese(pt_t)
            });
            let title = if title_is_portuguese {
                pt_candidate
            } else {
                pt_candidate.or(en_title)
            };

            let pt_br_ov = pt_br
                .as_ref()
                .and_then(|ep| ep.overview.clone())
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty());
            let pt_pt_ov = pt_pt
                .as_ref()
                .and_then(|ep| ep.overview.clone())
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty());
            let en_ov = en
                .as_ref()
                .and_then(|ep| ep.overview.clone())
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty());

            let pt_ov_candidate = pt_br_ov.or(pt_pt_ov);
            let overview_is_portuguese = pt_ov_candidate.as_deref().is_some_and(|pt_o| {
                en_ov
                    .as_deref()
                    .is_none_or(|en_o| !pt_o.eq_ignore_ascii_case(en_o))
                    || crate::infra::external::translator::looks_already_portuguese(pt_o)
            });
            let overview = pt_ov_candidate.or(en_ov);

            let air_date = first_non_empty([
                pt_br.as_ref().and_then(|ep| ep.air_date.clone()),
                pt_pt.as_ref().and_then(|ep| ep.air_date.clone()),
                en.as_ref().and_then(|ep| ep.air_date.clone()),
            ]);

            let metadata = TmdbEpisodeMetadata {
                title,
                overview,
                air_date,
                title_is_portuguese,
                overview_is_portuguese,
            };

            metadata
                .has_useful_content()
                .then_some((episode_number, metadata))
        })
        .collect();

    (!merged.is_empty()).then_some(merged)
}

impl TmdbLocalizedMetadata {
    fn has_useful_content(&self) -> bool {
        self.title.is_some()
            || self.overview.is_some()
            || !self.genres.is_empty()
            || !self.studios.is_empty()
    }
}

impl TmdbEpisodeMetadata {
    fn has_useful_content(&self) -> bool {
        self.title.is_some() || self.overview.is_some()
    }
}

fn first_non_empty<const N: usize>(values: [Option<String>; N]) -> Option<String> {
    values
        .into_iter()
        .flatten()
        .map(|value| value.trim().to_string())
        .find(|value| !value.is_empty())
}

pub(crate) fn is_generic_episode_title(value: &str, episode_number: i32) -> bool {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return true;
    }
    let normalized = trimmed
        .to_lowercase()
        .replace(['ó', 'ò', 'ô', 'õ'], "o")
        .replace(['á', 'à', 'â', 'ã'], "a")
        .replace(['é', 'è', 'ê'], "e")
        .replace(['í', 'ì', 'î'], "i")
        .replace(['ú', 'ù', 'û'], "u");
    let num_str = episode_number.to_string();
    let stripped_num = normalized.trim_start_matches('0');
    if stripped_num == num_str {
        return true;
    }
    for prefix in ["episodio", "episode", "ep.", "ep"] {
        if let Some(rest) = normalized.strip_prefix(prefix) {
            let rest = rest
                .trim_start_matches(|c: char| !c.is_ascii_alphanumeric())
                .trim_end();
            let rest_no_zero = rest.trim_start_matches('0');
            if !rest.is_empty() && (rest == num_str || rest_no_zero == num_str) {
                return true;
            }
        }
    }
    false
}

fn parse_tmdb_mapping_id(
    raw_id: &str,
    anime_type_hint: &str,
) -> Option<(TmdbMediaType, String, bool)> {
    let cleaned = raw_id.trim().trim_matches('/');
    if cleaned.is_empty() {
        return None;
    }

    let default_type = if anime_type_hint.to_ascii_lowercase().contains("movie") {
        TmdbMediaType::Movie
    } else {
        TmdbMediaType::Tv
    };

    let lowered = cleaned.to_ascii_lowercase();
    let segments: Vec<&str> = lowered
        .split(['/', ':', '|'])
        .filter(|segment| !segment.trim().is_empty())
        .collect();

    for index in 0..segments.len() {
        let media_type = match segments[index] {
            "tv" => Some(TmdbMediaType::Tv),
            "movie" => Some(TmdbMediaType::Movie),
            _ => None,
        };

        if let Some(media_type) = media_type {
            if let Some(next) = segments.get(index + 1) {
                let numeric = extract_digits(next);
                if !numeric.is_empty() {
                    return Some((media_type, numeric, true));
                }
            }
        }
    }

    let numeric = extract_digits(cleaned);
    if numeric.is_empty() {
        None
    } else {
        Some((default_type, numeric, false))
    }
}

fn extract_digits(value: &str) -> String {
    value.chars().filter(|ch| ch.is_ascii_digit()).collect()
}

fn score_backdrop(backdrop: &TmdbBackdrop) -> f64 {
    let width = backdrop.width.unwrap_or(0) as f64;
    let height = backdrop.height.unwrap_or(0) as f64;
    if width <= 0.0 || height <= 0.0 {
        return -10_000.0;
    }

    let aspect_ratio = backdrop.aspect_ratio.unwrap_or(width / height);
    let target_aspect = 16.0 / 9.0;
    let aspect_penalty = (aspect_ratio - target_aspect).abs() * 35.0;

    let quality_score = ((width * height) / (1920.0 * 1080.0)).min(2.0) * 15.0;
    let vote_score = backdrop.vote_average.unwrap_or(0.0) * 12.0
        + (backdrop.vote_count.unwrap_or(0) as f64).min(150.0) * 0.3;

    let language_bonus = if is_textless_language(backdrop.iso_639_1.as_deref()) {
        200.0
    } else {
        -200.0
    };

    let low_res_penalty = if width < 1280.0 || height < 720.0 {
        -35.0
    } else {
        0.0
    };

    quality_score + vote_score + language_bonus + low_res_penalty - aspect_penalty
}

fn score_poster(poster: &TmdbBackdrop) -> f64 {
    let width = poster.width.unwrap_or(0) as f64;
    let height = poster.height.unwrap_or(0) as f64;
    if width <= 0.0 || height <= 0.0 {
        return -10_000.0;
    }

    let language_score = match poster.iso_639_1.as_deref() {
        Some("pt") => 500.0,
        Some("en") => 400.0,
        Some("ja") => 300.0,
        None => 100.0,
        Some(_) => 0.0,
    };
    let quality_score = ((width * height) / (1000.0 * 1500.0)).min(4.0) * 20.0;
    let vote_score = poster.vote_average.unwrap_or(0.0) * 3.0
        + (poster.vote_count.unwrap_or(0) as f64).min(120.0) * 0.2;

    language_score + quality_score + vote_score
}

fn score_logo_for_locale(logo: &TmdbBackdrop, locale: &str) -> (f64, bool) {
    let width = logo.width.unwrap_or(0) as f64;
    let height = logo.height.unwrap_or(0) as f64;
    if width <= 0.0 || height <= 0.0 {
        return (-10_000.0, false);
    }

    let mut locale_parts = locale.trim().split(['-', '_']);
    let pref_lang = locale_parts
        .next()
        .unwrap_or("pt")
        .trim()
        .to_ascii_lowercase();
    let pref_region = locale_parts
        .next()
        .map(|part| part.trim().to_ascii_uppercase())
        .filter(|part| !part.is_empty());

    let iso_lang = logo
        .iso_639_1
        .as_deref()
        .map(|v| v.trim().to_ascii_lowercase());
    let iso_region = logo
        .iso_3166_1
        .as_deref()
        .map(|v| v.trim().to_ascii_uppercase());

    let matches_lang = iso_lang.as_deref().is_some_and(|code| {
        code == pref_lang || code.starts_with(&format!("{pref_lang}-")) || code.starts_with(&format!("{pref_lang}_"))
    });
    let matches_region = matches_lang
        && pref_region
            .as_deref()
            .zip(iso_region.as_deref())
            .is_some_and(|(a, b)| a == b);

    let language_score = if matches_region {
        12_000.0
    } else if matches_lang {
        10_000.0
    } else {
        match iso_lang.as_deref() {
            Some("en") => 5_000.0,
            Some("ja") => 3_000.0,
            None | Some("") => 1_500.0,
            Some(_) => 100.0,
        }
    };
    let aspect_ratio = logo.aspect_ratio.unwrap_or(width / height);
    let aspect_score = if (1.25..=8.0).contains(&aspect_ratio) {
        80.0 - (aspect_ratio - 3.0).abs().min(4.0) * 8.0
    } else {
        -80.0
    };
    let quality_score = ((width * height) / (1000.0 * 400.0)).min(4.0) * 20.0;
    let vote_score = logo.vote_average.unwrap_or(0.0) * 3.0
        + (logo.vote_count.unwrap_or(0) as f64).min(120.0) * 0.2;

    (
        language_score + aspect_score + quality_score + vote_score,
        matches_lang,
    )
}

fn score_video(video: &TmdbVideo) -> f64 {
    let type_score = match video.kind.as_deref() {
        Some(kind) if kind.eq_ignore_ascii_case("trailer") => 500.0,
        Some(kind) if kind.eq_ignore_ascii_case("teaser") => 250.0,
        _ => 0.0,
    };
    let official_score = if video.official.unwrap_or(false) {
        120.0
    } else {
        0.0
    };
    let language_score = match video.iso_639_1.as_deref() {
        Some("pt") => 60.0,
        Some("en") => 45.0,
        Some("ja") => 30.0,
        _ => 0.0,
    };
    let name_score = video
        .name
        .as_deref()
        .map(str::to_ascii_lowercase)
        .map(|name| {
            if name.contains("official trailer") || name.contains("trailer oficial") {
                45.0
            } else if name.contains("trailer") {
                25.0
            } else if name.contains("teaser") {
                10.0
            } else {
                0.0
            }
        })
        .unwrap_or_default();
    let size_score = video.size.unwrap_or(0).min(2160) as f64 / 216.0;

    type_score + official_score + language_score + name_score + size_score
}

#[derive(Debug, Deserialize, Serialize)]
struct TmdbImagesResponse {
    backdrops: Option<Vec<TmdbBackdrop>>,
    posters: Option<Vec<TmdbBackdrop>>,
    logos: Option<Vec<TmdbBackdrop>>,
}

#[derive(Debug, Deserialize, Serialize)]
struct TmdbVideosResponse {
    #[serde(default)]
    results: Vec<TmdbVideo>,
}

#[derive(Debug, Deserialize, Serialize)]
struct TmdbVideo {
    key: Option<String>,
    site: Option<String>,
    #[serde(rename = "type")]
    kind: Option<String>,
    official: Option<bool>,
    size: Option<u32>,
    name: Option<String>,
    iso_639_1: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct TmdbSearchResponse {
    results: Vec<TmdbSearchResult>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct TmdbListingResponse {
    #[serde(default)]
    results: Vec<TmdbListingResult>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct TmdbListingResult {
    id: Option<i64>,
    name: Option<String>,
    title: Option<String>,
    original_name: Option<String>,
    original_title: Option<String>,
    overview: Option<String>,
    poster_path: Option<String>,
    backdrop_path: Option<String>,
    first_air_date: Option<String>,
    release_date: Option<String>,
    vote_average: Option<f64>,
    popularity: Option<f64>,
    media_type: Option<String>,
    original_language: Option<String>,
    adult: Option<bool>,
    #[serde(default)]
    genre_ids: Vec<i32>,
    #[serde(default)]
    origin_country: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct TmdbSearchResult {
    id: Option<i64>,
    name: Option<String>,
    title: Option<String>,
    original_name: Option<String>,
    original_title: Option<String>,
    first_air_date: Option<String>,
    release_date: Option<String>,
    vote_count: Option<i64>,
    popularity: Option<f64>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct TmdbExternalIdsResponse {
    tvdb_id: Option<i32>,
}

#[derive(Debug, Deserialize, Serialize)]
struct TmdbDetailsResponse {
    name: Option<String>,
    title: Option<String>,
    original_name: Option<String>,
    original_title: Option<String>,
    overview: Option<String>,
    genres: Option<Vec<TmdbGenre>>,
    release_date: Option<String>,
    first_air_date: Option<String>,
    production_companies: Option<Vec<TmdbProductionCompany>>,
    #[serde(default)]
    number_of_seasons: Option<i32>,
    #[serde(default)]
    translations: Option<TmdbTranslationsWrapper>,
}

#[derive(Debug, Deserialize, Serialize)]
struct TmdbTranslationsWrapper {
    #[serde(default)]
    translations: Vec<TmdbTranslationEntry>,
}

#[derive(Debug, Deserialize, Serialize)]
struct TmdbTranslationEntry {
    iso_639_1: Option<String>,
    iso_3166_1: Option<String>,
    data: Option<TmdbTranslationData>,
}

#[derive(Debug, Deserialize, Serialize)]
struct TmdbTranslationData {
    name: Option<String>,
    title: Option<String>,
    overview: Option<String>,
}

impl TmdbTranslationData {
    fn title(&self) -> Option<String> {
        first_non_empty([self.name.clone(), self.title.clone()])
    }

    fn clean_overview(&self) -> Option<String> {
        first_non_empty([self.overview.clone()])
    }
}

impl TmdbDetailsResponse {
    fn title(&self) -> Option<String> {
        self.name.clone().or_else(|| self.title.clone())
    }

    fn genres(&self) -> Option<Vec<String>> {
        let genres = self
            .genres
            .as_ref()?
            .iter()
            .filter_map(|genre| {
                let name = genre.name.trim();
                (!name.is_empty()).then(|| name.to_string())
            })
            .collect();

        Some(genres)
    }

    fn original_title(&self) -> Option<String> {
        self.original_name
            .clone()
            .or_else(|| self.original_title.clone())
    }

    fn year(&self) -> Option<i32> {
        self.release_date
            .as_deref()
            .or(self.first_air_date.as_deref())
            .and_then(|date| date.split('-').next())
            .and_then(|year| year.parse::<i32>().ok())
    }

    fn studios(&self) -> Vec<TmdbStudioMetadata> {
        self.production_companies
            .as_deref()
            .unwrap_or_default()
            .iter()
            .filter_map(|company| {
                let name = company.name.as_deref()?.trim();
                if name.is_empty() {
                    return None;
                }
                Some(TmdbStudioMetadata {
                    name: name.to_string(),
                    logo: company.logo_path.as_deref().and_then(tmdb_company_logo_url),
                    country_code: company
                        .origin_country
                        .as_deref()
                        .map(str::trim)
                        .filter(|country| !country.is_empty())
                        .map(|country| country.to_ascii_uppercase()),
                })
            })
            .collect()
    }
}

#[derive(Debug, Deserialize, Serialize)]
struct TmdbGenre {
    name: String,
}

#[derive(Debug, Deserialize, Serialize)]
struct TmdbProductionCompany {
    name: Option<String>,
    logo_path: Option<String>,
    origin_country: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct TmdbSeasonMetadata {
    pub name: Option<String>,
    pub overview: Option<String>,
    pub poster: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
struct TmdbFindResponse {
    #[serde(default)]
    tv_results: Vec<TmdbFindTvResult>,
}

#[derive(Debug, Deserialize, Serialize)]
struct TmdbFindTvResult {
    id: Option<i64>,
}

#[derive(Debug, Deserialize, Serialize)]
struct TmdbSeasonResponse {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    overview: Option<String>,
    #[serde(default)]
    poster_path: Option<String>,
    episodes: Option<Vec<TmdbSeasonEpisodeResponse>>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct TmdbSeasonEpisodeResponse {
    episode_number: Option<i32>,
    name: Option<String>,
    overview: Option<String>,
    #[serde(default)]
    air_date: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct TmdbBackdrop {
    file_path: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
    vote_average: Option<f64>,
    vote_count: Option<u32>,
    aspect_ratio: Option<f64>,
    iso_639_1: Option<String>,
    #[serde(default)]
    iso_3166_1: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn details(name: Option<&str>, overview: Option<&str>) -> TmdbDetailsResponse {
        TmdbDetailsResponse {
            name: name.map(ToString::to_string),
            title: None,
            original_name: Some("Original".to_string()),
            original_title: None,
            overview: overview.map(ToString::to_string),
            genres: Some(vec![TmdbGenre {
                name: "Animation".to_string(),
            }]),
            release_date: None,
            first_air_date: Some("1999-10-20".to_string()),
            production_companies: Some(vec![TmdbProductionCompany {
                name: Some("Toei Animation".to_string()),
                logo_path: Some("/toei.png".to_string()),
                origin_country: Some("JP".to_string()),
            }]),
            number_of_seasons: None,
            translations: None,
        }
    }

    #[test]
    fn exact_mapping_id_accepts_numeric_and_typed_values() {
        assert_eq!(numeric_tmdb_id("37854"), Some("37854".to_string()));
        assert_eq!(numeric_tmdb_id("tv/37854"), Some("37854".to_string()));
        assert_eq!(numeric_tmdb_id("not-an-id"), None);
    }

    #[test]
    fn tv_and_movie_use_only_the_selected_endpoint_type() {
        assert!(tmdb_details_endpoint(TmdbMediaType::Tv, "37854").ends_with("/tv/37854"));
        assert!(tmdb_details_endpoint(TmdbMediaType::Movie, "30991").ends_with("/movie/30991"));
    }

    #[test]
    fn localized_payload_does_not_invent_an_english_fallback() {
        let localized = localized_metadata_from(details(None, None));
        assert_eq!(localized.title, None);
        assert_eq!(localized.overview, None);
        assert_eq!(localized.year, Some(1999));
    }

    #[test]
    fn missing_translation_and_not_found_are_distinct_negative_entries() {
        let missing = serde_json::to_value(CachedLocalizedMetadata::MissingTranslation).unwrap();
        let not_found = serde_json::to_value(CachedLocalizedMetadata::NotFound).unwrap();
        assert_ne!(missing, not_found);
    }

    #[test]
    fn localized_pt_br_text_is_preserved() {
        let localized = localized_metadata_from(details(
            Some("Uma Aventura Pirata"),
            Some("Uma tripulação procura um tesouro."),
        ));
        assert_eq!(localized.title.as_deref(), Some("Uma Aventura Pirata"));
        assert_eq!(
            localized.overview.as_deref(),
            Some("Uma tripulação procura um tesouro.")
        );
        assert_eq!(localized.studios[0].name, "Toei Animation");
        assert_eq!(
            localized.studios[0].logo.as_deref(),
            Some("https://image.tmdb.org/t/p/w185/toei.png")
        );
        assert_eq!(localized.studios[0].country_code.as_deref(), Some("JP"));
    }

    fn listing_result(origin: &str, language: &str) -> TmdbListingResult {
        TmdbListingResult {
            id: Some(37854),
            name: Some("One Piece".into()),
            title: None,
            original_name: Some("ONE PIECE".into()),
            original_title: None,
            overview: Some("Piratas procuram o maior tesouro do mundo.".into()),
            poster_path: Some("/poster.jpg".into()),
            backdrop_path: Some("/backdrop.jpg".into()),
            first_air_date: Some("1999-10-20".into()),
            release_date: None,
            vote_average: Some(8.7),
            popularity: Some(250.0),
            media_type: Some("tv".into()),
            original_language: Some(language.into()),
            adult: Some(false),
            genre_ids: vec![16, 10759],
            origin_country: vec![origin.into()],
        }
    }

    fn one_piece_mapping() -> AnimeMappings {
        AnimeMappings {
            animeplanet_id: Some("one-piece".into()),
            kitsu_id: Some(12),
            mal_id: Some(21),
            anime_type: Some("TV".into()),
            anilist_id: Some(21),
            anisearch_id: Some(2227),
            anidb_id: Some(69),
            notifymoe_id: None,
            livechart_id: Some(321),
            thetvdb_id: Some(81797),
            imdb_id: Some("tt0388629".into()),
            themoviedb_id: Some("37854".into()),
        }
    }

    #[test]
    fn listing_filter_keeps_asian_animation_and_rejects_western_animation() {
        assert!(is_anime_listing_result(&listing_result("JP", "ja")));
        assert!(!is_anime_listing_result(&listing_result("US", "en")));
    }

    #[test]
    fn curated_trending_and_season_restrict_to_released_recent_japanese_anime() {
        let trending_params = tmdb_listing_params(
            TmdbListingMode::Trending,
            None,
            Pagination::default(),
            TmdbMediaType::Tv,
        );
        assert!(trending_params
            .iter()
            .any(|(k, v)| k == "with_origin_country" && v == "JP"));
        assert!(trending_params
            .iter()
            .any(|(k, v)| k == "with_original_language" && v == "ja"));
        assert!(trending_params.iter().any(|(k, _)| k == "first_air_date.gte"));
        assert!(trending_params.iter().any(|(k, _)| k == "first_air_date.lte"));

        let season_params = tmdb_listing_params(
            TmdbListingMode::Season,
            None,
            Pagination::default(),
            TmdbMediaType::Tv,
        );
        assert!(season_params
            .iter()
            .any(|(k, v)| k == "with_origin_country" && v == "JP"));
        let today = Local::now().date_naive().to_string();
        assert!(season_params
            .iter()
            .any(|(k, v)| k == "first_air_date.lte" && v.as_str() <= today.as_str()));
    }

    #[test]
    fn tmdb_listing_preserves_canonical_anilist_identity() {
        let summary = anime_summary_from_tmdb(
            listing_result("JP", "ja"),
            one_piece_mapping(),
            TmdbMediaType::Tv,
            TmdbListingMode::Trending,
        )
        .unwrap();
        assert_eq!(summary.id, "21");
        assert_eq!(summary.ids.anilist, 21);
        assert_eq!(summary.ids.tmdb.as_deref(), Some("37854"));
        assert_eq!(summary.score, Some(87.0));
        assert_eq!(
            summary.artwork.cover.as_deref(),
            Some("https://image.tmdb.org/t/p/w780/poster.jpg")
        );
    }

    #[test]
    fn tmdb_logo_selection_prefers_localized_clear_artwork() {
        let logo = select_best_logo_url(TmdbImagesResponse {
            backdrops: None,
            posters: None,
            logos: Some(vec![
                TmdbBackdrop {
                    file_path: Some("/english-logo.png".into()),
                    width: Some(1920),
                    height: Some(650),
                    vote_average: Some(9.5),
                    vote_count: Some(100),
                    aspect_ratio: Some(2.95),
                    iso_639_1: Some("en".into()),
                    iso_3166_1: Some("US".into()),
                },
                TmdbBackdrop {
                    file_path: Some("/portuguese-logo.png".into()),
                    width: Some(800),
                    height: Some(280),
                    vote_average: Some(5.0),
                    vote_count: Some(1),
                    aspect_ratio: Some(2.86),
                    iso_639_1: Some("pt".into()),
                    iso_3166_1: Some("PT".into()),
                },
                TmdbBackdrop {
                    file_path: Some("/portuguese-br-logo.png".into()),
                    width: Some(800),
                    height: Some(280),
                    vote_average: Some(5.0),
                    vote_count: Some(1),
                    aspect_ratio: Some(2.86),
                    iso_639_1: Some("pt".into()),
                    iso_3166_1: Some("BR".into()),
                },
            ]),
        });

        assert_eq!(
            logo.as_deref(),
            Some("https://image.tmdb.org/t/p/original/portuguese-br-logo.png")
        );
    }

    #[test]
    fn tmdb_backdrop_selection_only_picks_textless_backdrops() {
        let urls = select_best_backdrop_urls(
            &TmdbImagesResponse {
                backdrops: Some(vec![
                    TmdbBackdrop {
                        file_path: Some("/baked-ja-logo.jpg".into()),
                        width: Some(3840),
                        height: Some(2160),
                        vote_average: Some(9.8),
                        vote_count: Some(200),
                        aspect_ratio: Some(1.778),
                        iso_639_1: Some("ja".into()),
                        iso_3166_1: None,
                    },
                    TmdbBackdrop {
                        file_path: Some("/baked-pt-logo.jpg".into()),
                        width: Some(1920),
                        height: Some(1080),
                        vote_average: Some(9.5),
                        vote_count: Some(100),
                        aspect_ratio: Some(1.778),
                        iso_639_1: Some("pt".into()),
                        iso_3166_1: None,
                    },
                    TmdbBackdrop {
                        file_path: Some("/clean-textless.jpg".into()),
                        width: Some(1920),
                        height: Some(1080),
                        vote_average: Some(7.0),
                        vote_count: Some(10),
                        aspect_ratio: Some(1.778),
                        iso_639_1: None,
                        iso_3166_1: None,
                    },
                ]),
                posters: None,
                logos: None,
            },
            2,
        );

        assert_eq!(
            urls,
            vec!["https://image.tmdb.org/t/p/original/clean-textless.jpg".to_string()]
        );
    }

    #[test]
    fn tmdb_trailer_selection_uses_official_youtube_trailer() {
        let trailer = select_best_trailer(
            Some(TmdbVideosResponse {
                results: vec![TmdbVideo {
                    key: Some("pt-teaser".into()),
                    site: Some("YouTube".into()),
                    kind: Some("Teaser".into()),
                    official: Some(true),
                    name: Some("Teaser oficial".into()),
                    size: Some(1080),
                    iso_639_1: Some("pt".into()),
                }],
            }),
            Some(TmdbVideosResponse {
                results: vec![
                    TmdbVideo {
                        key: Some("official-trailer".into()),
                        site: Some("YouTube".into()),
                        kind: Some("Trailer".into()),
                        official: Some(true),
                        name: Some("Official Trailer".into()),
                        size: Some(1080),
                        iso_639_1: Some("en".into()),
                    },
                    TmdbVideo {
                        key: Some("vimeo-trailer".into()),
                        site: Some("Vimeo".into()),
                        kind: Some("Trailer".into()),
                        official: Some(true),
                        name: Some("Official Trailer".into()),
                        size: Some(2160),
                        iso_639_1: Some("en".into()),
                    },
                ],
            }),
        )
        .unwrap();

        assert_eq!(trailer.site, "youtube");
        assert_eq!(trailer.id, "official-trailer");
        assert_eq!(
            trailer.thumbnail.as_deref(),
            Some("https://img.youtube.com/vi/official-trailer/hqdefault.jpg")
        );
    }

    #[test]
    fn anime_season_ranges_are_quarter_aligned() {
        assert_eq!(
            season_date_range(2026, AnimeSeason::Summer),
            Some((
                NaiveDate::from_ymd_opt(2026, 7, 1).unwrap(),
                NaiveDate::from_ymd_opt(2026, 9, 30).unwrap(),
            ))
        );
    }

    #[test]
    fn supports_tmdb_filters_rejects_unmapped_anime_genres_and_tags() {
        let unsupported_genre = SearchFilters {
            genres: vec!["Ecchi".into()],
            ..SearchFilters::default()
        };
        assert!(!supports_tmdb_filters(&unsupported_genre, TmdbMediaType::Tv));

        let tv_romance = SearchFilters {
            genres: vec!["Romance".into()],
            ..SearchFilters::default()
        };
        assert!(!supports_tmdb_filters(&tv_romance, TmdbMediaType::Tv));

        let tv_action = SearchFilters {
            genres: vec!["Action".into()],
            ..SearchFilters::default()
        };
        assert!(supports_tmdb_filters(&tv_action, TmdbMediaType::Tv));
    }

    #[test]
    fn translations_fallback_picks_pt_pt_and_en_validation_title() {
        let payload = TmdbDetailsResponse {
            name: Some("葬送のフリーレン".into()),
            title: None,
            original_name: Some("葬送のフリーレン".into()),
            original_title: None,
            overview: Some("".into()),
            genres: Some(vec![
                TmdbGenre { name: "Animation".into() },
                TmdbGenre { name: "Sci-Fi & Fantasy".into() },
            ]),
            release_date: None,
            first_air_date: Some("2023-09-29".into()),
            production_companies: None,
            number_of_seasons: Some(2),
            translations: Some(TmdbTranslationsWrapper {
                translations: vec![
                    TmdbTranslationEntry {
                        iso_639_1: Some("en".into()),
                        iso_3166_1: Some("US".into()),
                        data: Some(TmdbTranslationData {
                            name: Some("Frieren: Beyond Journey's End".into()),
                            title: None,
                            overview: Some("English overview".into()),
                        }),
                    },
                    TmdbTranslationEntry {
                        iso_639_1: Some("pt".into()),
                        iso_3166_1: Some("PT".into()),
                        data: Some(TmdbTranslationData {
                            name: Some("Frieren: Para Além do Fim da Jornada".into()),
                            title: None,
                            overview: Some("Sinopse em português de Portugal.".into()),
                        }),
                    },
                ],
            }),
        };

        let meta = localized_metadata_from_locale(payload, "pt-BR");
        assert_eq!(
            meta.title.as_deref(),
            Some("Frieren: Para Além do Fim da Jornada")
        );
        assert_eq!(
            meta.overview.as_deref(),
            Some("Sinopse em português de Portugal.")
        );
        assert!(meta.has_portuguese_title);
        assert!(meta.has_portuguese_overview);
        assert!(meta
            .validation_titles
            .iter()
            .any(|t| t == "Frieren: Beyond Journey's End"));
        assert_eq!(
            meta.genres,
            vec![
                "Animação".to_string(),
                "Ficção Científica e Fantasia".to_string()
            ]
        );
    }
}
