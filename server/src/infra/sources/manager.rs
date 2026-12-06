use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[cfg(not(windows))]
use std::process::Command;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::RwLock;
use tracing::{debug, info, warn};

use crate::infra::profiles::{
    types::{now_ms, SourceSession, SourceSessionMetadata, StoredCookie},
    ProfileManager,
};
use crate::process::std_command_no_window;

use super::quickjs_runtime::QuickJsSourceRuntime;
use super::runtime::SourceRuntime;
use super::types::{
    EpisodeResult, LoadedSource, RuntimeSourceAuthContext, SearchResult, SourceAuthConfig,
    SourceContext, SourceError, SourceErrorCode, SourceInfo, SourceManifest, SourceStatus,
    SourceType, StreamResult,
};

const SOURCE_RUNTIME_TIMEOUT_CAP_MS: u64 = 90_000;
const SOURCE_RUNTIME_CACHE_MAX_ITEMS: usize = 256;

#[derive(sqlx::FromRow)]
struct SourceMatchRow {
    source_anime_id: String,
    source_title: Option<String>,
    source_payload_json: Option<String>,
    verified: i64,
}

#[derive(Clone, Debug, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceMatchRecord {
    pub source_id: String,
    pub anilist_id: i64,
    pub source_anime_id: String,
    pub source_title: Option<String>,
    pub matched_title: Option<String>,
    pub confidence: Option<f64>,
    pub verified: bool,
    pub chosen_by: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_payload: Option<Value>,
    pub created_at: Option<i64>,
    pub updated_at: Option<i64>,
}

#[derive(Clone)]
pub struct SourceManager {
    inner: Arc<SourceManagerInner>,
}

struct SourceManagerInner {
    sources_dir: PathBuf,
    manifest_path: PathBuf,
    runtime: Arc<dyn SourceRuntime>,
    profiles: ProfileManager,
    db: Option<sqlx::SqlitePool>,
    sources: RwLock<HashMap<String, LoadedSource>>,
    cache: RwLock<HashMap<String, CacheEntry>>,
    auth_browsers: RwLock<HashMap<String, BrowserAuthSession>>,
    cache_ttl: Duration,
}

#[derive(Clone)]
struct CacheEntry {
    value: Value,
    inserted_at: Instant,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceAuthStatus {
    pub source_id: String,
    pub source_name: String,
    pub profile_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auth_session_source: Option<String>,
    pub has_auth: bool,
    pub auth_type: String,
    pub status: String,
    pub connected: bool,
    pub expires_at: Option<i64>,
    pub last_successful_request: Option<i64>,
    pub renew_failures: u32,
    pub login_url: Option<String>,
    pub renew_url: Option<String>,
    pub test_url: Option<String>,
}

#[derive(Clone, Debug)]
struct BrowserAuthSession {
    login_url: String,
    port: u16,
    pid: Option<u32>,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserAuthStart {
    pub source_id: String,
    pub profile_id: String,
    pub login_url: String,
    pub port: u16,
    pub started_at: i64,
    pub message: String,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserAuthCapture {
    pub source_id: String,
    pub profile_id: String,
    pub cookie_count: usize,
    pub domain: String,
    pub saved: SourceSession,
}

impl SourceManager {
    pub fn with_profiles(profiles: ProfileManager) -> Self {
        Self::with_profiles_and_pool(profiles, None)
    }

    pub fn with_profiles_and_pool(
        profiles: ProfileManager,
        pool: Option<sqlx::SqlitePool>,
    ) -> Self {
        let root = resolve_project_root();
        let sources_dir = root.join("sources");

        Self::with_profiles_pool_and_paths(profiles, pool, sources_dir)
    }

    pub fn with_profiles_pool_and_paths(
        profiles: ProfileManager,
        pool: Option<sqlx::SqlitePool>,
        sources_dir: PathBuf,
    ) -> Self {
        let manifest_path = sources_dir.join("index.json");

        Self {
            inner: Arc::new(SourceManagerInner {
                sources_dir: sources_dir.clone(),
                manifest_path,
                runtime: Arc::new(QuickJsSourceRuntime::new(sources_dir, profiles.clone())),
                profiles,
                db: pool,
                sources: RwLock::new(HashMap::new()),
                cache: RwLock::new(HashMap::new()),
                auth_browsers: RwLock::new(HashMap::new()),
                cache_ttl: Duration::from_secs(15 * 60),
            }),
        }
    }

    pub async fn initialize_or_default(&self, _legacy_config_path: &str) -> Result<(), String> {
        self.reload_sources().await.map_err(|err| err.message)?;
        Ok(())
    }

    pub async fn reload_sources(&self) -> Result<Vec<SourceInfo>, SourceError> {
        let manifest_path = &self.inner.manifest_path;
        let raw = tokio::fs::read_to_string(manifest_path)
            .await
            .map_err(|err| {
                SourceError::new(
                    SourceErrorCode::ManifestInvalid,
                    format!(
                        "Failed to read source manifest '{}': {}",
                        manifest_path.display(),
                        err
                    ),
                )
            })?;

        let mut manifests: Vec<SourceManifest> = serde_json::from_str(&raw).map_err(|err| {
            SourceError::new(
                SourceErrorCode::ManifestInvalid,
                format!(
                    "Failed to parse source manifest '{}': {}",
                    manifest_path.display(),
                    err
                ),
            )
        })?;

        // Optionally merge gitignored local/private sources from `index.local.json`
        // so personal sources work locally without being committed to the public repo.
        let local_manifest_path = self.inner.sources_dir.join("index.local.json");
        if let Ok(local_raw) = tokio::fs::read_to_string(&local_manifest_path).await {
            match serde_json::from_str::<Vec<SourceManifest>>(&local_raw) {
                Ok(local_manifests) => {
                    for local in local_manifests {
                        if let Some(existing) = manifests.iter_mut().find(|m| m.id == local.id) {
                            *existing = local;
                        } else {
                            manifests.push(local);
                        }
                    }
                }
                Err(err) => {
                    warn!(
                        file = %local_manifest_path.display(),
                        error = %err,
                        "Failed to parse optional local source manifest"
                    );
                }
            }
        }

        let mut loaded = HashMap::new();
        let mut infos = Vec::new();

        for manifest in manifests {
            let absolute_file = normalize_source_file(&self.inner.sources_dir, &manifest.file);
            let info = SourceInfo::from_manifest(&manifest, absolute_file.to_string_lossy().into());
            let id = manifest.id.clone();

            if tokio::fs::metadata(&absolute_file).await.is_err() {
                warn!(
                    source = %id,
                    file = %absolute_file.display(),
                    "Source plugin file is missing"
                );
            }

            loaded.insert(
                id.clone(),
                LoadedSource {
                    manifest,
                    info: info.clone(),
                    absolute_file: absolute_file.to_string_lossy().into(),
                },
            );
            infos.push(info);
        }

        let count = loaded.len();
        *self.inner.sources.write().await = loaded;
        self.inner.cache.write().await.clear();
        info!(count, "JS source manifest loaded");

        Ok(infos)
    }

    pub async fn list_sources(&self) -> Vec<SourceInfo> {
        self.list_all_sources().await
    }

    pub async fn list_all_sources(&self) -> Vec<SourceInfo> {
        let mut sources: Vec<_> = self
            .inner
            .sources
            .read()
            .await
            .values()
            .map(|source| source.info.clone())
            .collect();
        sources.sort_by(|a, b| a.priority.cmp(&b.priority).then(a.name.cmp(&b.name)));
        sources
    }

    pub async fn list_enabled_sources(&self) -> Vec<SourceInfo> {
        self.list_all_sources()
            .await
            .into_iter()
            .filter(|source| source.enabled)
            .collect()
    }

    pub async fn list_sources_by_type(&self, source_type: SourceType) -> Vec<SourceInfo> {
        self.list_all_sources()
            .await
            .into_iter()
            .filter(|source| source.source_type == source_type)
            .collect()
    }

    pub async fn list_sources_by_priority(&self) -> Vec<SourceInfo> {
        self.list_all_sources().await
    }

    pub async fn get_source(&self, source_id: &str) -> Option<SourceInfo> {
        self.inner
            .sources
            .read()
            .await
            .get(source_id)
            .map(|source| source.info.clone())
    }

    pub async fn has_search(&self, source_id: &str) -> bool {
        self.inner.sources.read().await.contains_key(source_id)
    }

    pub async fn search(
        &self,
        source_id: &str,
        query: &str,
        context: SourceContext,
    ) -> Result<Vec<SearchResult>, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        let context = self.prepare_runtime_context(&source, context).await;
        let cache_key = format!(
            "search:{}:{}:{}:{}",
            source_id,
            source.manifest.version,
            query,
            stable_context_key(&context)
        );
        if let Some(value) = self.get_cached(&cache_key).await {
            return Ok(normalize_search_results(value, source_id));
        }

        let timeout = source_runtime_timeout(source.manifest.timeout_ms);
        let data = match self
            .inner
            .runtime
            .call(
                &source,
                "search",
                vec![Value::String(query.to_string())],
                context,
                timeout,
            )
            .await
        {
            Ok(data) => data,
            Err(err) => {
                if err.code == SourceErrorCode::AuthRequired {
                    let _ = self.remove_source_session(source_id).await;
                }
                return Err(err);
            }
        };

        self.put_cached(cache_key, data.clone()).await;
        Ok(normalize_search_results(data, source_id))
    }

    pub async fn search_with_limit(
        &self,
        source_id: &str,
        query: &str,
        limit: usize,
    ) -> Result<Value, String> {
        let context = SourceContext::default();
        self.search(source_id, query, context)
            .await
            .map(|mut results| {
                if results.len() > limit {
                    results.truncate(limit);
                }
                json!({
                    "ok": true,
                    "count": results.len(),
                    "data": results
                })
            })
            .map_err(|err| err.message)
    }

    pub async fn get_anime(
        &self,
        source_id: &str,
        anime: Value,
        context: SourceContext,
    ) -> Result<Value, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        let context = self.prepare_runtime_context(&source, context).await;
        let timeout = source_runtime_timeout(source.manifest.timeout_ms);
        self.inner
            .runtime
            .call(&source, "getAnime", vec![anime], context, timeout)
            .await
    }

    pub async fn get_content_info(
        &self,
        source_id: &str,
        result: Value,
        context: SourceContext,
    ) -> Result<Value, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        let context = self.prepare_runtime_context(&source, context).await;
        let timeout = source_runtime_timeout(source.manifest.timeout_ms);
        self.inner
            .runtime
            .call(&source, "getInfo", vec![result], context, timeout)
            .await
    }

    pub async fn get_episodes(
        &self,
        source_id: &str,
        anime: Value,
        context: SourceContext,
    ) -> Result<Vec<EpisodeResult>, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        let context = self.prepare_runtime_context(&source, context).await;
        let cache_key = format!(
            "episodes:{}:{}:{}",
            source_id,
            stable_value_key(&anime),
            stable_context_key(&context)
        );
        let stale = self.get_cached_any(&cache_key).await;
        if let Some(value) = self.get_cached(&cache_key).await {
            return Ok(normalize_episode_results(value));
        }

        let timeout = source_runtime_timeout(source.manifest.timeout_ms);
        let result = self
            .inner
            .runtime
            .call(&source, "getEpisodes", vec![anime], context, timeout)
            .await;

        let data = match result {
            Ok(data) => data,
            Err(err) => {
                if err.code == SourceErrorCode::AuthRequired {
                    let _ = self.remove_source_session(source_id).await;
                    return Err(err);
                }
                if let Some(value) = stale {
                    warn!(
                        source = %source_id,
                        error = %err.message,
                        "Serving stale episode cache after source failure"
                    );
                    return Ok(normalize_episode_results(value));
                }
                return Err(err);
            }
        };

        self.put_cached(cache_key, data.clone()).await;
        Ok(normalize_episode_results(data))
    }

    pub async fn get_streams(
        &self,
        source_id: &str,
        episode: Value,
        context: SourceContext,
    ) -> Result<Vec<StreamResult>, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        let context = self.prepare_runtime_context(&source, context).await;
        let timeout = source_runtime_timeout(source.manifest.timeout_ms);
        let data = match self
            .inner
            .runtime
            .call(&source, "getStreams", vec![episode], context, timeout)
            .await
        {
            Ok(data) => data,
            Err(err) => {
                if err.code == SourceErrorCode::AuthRequired {
                    let _ = self.remove_source_session(source_id).await;
                }
                return Err(err);
            }
        };

        Ok(normalize_stream_results(data))
    }

    pub async fn resolve_episodes(
        &self,
        source_id: &str,
        anime_title: &str,
        aliases: Vec<String>,
        mut context: SourceContext,
    ) -> Result<(SearchResult, Vec<EpisodeResult>), SourceError> {
        add_title_context(&mut context, anime_title, &aliases);
        let candidate = self
            .best_match(source_id, anime_title, aliases.clone(), context.clone())
            .await?;
        let anime = if candidate.raw.is_null() {
            serde_json::to_value(&candidate).unwrap_or_else(|_| json!({ "title": anime_title }))
        } else {
            candidate.raw.clone()
        };
        match self.get_episodes(source_id, anime, context.clone()).await {
            Ok(episodes) => Ok((candidate, episodes)),
            Err(err) => {
                // The "delete cached match and retry" recovery only makes sense for
                // sources that auto-match (a stale cached guess can 404). For sources
                // that require a manual user selection, the saved match is the user's
                // explicit choice — deleting it would both destroy that choice and
                // surface a misleading "requires a saved user match" error from
                // best_match, hiding the real getEpisodes failure. So for manual
                // sources, keep the match and propagate the actual error.
                if self.source_requires_manual_match(source_id).await {
                    return Err(err);
                }

                // If cached match led to a 404, invalidate it and retry fresh
                if let Some(anilist_id) = context.anilist_id {
                    if let Some(pool) = &self.inner.db {
                        let _ = sqlx::query(
                            "DELETE FROM source_matches WHERE source_id = ? AND anilist_id = ?",
                        )
                        .bind(source_id)
                        .bind(anilist_id)
                        .execute(pool)
                        .await;
                    }
                    // Clear in-memory search cache for this source
                    self.clear_cache_for_source(source_id).await;
                    // Retry without cache
                    let candidate2 = self
                        .best_match(source_id, anime_title, aliases, context.clone())
                        .await?;
                    let anime2 = if candidate2.raw.is_null() {
                        serde_json::to_value(&candidate2)
                            .unwrap_or_else(|_| json!({ "title": anime_title }))
                    } else {
                        candidate2.raw.clone()
                    };
                    let episodes = self.get_episodes(source_id, anime2, context).await?;
                    return Ok((candidate2, episodes));
                }
                Err(err)
            }
        }
    }

    pub async fn get_source_match(
        &self,
        source_id: &str,
        anilist_id: i64,
    ) -> anyhow::Result<Option<SourceMatchRecord>> {
        let Some(pool) = &self.inner.db else {
            return Ok(None);
        };
        let row = sqlx::query_as::<_, DbSourceMatchRecord>(
            "SELECT * FROM source_matches WHERE source_id = ? AND anilist_id = ?",
        )
        .bind(source_id)
        .bind(anilist_id)
        .fetch_optional(pool)
        .await?;
        if self.source_requires_manual_match(source_id).await
            && row.as_ref().is_some_and(|record| record.verified != 1)
        {
            return Ok(None);
        }
        Ok(row.map(Into::into))
    }

    pub async fn save_source_match(
        &self,
        record: SourceMatchRecord,
    ) -> anyhow::Result<SourceMatchRecord> {
        let Some(pool) = &self.inner.db else {
            anyhow::bail!("Source match storage is unavailable");
        };
        let now = chrono::Utc::now().timestamp_millis();
        let id = format!("{}-{}", record.source_id, record.anilist_id);
        let source_payload_json = record
            .source_payload
            .as_ref()
            .and_then(|payload| serde_json::to_string(payload).ok());

        sqlx::query(
            "INSERT INTO source_matches (id, source_id, anilist_id, source_anime_id, source_title, matched_title, confidence, verified, source_payload_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(source_id, anilist_id) DO UPDATE SET
               source_anime_id = excluded.source_anime_id,
               source_title = excluded.source_title,
               matched_title = excluded.matched_title,
               confidence = excluded.confidence,
               verified = excluded.verified,
               source_payload_json = excluded.source_payload_json,
               updated_at = excluded.updated_at",
        )
        .bind(&id)
        .bind(&record.source_id)
        .bind(record.anilist_id)
        .bind(&record.source_anime_id)
        .bind(&record.source_title)
        .bind(&record.matched_title)
        .bind(record.confidence.or(Some(1.0)))
        .bind(if record.verified { 1 } else { 0 })
        .bind(&source_payload_json)
        .bind(record.created_at.unwrap_or(now))
        .bind(now)
        .execute(pool)
        .await?;

        self.clear_runtime_cache(Some(&record.source_id)).await;
        let chosen_by = if record.verified {
            "user".to_string()
        } else {
            record.chosen_by.clone()
        };
        Ok(SourceMatchRecord {
            updated_at: Some(now),
            created_at: record.created_at.or(Some(now)),
            chosen_by,
            ..record
        })
    }

    pub async fn remove_source_match(
        &self,
        source_id: &str,
        anilist_id: i64,
    ) -> anyhow::Result<u64> {
        let Some(pool) = &self.inner.db else {
            return Ok(0);
        };
        let result =
            sqlx::query("DELETE FROM source_matches WHERE source_id = ? AND anilist_id = ?")
                .bind(source_id)
                .bind(anilist_id)
                .execute(pool)
                .await?;
        self.clear_runtime_cache(Some(source_id)).await;
        Ok(result.rows_affected())
    }

    pub async fn clear_source_matches(&self, source_id: Option<&str>) -> anyhow::Result<u64> {
        let Some(pool) = &self.inner.db else {
            return Ok(0);
        };
        let result = if let Some(source_id) = source_id {
            sqlx::query("DELETE FROM source_matches WHERE source_id = ?")
                .bind(source_id)
                .execute(pool)
                .await?
        } else {
            sqlx::query("DELETE FROM source_matches")
                .execute(pool)
                .await?
        };
        self.clear_runtime_cache(source_id).await;
        Ok(result.rows_affected())
    }

    pub async fn resolve_streams(
        &self,
        source_id: &str,
        anime_title: &str,
        episode_number: f64,
        aliases: Vec<String>,
        mut context: SourceContext,
    ) -> Result<(SearchResult, EpisodeResult, Vec<StreamResult>), SourceError> {
        context.episode = Some(episode_number);
        let (candidate, episodes) = self
            .resolve_episodes(source_id, anime_title, aliases, context.clone())
            .await?;

        let resolved_target = find_file_episode(&episodes, episode_number).ok_or_else(|| {
            SourceError::new(
                SourceErrorCode::JsError,
                format!(
                    "Episode {} is inside a source directory for '{}'. Select the source folder/release first.",
                    episode_number, source_id
                ),
            )
        })?;

        let episode_value = serde_json::to_value(&resolved_target)
            .unwrap_or_else(|_| json!({ "number": episode_number }));
        let streams = self.get_streams(source_id, episode_value, context).await?;
        Ok((candidate, resolved_target, streams))
    }

    pub async fn resolve_episode_from_listing(
        &self,
        source_id: &str,
        episodes: Vec<EpisodeResult>,
        episode_number: f64,
        context: SourceContext,
    ) -> Result<EpisodeResult, SourceError> {
        const MAX_DIRECTORY_RESOLVE_DEPTH: usize = 6;

        if let Some(target) = find_file_episode(&episodes, episode_number) {
            return Ok(target);
        }

        let mut stack = sorted_directory_episodes(episodes)
            .into_iter()
            .rev()
            .map(|episode| (episode, 0usize))
            .collect::<Vec<_>>();

        while let Some((directory, depth)) = stack.pop() {
            if depth >= MAX_DIRECTORY_RESOLVE_DEPTH {
                continue;
            }

            let dir_value = serde_json::to_value(&directory)
                .unwrap_or_else(|_| json!({ "number": episode_number }));
            let inner_episodes = self
                .get_episodes(source_id, dir_value, context.clone())
                .await?;

            if let Some(target) = find_file_episode(&inner_episodes, episode_number) {
                return Ok(target);
            }

            let dirs = sorted_directory_episodes(inner_episodes);
            for dir in dirs.into_iter().rev() {
                stack.push((dir, depth + 1));
            }
        }

        Err(SourceError::new(
            SourceErrorCode::JsError,
            format!(
                "Episode {} not found as a playable file in source '{}'",
                episode_number, source_id
            ),
        ))
    }

    pub async fn add_custom_source(&self, source: SourceInfo) -> Result<(), String> {
        let manifest = SourceManifest {
            id: source.id.clone(),
            name: source.name.clone(),
            version: if source.version.is_empty() {
                "0.0.0".to_string()
            } else {
                source.version.clone()
            },
            file: source.file.clone(),
            description: Some(source.description.clone()),
            source_type: source.source_type,
            content_type: source.content_type,
            enabled: source.enabled,
            priority: source.priority,
            endpoints: source.endpoints.clone(),
            icon_url: source.icon_url.clone(),
            country: source.country.clone(),
            language: source.language.clone(),
            timeout_ms: 20_000,
            has_dubbed_filtering: source.has_dubbed_filtering,
            has_images: source.has_images,
            content_source: source.content_source,
            auth_session_source: source.auth_session_source.clone(),
            has_auth: source.has_auth,
            auth: source.auth.clone(),
            matching: source.matching.clone(),
        };
        let loaded = LoadedSource {
            absolute_file: source.file.clone(),
            manifest,
            info: source.clone(),
        };
        self.inner
            .sources
            .write()
            .await
            .insert(source.id.clone(), loaded);
        Ok(())
    }

    pub async fn enable_source(&self, source_id: &str) -> Result<(), String> {
        self.update_source(source_id, |source| source.info.enabled = true)
            .await
    }

    pub async fn disable_source(&self, source_id: &str) -> Result<(), String> {
        self.update_source(source_id, |source| source.info.enabled = false)
            .await
    }

    pub async fn remove_source(&self, source_id: &str) -> Result<(), String> {
        self.inner
            .sources
            .write()
            .await
            .remove(source_id)
            .map(|_| ())
            .ok_or_else(|| format!("Source '{}' not found", source_id))
    }

    pub async fn set_source_priority(&self, source_id: &str, priority: i32) -> Result<(), String> {
        self.update_source(source_id, |source| source.info.priority = priority)
            .await
    }

    pub async fn set_source_status(
        &self,
        source_id: &str,
        status: SourceStatus,
    ) -> Result<(), String> {
        self.update_source(source_id, |source| source.info.status = status)
            .await
    }

    pub async fn get_statistics(&self) -> Value {
        let all_sources = self.list_all_sources().await;
        let enabled_count = all_sources.iter().filter(|s| s.enabled).count();
        json!({
            "total": all_sources.len(),
            "enabled": enabled_count,
            "disabled": all_sources.len().saturating_sub(enabled_count),
            "with_search_handler": enabled_count,
            "runtime": "quickjs",
            "manifest": self.inner.manifest_path,
            "by_type": {
                "anime": all_sources.iter().filter(|s| s.source_type == SourceType::Anime).count(),
                "torrent": all_sources.iter().filter(|s| s.source_type == SourceType::Torrent).count(),
                "streaming": all_sources.iter().filter(|s| s.source_type == SourceType::Streaming).count(),
            }
        })
    }

    pub async fn list_auth_statuses(&self) -> Vec<SourceAuthStatus> {
        let profile_id = self.inner.profiles.active_profile_id().await;
        let mut statuses = Vec::new();

        let all_sources = self.list_all_sources().await;
        for source in &all_sources {
            let session_source_id = source.auth_session_source.as_deref().unwrap_or(&source.id);
            let effective_auth = source.auth.as_ref().or_else(|| {
                source.auth_session_source.as_deref().and_then(|shared_id| {
                    all_sources
                        .iter()
                        .find(|candidate| candidate.id == shared_id)
                        .and_then(|shared| shared.auth.as_ref())
                })
            });
            let session = self
                .inner
                .profiles
                .read_source_session(&profile_id, session_source_id)
                .await
                .ok()
                .flatten();
            let connected = session.is_some();
            let expires_at = session.as_ref().and_then(|session| session.expires_at);
            let last_successful_request = session
                .as_ref()
                .and_then(|session| session.metadata.last_successful_request);
            let renew_failures = session
                .as_ref()
                .map(|session| session.metadata.renew_failures)
                .unwrap_or(0);

            statuses.push(SourceAuthStatus {
                source_id: source.id.clone(),
                source_name: source.name.clone(),
                profile_id: profile_id.clone(),
                auth_session_source: source.auth_session_source.clone(),
                has_auth: source.has_auth,
                auth_type: effective_auth
                    .map(|auth| format!("{:?}", auth.auth_type).to_ascii_lowercase())
                    .unwrap_or_else(|| "none".to_string()),
                status: if !source.has_auth {
                    "public".to_string()
                } else if connected {
                    "connected".to_string()
                } else {
                    "disconnected".to_string()
                },
                connected,
                expires_at,
                last_successful_request,
                renew_failures,
                login_url: effective_auth.and_then(|auth| auth.login_url.clone()),
                renew_url: effective_auth.and_then(|auth| auth.renew_url.clone()),
                test_url: effective_auth.and_then(|auth| auth.test_url.clone()),
            });
        }

        statuses
    }

    async fn resolve_session_source_id(&self, source_id: &str) -> String {
        self.inner
            .sources
            .read()
            .await
            .get(source_id)
            .and_then(|source| source.manifest.auth_session_source.clone())
            .unwrap_or_else(|| source_id.to_string())
    }

    async fn resolve_auth_config(&self, source: &LoadedSource) -> Option<SourceAuthConfig> {
        if let Some(auth) = source.manifest.auth.clone() {
            return Some(auth);
        }
        let shared_id = source.manifest.auth_session_source.as_deref()?;
        self.inner
            .sources
            .read()
            .await
            .get(shared_id)
            .and_then(|shared| shared.manifest.auth.clone())
    }

    pub async fn save_source_session(
        &self,
        source_id: &str,
        mut session: SourceSession,
    ) -> Result<SourceSession, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        if !source.manifest.has_auth {
            return Err(SourceError::new(
                SourceErrorCode::InvalidJson,
                format!("Source '{}' não usa autenticação", source_id),
            ));
        }

        let session_source_id = self.resolve_session_source_id(source_id).await;
        let auth_config = self.resolve_auth_config(&source).await;

        if session.cookies.is_empty() {
            if let Some(raw_cookie) = session.raw_cookie.as_deref() {
                session.cookies = parse_raw_cookie_header(raw_cookie);
            }
        }
        if !session.cookies.is_empty() {
            session.raw_cookie = None;
        }
        if session.access_token.is_none() || session.refresh_token.is_none() {
            let (access_token, refresh_token, expires_at) =
                extract_supabase_tokens_from_cookies(&session.cookies);
            session.access_token = session.access_token.or(access_token);
            session.refresh_token = session.refresh_token.or(refresh_token);
            session.expires_at = session.expires_at.or(expires_at);
        }
        if session.expires_at.is_none() {
            if let Some(access_token) = session.access_token.as_deref() {
                session.expires_at = extract_jwt_expires_at_ms(access_token);
            }
        }
        if session.cookies.is_empty() && session.access_token.is_some() {
            sync_supabase_session_cookies(&mut session, auth_config.as_ref());
        }

        let profile_id = self.inner.profiles.active_profile_id().await;
        self.inner
            .profiles
            .write_source_session(&profile_id, &session_source_id, session)
            .await
            .map_err(|err| SourceError::new(SourceErrorCode::InvalidJson, err.to_string()))
    }

    pub async fn remove_source_session(&self, source_id: &str) -> Result<bool, SourceError> {
        let session_source_id = self.resolve_session_source_id(source_id).await;
        self.kill_auth_browser(&session_source_id).await;
        let profile_id = self.inner.profiles.active_profile_id().await;
        self.inner
            .profiles
            .remove_source_session(&profile_id, &session_source_id)
            .await
            .map_err(|err| SourceError::new(SourceErrorCode::InvalidJson, err.to_string()))
    }

    pub async fn test_source_auth(&self, source_id: &str) -> Result<Value, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        if !source.manifest.has_auth {
            return Ok(json!({
                "ok": true,
                "status": "public",
                "message": "Source pública não requer login"
            }));
        }

        let context = self
            .prepare_runtime_context(&source, SourceContext::default())
            .await;
        let timeout = source_runtime_timeout(source.manifest.timeout_ms);
        let result = self
            .inner
            .runtime
            .call(&source, "testAuth", Vec::new(), context, timeout)
            .await;

        match result {
            Ok(value) => {
                self.mark_source_auth_success(source_id).await;
                Ok(value)
            }
            Err(err) => {
                if err.code == SourceErrorCode::AuthRequired {
                    let _ = self.remove_source_session(source_id).await;
                }
                Err(err)
            }
        }
    }

    async fn mark_source_auth_success(&self, source_id: &str) {
        let session_source_id = self.resolve_session_source_id(source_id).await;
        let profile_id = self.inner.profiles.active_profile_id().await;
        let Ok(Some(mut session)) = self
            .inner
            .profiles
            .read_source_session(&profile_id, &session_source_id)
            .await
        else {
            return;
        };

        session.metadata.last_successful_request = Some(now_ms());
        session.metadata.renew_failures = 0;
        session.metadata.updated_at = now_ms();
        let _ = self
            .inner
            .profiles
            .write_source_session(&profile_id, &session_source_id, session)
            .await;
    }

    pub async fn start_source_auth_browser(
        &self,
        source_id: &str,
    ) -> Result<BrowserAuthStart, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        if !source.manifest.has_auth {
            return Err(SourceError::new(
                SourceErrorCode::InvalidJson,
                format!("Source '{}' não usa autenticação", source_id),
            ));
        }

        let session_source_id = self.resolve_session_source_id(source_id).await;
        let auth_config = self.resolve_auth_config(&source).await;
        let login_url = auth_config
            .as_ref()
            .and_then(|auth| auth.login_url.clone())
            .ok_or_else(|| {
                SourceError::new(
                    SourceErrorCode::InvalidJson,
                    format!("Source '{}' não declarou loginUrl", source_id),
                )
            })?;
        let profile_id = self.inner.profiles.active_profile_id().await;
        let port = auth_browser_port(&profile_id, &session_source_id);
        let user_data_dir = self
            .inner
            .profiles
            .profile_source_auth_dir(&profile_id)
            .join(format!(
                "{}.browser-profile",
                sanitize_filename(&session_source_id)
            ));
        std::fs::create_dir_all(&user_data_dir).map_err(|err| {
            SourceError::new(
                SourceErrorCode::InvalidJson,
                format!("Não foi possível criar perfil de navegador: {}", err),
            )
        })?;

        let browser = find_auth_browser().ok_or_else(|| {
            SourceError::new(
                SourceErrorCode::InvalidJson,
                "Não encontrei Chrome ou Edge para captura automática de cookies".to_string(),
            )
        })?;

        let mut command = std_command_no_window(&browser);
        command
            .arg(format!("--remote-debugging-port={}", port))
            .arg("--remote-allow-origins=*")
            .arg("--no-first-run")
            .arg("--no-default-browser-check")
            .arg(format!("--user-data-dir={}", user_data_dir.display()))
            .arg(&login_url);

        let child = command.spawn().map_err(|err| {
            SourceError::new(
                SourceErrorCode::RuntimeUnavailable,
                format!("Não foi possível abrir navegador de login: {}", err),
            )
        })?;
        let browser_pid = child.id();

        let started_at = now_ms();
        let session = BrowserAuthSession {
            login_url: login_url.clone(),
            port,
            pid: Some(browser_pid),
        };
        self.inner
            .auth_browsers
            .write()
            .await
            .insert(auth_browser_key(&profile_id, &session_source_id), session);

        // Spawn background task to auto-capture session once login completes
        let manager = self.clone();
        let sid = source_id.to_string();
        tokio::spawn(async move {
            manager.poll_and_capture_browser_auth(&sid).await;
        });

        Ok(BrowserAuthStart {
            source_id: session_source_id,
            profile_id,
            login_url,
            port,
            started_at,
            message: "Faça login na janela aberta. A sessão será capturada automaticamente."
                .to_string(),
        })
    }

    /// Kills the auth browser process and removes the session entry.
    async fn kill_auth_browser(&self, source_id: &str) {
        let session_source_id = self.resolve_session_source_id(source_id).await;
        let profile_id = self.inner.profiles.active_profile_id().await;
        let key = auth_browser_key(&profile_id, &session_source_id);
        if let Some(session) = self.inner.auth_browsers.write().await.remove(&key) {
            if let Some(pid) = session.pid {
                #[cfg(windows)]
                {
                    let _ = std_command_no_window("taskkill")
                        .args(["/PID", &pid.to_string(), "/T", "/F"])
                        .spawn();
                }
                #[cfg(not(windows))]
                {
                    let _ = Command::new("kill").arg(pid.to_string()).spawn();
                }
            }
        }
    }

    /// Polls CDP cookies every 2s for up to 120s, auto-captures when new cookies appear.
    async fn poll_and_capture_browser_auth(&self, source_id: &str) {
        let source = match self.get_loaded_source(source_id).await {
            Ok(s) => s,
            Err(_) => return,
        };
        let session_source_id = self.resolve_session_source_id(source_id).await;
        let auth_config = self.resolve_auth_config(&source).await;
        let host = auth_config
            .as_ref()
            .and_then(|a| a.login_url.as_deref())
            .and_then(|u| url::Url::parse(u).ok())
            .and_then(|u| {
                u.query_pairs()
                    .find(|(k, _)| k == "redirect_to")
                    .and_then(|(_, v)| url::Url::parse(&v).ok())
                    .and_then(|ru| ru.host_str().map(String::from))
                    .or_else(|| u.host_str().map(String::from))
            })
            .unwrap_or_default();
        if host.is_empty() {
            return;
        }

        let profile_id = self.inner.profiles.active_profile_id().await;
        let key = auth_browser_key(&profile_id, &session_source_id);
        let port = match self.inner.auth_browsers.read().await.get(&key) {
            Some(s) => s.port,
            None => return,
        };

        if wait_for_cdp(port).await.is_err() {
            return;
        }

        // Wait for page to load and JS to set cookies
        tokio::time::sleep(Duration::from_secs(3)).await;

        // Snapshot initial cookie state for this domain
        let initial_cookies = capture_cdp_cookies(port)
            .await
            .map(|c| filter_source_cookies(c, &host))
            .unwrap_or_default();

        // If cookies already look like a session, validate them before closing.
        // OAuth providers can create transient cookies before the final login is accepted.
        let has_session_cookies = initial_cookies.iter().any(|c| {
            // Common session cookie patterns
            c.name.contains("auth-token")
                || c.name.contains("session")
                || c.name.contains("access_token")
        });

        if has_session_cookies {
            info!(
                source = source_id,
                "Existing session cookies found, validating before closing auth browser"
            );
            tokio::time::sleep(Duration::from_millis(500)).await;
            if self
                .capture_and_validate_browser_auth(source_id, "initial-session")
                .await
            {
                return;
            }
        }

        let mut last_snapshot: String = {
            let mut sorted = initial_cookies;
            sorted.sort_by(|a, b| a.name.cmp(&b.name));
            sorted
                .iter()
                .map(|c| format!("{}={}", c.name, c.value))
                .collect::<Vec<_>>()
                .join(";")
        };

        info!(source = source_id, %host, "Auto-capture polling started");

        for _ in 0..60 {
            tokio::time::sleep(Duration::from_secs(2)).await;

            if !self.inner.auth_browsers.read().await.contains_key(&key) {
                return;
            }

            let cookies = match capture_cdp_cookies(port).await {
                Ok(c) => c,
                Err(_) => return,
            };

            let mut filtered = filter_source_cookies(cookies, &host);
            filtered.sort_by(|a, b| a.name.cmp(&b.name));
            let current_snapshot: String = filtered
                .iter()
                .map(|c| format!("{}={}", c.name, c.value))
                .collect::<Vec<_>>()
                .join(";");

            if current_snapshot.is_empty() || current_snapshot == last_snapshot {
                continue;
            }

            info!(
                source = source_id,
                "Login cookie change detected, validating session"
            );
            tokio::time::sleep(Duration::from_millis(700)).await;
            if self
                .capture_and_validate_browser_auth(source_id, "cookie-change")
                .await
            {
                return;
            }
            last_snapshot = current_snapshot;
        }

        warn!(source = source_id, "Auto-capture timed out after 120s");
    }

    async fn capture_and_validate_browser_auth(&self, source_id: &str, trigger: &str) -> bool {
        match self.capture_source_auth_browser(source_id).await {
            Ok(cap) => {
                info!(
                    source = source_id,
                    cookies = cap.cookie_count,
                    trigger = trigger,
                    "Auto-captured browser auth session"
                );
                match self.test_source_auth(source_id).await {
                    Ok(_) => {
                        info!(source = source_id, trigger = trigger, "Auth validated");
                        self.kill_auth_browser(source_id).await;
                        true
                    }
                    Err(err) => {
                        warn!(
                            source = source_id,
                            trigger = trigger,
                            error = %err.message,
                            "Auth validation failed; keeping browser open"
                        );
                        false
                    }
                }
            }
            Err(err) => {
                warn!(
                    source = source_id,
                    trigger = trigger,
                    error = %err.message,
                    "Auto-capture failed; keeping browser open"
                );
                false
            }
        }
    }

    pub async fn capture_source_auth_browser(
        &self,
        source_id: &str,
    ) -> Result<BrowserAuthCapture, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        if !source.manifest.has_auth {
            return Err(SourceError::new(
                SourceErrorCode::InvalidJson,
                format!("Source '{}' não usa autenticação", source_id),
            ));
        }

        let session_source_id = self.resolve_session_source_id(source_id).await;
        let auth_config = self.resolve_auth_config(&source).await;
        let profile_id = self.inner.profiles.active_profile_id().await;
        let key = auth_browser_key(&profile_id, &session_source_id);
        let mut browser_session = self.inner.auth_browsers.read().await.get(&key).cloned();

        if browser_session.is_none() {
            if let Some(login_url) = auth_config.as_ref().and_then(|auth| auth.login_url.clone()) {
                browser_session = Some(BrowserAuthSession {
                    login_url,
                    port: auth_browser_port(&profile_id, &session_source_id),
                    pid: None,
                });
            }
        }

        let browser_session = browser_session.ok_or_else(|| {
            SourceError::new(
                SourceErrorCode::InvalidJson,
                "Abra o login antes de capturar a sessão".to_string(),
            )
        })?;
        let host = url::Url::parse(&browser_session.login_url)
            .ok()
            .and_then(|url| {
                // If loginUrl has a redirect_to param, use that host (e.g. OAuth flows)
                url.query_pairs()
                    .find(|(k, _)| k == "redirect_to")
                    .and_then(|(_, v)| url::Url::parse(&v).ok())
                    .and_then(|ru| ru.host_str().map(String::from))
                    .or_else(|| url.host_str().map(String::from))
            })
            .ok_or_else(|| {
                SourceError::new(
                    SourceErrorCode::InvalidJson,
                    "loginUrl inválida para captura de cookies".to_string(),
                )
            })?;

        let all_cookies = capture_cdp_cookies(browser_session.port)
            .await
            .map_err(|err| {
                SourceError::new(
                    SourceErrorCode::RuntimeUnavailable,
                    format!("Falha ao capturar cookies do navegador: {}", err),
                )
            })?;
        let cookies = filter_source_cookies(all_cookies, &host);
        if cookies.is_empty() {
            return Err(SourceError::new(
                SourceErrorCode::RuntimeUnavailable,
                format!(
                    "Nenhum cookie de sessão encontrado para {}. Conclua o login e tente capturar novamente.",
                    host
                ),
            ));
        }

        let expires_at = cookies.iter().filter_map(|cookie| cookie.expires_at).max();

        let (access_token, refresh_token, token_expires_at) =
            extract_supabase_tokens_from_cookies(&cookies);

        let session = SourceSession {
            profile_id: profile_id.clone(),
            source_id: session_source_id.clone(),
            cookies,
            raw_cookie: None,
            access_token,
            refresh_token,
            headers: None,
            expires_at: token_expires_at.or(expires_at),
            metadata: SourceSessionMetadata::default(),
        };
        let saved = self
            .save_source_session(&session_source_id, session)
            .await
            .map_err(|err| SourceError::new(err.code, err.message))?;

        Ok(BrowserAuthCapture {
            source_id: session_source_id,
            profile_id,
            cookie_count: saved.cookies.len(),
            domain: host,
            saved,
        })
    }

    async fn best_match(
        &self,
        source_id: &str,
        anime_title: &str,
        aliases: Vec<String>,
        context: SourceContext,
    ) -> Result<SearchResult, SourceError> {
        // Check for existing verified/cached match in SQLite
        if let (Some(pool), Some(anilist_id)) = (&self.inner.db, context.anilist_id) {
            if let Ok(Some(row)) = sqlx::query_as::<_, SourceMatchRow>(
                "SELECT * FROM source_matches WHERE source_id = ? AND anilist_id = ? ORDER BY verified DESC, confidence DESC LIMIT 1"
            )
            .bind(source_id)
            .bind(anilist_id)
            .fetch_optional(pool)
            .await
            {
                if row.verified != 1 {
                    debug!(
                        source = source_id,
                        anilist_id = anilist_id,
                        source_anime_id = %row.source_anime_id,
                        "Ignoring unverified source match and refreshing search"
                    );
                } else {
                debug!(
                    source = source_id,
                    anilist_id = anilist_id,
                    source_anime_id = %row.source_anime_id,
                    verified = row.verified,
                    "Using cached source match"
                );
                return Ok(SearchResult {
                    id: Some(row.source_anime_id.clone()),
                    title: row.source_title.unwrap_or_else(|| anime_title.to_string()),
                    url: None,
                    poster: None,
                    year: None,
                    aliases: Vec::new(),
                    source_id: Some(source_id.to_string()),
                    raw: match_payload_or_default(&row.source_anime_id, row.source_payload_json.as_deref()),
                });
                }
            }
        }

        if self.source_requires_manual_match(source_id).await {
            return Err(SourceError::new(
                SourceErrorCode::JsError,
                format!(
                    "Source '{}' requires a saved user match before resolving episodes. Search candidates and save source_matches first.",
                    source_id
                ),
            ));
        }

        let variants = build_search_variants(anime_title, aliases, &context);
        let variant_preview = variants.iter().take(8).cloned().collect::<Vec<_>>();
        let mut collected = Vec::new();
        let mut last_error = None;

        for variant in variants {
            match self.search(source_id, &variant, context.clone()).await {
                Ok(results) => {
                    for result in results {
                        let score = score_match(&variant, &result, &context);
                        if score >= 35 {
                            collected.push((score, result));
                        }
                    }
                }
                Err(err) => {
                    warn!(
                        source = source_id,
                        query = %variant,
                        error = %err,
                        "Source search variant failed"
                    );
                    last_error = Some(err);
                }
            }
        }

        let mut deduped: HashMap<String, (i32, SearchResult)> = HashMap::new();
        for (score, result) in collected {
            let key = result
                .id
                .clone()
                .or_else(|| result.url.clone())
                .unwrap_or_else(|| normalize_match_text(&result.title));
            match deduped.get(&key) {
                Some((existing_score, _)) if *existing_score >= score => {}
                _ => {
                    deduped.insert(key, (score, result));
                }
            }
        }

        if let Some((score, result)) = deduped.into_values().max_by_key(|(score, _)| *score) {
            // Save match to SQLite for future use
            if let (Some(pool), Some(anilist_id)) = (&self.inner.db, context.anilist_id) {
                let source_anime_id = result
                    .id
                    .clone()
                    .or_else(|| result.url.clone())
                    .unwrap_or_default();
                if !source_anime_id.is_empty() {
                    let now = chrono::Utc::now().timestamp_millis();
                    let id = format!("{}-{}", source_id, anilist_id);
                    let source_payload_json = serde_json::to_string(&result.raw).ok();
                    let _ = sqlx::query(
                        "INSERT INTO source_matches (id, source_id, anilist_id, source_anime_id, source_title, matched_title, confidence, verified, source_payload_json, created_at, updated_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
                         ON CONFLICT(source_id, anilist_id) DO UPDATE SET
                           source_anime_id = excluded.source_anime_id,
                           source_title = excluded.source_title,
                           matched_title = excluded.matched_title,
                           confidence = excluded.confidence,
                           source_payload_json = excluded.source_payload_json,
                           updated_at = excluded.updated_at"
                    )
                    .bind(&id)
                    .bind(source_id)
                    .bind(anilist_id)
                    .bind(&source_anime_id)
                    .bind(&result.title)
                    .bind(anime_title)
                    .bind(score as f64 / 100.0)
                    .bind(&source_payload_json)
                    .bind(now)
                    .bind(now)
                    .execute(pool)
                    .await;
                }
            }

            return Ok(result);
        }

        if let Some(err) = last_error {
            return Err(err);
        }

        warn!(
            source = source_id,
            anime_title = %anime_title,
            variants = ?variant_preview,
            "Source search returned no acceptable match"
        );

        Err(SourceError::new(
            SourceErrorCode::JsError,
            format!(
                "Anime '{}' was not found in source '{}'",
                anime_title, source_id
            ),
        ))
    }

    async fn get_loaded_source(&self, source_id: &str) -> Result<LoadedSource, SourceError> {
        let sources = self.inner.sources.read().await;
        let source = sources
            .get(source_id)
            .cloned()
            .ok_or_else(|| SourceError::not_found(source_id))?;

        if !source.info.enabled {
            return Err(SourceError::new(
                SourceErrorCode::SourceDisabled,
                format!("Source '{}' is disabled", source_id),
            ));
        }

        Ok(source)
    }

    async fn source_requires_manual_match(&self, source_id: &str) -> bool {
        self.inner
            .sources
            .read()
            .await
            .get(source_id)
            .is_some_and(|source| source.manifest.matching.requires_manual_selection)
    }

    async fn prepare_runtime_context(
        &self,
        source: &LoadedSource,
        mut context: SourceContext,
    ) -> SourceContext {
        let profile_id = match context.profile_id.clone() {
            Some(profile_id) if !profile_id.trim().is_empty() => profile_id,
            _ => self.inner.profiles.active_profile_id().await,
        };
        let source_id = source.manifest.id.clone();
        let auth_source_id = source
            .manifest
            .auth_session_source
            .clone()
            .unwrap_or_else(|| source_id.clone());
        let auth_config = if auth_source_id == source_id {
            source.manifest.auth.clone()
        } else {
            self.inner
                .sources
                .read()
                .await
                .get(&auth_source_id)
                .and_then(|shared| shared.manifest.auth.clone())
                .or_else(|| source.manifest.auth.clone())
        };
        let cache_base_dir = self
            .inner
            .profiles
            .root()
            .parent()
            .map(|path| path.to_string_lossy().to_string())
            .unwrap_or_default();

        context.profile_id = Some(profile_id.clone());
        context.source_id = Some(source_id.clone());
        inject_optional_api_keys(&mut context.extra);
        context.source_auth = Some(RuntimeSourceAuthContext {
            profile_id: profile_id.clone(),
            source_id: auth_source_id.clone(),
            has_auth: source.manifest.has_auth,
            auth: auth_config,
            source_auth_dir: self
                .inner
                .profiles
                .profile_source_auth_dir(&profile_id)
                .to_string_lossy()
                .to_string(),
            session_path: self
                .inner
                .profiles
                .source_session_path(&profile_id, &auth_source_id)
                .to_string_lossy()
                .to_string(),
            cache_base_dir,
        });
        context
    }

    async fn update_source<F>(&self, source_id: &str, update: F) -> Result<(), String>
    where
        F: FnOnce(&mut LoadedSource),
    {
        let mut sources = self.inner.sources.write().await;
        let source = sources
            .get_mut(source_id)
            .ok_or_else(|| format!("Source '{}' not found", source_id))?;
        update(source);
        Ok(())
    }

    async fn get_cached(&self, key: &str) -> Option<Value> {
        let mut cache = self.inner.cache.write().await;
        let value = cache.get(key).and_then(|entry| {
            (entry.inserted_at.elapsed() <= self.inner.cache_ttl).then(|| entry.value.clone())
        });
        if value.is_none() {
            cache.remove(key);
        }
        value
    }

    async fn get_cached_any(&self, key: &str) -> Option<Value> {
        self.inner
            .cache
            .read()
            .await
            .get(key)
            .map(|entry| entry.value.clone())
    }

    async fn put_cached(&self, key: String, value: Value) {
        let mut cache = self.inner.cache.write().await;
        cache.retain(|_, entry| entry.inserted_at.elapsed() <= self.inner.cache_ttl);
        if cache.len() >= SOURCE_RUNTIME_CACHE_MAX_ITEMS && !cache.contains_key(&key) {
            if let Some(oldest) = cache
                .iter()
                .max_by_key(|(_, entry)| entry.inserted_at.elapsed())
                .map(|(key, _)| key.clone())
            {
                cache.remove(&oldest);
            }
        }
        cache.insert(
            key,
            CacheEntry {
                value,
                inserted_at: Instant::now(),
            },
        );
    }

    pub async fn clear_runtime_cache(&self, source_id: Option<&str>) {
        let mut cache = self.inner.cache.write().await;
        if let Some(source_id) = source_id {
            let search_prefix = format!("search:{}:", source_id);
            let episodes_prefix = format!("episodes:{}:", source_id);
            cache.retain(|k, _| !k.starts_with(&search_prefix) && !k.starts_with(&episodes_prefix));
        } else {
            cache.clear();
        }
    }

    async fn clear_cache_for_source(&self, source_id: &str) {
        self.clear_runtime_cache(Some(source_id)).await;
    }
}

#[derive(sqlx::FromRow)]
struct DbSourceMatchRecord {
    source_id: String,
    anilist_id: i64,
    source_anime_id: String,
    source_title: Option<String>,
    matched_title: Option<String>,
    confidence: Option<f64>,
    verified: i64,
    source_payload_json: Option<String>,
    created_at: i64,
    updated_at: i64,
}

impl From<DbSourceMatchRecord> for SourceMatchRecord {
    fn from(row: DbSourceMatchRecord) -> Self {
        let verified = row.verified == 1;
        Self {
            source_id: row.source_id,
            anilist_id: row.anilist_id,
            source_anime_id: row.source_anime_id,
            source_title: row.source_title,
            matched_title: row.matched_title,
            confidence: row.confidence,
            verified,
            chosen_by: if verified { "user" } else { "auto" }.to_string(),
            source_payload: row
                .source_payload_json
                .and_then(|raw| serde_json::from_str::<Value>(&raw).ok()),
            created_at: Some(row.created_at),
            updated_at: Some(row.updated_at),
        }
    }
}

fn match_payload_or_default(source_anime_id: &str, source_payload_json: Option<&str>) -> Value {
    let mut payload = source_payload_json
        .and_then(|raw| serde_json::from_str::<Value>(raw).ok())
        .unwrap_or_else(|| json!({}));

    if let Value::Object(map) = &mut payload {
        map.entry("id".to_string())
            .or_insert_with(|| Value::String(source_anime_id.to_string()));
        map.entry("path".to_string())
            .or_insert_with(|| Value::String(source_anime_id.to_string()));
        map.entry("url".to_string())
            .or_insert_with(|| Value::String(source_anime_id.to_string()));
        return payload;
    }

    json!({
        "id": source_anime_id,
        "path": source_anime_id,
        "url": source_anime_id,
    })
}

// SourceManager requires a ProfileManager, no Default impl.

fn resolve_project_root() -> PathBuf {
    // Walk up from exe directory
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            let mut dir = exe_dir.to_path_buf();
            for _ in 0..6 {
                if dir.join("sources").exists() {
                    return dir;
                }
                if !dir.pop() {
                    break;
                }
            }
        }
    }
    // Walk up from CWD
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let mut dir = cwd.clone();
    for _ in 0..4 {
        if dir.join("sources").exists() {
            return dir;
        }
        if !dir.pop() {
            break;
        }
    }
    // Env var fallback
    if let Ok(root) = std::env::var("WALUNA_ROOT") {
        let p = PathBuf::from(root);
        if p.join("sources").exists() {
            return p;
        }
    }
    cwd
}

fn normalize_source_file(sources_dir: &Path, file: &str) -> PathBuf {
    let path = PathBuf::from(file);
    if path.is_absolute() {
        path
    } else {
        sources_dir.join(path)
    }
}

fn stable_context_key(context: &SourceContext) -> String {
    serde_json::to_string(context).unwrap_or_else(|_| "{}".to_string())
}

fn stable_value_key(value: &Value) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "null".to_string())
}

fn add_title_context(context: &mut SourceContext, anime_title: &str, aliases: &[String]) {
    let mut titles = Vec::new();
    titles.push(anime_title.to_string());
    titles.extend(aliases.iter().cloned());
    titles.extend(context.titles.clone());
    context.titles = unique_non_empty(titles);
    context.aliases = unique_non_empty([context.aliases.clone(), aliases.to_vec()].concat());
}

fn build_search_variants(
    anime_title: &str,
    aliases: Vec<String>,
    context: &SourceContext,
) -> Vec<String> {
    let mut variants = Vec::new();
    variants.push(anime_title.to_string());
    variants.extend(aliases);
    variants.extend(context.titles.clone());
    variants.extend(context.aliases.clone());

    let expanded = variants
        .into_iter()
        .flat_map(|title| expand_source_search_title(&title))
        .collect();

    unique_non_empty(expanded)
}

fn expand_source_search_title(title: &str) -> Vec<String> {
    let mut parts = Vec::new();
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return parts;
    }

    parts.push(trimmed.to_string());
    for separator in [":", " - ", " – ", " — ", "|"] {
        if let Some((head, _)) = trimmed.split_once(separator) {
            parts.push(head.trim().to_string());
        }
    }

    let without_brackets = remove_bracketed(trimmed);
    if without_brackets != trimmed {
        parts.push(without_brackets.clone());
        for separator in [":", " - ", " – ", " — ", "|"] {
            if let Some((head, _)) = without_brackets.split_once(separator) {
                parts.push(head.trim().to_string());
            }
        }
    }

    if let Some(stripped) = strip_continuation_suffix(trimmed) {
        parts.push(stripped);
    }

    parts
}

fn strip_continuation_suffix(title: &str) -> Option<String> {
    let normalized = title.trim();
    let lower = normalized.to_ascii_lowercase();
    let suffixes = [
        " 2nd season",
        " 3rd season",
        " 4th season",
        " second season",
        " third season",
        " fourth season",
        " season 2",
        " season 3",
        " season 4",
        " temporada 2",
        " temporada 3",
        " temporada 4",
        " part 2",
        " part 3",
        " cour 2",
        " cour 3",
    ];

    for suffix in suffixes {
        if lower.ends_with(suffix) {
            let end = normalized.len().saturating_sub(suffix.len());
            let candidate = normalized[..end].trim();
            if !candidate.is_empty() {
                return Some(candidate.to_string());
            }
        }
    }

    None
}

fn unique_non_empty(values: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for value in values {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            continue;
        }
        let key = trimmed.to_ascii_lowercase();
        if seen.insert(key) {
            out.push(trimmed.to_string());
        }
    }
    out
}

fn remove_bracketed(value: &str) -> String {
    let mut output = String::new();
    let mut depth = 0;
    for ch in value.chars() {
        match ch {
            '(' | '[' => depth += 1,
            ')' | ']' if depth > 0 => depth -= 1,
            _ if depth == 0 => output.push(ch),
            _ => {}
        }
    }
    output.trim().to_string()
}

fn normalize_search_results(value: Value, source_id: &str) -> Vec<SearchResult> {
    value_array(value)
        .into_iter()
        .filter_map(|item| normalize_search_result(item, source_id))
        .collect()
}

fn normalize_search_result(item: Value, source_id: &str) -> Option<SearchResult> {
    let object = item.as_object()?;
    let title = first_string(
        object,
        &["title", "anime_title", "animeTitle", "name", "anime_name"],
    )?;
    let url = first_string(object, &["url", "href", "link"]);
    let id = first_string(object, &["id", "anime_id", "animeId"]).or_else(|| url.clone());
    let poster = first_string(
        object,
        &[
            "poster",
            "image",
            "img_src",
            "imgSrc",
            "thumbnail_url",
            "thumbnailUrl",
        ],
    );
    let year = first_i32(object, &["year", "releaseYear"]);

    Some(SearchResult {
        id,
        title,
        url,
        poster,
        year,
        aliases: string_array(object.get("aliases")),
        source_id: Some(source_id.to_string()),
        raw: item,
    })
}

fn normalize_episode_results(value: Value) -> Vec<EpisodeResult> {
    if let Some(map) = value.as_object() {
        if !map.contains_key("id")
            && !map.contains_key("number")
            && !map.contains_key("episode_number")
        {
            return map
                .iter()
                .filter_map(|(number, url)| {
                    let parsed = number.parse::<f64>().ok()?;
                    Some(EpisodeResult {
                        id: number.clone(),
                        number: parsed,
                        title: format!("Episodio {}", trim_episode_number(parsed)),
                        url: url.as_str().map(|s| s.to_string()),
                        season: None,
                        poster: None,
                        air_date: None,
                        raw: json!({ "number": parsed, "url": url }),
                    })
                })
                .collect();
        }
    }

    let mut episodes: Vec<_> = value_array(value)
        .into_iter()
        .filter_map(normalize_episode_result)
        .collect();
    episodes.sort_by(|a, b| {
        a.number
            .partial_cmp(&b.number)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    episodes
}

fn normalize_episode_result(item: Value) -> Option<EpisodeResult> {
    let object = item.as_object()?;
    let number = first_f64(
        object,
        &[
            "number",
            "episode_number",
            "episodeNumber",
            "ep_number",
            "epNumber",
        ],
    )?;
    let id = first_string(object, &["id", "episode_id", "episodeId", "ep_id", "epId"])
        .or_else(|| first_string(object, &["subbed_id", "subbedId", "dubbed_id", "dubbedId"]))
        .unwrap_or_else(|| trim_episode_number(number));
    let title = first_string(
        object,
        &[
            "title",
            "episode_name",
            "episodeName",
            "episode_title",
            "episodeTitle",
            "name",
        ],
    )
    .unwrap_or_else(|| format!("Episodio {}", trim_episode_number(number)));

    Some(EpisodeResult {
        id,
        number,
        title,
        url: first_string(object, &["url", "href", "link"]),
        season: first_i32(object, &["season", "season_number", "seasonNumber"]),
        poster: first_string(object, &["poster", "thumbnail", "episode_thumbnail"]),
        air_date: first_string(object, &["airDate", "air_date"]),
        raw: item,
    })
}

fn normalize_stream_results(value: Value) -> Vec<StreamResult> {
    if let Some(qualities) = value.get("qualities").and_then(|v| v.as_object()) {
        return qualities
            .iter()
            .filter_map(|(quality, url)| {
                let url = url.as_str()?;
                if is_known_non_playable_stream_url(url) {
                    return None;
                }
                Some(StreamResult {
                    id: Some(quality.clone()),
                    url: url.to_string(),
                    stream_type: Some(classify_stream(url)),
                    quality: Some(quality.clone()),
                    resolution: Some(quality.clone()),
                    title: None,
                    headers: HashMap::new(),
                    subtitles: Vec::new(),
                    raw: json!({ "quality": quality, "url": url }),
                })
            })
            .collect();
    }

    value_array(value)
        .into_iter()
        .filter_map(normalize_stream_result)
        .collect()
}

fn normalize_stream_result(item: Value) -> Option<StreamResult> {
    if let Some(url) = item.as_str() {
        if is_known_non_playable_stream_url(url) {
            return None;
        }
        return Some(StreamResult {
            id: None,
            url: url.to_string(),
            stream_type: Some(classify_stream(url)),
            quality: None,
            resolution: None,
            title: None,
            headers: HashMap::new(),
            subtitles: Vec::new(),
            raw: Value::String(url.to_string()),
        });
    }

    let object = item.as_object()?;
    let url = first_string(object, &["url", "file", "src", "magnet"])?;
    if is_known_non_playable_stream_url(&url) {
        return None;
    }
    let quality = first_string(object, &["quality", "label", "resolution"]);
    Some(StreamResult {
        id: first_string(object, &["id"]),
        stream_type: first_string(object, &["streamType", "stream_type", "type"])
            .or_else(|| Some(classify_stream(&url))),
        url,
        quality: quality.clone(),
        resolution: first_string(object, &["resolution"]).or(quality),
        title: first_string(object, &["title", "name"]),
        headers: string_map(object.get("headers")),
        subtitles: Vec::new(),
        raw: item,
    })
}

fn value_array(value: Value) -> Vec<Value> {
    match value {
        Value::Array(items) => items,
        Value::Object(mut object) => object
            .remove("data")
            .or_else(|| object.remove("episodes"))
            .or_else(|| object.remove("results"))
            .map(value_array)
            .unwrap_or_else(|| vec![Value::Object(object)]),
        Value::Null => Vec::new(),
        other => vec![other],
    }
}

fn first_string(map: &serde_json::Map<String, Value>, keys: &[&str]) -> Option<String> {
    for key in keys {
        if let Some(value) = map.get(*key) {
            if let Some(str_value) = value.as_str() {
                if !str_value.trim().is_empty() {
                    return Some(str_value.trim().to_string());
                }
            }
            if let Some(number) = value.as_i64() {
                return Some(number.to_string());
            }
            if let Some(number) = value.as_f64() {
                return Some(trim_episode_number(number));
            }
        }
    }
    None
}

fn first_f64(map: &serde_json::Map<String, Value>, keys: &[&str]) -> Option<f64> {
    for key in keys {
        if let Some(value) = map.get(*key) {
            if let Some(number) = value.as_f64() {
                return Some(number);
            }
            if let Some(str_value) = value.as_str().and_then(|s| s.parse::<f64>().ok()) {
                return Some(str_value);
            }
        }
    }
    None
}

fn first_i32(map: &serde_json::Map<String, Value>, keys: &[&str]) -> Option<i32> {
    for key in keys {
        if let Some(value) = map.get(*key) {
            if let Some(number) = value.as_i64() {
                return i32::try_from(number).ok();
            }
            if let Some(number) = value.as_str().and_then(|s| s.parse::<i32>().ok()) {
                return Some(number);
            }
        }
    }
    None
}

fn string_array(value: Option<&Value>) -> Vec<String> {
    match value {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|item| item.as_str().map(|s| s.to_string()))
            .collect(),
        Some(Value::String(value)) => vec![value.clone()],
        _ => Vec::new(),
    }
}

fn string_map(value: Option<&Value>) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let Some(Value::Object(map)) = value else {
        return out;
    };

    for (key, value) in map {
        if let Some(text) = value.as_str() {
            if !text.trim().is_empty() {
                out.insert(key.clone(), text.trim().to_string());
            }
        }
    }

    out
}

fn find_episode(episodes: &[EpisodeResult], episode_number: f64) -> Option<EpisodeResult> {
    episodes
        .iter()
        .find(|episode| (episode.number - episode_number).abs() < f64::EPSILON)
        .cloned()
        .or_else(|| {
            episodes
                .iter()
                .find(|episode| episode.number.round() == episode_number.round())
                .cloned()
        })
}

fn find_file_episode(episodes: &[EpisodeResult], episode_number: f64) -> Option<EpisodeResult> {
    let files = episodes
        .iter()
        .filter(|episode| !is_directory_episode(episode))
        .cloned()
        .collect::<Vec<_>>();
    find_episode(&files, episode_number)
}

fn sorted_directory_episodes(episodes: Vec<EpisodeResult>) -> Vec<EpisodeResult> {
    let mut directories = episodes
        .into_iter()
        .filter(is_directory_episode)
        .collect::<Vec<_>>();
    directories.sort_by(|a, b| {
        a.number
            .partial_cmp(&b.number)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.title.cmp(&b.title))
            .then_with(|| a.id.cmp(&b.id))
    });
    directories
}

pub fn find_episode_pub(episodes: &[EpisodeResult], episode_number: f64) -> Option<EpisodeResult> {
    find_episode(episodes, episode_number)
}

fn is_directory_episode(episode: &EpisodeResult) -> bool {
    episode.id.starts_with("dir:")
        || episode
            .url
            .as_deref()
            .is_some_and(|url| url.starts_with("dir:"))
        || episode
            .raw
            .get("isDirectory")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        || episode
            .raw
            .get("is_directory")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
}

fn score_match(query: &str, result: &SearchResult, context: &SourceContext) -> i32 {
    let query_norm = normalize_match_text(query);
    let title_norm = normalize_match_text(&result.title);
    if query_norm.is_empty() || title_norm.is_empty() {
        return -100;
    }

    let mut score = 0;
    if query_norm == title_norm {
        score += 120;
    } else if title_norm.contains(&query_norm) || query_norm.contains(&title_norm) {
        score += 80;
    }

    let query_tokens = tokenize(query);
    let title_tokens: HashSet<_> = tokenize(&result.title).into_iter().collect();
    let shared = query_tokens
        .iter()
        .filter(|token| title_tokens.contains(*token))
        .count();
    if !query_tokens.is_empty() {
        let coverage = shared as f32 / query_tokens.len() as f32;
        score += (coverage * 70.0) as i32;
        if query_tokens.len() >= 2 && shared < 2 {
            score -= 70;
        }
        if coverage < 0.45 {
            score -= 40;
        }
    }

    if let (Some(expected), Some(found)) = (context.year, result.year) {
        if expected == found {
            score += 12;
        } else if (expected - found).abs() > 1 {
            score -= 20;
        }
    }

    let query_special = has_special_marker(query);
    let title_special = has_special_marker(&result.title);
    if !query_special && title_special {
        score -= 80;
    }

    let query_continuation = has_continuation_marker(query);
    let title_continuation = has_continuation_marker(&result.title);
    if !query_continuation && title_continuation {
        score -= 60;
    }

    // Factor in audio preference (dubbed vs subbed).
    let title_is_dubbed = has_dubbed_marker(&result.title)
        || result
            .url
            .as_deref()
            .map(|u| u.to_ascii_lowercase().contains("-dublado"))
            .unwrap_or(false);

    match context.audio_preference.as_deref() {
        Some("dub") => {
            if title_is_dubbed {
                score += 40;
            } else {
                score -= 30;
            }
        }
        Some("sub") | None if title_is_dubbed => {
            score -= 30;
        }
        _ => {}
    }

    // Penalize live-action/series results when context is anime format
    let is_anime_format = matches!(
        context.format.as_deref(),
        Some("TV")
            | Some("TV_SHORT")
            | Some("OVA")
            | Some("ONA")
            | Some("MOVIE")
            | Some("SPECIAL")
            | None
    );
    if is_anime_format {
        let path_lower = result.id.as_deref().unwrap_or("").to_ascii_lowercase();
        // Prefer shallower paths (fewer segments = closer to anime root)
        let depth = path_lower.matches('/').count();
        if depth > 3 {
            score -= ((depth - 3) * 10) as i32;
        }
        // Penalize paths containing series/live-action markers
        if path_lower.contains("[série]")
            || path_lower.contains("[serie]")
            || path_lower.contains("[live")
        {
            score -= 60;
        }
    }

    score
}

fn normalize_match_text(value: &str) -> String {
    value
        .chars()
        .flat_map(|ch| ch.to_lowercase())
        .filter(|ch| ch.is_ascii_alphanumeric())
        .collect()
}

fn tokenize(value: &str) -> Vec<String> {
    let stopwords = [
        "the", "of", "a", "an", "and", "to", "season", "part", "cour",
    ];
    value
        .to_ascii_lowercase()
        .split(|ch: char| !ch.is_ascii_alphanumeric())
        .filter(|token| token.len() >= 2 && !stopwords.contains(token))
        .map(|token| token.to_string())
        .collect()
}

fn has_special_marker(value: &str) -> bool {
    let value = value.to_ascii_lowercase();
    [
        "ova", "ona", "special", "especial", "filme", "movie", "recap",
    ]
    .iter()
    .any(|marker| {
        value
            .split(|ch: char| !ch.is_ascii_alphanumeric())
            .any(|t| t == *marker)
    })
}

fn has_continuation_marker(value: &str) -> bool {
    let value = value.to_ascii_lowercase();
    value.contains("final season")
        || value.contains("season 2")
        || value.contains("season 3")
        || value.contains("part 2")
        || value.contains("cour 2")
        || value.contains("kanketsu")
        || value
            .split(|ch: char| !ch.is_ascii_alphanumeric())
            .any(|token| matches!(token, "ii" | "iii" | "iv" | "v" | "movie" | "filme"))
}

fn has_dubbed_marker(value: &str) -> bool {
    let value = value.to_ascii_lowercase();
    value
        .split(|ch: char| !ch.is_ascii_alphanumeric())
        .any(|token| matches!(token, "dublado" | "dubbed" | "dub"))
}

fn trim_episode_number(number: f64) -> String {
    if number.fract().abs() < f64::EPSILON {
        format!("{}", number as i64)
    } else {
        format!("{}", number)
    }
}

fn classify_stream(url: &str) -> String {
    let lower = url.to_ascii_lowercase();
    if lower.starts_with("magnet:") {
        "magnet".to_string()
    } else if lower.ends_with(".torrent") {
        "torrent".to_string()
    } else if lower.contains(".m3u8") {
        "hls".to_string()
    } else {
        "direct".to_string()
    }
}

fn is_known_non_playable_stream_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.contains("animefire.io/download/") && !looks_like_media_stream_url(&lower)
}

fn source_runtime_timeout(manifest_timeout_ms: u64) -> Duration {
    Duration::from_millis(manifest_timeout_ms.clamp(500, SOURCE_RUNTIME_TIMEOUT_CAP_MS))
}

fn inject_optional_api_keys(extra: &mut HashMap<String, Value>) {
    let needs_tmdb = extra
        .get("tmdbApiKey")
        .and_then(Value::as_str)
        .is_none_or(|value| value.trim().is_empty());
    let needs_fanart = extra
        .get("fanartTvApiKey")
        .and_then(Value::as_str)
        .is_none_or(|value| value.trim().is_empty());
    if !needs_tmdb && !needs_fanart {
        return;
    }

    let Ok(path) = std::env::var("WALUNA_USER_KEYS_FILE") else {
        return;
    };
    let Ok(content) = std::fs::read_to_string(path) else {
        return;
    };
    let Ok(root) = serde_json::from_str::<Value>(&content) else {
        return;
    };

    if needs_tmdb {
        if let Some(value) = user_api_key(&root, &["tmdb"]) {
            extra.insert("tmdbApiKey".to_string(), Value::String(value));
        }
    }
    if needs_fanart {
        if let Some(value) = user_api_key(&root, &["fanartTv", "fanarttv", "fanart_tv"]) {
            extra.insert("fanartTvApiKey".to_string(), Value::String(value));
        }
    }
}

fn user_api_key(root: &Value, sections: &[&str]) -> Option<String> {
    let section = sections.iter().find_map(|name| root.get(*name))?;
    ["apiKey", "api_key", "apikey"]
        .iter()
        .find_map(|field| section.get(*field).and_then(Value::as_str))
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
}

fn looks_like_media_stream_url(lower_url: &str) -> bool {
    lower_url.starts_with("magnet:")
        || lower_url.contains(".torrent")
        || lower_url.contains(".m3u8")
        || lower_url.contains(".mp4")
        || lower_url.contains(".webm")
        || lower_url.contains(".m4v")
        || lower_url.contains("type=video/")
}

fn auth_browser_key(profile_id: &str, source_id: &str) -> String {
    format!("{}::{}", profile_id, source_id)
}

fn auth_browser_port(profile_id: &str, source_id: &str) -> u16 {
    let mut hash: u32 = 0;
    for byte in format!("{}:{}", profile_id, source_id).bytes() {
        hash = hash.wrapping_mul(31).wrapping_add(byte as u32);
    }
    9400 + (hash % 500) as u16
}

fn sanitize_filename(value: &str) -> String {
    let sanitized = value
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch
            } else {
                '_'
            }
        })
        .collect::<String>();
    if sanitized.is_empty() {
        "source".to_string()
    } else {
        sanitized
    }
}

fn find_auth_browser() -> Option<String> {
    let candidates = if cfg!(windows) {
        vec![
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ]
    } else if cfg!(target_os = "macos") {
        vec![
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "google-chrome",
            "microsoft-edge",
            "chromium",
        ]
    } else {
        vec![
            "google-chrome",
            "google-chrome-stable",
            "microsoft-edge",
            "microsoft-edge-stable",
            "chromium",
            "chromium-browser",
        ]
    };

    for candidate in candidates {
        let path = PathBuf::from(candidate);
        if path.is_absolute() {
            if path.exists() {
                return Some(candidate.to_string());
            }
        } else {
            return Some(candidate.to_string());
        }
    }
    None
}

async fn capture_cdp_cookies(port: u16) -> Result<Vec<StoredCookie>, String> {
    wait_for_cdp(port).await?;
    let targets_url = format!("http://127.0.0.1:{}/json/list", port);
    let targets = reqwest::get(&targets_url)
        .await
        .map_err(|err| format!("DevTools indisponível: {}", err))?
        .json::<Value>()
        .await
        .map_err(|err| format!("Resposta inválida do DevTools: {}", err))?;

    let targets = targets
        .as_array()
        .ok_or_else(|| "DevTools não retornou lista de páginas".to_string())?;
    let ws_url = targets
        .iter()
        .find_map(|target| {
            if target.get("type").and_then(Value::as_str) == Some("page") {
                target
                    .get("webSocketDebuggerUrl")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            } else {
                None
            }
        })
        .or_else(|| {
            targets.iter().find_map(|target| {
                target
                    .get("webSocketDebuggerUrl")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
        })
        .ok_or_else(|| "Nenhuma página de login aberta no navegador".to_string())?;

    let response = cdp_command(&ws_url, "Network.getAllCookies").await?;
    let cookies = response
        .get("result")
        .and_then(|result| result.get("cookies"))
        .and_then(Value::as_array)
        .ok_or_else(|| "CDP não retornou cookies".to_string())?;

    Ok(cookies.iter().filter_map(stored_cookie_from_cdp).collect())
}

async fn wait_for_cdp(port: u16) -> Result<(), String> {
    let version_url = format!("http://127.0.0.1:{}/json/version", port);
    let client = reqwest::Client::new();
    for _ in 0..30 {
        if let Ok(response) = client.get(&version_url).send().await {
            if response.status().is_success() {
                return Ok(());
            }
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    Err("o navegador ainda não expôs a porta de captura".to_string())
}

fn stored_cookie_from_cdp(value: &Value) -> Option<StoredCookie> {
    let name = value.get("name")?.as_str()?.to_string();
    let cookie_value = value.get("value")?.as_str()?.to_string();
    if name.is_empty() {
        return None;
    }

    let expires_at = value
        .get("expires")
        .and_then(Value::as_f64)
        .filter(|expires| *expires > 0.0)
        .map(|expires| (expires * 1000.0) as i64);

    Some(StoredCookie {
        name,
        value: cookie_value,
        domain: value
            .get("domain")
            .and_then(Value::as_str)
            .map(str::to_string),
        path: value
            .get("path")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| Some("/".to_string())),
        expires_at,
        http_only: value
            .get("httpOnly")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        secure: value
            .get("secure")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        same_site: value
            .get("sameSite")
            .and_then(Value::as_str)
            .map(str::to_string),
    })
}

fn filter_source_cookies(cookies: Vec<StoredCookie>, host: &str) -> Vec<StoredCookie> {
    let host = host.trim_start_matches('.').to_ascii_lowercase();
    cookies
        .into_iter()
        .filter(|cookie| {
            cookie
                .domain
                .as_deref()
                .map(|domain| {
                    let domain = domain.trim_start_matches('.').to_ascii_lowercase();
                    host == domain
                        || host.ends_with(&format!(".{}", domain))
                        || domain.ends_with(&host)
                })
                .unwrap_or(false)
        })
        .collect()
}

fn parse_raw_cookie_header(raw_cookie: &str) -> Vec<StoredCookie> {
    raw_cookie
        .split(';')
        .filter_map(|part| {
            let (name, value) = part.trim().split_once('=')?;
            let name = name.trim();
            if name.is_empty() {
                return None;
            }
            Some(StoredCookie {
                name: name.to_string(),
                value: value.trim().to_string(),
                ..StoredCookie::default()
            })
        })
        .collect()
}

/// Extracts access_token, refresh_token, and expires_at from Supabase chunked auth cookies.
/// Supabase stores session as base64 JSON split across `sb-<project>-auth-token.0`, `.1`, etc.
fn decode_supabase_cookie_payload(cookies: &[StoredCookie]) -> Option<(String, Option<String>, serde_json::Map<String, Value>)> {
    use base64::Engine;

    let matched: Vec<(&StoredCookie, usize)> = cookies
        .iter()
        .filter_map(|c| {
            if !c.name.starts_with("sb-") || !c.name.contains("-auth-token") {
                return None;
            }
            let idx = c
                .name
                .rsplit_once('.')
                .and_then(|(_, suffix)| suffix.parse().ok())
                .unwrap_or(0);
            Some((c, idx))
        })
        .collect();

    if matched.is_empty() {
        return None;
    }

    let first_cookie = matched[0].0;
    let base_name = first_cookie
        .name
        .rsplit_once('.')
        .filter(|(_, suffix)| suffix.chars().all(|ch| ch.is_ascii_digit()))
        .map(|(prefix, _)| prefix.to_string())
        .unwrap_or_else(|| first_cookie.name.clone());
    let domain = first_cookie.domain.clone();

    let mut same_series: Vec<(usize, &str)> = matched
        .into_iter()
        .filter(|(c, _)| {
            c.name == base_name || c.name.starts_with(&format!("{}.", base_name))
        })
        .map(|(c, idx)| (idx, c.value.as_str()))
        .collect();

    same_series.sort_by_key(|(idx, _)| *idx);
    let combined: String = same_series.iter().map(|(_, v)| *v).collect();
    let combined = urlencoding::decode(&combined)
        .map(|value| value.into_owned())
        .unwrap_or(combined);

    let b64 = combined.strip_prefix("base64-").unwrap_or(&combined);
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .or_else(|_| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(b64))
        .or_else(|_| base64::engine::general_purpose::URL_SAFE.decode(b64))
        .ok()?;

    let payload = serde_json::from_slice::<Value>(&decoded)
        .ok()
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default();
    Some((base_name, domain, payload))
}

fn extract_supabase_tokens_from_cookies(
    cookies: &[StoredCookie],
) -> (Option<String>, Option<String>, Option<i64>) {
    let Some((_, _, payload)) = decode_supabase_cookie_payload(cookies) else {
        return (None, None, None);
    };

    let access_token = payload
        .get("access_token")
        .and_then(Value::as_str)
        .map(String::from);
    let refresh_token = payload
        .get("refresh_token")
        .and_then(Value::as_str)
        .map(String::from);
    let expires_at = payload
        .get("expires_at")
        .and_then(Value::as_i64)
        .map(|v| v * 1000)
        .or_else(|| {
            payload
                .get("expires_in")
                .and_then(Value::as_i64)
                .map(|v| now_ms() + v * 1000)
        })
        .or_else(|| access_token.as_deref().and_then(extract_jwt_expires_at_ms));

    (access_token, refresh_token, expires_at)
}

pub(crate) fn extract_jwt_expires_at_ms(token: &str) -> Option<i64> {
    use base64::Engine;

    let payload_segment = token.split('.').nth(1)?;
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload_segment)
        .or_else(|_| base64::engine::general_purpose::URL_SAFE.decode(payload_segment))
        .ok()?;
    let claims = serde_json::from_slice::<Value>(&bytes).ok()?;
    let exp = claims.get("exp").and_then(Value::as_i64)?;
    if exp > 0 {
        Some(exp * 1000)
    } else {
        None
    }
}

fn derive_supabase_cookie_meta(auth_config: Option<&SourceAuthConfig>) -> Option<(String, Option<String>)> {
    let auth = auth_config?;
    let prefix = auth
        .mobile
        .as_ref()
        .and_then(|mobile| {
            mobile
                .cookie_name_prefixes
                .iter()
                .find(|p| p.starts_with("sb-") && p.contains("-auth-token"))
                .cloned()
        });
    let renew_host = auth
        .renew_url
        .as_deref()
        .filter(|url| url.contains("/auth/v1/"))
        .and_then(|url| url::Url::parse(url).ok())
        .and_then(|parsed| parsed.host_str().map(str::to_string));

    let base_name = prefix.or_else(|| {
        renew_host
            .as_deref()
            .and_then(|host| host.split('.').next())
            .filter(|label| !label.is_empty())
            .map(|label| format!("sb-{}-auth-token", label))
    })?;

    let login_host = auth
        .login_url
        .as_deref()
        .and_then(|url| url::Url::parse(url).ok())
        .and_then(|parsed| parsed.host_str().map(str::to_string));

    let domain = login_host
        .as_deref()
        .or(renew_host.as_deref())
        .map(|host| {
            let parts: Vec<&str> = host.split('.').collect();
            if parts.len() >= 2 {
                format!(".{}.{}", parts[parts.len() - 2], parts[parts.len() - 1])
            } else {
                host.to_string()
            }
        });

    Some((base_name, domain))
}

/// Keeps Supabase SSR auth cookies (`sb-*-auth-token`) synchronized whenever
/// tokens are refreshed or saved from an OAuth token callback.
pub(crate) fn sync_supabase_session_cookies(
    session: &mut SourceSession,
    auth_config: Option<&SourceAuthConfig>,
) {
    use base64::Engine;

    let Some(access_token) = session
        .access_token
        .as_deref()
        .filter(|token| !token.is_empty())
    else {
        return;
    };

    let existing = decode_supabase_cookie_payload(&session.cookies);
    let (base_name, domain, mut payload) = match existing {
        Some((name, dom, map)) => (name, dom, map),
        None => {
            let Some((name, dom)) = derive_supabase_cookie_meta(auth_config) else {
                return;
            };
            (name, dom, serde_json::Map::new())
        }
    };

    payload.insert(
        "access_token".to_string(),
        Value::String(access_token.to_string()),
    );
    payload
        .entry("token_type".to_string())
        .or_insert_with(|| Value::String("bearer".to_string()));
    if let Some(refresh_token) = session
        .refresh_token
        .as_deref()
        .filter(|token| !token.is_empty())
    {
        payload.insert(
            "refresh_token".to_string(),
            Value::String(refresh_token.to_string()),
        );
    }
    if let Some(expires_at_ms) = session
        .expires_at
        .or_else(|| extract_jwt_expires_at_ms(access_token))
    {
        session.expires_at = Some(expires_at_ms);
        payload.insert(
            "expires_at".to_string(),
            Value::Number((expires_at_ms / 1000).into()),
        );
        payload.insert(
            "expires_in".to_string(),
            Value::Number(((expires_at_ms - now_ms()) / 1000).max(0).into()),
        );
    }

    let Ok(json_bytes) = serde_json::to_vec(&Value::Object(payload)) else {
        return;
    };
    let encoded = format!(
        "base64-{}",
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(json_bytes)
    );

    session.cookies.retain(|cookie| {
        cookie.name != base_name && !cookie.name.starts_with(&format!("{}.", base_name))
    });

    const MAX_COOKIE_CHUNK: usize = 3180;
    let cookie_expires_at = Some(now_ms() + 90 * 86_400_000);
    if encoded.len() <= MAX_COOKIE_CHUNK {
        session.cookies.push(StoredCookie {
            name: base_name,
            value: encoded,
            domain,
            path: Some("/".to_string()),
            expires_at: cookie_expires_at,
            http_only: false,
            secure: true,
            same_site: Some("lax".to_string()),
        });
    } else {
        for (idx, chunk) in encoded.as_bytes().chunks(MAX_COOKIE_CHUNK).enumerate() {
            session.cookies.push(StoredCookie {
                name: format!("{}.{}", base_name, idx),
                value: String::from_utf8_lossy(chunk).into_owned(),
                domain: domain.clone(),
                path: Some("/".to_string()),
                expires_at: cookie_expires_at,
                http_only: false,
                secure: true,
                same_site: Some("lax".to_string()),
            });
        }
    }
    session.raw_cookie = None;
}

async fn cdp_command(ws_url: &str, method: &str) -> Result<Value, String> {
    let url = url::Url::parse(ws_url).map_err(|err| format!("WebSocket CDP inválido: {}", err))?;
    let host = url
        .host_str()
        .ok_or_else(|| "WebSocket CDP sem host".to_string())?;
    let port = url
        .port_or_known_default()
        .ok_or_else(|| "WebSocket CDP sem porta".to_string())?;
    let path = if let Some(query) = url.query() {
        format!("{}?{}", url.path(), query)
    } else {
        url.path().to_string()
    };

    let mut stream = TcpStream::connect((host, port))
        .await
        .map_err(|err| format!("Não foi possível conectar ao CDP: {}", err))?;
    let request = format!(
        "GET {} HTTP/1.1\r\nHost: {}:{}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n",
        path, host, port
    );
    stream
        .write_all(request.as_bytes())
        .await
        .map_err(|err| format!("Handshake CDP falhou: {}", err))?;
    read_http_upgrade(&mut stream).await?;

    let payload = json!({ "id": 1, "method": method }).to_string();
    write_ws_text(&mut stream, &payload).await?;

    loop {
        let Some(message) = read_ws_text(&mut stream).await? else {
            continue;
        };
        let value = serde_json::from_str::<Value>(&message)
            .map_err(|err| format!("JSON CDP inválido: {}", err))?;
        if value.get("id").and_then(Value::as_i64) == Some(1) {
            if let Some(error) = value.get("error") {
                return Err(format!("CDP retornou erro: {}", error));
            }
            return Ok(value);
        }
    }
}

async fn read_http_upgrade(stream: &mut TcpStream) -> Result<(), String> {
    let mut buffer = Vec::new();
    let mut chunk = [0_u8; 512];
    loop {
        let read = stream
            .read(&mut chunk)
            .await
            .map_err(|err| format!("Falha lendo handshake CDP: {}", err))?;
        if read == 0 {
            return Err("CDP fechou conexão durante handshake".to_string());
        }
        buffer.extend_from_slice(&chunk[..read]);
        if buffer.windows(4).any(|window| window == b"\r\n\r\n") {
            break;
        }
        if buffer.len() > 8192 {
            return Err("Handshake CDP muito grande".to_string());
        }
    }
    let response = String::from_utf8_lossy(&buffer);
    if !response.starts_with("HTTP/1.1 101") && !response.starts_with("HTTP/1.0 101") {
        return Err(format!(
            "CDP recusou WebSocket: {}",
            response.lines().next().unwrap_or("sem status")
        ));
    }
    Ok(())
}

async fn write_ws_text(stream: &mut TcpStream, text: &str) -> Result<(), String> {
    let payload = text.as_bytes();
    let mut frame = Vec::new();
    frame.push(0x81);
    if payload.len() <= 125 {
        frame.push(0x80 | payload.len() as u8);
    } else if payload.len() <= u16::MAX as usize {
        frame.push(0x80 | 126);
        frame.extend_from_slice(&(payload.len() as u16).to_be_bytes());
    } else {
        frame.push(0x80 | 127);
        frame.extend_from_slice(&(payload.len() as u64).to_be_bytes());
    }

    let mask = [0x12_u8, 0x34, 0x56, 0x78];
    frame.extend_from_slice(&mask);
    for (index, byte) in payload.iter().enumerate() {
        frame.push(byte ^ mask[index % mask.len()]);
    }

    stream
        .write_all(&frame)
        .await
        .map_err(|err| format!("Falha enviando comando CDP: {}", err))
}

async fn read_ws_text(stream: &mut TcpStream) -> Result<Option<String>, String> {
    let mut header = [0_u8; 2];
    stream
        .read_exact(&mut header)
        .await
        .map_err(|err| format!("Falha lendo frame CDP: {}", err))?;

    let opcode = header[0] & 0x0f;
    let masked = header[1] & 0x80 != 0;
    let mut len = (header[1] & 0x7f) as u64;
    if len == 126 {
        let mut extended = [0_u8; 2];
        stream
            .read_exact(&mut extended)
            .await
            .map_err(|err| format!("Falha lendo tamanho CDP: {}", err))?;
        len = u16::from_be_bytes(extended) as u64;
    } else if len == 127 {
        let mut extended = [0_u8; 8];
        stream
            .read_exact(&mut extended)
            .await
            .map_err(|err| format!("Falha lendo tamanho CDP: {}", err))?;
        len = u64::from_be_bytes(extended);
    }

    let mask = if masked {
        let mut mask = [0_u8; 4];
        stream
            .read_exact(&mut mask)
            .await
            .map_err(|err| format!("Falha lendo mascara CDP: {}", err))?;
        Some(mask)
    } else {
        None
    };

    let mut payload = vec![0_u8; len as usize];
    stream
        .read_exact(&mut payload)
        .await
        .map_err(|err| format!("Falha lendo payload CDP: {}", err))?;
    if let Some(mask) = mask {
        for (index, byte) in payload.iter_mut().enumerate() {
            *byte ^= mask[index % mask.len()];
        }
    }

    match opcode {
        0x1 => String::from_utf8(payload)
            .map(Some)
            .map_err(|err| format!("Texto CDP inválido: {}", err)),
        0x8 => Err("CDP fechou a conexão".to_string()),
        0x9 | 0xA => Ok(None),
        _ => Ok(None),
    }
}

#[cfg(test)]
mod mobile_auth_cookie_tests {
    use super::{extract_supabase_tokens_from_cookies, parse_raw_cookie_header};
    use base64::Engine;

    #[test]
    fn extracts_tokens_from_mobile_supabase_cookie() {
        let payload = serde_json::json!({
            "access_token": "access.jwt",
            "refresh_token": "refresh-token",
            "expires_at": 1_900_000_000
        });
        let encoded =
            base64::engine::general_purpose::STANDARD.encode(serde_json::to_vec(&payload).unwrap());
        let raw = format!(
            "sb-example-auth-token=base64-{}; unrelated=value",
            urlencoding::encode(&encoded)
        );

        let cookies = parse_raw_cookie_header(&raw);
        let (access_token, refresh_token, expires_at) =
            extract_supabase_tokens_from_cookies(&cookies);

        assert_eq!(cookies.len(), 2);
        assert_eq!(access_token.as_deref(), Some("access.jwt"));
        assert_eq!(refresh_token.as_deref(), Some("refresh-token"));
        assert_eq!(expires_at, Some(1_900_000_000_000));
    }

    #[test]
    fn reassembles_numbered_mobile_cookie_chunks() {
        let payload = serde_json::json!({
            "access_token": "chunked-access",
            "refresh_token": "chunked-refresh"
        });
        let encoded = format!(
            "base64-{}",
            base64::engine::general_purpose::STANDARD.encode(serde_json::to_vec(&payload).unwrap())
        );
        let split = encoded.len() / 2;
        let raw = format!(
            "sb-example-auth-token.0={}; sb-example-auth-token.1={}",
            &encoded[..split],
            &encoded[split..]
        );

        let cookies = parse_raw_cookie_header(&raw);
        let (access_token, refresh_token, _) = extract_supabase_tokens_from_cookies(&cookies);

        assert_eq!(access_token.as_deref(), Some("chunked-access"));
        assert_eq!(refresh_token.as_deref(), Some("chunked-refresh"));
    }

    #[test]
    fn syncs_supabase_cookie_from_tokens_and_refresh() {
        use super::{extract_jwt_expires_at_ms, sync_supabase_session_cookies};
        use crate::infra::profiles::types::{SourceSession, SourceSessionMetadata};
        use crate::infra::sources::types::{SourceAuthConfig, SourceAuthType};

        let header = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(br#"{"alg":"HS256"}"#);
        let claims = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .encode(br#"{"sub":"u1","exp":1900000000}"#);
        let jwt = format!("{}.{}.sig", header, claims);
        assert_eq!(extract_jwt_expires_at_ms(&jwt), Some(1_900_000_000_000));

        let auth = SourceAuthConfig {
            auth_type: SourceAuthType::Browser,
            login_url: Some("https://anitsu.moe/login/".to_string()),
            renew_url: Some("https://auth.anitsu.moe/auth/v1/token?grant_type=refresh_token".to_string()),
            ..Default::default()
        };
        let mut session = SourceSession {
            profile_id: "default".to_string(),
            source_id: "anitsu".to_string(),
            cookies: Vec::new(),
            raw_cookie: None,
            access_token: Some(jwt.clone()),
            refresh_token: Some("rt-1".to_string()),
            headers: None,
            expires_at: None,
            metadata: SourceSessionMetadata::default(),
        };

        sync_supabase_session_cookies(&mut session, Some(&auth));
        assert!(session.cookies.iter().any(|c| c.name == "sb-auth-auth-token"));
        assert_eq!(
            session.cookies[0].domain.as_deref(),
            Some(".anitsu.moe")
        );

        let (parsed_access, parsed_refresh, parsed_exp) =
            extract_supabase_tokens_from_cookies(&session.cookies);
        assert_eq!(parsed_access.as_deref(), Some(jwt.as_str()));
        assert_eq!(parsed_refresh.as_deref(), Some("rt-1"));
        assert_eq!(parsed_exp, Some(1_900_000_000_000));
    }
}
