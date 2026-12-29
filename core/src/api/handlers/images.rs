use axum::{
    body::Body,
    extract::Query,
    http::{
        header::{
            CACHE_CONTROL, CONTENT_LENGTH, CONTENT_SECURITY_POLICY, CONTENT_TYPE, ETAG,
            IF_NONE_MATCH, X_CONTENT_TYPE_OPTIONS,
        },
        HeaderMap, HeaderValue, Response, StatusCode,
    },
};
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tokio_util::io::ReaderStream;
use tracing::warn;

use crate::{
    config::AppConfig,
    db,
    error::{AppError, AppResult},
    infra::{
        external::provider_guard::{
            acquire_permit, backoff_remaining, default_backoff_for_status, log_cache, mark_backoff,
            request_lock, retry_after,
        },
        image_cache::{
            fetch_image_following_safe_redirects, image_cache_root, legacy_proxy_cache_dir,
            lookup_record_in_pool, safe_image_file_path, sniff_safe_image_content_type,
            store_image_bytes_in_pool, touch_last_accessed_in_pool, url_sha256, validate_image_url,
            verify_image_host_public, ImageCacheRecord, IMAGE_MAX_BYTES,
        },
    },
};

const IMAGE_PROVIDER: &str = "image_proxy";
const IMAGE_NEGATIVE_CACHE_TTL: ChronoDuration = ChronoDuration::minutes(15);
const IMAGE_BROWSER_MAX_AGE_SECS: u64 = 30 * 24 * 60 * 60;
const IMAGE_MAX_CONCURRENT: usize = 4;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageProxyQuery {
    pub url: String,
    #[serde(default, alias = "anilist_id")]
    pub anilist_id: Option<i64>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImageNegativeCacheMeta {
    source_url: String,
    status: u16,
    stored_at: DateTime<Utc>,
}

pub async fn proxy_image(
    headers: HeaderMap,
    Query(query): Query<ImageProxyQuery>,
) -> AppResult<Response<Body>> {
    let source_url = validate_image_url(&query.url)?;
    let url_hash = url_sha256(source_url.as_str());
    let root = image_cache_root();
    let negative_path = root.join(format!("{url_hash}.negative.json"));

    // 1. Fast 100% local disk hit via SQLite image_cache index (no DNS/network needed!)
    if let Some(pool) = db::get_global_pool() {
        if let Some(record) = lookup_record_in_pool(pool, &url_hash).await {
            let file_path = PathBuf::from(&record.file_path);
            if tokio::fs::try_exists(&file_path).await.unwrap_or(false) {
                touch_last_accessed_in_pool(pool, &url_hash).await;
                log_cache(IMAGE_PROVIDER, &url_hash, "disk_hit");
                return serve_disk_record(&headers, &record, &file_path).await;
            }
        }
    }

    // Check legacy proxy disk path on upgrade
    if let Some(resp) = serve_legacy_disk(&headers, &url_hash).await? {
        log_cache(IMAGE_PROVIDER, &url_hash, "legacy_disk_hit");
        return Ok(resp);
    }

    if let Some(status) = read_negative_cache(&negative_path).await {
        log_cache(IMAGE_PROVIDER, &url_hash, "negative_hit");
        return Err(image_not_found_error(status));
    }

    // Coalesce concurrent downloads for the same URL
    let lock = request_lock(format!("{IMAGE_PROVIDER}:{url_hash}")).await;
    let _guard = lock.lock().await;

    if let Some(pool) = db::get_global_pool() {
        if let Some(record) = lookup_record_in_pool(pool, &url_hash).await {
            let file_path = PathBuf::from(&record.file_path);
            if tokio::fs::try_exists(&file_path).await.unwrap_or(false) {
                touch_last_accessed_in_pool(pool, &url_hash).await;
                log_cache(IMAGE_PROVIDER, &url_hash, "disk_hit_after_wait");
                return serve_disk_record(&headers, &record, &file_path).await;
            }
        }
    }

    verify_image_host_public(&source_url).await?;
    let host_key = source_url
        .host_str()
        .unwrap_or("unknown")
        .to_ascii_lowercase();
    let backoff_key = format!("{IMAGE_PROVIDER}:{host_key}");

    if let Some(remaining) = backoff_remaining(&backoff_key).await {
        if let Some(resp) = serve_any_disk_fallback(&headers, &url_hash).await? {
            log_cache(IMAGE_PROVIDER, &url_hash, "stale_provider_backoff");
            return Ok(resp);
        }
        warn!(
            provider = %backoff_key,
            ?remaining,
            "Image provider backoff active and no cached file available"
        );
        return Err(AppError::ExternalApi(
            "Image provider temporarily unavailable".into(),
        ));
    }

    let _permit = acquire_permit(IMAGE_PROVIDER, IMAGE_MAX_CONCURRENT).await;
    tokio::fs::create_dir_all(&root).await.map_err(|err| {
        AppError::ExternalApi(format!("Failed to create image cache directory: {err}"))
    })?;

    let response = match fetch_image_following_safe_redirects(source_url.clone()).await {
        Ok(resp) => resp,
        Err(err) => {
            if let Some(resp) = serve_any_disk_fallback(&headers, &url_hash).await? {
                log_cache(IMAGE_PROVIDER, &url_hash, "stale_network_error");
                return Ok(resp);
            }
            return Err(err);
        }
    };

    let status = response.status();
    if !status.is_success() {
        let should_backoff = status.as_u16() == 429 || status.is_server_error();
        if should_backoff {
            let backoff = retry_after(response.headers())
                .unwrap_or_else(|| default_backoff_for_status(status));
            mark_backoff(&backoff_key, backoff, &format!("HTTP {status}")).await;
        }
        if let Some(resp) = serve_any_disk_fallback(&headers, &url_hash).await? {
            log_cache(IMAGE_PROVIDER, &url_hash, "stale_http_error");
            return Ok(resp);
        }
        if matches!(status, StatusCode::NOT_FOUND | StatusCode::GONE) {
            write_negative_cache(&negative_path, source_url.as_str(), status.as_u16()).await;
            return Err(image_not_found_error(status.as_u16()));
        }
        return Err(AppError::ExternalApi(format!(
            "Image fetch failed with HTTP {status}"
        )));
    }

    if let Some(content_length) = response.content_length() {
        if content_length > IMAGE_MAX_BYTES {
            return Err(AppError::ExternalApi(format!(
                "Image is too large: {content_length} bytes"
            )));
        }
    }

    let response_content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(ToOwned::to_owned);

    if response_content_type
        .as_deref()
        .is_some_and(|value| !value.trim().to_ascii_lowercase().starts_with("image/"))
    {
        return Err(AppError::ExternalApi(
            "Image provider returned non-image content".into(),
        ));
    }

    let mut buffer = Vec::new();
    let mut body = response.bytes_stream();
    while let Some(chunk) = body.next().await {
        let chunk = chunk?;
        if buffer.len().saturating_add(chunk.len()) as u64 > IMAGE_MAX_BYTES {
            return Err(AppError::ExternalApi(format!(
                "Image is too large: more than {IMAGE_MAX_BYTES} bytes"
            )));
        }
        buffer.extend_from_slice(&chunk);
    }
    if buffer.is_empty() {
        return Err(AppError::ExternalApi("Image response was empty".into()));
    }

    let safe_ct = sniff_safe_image_content_type(&buffer, response_content_type.as_deref())
        .ok_or_else(|| {
            AppError::ExternalApi("Image content failed safe image signature check".into())
        })?;

    let max_temp_bytes = AppConfig::active()
        .cache
        .image_cache_max_mb
        .saturating_mul(1024 * 1024);

    let record = if let Some(pool) = db::get_global_pool() {
        store_image_bytes_in_pool(
            pool,
            &root,
            source_url.as_str(),
            &buffer,
            safe_ct,
            query.anilist_id,
            false,
            max_temp_bytes,
        )
        .await?
    } else {
        // Fallback if DB pool is not yet initialized (e.g. isolated handler test)
        let file_path = safe_image_file_path(&root, &url_hash)?;
        tokio::fs::write(&file_path, &buffer)
            .await
            .map_err(|err| AppError::ExternalApi(format!("Failed to write image: {err}")))?;
        let now = Utc::now().timestamp();
        ImageCacheRecord {
            url_hash: url_hash.clone(),
            url: source_url.to_string(),
            file_path: file_path.to_string_lossy().to_string(),
            content_type: safe_ct.to_string(),
            size_bytes: buffer.len() as u64,
            anilist_id: query.anilist_id,
            pinned: false,
            fetched_at: now,
            last_accessed_at: now,
        }
    };

    let _ = tokio::fs::remove_file(&negative_path).await;
    log_cache(IMAGE_PROVIDER, &url_hash, "miss_fetched");
    let file_path = PathBuf::from(&record.file_path);
    serve_disk_record(&headers, &record, &file_path).await
}

async fn serve_any_disk_fallback(
    headers: &HeaderMap,
    url_hash: &str,
) -> AppResult<Option<Response<Body>>> {
    if let Some(pool) = db::get_global_pool() {
        if let Some(record) = lookup_record_in_pool(pool, url_hash).await {
            let file_path = PathBuf::from(&record.file_path);
            if tokio::fs::try_exists(&file_path).await.unwrap_or(false) {
                touch_last_accessed_in_pool(pool, url_hash).await;
                return serve_disk_record(headers, &record, &file_path).await.map(Some);
            }
        }
    }
    serve_legacy_disk(headers, url_hash).await
}

async fn serve_legacy_disk(
    headers: &HeaderMap,
    url_hash: &str,
) -> AppResult<Option<Response<Body>>> {
    let legacy_dir = legacy_proxy_cache_dir();
    let body_path = legacy_dir.join(url_hash);
    if !tokio::fs::try_exists(&body_path).await.unwrap_or(false) {
        return Ok(None);
    }
    let meta = tokio::fs::metadata(&body_path).await.ok();
    let size_bytes = meta.map(|m| m.len()).unwrap_or(0);
    if size_bytes == 0 {
        return Ok(None);
    }
    let record = ImageCacheRecord {
        url_hash: url_hash.to_string(),
        url: String::new(),
        file_path: body_path.to_string_lossy().to_string(),
        content_type: "image/jpeg".to_string(),
        size_bytes,
        anilist_id: None,
        pinned: false,
        fetched_at: Utc::now().timestamp(),
        last_accessed_at: Utc::now().timestamp(),
    };
    serve_disk_record(headers, &record, &body_path).await.map(Some)
}

async fn serve_disk_record(
    headers: &HeaderMap,
    record: &ImageCacheRecord,
    file_path: &PathBuf,
) -> AppResult<Response<Body>> {
    let if_none_match = headers.get(IF_NONE_MATCH);
    if is_not_modified(if_none_match, &record.url_hash) {
        return build_image_response(Body::empty(), record, true);
    }

    let file = tokio::fs::File::open(file_path)
        .await
        .map_err(|err| AppError::ExternalApi(format!("Failed to open image cache: {err}")))?;
    build_image_response(Body::from_stream(ReaderStream::new(file)), record, false)
}

fn build_image_response(
    body: Body,
    record: &ImageCacheRecord,
    not_modified: bool,
) -> AppResult<Response<Body>> {
    let mut response = Response::new(if not_modified { Body::empty() } else { body });
    if not_modified {
        *response.status_mut() = StatusCode::NOT_MODIFIED;
    }
    let headers = response.headers_mut();
    headers.insert(
        CACHE_CONTROL,
        HeaderValue::from_str(&format!(
            "public, max-age={IMAGE_BROWSER_MAX_AGE_SECS}, immutable"
        ))
        .map_err(|err| AppError::ExternalApi(format!("Invalid cache header: {err}")))?,
    );
    headers.insert(
        ETAG,
        HeaderValue::from_str(&format!("\"{}\"", record.url_hash))
            .map_err(|err| AppError::ExternalApi(format!("Invalid etag header: {err}")))?,
    );
    headers.insert(
        CONTENT_TYPE,
        HeaderValue::from_str(&record.content_type)
            .map_err(|err| AppError::ExternalApi(format!("Invalid content type header: {err}")))?,
    );
    headers.insert(
        CONTENT_LENGTH,
        HeaderValue::from_str(&record.size_bytes.to_string())
            .map_err(|err| AppError::ExternalApi(format!("Invalid content length: {err}")))?,
    );
    headers.insert(
        X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    if record.content_type.eq_ignore_ascii_case("image/svg+xml") {
        headers.insert(
            CONTENT_SECURITY_POLICY,
            HeaderValue::from_static("sandbox; default-src 'none'"),
        );
    }
    Ok(response)
}

async fn read_negative_cache(path: &PathBuf) -> Option<u16> {
    let bytes = tokio::fs::read(path).await.ok()?;
    let meta = serde_json::from_slice::<ImageNegativeCacheMeta>(&bytes).ok()?;
    if negative_cache_is_fresh(&meta, Utc::now()) {
        return Some(meta.status);
    }
    let _ = tokio::fs::remove_file(path).await;
    None
}

fn negative_cache_is_fresh(meta: &ImageNegativeCacheMeta, now: DateTime<Utc>) -> bool {
    now - meta.stored_at <= IMAGE_NEGATIVE_CACHE_TTL
}

async fn write_negative_cache(path: &PathBuf, source_url: &str, status: u16) {
    let meta = ImageNegativeCacheMeta {
        source_url: source_url.to_string(),
        status,
        stored_at: Utc::now(),
    };
    let Ok(bytes) = serde_json::to_vec(&meta) else {
        return;
    };
    if let Err(error) = tokio::fs::write(path, bytes).await {
        warn!(?error, "Failed to write image negative cache");
    }
}

fn image_not_found_error(status: u16) -> AppError {
    AppError::NotFound(format!("Image provider returned HTTP {status}"))
}

fn is_not_modified(if_none_match: Option<&HeaderValue>, etag: &str) -> bool {
    let Some(value) = if_none_match.and_then(|value| value.to_str().ok()) else {
        return false;
    };
    value.split(',').map(str::trim).any(|candidate| {
        candidate == format!("\"{etag}\"") || candidate == etag || candidate == "*"
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn negative_cache_expires_and_preserves_permanent_status() {
        let now = Utc::now();
        let fresh = ImageNegativeCacheMeta {
            source_url: "https://example.test/missing.jpg".into(),
            status: StatusCode::NOT_FOUND.as_u16(),
            stored_at: now - ChronoDuration::minutes(14),
        };
        assert!(negative_cache_is_fresh(&fresh, now));
        assert_eq!(fresh.status, 404);
        let expired = ImageNegativeCacheMeta {
            stored_at: now - ChronoDuration::minutes(16),
            ..fresh
        };
        assert!(!negative_cache_is_fresh(&expired, now));
    }

    #[test]
    fn image_proxy_rejects_non_http_urls() {
        assert!(validate_image_url("file:///private/poster.jpg").is_err());
        assert!(validate_image_url("javascript:alert(1)").is_err());
        assert!(validate_image_url("http://127.0.0.1/secret.png").is_err());
        assert!(validate_image_url("https://example.test/poster.webp").is_ok());
    }
}
