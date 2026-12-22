use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio::sync::RwLock;
use tracing::{debug, info, warn};

use crate::infra::profiles::{
    types::{now_ms, SourceSession, SourceSessionMetadata, StoredCookie},
    ProfileManager,
};

use super::quickjs_runtime::QuickJsSourceRuntime;
use super::runtime::{SourceBrowserInspector, SourceRuntime};
use super::types::{
    EpisodeResult, LoadedSource, RuntimeSourceAuthContext, SearchResult, SourceAuthConfig,
    SourceContext, SourceError, SourceErrorCode, SourceInfo, SourceManifest, SourceStatus,
    SourceType, StreamResult,
};

pub(super) mod browser_auth;
use browser_auth::BrowserAuthSession;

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
    local_dir: Option<PathBuf>,
    installed_dir: Option<PathBuf>,
    runtime: Arc<QuickJsSourceRuntime>,
    profiles: ProfileManager,
    db: Option<sqlx::SqlitePool>,
    sources: RwLock<HashMap<String, LoadedSource>>,
    cache: RwLock<HashMap<String, CacheEntry>>,
    cooldowns: RwLock<HashMap<String, SourceCooldown>>,
    auth_browsers: RwLock<HashMap<String, BrowserAuthSession>>,
    cache_ttl: Duration,
}

#[derive(Clone, Debug, Default)]
struct SourceCooldown {
    consecutive_failures: u32,
    cooldown_until: Option<Instant>,
    cooldown_until_ms: Option<i64>,
    last_error: Option<String>,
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
    pub provider: Option<String>,
    pub status: String,
    pub connected: bool,
    pub expires_at: Option<i64>,
    pub last_successful_request: Option<i64>,
    pub renew_failures: u32,
    pub login_url: Option<String>,
    pub renew_url: Option<String>,
    pub test_url: Option<String>,
}

impl SourceManager {
    pub fn with_profiles(profiles: ProfileManager) -> Self {
        Self::with_profiles_and_pool(profiles, None)
    }

    pub fn default_sources_dir() -> PathBuf {
        let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
        let root = resolve_project_root();
        [
            root.join("core/bundled/sources"),
            root.join("bundled/sources"),
            root.join("sources"),
        ]
        .into_iter()
        .find(|path| path.join("index.json").is_file())
        .unwrap_or_else(|| cwd.join("sources"))
    }

    pub fn with_profiles_and_pool(
        profiles: ProfileManager,
        pool: Option<sqlx::SqlitePool>,
    ) -> Self {
        Self::with_profiles_pool_and_paths(profiles, pool, Self::default_sources_dir())
    }

    pub fn with_profiles_pool_and_paths(
        profiles: ProfileManager,
        pool: Option<sqlx::SqlitePool>,
        sources_dir: PathBuf,
    ) -> Self {
        Self::with_profiles_pool_paths_and_browser(profiles, pool, sources_dir, None)
    }

    pub fn with_profiles_pool_paths_and_browser(
        profiles: ProfileManager,
        pool: Option<sqlx::SqlitePool>,
        sources_dir: PathBuf,
        browser_inspector: Option<Arc<dyn SourceBrowserInspector>>,
    ) -> Self {
        Self::with_all_options(profiles, pool, sources_dir, None, None, browser_inspector)
    }

    pub fn with_all_options(
        profiles: ProfileManager,
        pool: Option<sqlx::SqlitePool>,
        sources_dir: PathBuf,
        local_dir: Option<PathBuf>,
        installed_dir: Option<PathBuf>,
        browser_inspector: Option<Arc<dyn SourceBrowserInspector>>,
    ) -> Self {
        let manifest_path = sources_dir.join("index.json");
        let mut allowed_dirs = Vec::new();
        if let Some(ref d) = local_dir {
            allowed_dirs.push(d.clone());
        }
        if let Some(ref d) = installed_dir {
            allowed_dirs.push(d.clone());
        }
        let runtime = QuickJsSourceRuntime::new(sources_dir.clone(), profiles.clone())
            .with_db(pool.clone())
            .with_allowed_dirs(allowed_dirs)
            .with_browser_inspector(browser_inspector);

        Self {
            inner: Arc::new(SourceManagerInner {
                sources_dir,
                manifest_path,
                local_dir,
                installed_dir,
                runtime: Arc::new(runtime),
                profiles,
                db: pool,
                sources: RwLock::new(HashMap::new()),
                cache: RwLock::new(HashMap::new()),
                cooldowns: RwLock::new(HashMap::new()),
                auth_browsers: RwLock::new(HashMap::new()),
                cache_ttl: Duration::from_secs(15 * 60),
            }),
        }
    }

    pub fn runtime(&self) -> Arc<QuickJsSourceRuntime> {
        Arc::clone(&self.inner.runtime)
    }

    pub async fn reload_sources(&self) -> Result<Vec<SourceInfo>, SourceError> {
        let mut entries: Vec<(SourceManifest, PathBuf)> = Vec::new();

        // 1. Bundled index.json (lowest precedence)
        let manifest_path = &self.inner.manifest_path;
        if let Ok(raw) = tokio::fs::read_to_string(manifest_path).await {
            let manifests: Vec<SourceManifest> = serde_json::from_str(raw.trim_start_matches('\u{feff}')).map_err(|err| {
                SourceError::new(
                    SourceErrorCode::ManifestInvalid,
                    format!(
                        "Failed to parse source manifest '{}': {}",
                        manifest_path.display(),
                        err
                    ),
                )
            })?;
            for m in manifests {
                let file = normalize_source_file(&self.inner.sources_dir, &m.file);
                if tokio::fs::metadata(&file).await.is_ok() {
                    upsert_manifest_entry(&mut entries, m, file);
                } else {
                    debug!(source = %m.id, file = %file.display(), "Skipping bundled source whose file was removed");
                }
            }
        } else if self.inner.installed_dir.is_none() && self.inner.local_dir.is_none() {
            let err = tokio::fs::read_to_string(manifest_path).await.err();
            return Err(SourceError::new(
                SourceErrorCode::ManifestInvalid,
                format!(
                    "Failed to read source manifest '{}': {}",
                    manifest_path.display(),
                    err.map(|e| e.to_string()).unwrap_or_default()
                ),
            ));
        }

        // 2. Installed marketplace sources (override bundled)
        if let Some(installed_dir) = &self.inner.installed_dir {
            for (m, file) in scan_source_subfolders(installed_dir).await {
                if tokio::fs::metadata(&file).await.is_ok() {
                    upsert_manifest_entry(&mut entries, m, file);
                }
            }
        }

        // 3. Local dev sources: index.local.json + local_dir subfolders (highest precedence)
        let local_manifest_path = self.inner.sources_dir.join("index.local.json");
        if let Ok(local_raw) = tokio::fs::read_to_string(&local_manifest_path).await {
            match serde_json::from_str::<Vec<SourceManifest>>(local_raw.trim_start_matches('\u{feff}')) {
                Ok(local_manifests) => {
                    for local in local_manifests {
                        let file = normalize_source_file(&self.inner.sources_dir, &local.file);
                        if tokio::fs::metadata(&file).await.is_ok() {
                            upsert_manifest_entry(&mut entries, local, file);
                        } else {
                            debug!(source = %local.id, file = %file.display(), "Skipping local source whose file was removed");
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
        if let Some(local_dir) = &self.inner.local_dir {
            for (m, file) in scan_source_subfolders(local_dir).await {
                if tokio::fs::metadata(&file).await.is_ok() {
                    upsert_manifest_entry(&mut entries, m, file);
                }
            }
        }

        let mut loaded = HashMap::new();
        let mut infos = Vec::new();

        for (manifest, absolute_file) in entries {
            let info = SourceInfo::from_manifest(&manifest, absolute_file.to_string_lossy().into());
            let id = manifest.id.clone();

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
        crate::api::handlers::ws::socket_hub().emit(
            "extensions.sources.changed",
            None,
            json!({ "count": count }),
        );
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
            .call_runtime_with_guard(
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
        self.call_runtime_with_guard(&source, "getAnime", vec![anime], context, timeout)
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
        self.call_runtime_with_guard(&source, "getInfo", vec![result], context, timeout)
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
            .call_runtime_with_guard(&source, "getEpisodes", vec![anime], context, timeout)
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
            .call_runtime_with_guard(&source, "getStreams", vec![episode], context, timeout)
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

    pub async fn get_catalog_trending(
        &self,
        source_id: &str,
        context: SourceContext,
    ) -> Result<Value, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        let context = self.prepare_runtime_context(&source, context).await;
        let timeout = source_runtime_timeout(source.manifest.timeout_ms);
        self.call_runtime_with_guard(&source, "getTrending", Vec::new(), context, timeout)
            .await
    }

    pub async fn get_catalog_season(
        &self,
        source_id: &str,
        season: Value,
        context: SourceContext,
    ) -> Result<Value, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        let context = self.prepare_runtime_context(&source, context).await;
        let timeout = source_runtime_timeout(source.manifest.timeout_ms);
        self.call_runtime_with_guard(&source, "getSeason", vec![season], context, timeout)
            .await
    }

    pub async fn get_catalog_details(
        &self,
        source_id: &str,
        item: Value,
        context: SourceContext,
    ) -> Result<Value, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        let context = self.prepare_runtime_context(&source, context).await;
        let timeout = source_runtime_timeout(source.manifest.timeout_ms);
        self.call_runtime_with_guard(&source, "getDetails", vec![item], context, timeout)
            .await
    }

    pub async fn get_subtitles(
        &self,
        source_id: &str,
        context: SourceContext,
    ) -> Result<Vec<super::types::SubtitleResult>, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        let context = self.prepare_runtime_context(&source, context).await;
        let timeout = source_runtime_timeout(source.manifest.timeout_ms);
        let value = self
            .call_runtime_with_guard(&source, "getSubtitles", Vec::new(), context, timeout)
            .await?;
        let subs: Vec<super::types::SubtitleResult> =
            serde_json::from_value(value).unwrap_or_default();
        Ok(subs)
    }

    pub async fn debrid_check_cached(
        &self,
        source_id: &str,
        hashes: Vec<String>,
        context: SourceContext,
    ) -> Result<Value, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        let context = self.prepare_runtime_context(&source, context).await;
        let timeout = source_runtime_timeout(source.manifest.timeout_ms);
        self.call_runtime_with_guard(
            &source,
            "checkCached",
            vec![json!(hashes)],
            context,
            timeout,
        )
        .await
    }

    pub async fn debrid_resolve_stream(
        &self,
        source_id: &str,
        magnet_or_hash: &str,
        context: SourceContext,
    ) -> Result<Value, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        let context = self.prepare_runtime_context(&source, context).await;
        let timeout = source_runtime_timeout(source.manifest.timeout_ms);
        self.call_runtime_with_guard(
            &source,
            "resolveStream",
            vec![Value::String(magnet_or_hash.to_string())],
            context,
            timeout,
        )
        .await
    }

    pub async fn call_runtime_with_guard(
        &self,
        source: &LoadedSource,
        method: &str,
        args: Vec<Value>,
        context: SourceContext,
        timeout: Duration,
    ) -> Result<Value, SourceError> {
        let source_id = source.manifest.id.clone();
        {
            let guard = self.inner.cooldowns.read().await;
            if let Some(cd) = guard.get(&source_id) {
                if let Some(until) = cd.cooldown_until {
                    if Instant::now() < until {
                        let remaining = until.saturating_duration_since(Instant::now()).as_secs();
                        return Err(SourceError::new(
                            SourceErrorCode::RateLimited,
                            format!("Source '{source_id}' is in cooldown for {remaining}s"),
                        ));
                    }
                }
            }
        }

        let _ = super::quickjs_runtime::take_source_http_429(&source_id);
        let started_at = Instant::now();
        let res = self
            .inner
            .runtime
            .call(source, method, args, context, timeout)
            .await;
        let duration_ms = started_at.elapsed().as_millis() as u64;
        match &res {
            Ok(_) => crate::debug_telemetry::record_profiler(
                "source",
                &source_id,
                method,
                duration_ms,
                "ok",
                None,
            ),
            Err(err) => {
                let status = if err.code == SourceErrorCode::Timeout {
                    "timeout"
                } else {
                    "error"
                };
                crate::debug_telemetry::record_profiler(
                    "source",
                    &source_id,
                    method,
                    duration_ms,
                    status,
                    Some(err.message.clone()),
                );
            }
        }
        let saw_429 = super::quickjs_runtime::take_source_http_429(&source_id);

        let mut guard = self.inner.cooldowns.write().await;
        match &res {
            Ok(_) if !saw_429 => {
                guard.remove(&source_id);
            }
            Ok(_) => {
                let entry = guard.entry(source_id.clone()).or_default();
                entry.consecutive_failures += 1;
                entry.last_error = Some("HTTP 429 rate limit".to_string());
                let secs = (15_u64 * (1_u64 << entry.consecutive_failures.saturating_sub(1).min(5))).min(300);
                entry.cooldown_until = Some(Instant::now() + Duration::from_secs(secs));
                entry.cooldown_until_ms = Some(now_ms() + (secs * 1000) as i64);
            }
            Err(err) => {
                let entry = guard.entry(source_id.clone()).or_default();
                entry.consecutive_failures += 1;
                entry.last_error = Some(err.message.clone());
                let is_429 = saw_429
                    || err.code == SourceErrorCode::RateLimited
                    || err.message.contains("429")
                    || err.message.to_ascii_lowercase().contains("too many requests");
                if is_429 {
                    let secs = (15_u64 * (1_u64 << entry.consecutive_failures.saturating_sub(1).min(5))).min(300);
                    entry.cooldown_until = Some(Instant::now() + Duration::from_secs(secs));
                    entry.cooldown_until_ms = Some(now_ms() + (secs * 1000) as i64);
                } else if entry.consecutive_failures >= 3 {
                    let secs = (10_u64 * (1_u64 << entry.consecutive_failures.saturating_sub(3).min(5))).min(180);
                    entry.cooldown_until = Some(Instant::now() + Duration::from_secs(secs));
                    entry.cooldown_until_ms = Some(now_ms() + (secs * 1000) as i64);
                }
            }
        }
        res
    }

    pub async fn get_source_settings_masked(&self, source_id: &str) -> Result<Value, SourceError> {
        let source = self
            .inner
            .sources
            .read()
            .await
            .get(source_id)
            .cloned()
            .ok_or_else(|| SourceError::not_found(source_id))?;
        let mut stored = HashMap::new();
        if let Some(pool) = &self.inner.db {
            if let Ok(rows) = sqlx::query_as::<_, (String, String, i64)>(
                "SELECT key, value_json, is_secret FROM source_settings WHERE source_id = ?",
            )
            .bind(source_id)
            .fetch_all(pool)
            .await
            {
                for (k, raw, is_secret) in rows {
                    stored.insert(k, (raw, is_secret == 1));
                }
            }
        }
        let mut values = serde_json::Map::new();
        for schema in &source.manifest.settings {
            let entry = stored.get(&schema.key);
            if schema.secret || entry.is_some_and(|(_, s)| *s) {
                let has_value = entry.is_some_and(|(raw, _)| {
                    serde_json::from_str::<Value>(raw)
                        .ok()
                        .and_then(|v| v.as_str().map(|s| !s.trim().is_empty()))
                        .unwrap_or(false)
                });
                values.insert(
                    schema.key.clone(),
                    json!({ "value": Value::Null, "hasValue": has_value, "secret": true }),
                );
            } else {
                let val = entry
                    .and_then(|(raw, _)| serde_json::from_str::<Value>(raw).ok())
                    .or_else(|| schema.default.clone())
                    .unwrap_or(Value::Null);
                values.insert(
                    schema.key.clone(),
                    json!({ "value": val, "hasValue": !val.is_null(), "secret": false }),
                );
            }
        }
        Ok(json!({
            "sourceId": source_id,
            "schema": source.manifest.settings,
            "values": values,
        }))
    }

    pub async fn save_source_settings(
        &self,
        source_id: &str,
        updates: HashMap<String, Value>,
    ) -> Result<Value, SourceError> {
        let source = self
            .inner
            .sources
            .read()
            .await
            .get(source_id)
            .cloned()
            .ok_or_else(|| SourceError::not_found(source_id))?;
        let Some(pool) = &self.inner.db else {
            return Err(SourceError::new(
                SourceErrorCode::RuntimeUnavailable,
                "Database unavailable for source settings",
            ));
        };
        let secret_keys: HashSet<&str> = source
            .manifest
            .settings
            .iter()
            .filter(|s| s.secret)
            .map(|s| s.key.as_str())
            .collect();
        let now = now_ms();
        for (key, value) in updates {
            let is_secret = secret_keys.contains(key.as_str());
            // Keep existing secret untouched if client sends null/empty placeholder
            if is_secret && value.is_null() {
                continue;
            }
            let value_json = serde_json::to_string(&value).unwrap_or_else(|_| "null".to_string());
            sqlx::query(
                "INSERT INTO source_settings (source_id, key, value_json, is_secret, updated_at)
                 VALUES (?, ?, ?, ?, ?)
                 ON CONFLICT(source_id, key) DO UPDATE SET
                    value_json = excluded.value_json,
                    is_secret = excluded.is_secret,
                    updated_at = excluded.updated_at",
            )
            .bind(source_id)
            .bind(&key)
            .bind(&value_json)
            .bind(if is_secret { 1_i64 } else { 0_i64 })
            .bind(now)
            .execute(pool)
            .await
            .map_err(|e| SourceError::new(SourceErrorCode::InvalidJson, e.to_string()))?;
        }
        self.get_source_settings_masked(source_id).await
    }

    pub async fn export_non_secret_source_settings(&self) -> HashMap<String, HashMap<String, Value>> {
        let mut out: HashMap<String, HashMap<String, Value>> = HashMap::new();
        let Some(pool) = &self.inner.db else {
            return out;
        };
        let sources = self.inner.sources.read().await;
        if let Ok(rows) = sqlx::query_as::<_, (String, String, String, i64)>(
            "SELECT source_id, key, value_json, is_secret FROM source_settings WHERE is_secret = 0",
        )
        .fetch_all(pool)
        .await
        {
            for (source_id, key, raw, _) in rows {
                let schema_secret = sources.get(&source_id).is_some_and(|src| {
                    src.manifest
                        .settings
                        .iter()
                        .any(|s| s.key == key && s.secret)
                });
                if schema_secret {
                    continue;
                }
                if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                    out.entry(source_id).or_default().insert(key, val);
                }
            }
        }
        out
    }

    pub async fn healthcheck_source(&self, source_id: &str) -> Result<Value, SourceError> {
        let source = self
            .inner
            .sources
            .read()
            .await
            .get(source_id)
            .cloned()
            .ok_or_else(|| SourceError::not_found(source_id))?;
        let cooldown_until_ms = self
            .inner
            .cooldowns
            .read()
            .await
            .get(source_id)
            .and_then(|c| c.cooldown_until_ms);

        let target_url = source
            .manifest
            .endpoints
            .iter()
            .find(|u| u.starts_with("http://") || u.starts_with("https://"))
            .cloned();

        let started = Instant::now();
        if let Some(url) = target_url {
            let client = reqwest::Client::builder()
                .timeout(Duration::from_secs(8))
                .user_agent(super::quickjs_runtime::DEFAULT_USER_AGENT)
                .build()
                .map_err(|e| SourceError::new(SourceErrorCode::RuntimeUnavailable, e.to_string()))?;
            match client.get(&url).send().await {
                Ok(resp) => {
                    let latency_ms = started.elapsed().as_millis() as u64;
                    let status = resp.status().as_u16();
                    let is_cf_server = resp
                        .headers()
                        .get("server")
                        .and_then(|v| v.to_str().ok())
                        .is_some_and(|s| s.to_ascii_lowercase().contains("cloudflare"));
                    let has_cf_ray = resp.headers().contains_key("cf-ray");
                    let body = resp.text().await.unwrap_or_default();
                    let body_lower = body.to_ascii_lowercase();
                    let cf_challenge = (matches!(status, 403 | 503) && (is_cf_server || has_cf_ray))
                        || body_lower.contains("just a moment...")
                        || body_lower.contains("cf-challenge")
                        || body_lower.contains("turnstile");
                    let ok = (200..400).contains(&status) && !cf_challenge;
                    let suggestion = if cf_challenge {
                        Some("Cloudflare challenge detected; consider enabling [browser] and using waluna.browser.fetch().")
                    } else if status == 429 {
                        Some("Rate limit detected (HTTP 429); cooldown applied.")
                    } else {
                        None
                    };
                    return Ok(json!({
                        "ok": ok,
                        "sourceId": source_id,
                        "url": url,
                        "status": status,
                        "latencyMs": latency_ms,
                        "cloudflareDetected": cf_challenge,
                        "suggestion": suggestion,
                        "cooldownUntilMs": cooldown_until_ms,
                    }));
                }
                Err(err) => {
                    return Ok(json!({
                        "ok": false,
                        "sourceId": source_id,
                        "url": url,
                        "status": Value::Null,
                        "latencyMs": started.elapsed().as_millis() as u64,
                        "cloudflareDetected": false,
                        "error": err.to_string(),
                        "cooldownUntilMs": cooldown_until_ms,
                    }));
                }
            }
        }

        // Offline / no HTTP endpoint: probe search("test")
        let ctx = self
            .prepare_runtime_context(&source, SourceContext::default())
            .await;
        match self
            .inner
            .runtime
            .call(
                &source,
                "search",
                vec![Value::String("demo".to_string())],
                ctx,
                Duration::from_secs(5),
            )
            .await
        {
            Ok(_) => Ok(json!({
                "ok": true,
                "sourceId": source_id,
                "status": 200,
                "latencyMs": started.elapsed().as_millis() as u64,
                "cloudflareDetected": false,
                "cooldownUntilMs": cooldown_until_ms,
            })),
            Err(err) => Ok(json!({
                "ok": false,
                "sourceId": source_id,
                "status": Value::Null,
                "latencyMs": started.elapsed().as_millis() as u64,
                "cloudflareDetected": false,
                "error": err.message,
                "cooldownUntilMs": cooldown_until_ms,
            })),
        }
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
            settings: source.settings.clone(),
            platforms: source.platforms.clone(),
            nsfw: source.nsfw,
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
                "catalog": all_sources.iter().filter(|s| s.source_type == SourceType::Catalog).count(),
                "subtitles": all_sources.iter().filter(|s| s.source_type == SourceType::Subtitles).count(),
                "debrid": all_sources.iter().filter(|s| s.source_type == SourceType::Debrid).count(),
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
                provider: effective_auth
                    .and_then(|auth| auth.desktop.as_ref())
                    .and_then(|desktop| desktop.supabase_pkce.as_ref())
                    .and_then(|desktop| url::Url::parse(&desktop.authorization_url).ok())
                    .and_then(|url| url.query_pairs().find(|(key, _)| key == "provider")
                        .map(|(_, value)| value.into_owned())),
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
                if has_sources_dir(&dir) {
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
        if has_sources_dir(&dir) {
            return dir;
        }
        if !dir.pop() {
            break;
        }
    }
    // Env var fallback
    if let Ok(root) = std::env::var("WALUNA_ROOT") {
        let p = PathBuf::from(root);
        if has_sources_dir(&p) {
            return p;
        }
    }
    cwd
}

fn has_sources_dir(root: &Path) -> bool {
    ["core/bundled/sources/index.json", "bundled/sources/index.json", "sources/index.json"]
        .iter().any(|relative| root.join(relative).is_file())
}

fn normalize_source_file(sources_dir: &Path, file: &str) -> PathBuf {
    let path = PathBuf::from(file);
    if path.is_absolute() {
        path
    } else {
        sources_dir.join(path)
    }
}

fn upsert_manifest_entry(
    entries: &mut Vec<(SourceManifest, PathBuf)>,
    manifest: SourceManifest,
    file: PathBuf,
) {
    if let Some(existing) = entries.iter_mut().find(|(m, _)| m.id == manifest.id) {
        *existing = (manifest, file);
    } else {
        entries.push((manifest, file));
    }
}

async fn scan_source_subfolders(dir: &Path) -> Vec<(SourceManifest, PathBuf)> {
    let mut out = Vec::new();
    let Ok(mut rd) = tokio::fs::read_dir(dir).await else {
        return out;
    };
    while let Ok(Some(entry)) = rd.next_entry().await {
        let sub = entry.path();
        if !sub.is_dir() {
            continue;
        }
        let manifest_path = sub.join("source.json");
        let Ok(raw) = tokio::fs::read_to_string(&manifest_path).await else {
            continue;
        };
        match serde_json::from_str::<SourceManifest>(raw.trim_start_matches('\u{feff}')) {
            Ok(manifest) => {
                let file = normalize_source_file(&sub, &manifest.file);
                if tokio::fs::metadata(&file).await.is_ok() {
                    out.push((manifest, file));
                }
            }
            Err(err) => {
                warn!(
                    file = %manifest_path.display(),
                    error = %err,
                    "Failed to parse source.json"
                );
            }
        }
    }
    out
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
        a.season
            .unwrap_or(0)
            .cmp(&b.season.unwrap_or(0))
            .then_with(|| {
                a.number
                    .partial_cmp(&b.number)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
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
            desktop: None,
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

    #[test]
    fn normalize_episode_results_sorts_by_season_then_number() {
        let input = serde_json::json!([
            { "id": "s2e1", "season": 2, "number": 1, "title": "S2E1" },
            { "id": "s1e2", "season": 1, "number": 2, "title": "S1E2" },
            { "id": "s1e1", "season": 1, "number": 1, "title": "S1E1" },
            { "id": "s2e2", "season": 2, "number": 2, "title": "S2E2" }
        ]);
        let sorted = super::normalize_episode_results(input);
        let ids: Vec<&str> = sorted.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, vec!["s1e1", "s1e2", "s2e1", "s2e2"]);
    }

    #[tokio::test]
    async fn reload_sources_skips_deleted_local_files_and_keeps_installed_copy() {
        let nanos = chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0);
        let root = std::env::temp_dir().join(format!("waluna-src-reload-{nanos}"));
        let bundled = root.join("bundled");
        let installed = root.join("installed");
        std::fs::create_dir_all(&bundled).unwrap();
        std::fs::create_dir_all(installed.join("demo")).unwrap();

        let manifest_entry = serde_json::json!([{
            "id": "demo",
            "name": "Demo Bundled",
            "version": "1.0.0",
            "file": "./demo.js",
            "description": "bundled",
            "sourceType": "anime",
            "enabled": true,
            "priority": 10
        }]);
        std::fs::write(bundled.join("index.json"), manifest_entry.to_string()).unwrap();
        std::fs::write(bundled.join("demo.js"), "export default { id: 'demo' };").unwrap();

        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .connect("sqlite::memory:")
            .await
            .unwrap();
        let profiles = crate::infra::profiles::ProfileManager::new_with_pool(pool);
        let manager = super::SourceManager::with_all_options(
            profiles,
            None,
            bundled.clone(),
            None,
            Some(installed.clone()),
            None,
        );

        let initial = manager.reload_sources().await.unwrap();
        assert_eq!(initial.len(), 1);
        assert_eq!(initial[0].name, "Demo Bundled");

        // Deleting bundled demo.js removes it completely on reload.
        std::fs::remove_file(bundled.join("demo.js")).unwrap();
        let after_delete = manager.reload_sources().await.unwrap();
        assert!(after_delete.is_empty());

        // Installing from marketplace works without being shadowed by the deleted bundled entry.
        let installed_manifest = serde_json::json!({
            "id": "demo",
            "name": "Demo Marketplace",
            "version": "1.0.1",
            "file": "./demo.js",
            "description": "installed",
            "sourceType": "anime",
            "enabled": true,
            "priority": 10
        });
        std::fs::write(
            installed.join("demo").join("source.json"),
            installed_manifest.to_string(),
        )
        .unwrap();
        std::fs::write(
            installed.join("demo").join("demo.js"),
            "export default { id: 'demo' };",
        )
        .unwrap();

        let after_install = manager.reload_sources().await.unwrap();
        assert_eq!(after_install.len(), 1);
        assert_eq!(after_install[0].name, "Demo Marketplace");

        let _ = std::fs::remove_dir_all(&root);
    }
}
