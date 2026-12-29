use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::SqlitePool;

const CACHE_TTL_SECS: i64 = 14 * 24 * 60 * 60;
const DEFAULT_BASE_URL: &str = "https://api.ani.zip/mappings";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdResolveQuery {
    #[serde(default, alias = "anilist_id")]
    pub anilist_id: Option<i64>,
    #[serde(default, alias = "mal_id")]
    pub mal_id: Option<i64>,
    #[serde(default, alias = "tmdb_id")]
    pub tmdb_id: Option<i64>,
    #[serde(default, alias = "anidb_id")]
    pub anidb_id: Option<i64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedIds {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anilist_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mal_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tmdb_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anidb_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tvdb_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kitsu_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub imdb_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub media_type: Option<String>,
    pub source: String,
}

impl IdResolveQuery {
    pub fn has_any(&self) -> bool {
        self.anilist_id.is_some()
            || self.mal_id.is_some()
            || self.tmdb_id.is_some()
            || self.anidb_id.is_some()
    }

    pub fn cache_key(&self) -> Option<String> {
        if let Some(id) = self.anilist_id {
            return Some(format!("anilist:{id}"));
        }
        if let Some(id) = self.mal_id {
            return Some(format!("mal:{id}"));
        }
        if let Some(id) = self.tmdb_id {
            return Some(format!("tmdb:{id}"));
        }
        self.anidb_id.map(|id| format!("anidb:{id}"))
    }
}

pub async fn seed_id_mapping_cache(pool: &SqlitePool, resolved: &ResolvedIds) -> Result<(), String> {
    let now = Utc::now().timestamp();
    let payload_json =
        serde_json::to_string(resolved).map_err(|e| format!("failed to serialize ids: {e}"))?;
    let mut keys = Vec::new();
    if let Some(id) = resolved.anilist_id {
        keys.push(format!("anilist:{id}"));
    }
    if let Some(id) = resolved.mal_id {
        keys.push(format!("mal:{id}"));
    }
    if let Some(id) = resolved.tmdb_id {
        keys.push(format!("tmdb:{id}"));
    }
    if let Some(id) = resolved.anidb_id {
        keys.push(format!("anidb:{id}"));
    }
    for key in keys {
        sqlx::query(
            "INSERT INTO id_mappings_cache (cache_key, anilist_id, mal_id, tmdb_id, anidb_id, payload_json, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(cache_key) DO UPDATE SET
                anilist_id = excluded.anilist_id,
                mal_id = excluded.mal_id,
                tmdb_id = excluded.tmdb_id,
                anidb_id = excluded.anidb_id,
                payload_json = excluded.payload_json,
                updated_at = excluded.updated_at",
        )
        .bind(&key)
        .bind(resolved.anilist_id)
        .bind(resolved.mal_id)
        .bind(resolved.tmdb_id)
        .bind(resolved.anidb_id)
        .bind(&payload_json)
        .bind(now)
        .execute(pool)
        .await
        .map_err(|e| format!("failed to cache id mapping: {e}"))?;
    }
    Ok(())
}

async fn lookup_cache(pool: &SqlitePool, query: &IdResolveQuery) -> Option<ResolvedIds> {
    let now = Utc::now().timestamp();
    let min_updated = now - CACHE_TTL_SECS;
    let row: Option<(String,)> = if let Some(id) = query.anilist_id {
        sqlx::query_as("SELECT payload_json FROM id_mappings_cache WHERE anilist_id = ? AND updated_at >= ? LIMIT 1")
            .bind(id)
            .bind(min_updated)
            .fetch_optional(pool)
            .await
            .ok()
            .flatten()
    } else if let Some(id) = query.mal_id {
        sqlx::query_as("SELECT payload_json FROM id_mappings_cache WHERE mal_id = ? AND updated_at >= ? LIMIT 1")
            .bind(id)
            .bind(min_updated)
            .fetch_optional(pool)
            .await
            .ok()
            .flatten()
    } else if let Some(id) = query.tmdb_id {
        sqlx::query_as("SELECT payload_json FROM id_mappings_cache WHERE tmdb_id = ? AND updated_at >= ? LIMIT 1")
            .bind(id)
            .bind(min_updated)
            .fetch_optional(pool)
            .await
            .ok()
            .flatten()
    } else if let Some(id) = query.anidb_id {
        sqlx::query_as("SELECT payload_json FROM id_mappings_cache WHERE anidb_id = ? AND updated_at >= ? LIMIT 1")
            .bind(id)
            .bind(min_updated)
            .fetch_optional(pool)
            .await
            .ok()
            .flatten()
    } else {
        None
    };

    row.and_then(|(payload,)| serde_json::from_str::<ResolvedIds>(&payload).ok())
        .map(|mut ids| {
            ids.source = "cache".to_string();
            ids
        })
}

pub async fn resolve_ids(
    pool: Option<&SqlitePool>,
    query: IdResolveQuery,
) -> Result<ResolvedIds, String> {
    if !query.has_any() {
        return Err("waluna.ids.resolve requires at least one id (anilistId, malId, tmdbId, anidbId)".to_string());
    }
    if let Some(pool) = pool {
        if let Some(cached) = lookup_cache(pool, &query).await {
            return Ok(cached);
        }
    }

    let base_url = std::env::var("WALUNA_ID_RESOLVER_BASE_URL")
        .ok()
        .map(|v| v.trim().trim_end_matches('/').to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| DEFAULT_BASE_URL.to_string());

    let param = if let Some(id) = query.anilist_id {
        format!("anilist_id={id}")
    } else if let Some(id) = query.mal_id {
        format!("mal_id={id}")
    } else if let Some(id) = query.tmdb_id {
        format!("themoviedb_id={id}")
    } else if let Some(id) = query.anidb_id {
        format!("anidb_id={id}")
    } else {
        return Err("missing id".to_string());
    };

    let cb_permit = crate::infra::external::circuit_breaker::circuit_breakers()
        .id_mapping
        .try_acquire()
        .map_err(|retry_in| format!("id_mapping circuit breaker open (retry in {retry_in}s)"))?;

    let url = format!("{base_url}?{param}");
    let client = reqwest::Client::builder()
        .timeout(crate::infra::external::circuit_breaker::PROVIDER_REQUEST_TIMEOUT)
        .build()
        .map_err(|e| format!("failed to build http client: {e}"))?;

    let resp = match client
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
    {
        Ok(resp) => resp,
        Err(e) => {
            cb_permit.record_failure(e.to_string(), None);
            return Err(format!("id resolver request failed: {e}"));
        }
    };

    if !resp.status().is_success() {
        let status = resp.status();
        cb_permit.record_status(status, resp.headers());
        return Err(format!("id resolver returned HTTP {}", status.as_u16()));
    }
    let body: Value = match resp.json().await {
        Ok(body) => body,
        Err(e) => {
            cb_permit.record_failure(e.to_string(), None);
            return Err(format!("invalid id resolver json: {e}"));
        }
    };
    cb_permit.record_success();

    let mappings = body.get("mappings").unwrap_or(&body);
    let resolved = ResolvedIds {
        anilist_id: opt_i64(mappings, &["anilist_id", "anilistId"]).or(query.anilist_id),
        mal_id: opt_i64(mappings, &["mal_id", "malId"]).or(query.mal_id),
        tmdb_id: opt_i64(mappings, &["themoviedb_id", "tmdb_id", "tmdbId"]).or(query.tmdb_id),
        anidb_id: opt_i64(mappings, &["anidb_id", "anidbId"]).or(query.anidb_id),
        tvdb_id: opt_i64(mappings, &["thetvdb_id", "tvdb_id", "tvdbId"]),
        kitsu_id: opt_i64(mappings, &["kitsu_id", "kitsuId"]),
        imdb_id: mappings
            .get("imdb_id")
            .or_else(|| mappings.get("imdbId"))
            .and_then(Value::as_str)
            .map(ToString::to_string),
        media_type: mappings
            .get("type")
            .and_then(Value::as_str)
            .map(ToString::to_string),
        source: "ani.zip".to_string(),
    };

    if let Some(pool) = pool {
        let _ = seed_id_mapping_cache(pool, &resolved).await;
    }
    Ok(resolved)
}

fn opt_i64(value: &Value, keys: &[&str]) -> Option<i64> {
    keys.iter().find_map(|k| {
        value.get(*k).and_then(|v| {
            v.as_i64()
                .or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
        })
    })
}

pub fn resolve_ids_blocking(
    pool: Option<&SqlitePool>,
    query: IdResolveQuery,
) -> Result<ResolvedIds, String> {
    if let Ok(handle) = tokio::runtime::Handle::try_current() {
        tokio::task::block_in_place(|| handle.block_on(resolve_ids(pool, query)))
    } else {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(|e| format!("failed to build runtime for id resolver: {e}"))?;
        rt.block_on(resolve_ids(pool, query))
    }
}
