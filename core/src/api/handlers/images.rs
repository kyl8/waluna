use axum::{
    body::Body,
    extract::Query,
    http::{
        header::{CACHE_CONTROL, CONTENT_LENGTH, CONTENT_TYPE, ETAG, IF_NONE_MATCH},
        HeaderMap, HeaderValue, Response, StatusCode,
    },
};
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{fs, path::PathBuf};
use tokio::io::AsyncWriteExt;
use tokio_util::io::ReaderStream;
use tracing::warn;
use url::Url;

use crate::{
    error::{AppError, AppResult},
    infra::{
        cache::CacheManager,
        external::provider_guard::{
            acquire_permit, backoff_remaining, default_backoff_for_status, log_cache, mark_backoff,
            request_lock, retry_after,
        },
    },
};

const IMAGE_PROVIDER: &str = "image_proxy";
const IMAGE_CACHE_TTL: ChronoDuration = ChronoDuration::days(30);
const IMAGE_NEGATIVE_CACHE_TTL: ChronoDuration = ChronoDuration::minutes(15);
const IMAGE_BROWSER_MAX_AGE_SECS: u64 = 30 * 24 * 60 * 60;
const IMAGE_MAX_CONCURRENT: usize = 4;
const IMAGE_MAX_BYTES: u64 = 16 * 1024 * 1024;

struct ImageTempFile {
    path: PathBuf,
    published: bool,
}

impl ImageTempFile {
    fn new(path: PathBuf) -> Self {
        Self {
            path,
            published: false,
        }
    }
}

impl Drop for ImageTempFile {
    fn drop(&mut self) {
        if !self.published {
            let _ = fs::remove_file(&self.path);
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct ImageProxyQuery {
    pub url: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImageNegativeCacheMeta {
    source_url: String,
    status: u16,
    stored_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImageCacheMeta {
    source_url: String,
    content_type: String,
    etag: String,
    size_bytes: u64,
    stored_at: DateTime<Utc>,
}

pub async fn proxy_image(
    headers: HeaderMap,
    Query(query): Query<ImageProxyQuery>,
) -> AppResult<Response<Body>> {
    let source_url = validate_image_url(&query.url)?;
    verify_image_host_public(&source_url).await?;
    let host_key = source_url.host_str().unwrap_or("unknown").to_ascii_lowercase();
    let backoff_key = format!("{IMAGE_PROVIDER}:{host_key}");
    let key = stable_hash(source_url.as_str());
    let cache_dir = image_cache_dir();
    let body_path = cache_dir.join(&key);
    let meta_path = cache_dir.join(format!("{key}.json"));
    let negative_path = cache_dir.join(format!("{key}.negative.json"));

    if let Some(response) = serve_cached(&headers, &body_path, &meta_path, false).await? {
        log_cache(IMAGE_PROVIDER, &key, "hit");
        return Ok(response);
    }
    if let Some(status) = read_negative_cache(&negative_path).await {
        log_cache(IMAGE_PROVIDER, &key, "negative_hit");
        return Err(image_not_found_error(status));
    }

    let lock_key = format!("{IMAGE_PROVIDER}:{key}");
    let lock = request_lock(lock_key).await;
    let _guard = lock.lock().await;

    if let Some(response) = serve_cached(&headers, &body_path, &meta_path, false).await? {
        log_cache(IMAGE_PROVIDER, &key, "hit_after_wait");
        return Ok(response);
    }
    if let Some(status) = read_negative_cache(&negative_path).await {
        log_cache(IMAGE_PROVIDER, &key, "negative_hit_after_wait");
        return Err(image_not_found_error(status));
    }

    if let Some(remaining) = backoff_remaining(&backoff_key).await {
        if let Some(response) = serve_cached(&headers, &body_path, &meta_path, true).await? {
            log_cache(IMAGE_PROVIDER, &key, "stale_provider_backoff");
            return Ok(response);
        }
        warn!(
            provider = %backoff_key,
            ?remaining,
            "Image provider backoff active and no stale file available"
        );
        return Err(AppError::ExternalApi(
            "Image provider temporarily unavailable".into(),
        ));
    }

    let _permit = acquire_permit(IMAGE_PROVIDER, IMAGE_MAX_CONCURRENT).await;
    tokio::fs::create_dir_all(&cache_dir).await.map_err(|err| {
        AppError::ExternalApi(format!("Failed to create image cache directory: {err}"))
    })?;

    let response = fetch_image_following_safe_redirects(source_url.clone()).await?;
    let status = response.status();
    if !status.is_success() {
        let should_backoff = status.as_u16() == 429 || status.is_server_error();
        let backoff = should_backoff.then(|| {
            retry_after(response.headers()).unwrap_or_else(|| default_backoff_for_status(status))
        });
        let reason = format!("HTTP {status}");
        if let Some(backoff) = backoff {
            mark_backoff(&backoff_key, backoff, &reason).await;
        }
        if let Some(cached) = serve_cached(&headers, &body_path, &meta_path, true).await? {
            log_cache(IMAGE_PROVIDER, &key, "stale_fetch_error");
            return Ok(cached);
        }
        if matches!(status, StatusCode::NOT_FOUND | StatusCode::GONE) {
            write_negative_cache(&negative_path, source_url.as_str(), status.as_u16()).await;
            log_cache(IMAGE_PROVIDER, &key, "negative_miss_stored");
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
    if response_content_type.as_deref().is_some_and(|value| {
        !value
            .trim()
            .to_ascii_lowercase()
            .starts_with("image/")
    }) {
        return Err(AppError::ExternalApi(
            "Image provider returned non-image content".into(),
        ));
    }
    let content_type =
        response_content_type.unwrap_or_else(|| infer_content_type(source_url.path()).to_string());
    let mut temporary = ImageTempFile::new(body_path.with_extension("download"));
    let _ = tokio::fs::remove_file(&temporary.path).await;
    let mut output = tokio::fs::File::create(&temporary.path)
        .await
        .map_err(|err| AppError::ExternalApi(format!("Failed to create image cache: {err}")))?;
    let mut body = response.bytes_stream();
    let mut size_bytes = 0_u64;
    while let Some(chunk) = body.next().await {
        let chunk = chunk?;
        size_bytes = size_bytes.saturating_add(chunk.len() as u64);
        if size_bytes > IMAGE_MAX_BYTES {
            return Err(AppError::ExternalApi(format!(
                "Image is too large: more than {IMAGE_MAX_BYTES} bytes"
            )));
        }
        output.write_all(&chunk).await.map_err(|err| {
            AppError::ExternalApi(format!("Failed to stream image into cache: {err}"))
        })?;
    }
    output
        .flush()
        .await
        .map_err(|err| AppError::ExternalApi(format!("Failed to flush image cache: {err}")))?;
    drop(output);
    if size_bytes == 0 {
        return Err(AppError::ExternalApi("Image response was empty".into()));
    }

    let meta = ImageCacheMeta {
        source_url: source_url.to_string(),
        content_type,
        etag: key.clone(),
        size_bytes,
        stored_at: Utc::now(),
    };

    let _ = tokio::fs::remove_file(&body_path).await;
    tokio::fs::rename(&temporary.path, &body_path)
        .await
        .map_err(|err| AppError::ExternalApi(format!("Failed to publish image cache: {err}")))?;
    temporary.published = true;
    let meta_json = serde_json::to_vec(&meta)
        .map_err(|err| AppError::ExternalApi(format!("Failed to encode image metadata: {err}")))?;
    tokio::fs::write(&meta_path, meta_json)
        .await
        .map_err(|err| {
            AppError::ExternalApi(format!("Failed to write image metadata cache: {err}"))
        })?;
    let _ = tokio::fs::remove_file(&negative_path).await;

    log_cache(IMAGE_PROVIDER, &key, "miss_fetched");
    serve_cached(&headers, &body_path, &meta_path, false)
        .await?
        .ok_or_else(|| AppError::ExternalApi("Published image cache is unavailable".into()))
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

fn is_forbidden_image_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => {
            let [a, b, ..] = v4.octets();
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
                || (a == 100 && (64..=127).contains(&b))
        }
        std::net::IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || v6.is_unique_local()
                || v6.is_unicast_link_local()
                || v6.to_ipv4_mapped().is_some_and(|v4| is_forbidden_image_ip(std::net::IpAddr::V4(v4)))
        }
    }
}

fn validate_image_url(value: &str) -> AppResult<Url> {
    let url = Url::parse(value).map_err(|_| AppError::BadRequest("Invalid image URL".into()))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(AppError::BadRequest(
            "Only HTTP image URLs are allowed".into(),
        ));
    }
    let host = url
        .host_str()
        .ok_or_else(|| AppError::BadRequest("Image URL missing host".into()))?;
    let lower = host.trim_start_matches('[').trim_end_matches(']').to_ascii_lowercase();
    if lower == "localhost" || lower.ends_with(".localhost") || lower.ends_with(".local") {
        return Err(AppError::BadRequest("Local image URLs are not allowed".into()));
    }
    if let Ok(ip) = lower.parse::<std::net::IpAddr>() {
        if is_forbidden_image_ip(ip) {
            return Err(AppError::BadRequest("Private image URLs are not allowed".into()));
        }
    }
    Ok(url)
}

async fn verify_image_host_public(url: &Url) -> AppResult<()> {
    let Some(host) = url.host_str() else {
        return Err(AppError::BadRequest("Image URL missing host".into()));
    };
    let lower = host.trim_start_matches('[').trim_end_matches(']').to_ascii_lowercase();
    if lower.parse::<std::net::IpAddr>().is_ok() {
        return Ok(());
    }
    let port = url.port_or_known_default().unwrap_or(443);
    if let Ok(addrs) = tokio::net::lookup_host((lower.as_str(), port)).await {
        for addr in addrs {
            if is_forbidden_image_ip(addr.ip()) {
                return Err(AppError::BadRequest(
                    "Image host resolves to a restricted address".into(),
                ));
            }
        }
    }
    Ok(())
}

fn no_redirect_image_client() -> &'static reqwest::Client {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(std::time::Duration::from_secs(10))
            .timeout(std::time::Duration::from_secs(20))
            .user_agent(concat!("Waluna/", env!("CARGO_PKG_VERSION")))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new())
    })
}

async fn fetch_image_following_safe_redirects(
    initial_url: Url,
) -> AppResult<reqwest::Response> {
    let client = no_redirect_image_client();
    let mut current = initial_url;
    for _ in 0..=5 {
        let response = client.get(current.clone()).send().await?;
        if response.status().is_redirection() {
            let Some(location) = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|value| value.to_str().ok())
            else {
                return Ok(response);
            };
            let next_url = current
                .join(location.trim())
                .map_err(|_| AppError::BadRequest("Invalid redirect image URL".into()))?;
            let validated = validate_image_url(next_url.as_str())?;
            verify_image_host_public(&validated).await?;
            current = validated;
            continue;
        }
        return Ok(response);
    }
    Err(AppError::ExternalApi(
        "Image provider exceeded maximum redirects".into(),
    ))
}

fn image_cache_dir() -> PathBuf {
    CacheManager::global()
        .paths()
        .base
        .join("images")
        .join("proxy")
}

async fn serve_cached(
    headers: &HeaderMap,
    body_path: &PathBuf,
    meta_path: &PathBuf,
    allow_stale: bool,
) -> AppResult<Option<Response<Body>>> {
    if !tokio::fs::try_exists(body_path).await.unwrap_or(false)
        || !tokio::fs::try_exists(meta_path).await.unwrap_or(false)
    {
        return Ok(None);
    }

    let meta = match read_meta(meta_path).await {
        Ok(meta) => meta,
        Err(error) => {
            warn!(?error, path = %meta_path.display(), "Corrupted image cache metadata; evicting entry");
            let _ = tokio::fs::remove_file(meta_path).await;
            let _ = tokio::fs::remove_file(body_path).await;
            return Ok(None);
        }
    };
    if !allow_stale && Utc::now() - meta.stored_at > IMAGE_CACHE_TTL {
        return Ok(None);
    }

    let if_none_match = headers.get(IF_NONE_MATCH);
    if is_not_modified(if_none_match, &meta.etag) {
        return build_image_response(Body::empty(), &meta, true).map(Some);
    }

    let file = tokio::fs::File::open(body_path)
        .await
        .map_err(|err| AppError::ExternalApi(format!("Failed to open image cache: {err}")))?;
    build_image_response(Body::from_stream(ReaderStream::new(file)), &meta, false).map(Some)
}

async fn read_meta(path: &PathBuf) -> AppResult<ImageCacheMeta> {
    let bytes = tokio::fs::read(path)
        .await
        .map_err(|err| AppError::ExternalApi(format!("Failed to read image metadata: {err}")))?;
    serde_json::from_slice(&bytes)
        .map_err(|err| AppError::ExternalApi(format!("Invalid image metadata cache: {err}")))
}

fn build_image_response(
    body: Body,
    meta: &ImageCacheMeta,
    not_modified: bool,
) -> AppResult<Response<Body>> {
    if not_modified {
        let mut response = Response::new(Body::empty());
        *response.status_mut() = StatusCode::NOT_MODIFIED;
        apply_cache_headers(response.headers_mut(), meta)?;
        return Ok(response);
    }

    let mut response = Response::new(body);
    apply_cache_headers(response.headers_mut(), meta)?;
    Ok(response)
}

fn apply_cache_headers(headers: &mut HeaderMap, meta: &ImageCacheMeta) -> AppResult<()> {
    headers.insert(
        CACHE_CONTROL,
        HeaderValue::from_str(&format!(
            "public, max-age={IMAGE_BROWSER_MAX_AGE_SECS}, immutable"
        ))
        .map_err(|err| AppError::ExternalApi(format!("Invalid cache header: {err}")))?,
    );
    headers.insert(
        ETAG,
        HeaderValue::from_str(&format!("\"{}\"", meta.etag))
            .map_err(|err| AppError::ExternalApi(format!("Invalid etag header: {err}")))?,
    );
    headers.insert(
        CONTENT_TYPE,
        HeaderValue::from_str(&meta.content_type)
            .map_err(|err| AppError::ExternalApi(format!("Invalid content type header: {err}")))?,
    );
    headers.insert(
        CONTENT_LENGTH,
        HeaderValue::from_str(&meta.size_bytes.to_string())
            .map_err(|err| AppError::ExternalApi(format!("Invalid content length: {err}")))?,
    );
    Ok(())
}

fn is_not_modified(if_none_match: Option<&HeaderValue>, etag: &str) -> bool {
    let Some(value) = if_none_match.and_then(|value| value.to_str().ok()) else {
        return false;
    };
    value.split(',').map(str::trim).any(|candidate| {
        candidate == format!("\"{etag}\"") || candidate == etag || candidate == "*"
    })
}

fn stable_hash(value: &str) -> String {
    let digest = Sha256::digest(value.as_bytes());
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn infer_content_type(path: &str) -> &'static str {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".gif") {
        "image/gif"
    } else if lower.ends_with(".svg") {
        "image/svg+xml"
    } else if lower.ends_with(".avif") {
        "image/avif"
    } else {
        "image/jpeg"
    }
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
        assert!(validate_image_url("https://example.test/poster.webp").is_ok());
    }
}
