use std::collections::BTreeMap;

use chrono::{DateTime, Utc};
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tracing::{debug, info, warn};

use crate::domain::{
    anime::AnimeMappings, anime::PosterImage, episode::Episode, EpisodeList, EpisodeSearchResult,
};
use crate::error::{AppError, AppResult};
use crate::infra::SharedHttpClient;

use super::circuit_breaker::{circuit_breakers, PROVIDER_REQUEST_TIMEOUT};
use super::metadata_cache::{self, CachePolicy};
use super::provider_guard::{
    acquire_permit, backoff_remaining, default_backoff_for_status, mark_backoff, request_lock,
    retry_after,
};

const ENDPOINT: &str = "https://api.ani.zip/mappings";
const MAPPINGS_V1_ENDPOINT: &str = "https://api.ani.zip/v1/mappings";
const ANIZIP_PROVIDER: &str = "anizip";
const ANIZIP_MAX_CONCURRENT: usize = 2;
const ANIZIP_BODY_MAX_BYTES: usize = 16 * 1024 * 1024;

pub struct AnizipClient {
    http: SharedHttpClient,
}

#[derive(Debug, Clone, Copy)]
pub struct EpisodeQuery {
    pub anilist_id: Option<i32>,
    pub mal_id: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "status", content = "mapping", rename_all = "snake_case")]
pub enum MappingResolution {
    Found(AnimeMappings),
    NotFound(Option<AnimeMappings>),
}

impl MappingResolution {
    pub fn mapping(&self) -> Option<&AnimeMappings> {
        match self {
            Self::Found(mapping) => Some(mapping),
            Self::NotFound(mapping) => mapping.as_ref(),
        }
    }

    pub fn tmdb_id(&self) -> Option<&str> {
        self.mapping()?.themoviedb_id.as_deref()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "status", content = "payload", rename_all = "snake_case")]
enum CachedAnizipPayload {
    Found(Box<AnizipResponse>),
    NotFound,
}

impl AnizipClient {
    pub async fn new() -> Self {
        Self {
            http: SharedHttpClient::global().await,
        }
    }

    /// Resolve the canonical AniList identity for a TMDB title without pulling
    /// the much larger episode payload. Listing fallbacks use this lightweight
    /// bridge so the rest of the application can keep its AniList-based routes.
    pub async fn resolve_mapping_by_tmdb_id(
        &self,
        tmdb_id: i64,
    ) -> AppResult<Option<AnimeMappings>> {
        if tmdb_id <= 0 {
            return Ok(None);
        }

        let ttls = metadata_cache::MetadataCacheTtls::load();
        let key = format!("v1:anime:anizip:tmdb:{tmdb_id}");
        if let Some(cached) = metadata_cache::get::<MappingResolution>(&key, ttls.mapping).await {
            return Ok(cached.mapping().cloned());
        }

        let lock = request_lock(format!("{ANIZIP_PROVIDER}:{key}")).await;
        let _guard = lock.lock().await;
        if let Some(cached) = metadata_cache::get::<MappingResolution>(&key, ttls.mapping).await {
            return Ok(cached.mapping().cloned());
        }

        let cb_permit = circuit_breakers()
            .id_mapping
            .try_acquire()
            .map_err(|retry_in| {
                AppError::ExternalApi(format!(
                    "Ani.zip id_mapping circuit open (retry in {retry_in}s)"
                ))
            })?;
        let Some(_permit) = acquire_permit(ANIZIP_PROVIDER, ANIZIP_MAX_CONCURRENT).await else {
            return Err(AppError::ExternalApi(
                "Ani.zip concurrency limiter closed".into(),
            ));
        };
        let response = match self
            .http
            .get(MAPPINGS_V1_ENDPOINT)
            .timeout(PROVIDER_REQUEST_TIMEOUT)
            .query(&[("themoviedb_id", tmdb_id)])
            .send()
            .await
        {
            Ok(resp) => resp,
            Err(err) => {
                cb_permit.record_failure(err.to_string(), None);
                return Err(err.into());
            }
        };
        let status = response.status();
        if status == reqwest::StatusCode::NOT_FOUND {
            cb_permit.record_success();
            metadata_cache::set(&key, &MappingResolution::NotFound(None), ttls.negative).await;
            return Ok(None);
        }
        if !status.is_success() {
            cb_permit.record_status(status, response.headers());
            return Err(AppError::ExternalApi(format!(
                "Ani.zip TMDB mapping returned HTTP {status}"
            )));
        }

        let raw = match read_json_limited::<ZipMappings>(response).await {
            Ok(raw) => raw,
            Err(err) => {
                cb_permit.record_failure(err.to_string(), None);
                return Err(err);
            }
        };
        cb_permit.record_success();
        let resolution = mapping_resolution(Some(&raw));
        let ttl = if resolution
            .mapping()
            .and_then(|mapping| mapping.anilist_id)
            .is_some()
        {
            ttls.mapping
        } else {
            ttls.negative
        };
        metadata_cache::set(&key, &resolution, ttl).await;
        if let Some(anilist_id) = resolution.mapping().and_then(|mapping| mapping.anilist_id) {
            metadata_cache::set(
                &metadata_cache::mapping_cache_key(anilist_id),
                &resolution,
                ttls.mapping,
            )
            .await;
        }

        Ok(resolution.mapping().cloned())
    }

    pub async fn fetch_metadata(&self, query: EpisodeQuery) -> AppResult<Option<AnizipMetadata>> {
        let Some(payload) = self.fetch_payload(query, CachePolicy::UseCache).await? else {
            return Ok(None);
        };
        self.ensure_mapping_cache(query, &payload).await;
        Ok(Some(metadata_from_payload(&payload)))
    }

    /// Returns episodes and metadata from one cached Ani.zip payload. This avoids
    /// deserializing the large mappings response twice on `/anime/:id/episodes`.
    pub async fn fetch_anime_data(
        &self,
        anilist_id: i32,
    ) -> AppResult<(Vec<EpisodeSearchResult>, Option<AnizipMetadata>)> {
        let query = EpisodeQuery {
            anilist_id: Some(anilist_id),
            mal_id: None,
        };
        let Some(payload) = self.fetch_payload(query, CachePolicy::UseCache).await? else {
            return Ok((Vec::new(), None));
        };
        self.ensure_mapping_cache(query, &payload).await;
        Ok((
            episodes_from_payload(&payload, query),
            Some(metadata_from_payload(&payload)),
        ))
    }

    async fn fetch_payload(
        &self,
        query: EpisodeQuery,
        policy: CachePolicy,
    ) -> AppResult<Option<AnizipResponse>> {
        let candidates = query_candidates(query);
        if candidates.is_empty() {
            warn!("No ID provided for AniZip");
            return Ok(None);
        }

        let ttls = metadata_cache::MetadataCacheTtls::load();
        let mut last_error = None;
        for (param_name, id_value, key) in candidates {
            if policy == CachePolicy::UseCache {
                if let Some(cached) =
                    metadata_cache::get::<CachedAnizipPayload>(&key, ttls.anizip).await
                {
                    return Ok(match cached {
                        CachedAnizipPayload::Found(payload) => Some(*payload),
                        CachedAnizipPayload::NotFound => {
                            debug!(param_name, id_value, "cache_negative_hit");
                            None
                        }
                    });
                }
            }

            let lock = request_lock(format!("{ANIZIP_PROVIDER}:{key}")).await;
            let _guard = lock.lock().await;
            if policy == CachePolicy::UseCache {
                if let Some(cached) =
                    metadata_cache::get::<CachedAnizipPayload>(&key, ttls.anizip).await
                {
                    return Ok(match cached {
                        CachedAnizipPayload::Found(payload) => Some(*payload),
                        CachedAnizipPayload::NotFound => None,
                    });
                }
            }

            let cb_permit = match circuit_breakers().id_mapping.try_acquire() {
                Ok(permit) => permit,
                Err(_) => {
                    if let Some(CachedAnizipPayload::Found(stale)) =
                        metadata_cache::get_stale(&key, ttls.stale).await
                    {
                        return Ok(Some(*stale));
                    }
                    last_error = Some(AppError::ExternalApi(
                        "Ani.zip circuit breaker open".into(),
                    ));
                    continue;
                }
            };

            if backoff_remaining(ANIZIP_PROVIDER).await.is_some() {
                drop(cb_permit);
                if let Some(CachedAnizipPayload::Found(stale)) =
                    metadata_cache::get_stale(&key, ttls.stale).await
                {
                    return Ok(Some(*stale));
                }
                last_error = Some(AppError::ExternalApi(
                    "Ani.zip is temporarily unavailable".into(),
                ));
                continue;
            }

            let Some(_permit) = acquire_permit(ANIZIP_PROVIDER, ANIZIP_MAX_CONCURRENT).await else {
                return Err(AppError::ExternalApi(
                    "Ani.zip concurrency limiter closed".into(),
                ));
            };

            debug!(param_name, id_value, "provider_request");
            let request_tracker =
                crate::observability::RequestTracker::new(ANIZIP_PROVIDER, "GET", ENDPOINT);
            let response = match self
                .http
                .get(ENDPOINT)
                .timeout(PROVIDER_REQUEST_TIMEOUT)
                .query(&[(param_name, id_value)])
                .send()
                .await
            {
                Ok(response) => response,
                Err(error) => {
                    cb_permit.record_failure(error.to_string(), None);
                    warn!(param_name, id_value, %error, "provider_error");
                    request_tracker.fail(error.to_string());
                    if let Some(CachedAnizipPayload::Found(stale)) =
                        metadata_cache::get_stale(&key, ttls.stale).await
                    {
                        return Ok(Some(*stale));
                    }
                    last_error = Some(AppError::Http(error));
                    continue;
                }
            };

            let status = response.status();
            let response_bytes = response.content_length();
            if status == reqwest::StatusCode::NOT_FOUND {
                cb_permit.record_success();
                request_tracker.finish(status.as_u16(), response_bytes, Some("miss"), 0, None);
                metadata_cache::set(&key, &CachedAnizipPayload::NotFound, ttls.negative).await;
                return Ok(None);
            }
            if !status.is_success() {
                cb_permit.record_status(status, response.headers());
                if status.as_u16() == 429 || status.is_server_error() {
                    let delay = retry_after(response.headers())
                        .unwrap_or_else(|| default_backoff_for_status(status));
                    mark_backoff(ANIZIP_PROVIDER, delay, "http_error").await;
                }
                warn!(param_name, id_value, %status, "provider_error");
                request_tracker.finish(
                    status.as_u16(),
                    response_bytes,
                    Some("stale"),
                    0,
                    Some(format!("HTTP {status}")),
                );
                if let Some(CachedAnizipPayload::Found(stale)) =
                    metadata_cache::get_stale(&key, ttls.stale).await
                {
                    return Ok(Some(*stale));
                }
                last_error = Some(AppError::ExternalApi(format!(
                    "Ani.zip returned HTTP {status}"
                )));
                continue;
            }
            cb_permit.record_success();

            let payload = match read_json_limited::<AnizipResponse>(response).await {
                Ok(payload) => {
                    request_tracker.finish(status.as_u16(), response_bytes, Some("miss"), 0, None);
                    payload
                }
                Err(error) => {
                    warn!(param_name, id_value, %error, "provider_error");
                    request_tracker.finish(
                        status.as_u16(),
                        response_bytes,
                        Some("miss"),
                        0,
                        Some(error.to_string()),
                    );
                    if let Some(CachedAnizipPayload::Found(stale)) =
                        metadata_cache::get_stale(&key, ttls.stale).await
                    {
                        return Ok(Some(*stale));
                    }
                    last_error = Some(error);
                    continue;
                }
            };
            metadata_cache::set(
                &key,
                &CachedAnizipPayload::Found(Box::new(payload.clone())),
                ttls.anizip,
            )
            .await;
            if let Some(anilist_id) = query.anilist_id {
                self.persist_mapping(anilist_id, &payload, true).await;
            }
            return Ok(Some(payload));
        }

        match last_error {
            Some(error) => Err(error),
            None => Ok(None),
        }
    }

    async fn ensure_mapping_cache(&self, query: EpisodeQuery, payload: &AnizipResponse) {
        let Some(anilist_id) = query.anilist_id else {
            return;
        };
        let ttls = metadata_cache::MetadataCacheTtls::load();
        let key = metadata_cache::mapping_cache_key(anilist_id);
        if metadata_cache::get::<MappingResolution>(&key, ttls.mapping)
            .await
            .is_none()
        {
            self.persist_mapping(anilist_id, payload, false).await;
        }
    }

    async fn persist_mapping(
        &self,
        anilist_id: i32,
        payload: &AnizipResponse,
        invalidate_merged: bool,
    ) {
        let ttls = metadata_cache::MetadataCacheTtls::load();
        let resolution = mapping_resolution(payload.mappings.as_ref());
        let ttl = if matches!(resolution, MappingResolution::Found(_)) {
            ttls.mapping
        } else {
            ttls.negative
        };
        metadata_cache::set(
            &metadata_cache::mapping_cache_key(anilist_id),
            &resolution,
            ttl,
        )
        .await;
        if invalidate_merged {
            metadata_cache::invalidate_merged(anilist_id, None).await;
        }
    }
}

fn query_candidates(query: EpisodeQuery) -> Vec<(&'static str, i64, String)> {
    let mut candidates = Vec::new();
    if let Some(id) = query.anilist_id {
        candidates.push((
            "anilist_id",
            id as i64,
            metadata_cache::anizip_cache_key(id),
        ));
    }
    if let Some(id) = query.mal_id {
        candidates.push(("mal_id", id as i64, format!("v1:anime:anizip:mal:{id}")));
    }
    candidates
}

async fn read_json_limited<T>(response: reqwest::Response) -> AppResult<T>
where
    T: serde::de::DeserializeOwned,
{
    if response
        .content_length()
        .is_some_and(|length| length > ANIZIP_BODY_MAX_BYTES as u64)
    {
        return Err(AppError::ExternalApi(
            "Ani.zip response exceeded safety limit".into(),
        ));
    }

    let mut bytes = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        if bytes.len().saturating_add(chunk.len()) > ANIZIP_BODY_MAX_BYTES {
            return Err(AppError::ExternalApi(
                "Ani.zip response exceeded safety limit".into(),
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes)
        .map_err(|error| AppError::ExternalApi(format!("Invalid Ani.zip response: {error}")))
}

fn mapping_resolution(mapping: Option<&ZipMappings>) -> MappingResolution {
    let mapping = mapping.map(AnimeMappings::from);
    if mapping
        .as_ref()
        .and_then(|mapping| mapping.themoviedb_id.as_deref())
        .is_some_and(|id| !id.trim().is_empty())
    {
        match mapping {
            Some(mapping) => MappingResolution::Found(mapping),
            None => MappingResolution::NotFound(None),
        }
    } else {
        MappingResolution::NotFound(mapping)
    }
}

fn metadata_from_payload(payload: &AnizipResponse) -> AnizipMetadata {
    let mut season_counts = BTreeMap::<i32, usize>::new();
    if let Some(items) = payload.episodes.as_ref() {
        for (key, episode) in items {
            if !key.chars().all(|ch| ch.is_ascii_digit()) {
                continue;
            }
            if let Some(season) = episode.season_number.filter(|&s| s > 0) {
                *season_counts.entry(season).or_default() += 1;
            }
        }
    }
    let primary_season = season_counts
        .into_iter()
        .max_by(|(sa, ca), (sb, cb)| ca.cmp(cb).then_with(|| sb.cmp(sa)))
        .map(|(season, _)| season);

    AnizipMetadata {
        images: payload.images.clone().unwrap_or_default(),
        mappings: payload.mappings.as_ref().map(AnimeMappings::from),
        primary_season,
    }
}

fn episodes_from_payload(
    payload: &AnizipResponse,
    query: EpisodeQuery,
) -> Vec<EpisodeSearchResult> {
    let mut episodes = Vec::new();
    if let Some(items) = payload.episodes.as_ref() {
        let now = Utc::now();
        for (key, episode) in items {
            if !key.chars().all(|ch| ch.is_ascii_digit())
                || (episode
                    .title
                    .as_ref()
                    .and_then(|titles| titles.en.as_ref().or(titles.ja.as_ref()))
                    .is_none()
                    && episode.overview.is_none()
                    && episode.image.is_none())
            {
                continue;
            }

            let number = episode
                .episode_number
                .as_ref()
                .and_then(Value::as_f64)
                .or_else(|| {
                    episode
                        .absolute_episode_number
                        .as_ref()
                        .and_then(Value::as_f64)
                })
                .unwrap_or_else(|| key.parse().unwrap_or(0.0));
            let absolute_number = episode
                .absolute_episode_number
                .as_ref()
                .and_then(Value::as_f64)
                .unwrap_or(number);
            let air_date = episode
                .air_date
                .as_ref()
                .or(episode.airdate.as_ref())
                .cloned()
                .unwrap_or_default();
            let is_aired = DateTime::parse_from_rfc3339(&air_date)
                .map(|date| date.with_timezone(&Utc) <= now)
                .or_else(|_| {
                    chrono::NaiveDate::parse_from_str(air_date.trim(), "%Y-%m-%d")
                        .map(|date| date <= now.date_naive())
                })
                .unwrap_or(false);
            let uid_base = payload
                .mappings
                .as_ref()
                .and_then(|mapping| mapping.anilist_id)
                .or(query.anilist_id)
                .map(|id| id.to_string())
                .unwrap_or_else(|| "anon".to_string());

            episodes.push(Episode {
                uid: format!("{uid_base}-key-{key}"),
                number,
                absolute_number,
                title: episode
                    .title
                    .as_ref()
                    .and_then(|titles| titles.en.as_ref().or(titles.ja.as_ref()))
                    .cloned()
                    .unwrap_or_else(|| format!("Episode {key}")),
                overview: episode.overview.clone().unwrap_or_default(),
                summary: episode.summary.clone().unwrap_or_default(),
                image: episode.image.clone().unwrap_or_default(),
                air_date,
                runtime: episode.runtime.or(episode.length),
                season: episode.season_number.unwrap_or(1),
                is_aired,
            });
        }
        episodes.sort_by(|a, b| {
            a.number
                .partial_cmp(&b.number)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| {
                    a.absolute_number
                        .partial_cmp(&b.absolute_number)
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
                .then_with(|| a.season.cmp(&b.season))
        });
    }

    info!(count = episodes.len(), "Processed Ani.zip episodes");
    let used_id = payload
        .mappings
        .as_ref()
        .and_then(|mapping| mapping.anilist_id)
        .or(query.anilist_id)
        .or_else(|| payload.mappings.as_ref().and_then(|mapping| mapping.mal_id))
        .or(query.mal_id)
        .map(|id| id.to_string())
        .unwrap_or_else(|| "unknown".to_string());

    vec![EpisodeSearchResult {
        term: used_id,
        data: EpisodeList {
            episodes,
            episode_count: payload.episode_count,
        },
    }]
}

impl From<&ZipMappings> for AnimeMappings {
    fn from(mapping: &ZipMappings) -> Self {
        Self {
            animeplanet_id: mapping.animeplanet_id.clone(),
            kitsu_id: mapping.kitsu_id,
            mal_id: mapping.mal_id,
            anime_type: mapping.anime_type.clone(),
            anilist_id: mapping.anilist_id,
            anisearch_id: mapping.anisearch_id,
            anidb_id: mapping.anidb_id,
            notifymoe_id: mapping.notifymoe_id.clone(),
            livechart_id: mapping.livechart_id,
            thetvdb_id: mapping.thetvdb_id,
            imdb_id: mapping.imdb_id.clone(),
            themoviedb_id: mapping.themoviedb_id.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct AnizipResponse {
    #[serde(rename = "episodeCount")]
    episode_count: Option<i32>,
    episodes: Option<BTreeMap<String, ZipEpisode>>,
    mappings: Option<ZipMappings>,
    images: Option<Vec<PosterImage>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ZipMappings {
    animeplanet_id: Option<String>,
    kitsu_id: Option<i32>,
    mal_id: Option<i32>,
    #[serde(rename = "type")]
    anime_type: Option<String>,
    anilist_id: Option<i32>,
    anisearch_id: Option<i32>,
    anidb_id: Option<i32>,
    notifymoe_id: Option<String>,
    livechart_id: Option<i32>,
    thetvdb_id: Option<i32>,
    imdb_id: Option<String>,
    themoviedb_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ZipEpisode {
    #[serde(rename = "episodeNumber")]
    episode_number: Option<Value>,
    #[serde(rename = "absoluteEpisodeNumber")]
    absolute_episode_number: Option<Value>,
    title: Option<LocalizedTitles>,
    overview: Option<String>,
    summary: Option<String>,
    image: Option<String>,
    #[serde(rename = "airDate")]
    air_date: Option<String>,
    airdate: Option<String>,
    runtime: Option<i32>,
    length: Option<i32>,
    #[serde(rename = "seasonNumber")]
    season_number: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct LocalizedTitles {
    en: Option<String>,
    ja: Option<String>,
}

#[derive(Debug, Clone)]
pub struct AnizipMetadata {
    pub images: Vec<PosterImage>,
    pub mappings: Option<AnimeMappings>,
    pub primary_season: Option<i32>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mapping(tmdb_id: Option<&str>, anime_type: &str) -> ZipMappings {
        ZipMappings {
            animeplanet_id: None,
            kitsu_id: None,
            mal_id: Some(21),
            anime_type: Some(anime_type.to_string()),
            anilist_id: Some(21),
            anisearch_id: None,
            anidb_id: None,
            notifymoe_id: None,
            livechart_id: None,
            thetvdb_id: Some(81797),
            imdb_id: None,
            themoviedb_id: tmdb_id.map(ToString::to_string),
        }
    }

    #[test]
    fn extracts_documented_tmdb_mapping() {
        let resolved = mapping_resolution(Some(&mapping(Some("37854"), "TV")));
        assert_eq!(resolved.tmdb_id(), Some("37854"));
        assert_eq!(
            resolved.mapping().unwrap().anime_type.as_deref(),
            Some("TV")
        );
    }

    #[test]
    fn missing_tmdb_id_is_a_cacheable_negative_result() {
        let resolved = mapping_resolution(Some(&mapping(None, "TV")));
        assert!(matches!(resolved, MappingResolution::NotFound(Some(_))));
        assert_eq!(resolved.tmdb_id(), None);
        assert!(serde_json::to_value(&resolved).is_ok());
    }
}
