use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use chrono::{DateTime, Utc};
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use tokio::io::AsyncWriteExt;
use tracing::{debug, info, warn};
use url::Url;

use crate::config::AppConfig;
use crate::db;
use crate::error::{AppError, AppResult};
use crate::infra::cache::CacheManager;

pub const IMAGE_MAX_BYTES: u64 = 16 * 1024 * 1024;
const IMAGE_CONNECT_TIMEOUT: Duration = Duration::from_secs(6);
const IMAGE_TOTAL_TIMEOUT: Duration = Duration::from_secs(12);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageCacheRecord {
    pub url_hash: String,
    pub url: String,
    pub file_path: String,
    pub content_type: String,
    pub size_bytes: u64,
    pub anilist_id: Option<i64>,
    pub pinned: bool,
    pub fetched_at: i64,
    pub last_accessed_at: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageCacheStats {
    pub pinned_count: u64,
    pub pinned_bytes: u64,
    pub temporary_count: u64,
    pub temporary_bytes: u64,
    pub total_count: u64,
    pub total_bytes: u64,
    pub max_mb: u64,
}

#[derive(sqlx::FromRow)]
struct ImageCacheRow {
    url_hash: String,
    url: String,
    file_path: String,
    content_type: String,
    size_bytes: i64,
    anilist_id: Option<i64>,
    pinned: i64,
    fetched_at: i64,
    last_accessed_at: i64,
}

impl From<ImageCacheRow> for ImageCacheRecord {
    fn from(row: ImageCacheRow) -> Self {
        Self {
            url_hash: row.url_hash,
            url: row.url,
            file_path: row.file_path,
            content_type: row.content_type,
            size_bytes: row.size_bytes.max(0) as u64,
            anilist_id: row.anilist_id,
            pinned: row.pinned != 0,
            fetched_at: row.fetched_at,
            last_accessed_at: row.last_accessed_at,
        }
    }
}

pub fn image_cache_root() -> PathBuf {
    CacheManager::global().paths().base.join("images")
}

pub fn legacy_proxy_cache_dir() -> PathBuf {
    image_cache_root().join("proxy")
}

pub fn url_sha256(url: &str) -> String {
    let digest = Sha256::digest(url.as_bytes());
    let mut out = String::with_capacity(64);
    for byte in digest {
        use std::fmt::Write;
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}

/// Strictly validates that a cache filename is a 64-character lowercase SHA-256 hex digest.
/// Prevents any path traversal when resolving `<cache_dir>/images/<sha256>`.
pub fn is_valid_sha256_hex(hash: &str) -> bool {
    hash.len() == 64 && hash.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn safe_image_file_path(root: &Path, url_hash: &str) -> AppResult<PathBuf> {
    if !is_valid_sha256_hex(url_hash) {
        return Err(AppError::BadRequest("Invalid image cache hash".into()));
    }
    Ok(root.join(url_hash))
}

pub fn is_forbidden_image_ip(ip: std::net::IpAddr) -> bool {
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
                || v6
                    .to_ipv4_mapped()
                    .is_some_and(|v4| is_forbidden_image_ip(std::net::IpAddr::V4(v4)))
        }
    }
}

pub fn validate_image_url(value: &str) -> AppResult<Url> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 {
        return Err(AppError::BadRequest("Invalid image URL".into()));
    }
    let url = Url::parse(trimmed).map_err(|_| AppError::BadRequest("Invalid image URL".into()))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(AppError::BadRequest(
            "Only HTTP/HTTPS image URLs are allowed".into(),
        ));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(AppError::BadRequest(
            "Credentials in image URLs are not allowed".into(),
        ));
    }
    let host = url
        .host_str()
        .ok_or_else(|| AppError::BadRequest("Image URL missing host".into()))?;
    let lower = host
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_ascii_lowercase();
    if lower == "localhost" || lower.ends_with(".localhost") || lower.ends_with(".local") {
        return Err(AppError::BadRequest(
            "Local image URLs are not allowed".into(),
        ));
    }
    if let Ok(ip) = lower.parse::<std::net::IpAddr>() {
        if is_forbidden_image_ip(ip) {
            return Err(AppError::BadRequest(
                "Private image URLs are not allowed".into(),
            ));
        }
    }
    Ok(url)
}

pub async fn verify_image_host_public(url: &Url) -> AppResult<()> {
    let Some(host) = url.host_str() else {
        return Err(AppError::BadRequest("Image URL missing host".into()));
    };
    let lower = host
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_ascii_lowercase();
    if lower.parse::<std::net::IpAddr>().is_ok() {
        return Ok(());
    }
    let port = url.port_or_known_default().unwrap_or(443);
    if let Ok(Ok(addrs)) =
        tokio::time::timeout(Duration::from_secs(4), tokio::net::lookup_host((lower.as_str(), port)))
            .await
    {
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

/// Validates that downloaded bytes match a safe image signature (prevents HTML/JS/executable smuggling).
pub fn sniff_safe_image_content_type(bytes: &[u8], declared: Option<&str>) -> Option<&'static str> {
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Some("image/jpeg");
    }
    if bytes.len() >= 8 && &bytes[..8] == b"\x89PNG\r\n\x1a\n" {
        return Some("image/png");
    }
    if bytes.len() >= 6 && (&bytes[..6] == b"GIF87a" || &bytes[..6] == b"GIF89a") {
        return Some("image/gif");
    }
    if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        let brand = &bytes[8..12];
        if matches!(brand, b"avif" | b"avis" | b"mif1" | b"msf1" | b"heic" | b"heix") {
            return Some("image/avif");
        }
    }
    if bytes.len() >= 4 && bytes[0] == 0x00 && bytes[1] == 0x00 && bytes[2] == 0x01 && bytes[3] == 0x00 {
        return Some("image/x-icon");
    }
    // Allow BMP if explicitly declared as image/bmp
    if bytes.len() >= 2 && &bytes[..2] == b"BM" {
        return Some("image/bmp");
    }
    // SVG is only accepted if declared as image/svg+xml AND does not contain <script or event handlers
    if declared
        .map(|ct| ct.to_ascii_lowercase().starts_with("image/svg+xml"))
        .unwrap_or(false)
    {
        if let Ok(text) = std::str::from_utf8(bytes) {
            let lower = text.to_ascii_lowercase();
            let trimmed = lower.trim_start();
            let looks_svg = trimmed.starts_with("<svg") || trimmed.starts_with("<?xml");
            let dangerous = lower.contains("<script")
                || lower.contains("javascript:")
                || lower.contains("onload=")
                || lower.contains("onerror=")
                || lower.contains("<foreignobject");
            if looks_svg && !dangerous {
                return Some("image/svg+xml");
            }
        }
    }
    None
}

fn image_http_client() -> &'static reqwest::Client {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(IMAGE_CONNECT_TIMEOUT)
            .timeout(IMAGE_TOTAL_TIMEOUT)
            .user_agent(concat!("Waluna/", env!("CARGO_PKG_VERSION")))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new())
    })
}

pub async fn fetch_image_following_safe_redirects(initial_url: Url) -> AppResult<reqwest::Response> {
    let client = image_http_client();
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

pub async fn lookup_record_in_pool(
    pool: &SqlitePool,
    url_hash: &str,
) -> Option<ImageCacheRecord> {
    if !is_valid_sha256_hex(url_hash) {
        return None;
    }
    sqlx::query_as::<_, ImageCacheRow>(
        "SELECT url_hash, url, file_path, content_type, size_bytes, anilist_id, pinned, fetched_at, last_accessed_at
         FROM image_cache
         WHERE url_hash = ?",
    )
    .bind(url_hash)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()
    .map(ImageCacheRecord::from)
}

pub async fn lookup_record(url_hash: &str) -> Option<ImageCacheRecord> {
    let pool = db::get_global_pool()?;
    lookup_record_in_pool(pool, url_hash).await
}

pub async fn touch_last_accessed_in_pool(pool: &SqlitePool, url_hash: &str) {
    let now = Utc::now().timestamp();
    let _ = sqlx::query("UPDATE image_cache SET last_accessed_at = ? WHERE url_hash = ?")
        .bind(now)
        .bind(url_hash)
        .execute(pool)
        .await;
}

pub async fn touch_last_accessed(url_hash: &str) {
    if let Some(pool) = db::get_global_pool() {
        touch_last_accessed_in_pool(pool, url_hash).await;
    }
}

pub async fn upsert_record_in_pool(
    pool: &SqlitePool,
    record: &ImageCacheRecord,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO image_cache (
            url_hash, url, file_path, content_type, size_bytes, anilist_id, pinned, fetched_at, last_accessed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(url_hash) DO UPDATE SET
            url = excluded.url,
            file_path = excluded.file_path,
            content_type = excluded.content_type,
            size_bytes = excluded.size_bytes,
            anilist_id = COALESCE(excluded.anilist_id, image_cache.anilist_id),
            pinned = MAX(image_cache.pinned, excluded.pinned),
            fetched_at = excluded.fetched_at,
            last_accessed_at = excluded.last_accessed_at",
    )
    .bind(&record.url_hash)
    .bind(&record.url)
    .bind(&record.file_path)
    .bind(&record.content_type)
    .bind(record.size_bytes as i64)
    .bind(record.anilist_id)
    .bind(if record.pinned { 1_i64 } else { 0_i64 })
    .bind(record.fetched_at)
    .bind(record.last_accessed_at)
    .execute(pool)
    .await?;
    Ok(())
}

/// Atomically writes bytes to `<root>/<url_hash>` using a unique `.tmp` sibling + rename,
/// registers the entry in SQLite `image_cache`, and enforces the non-pinned LRU budget.
pub async fn store_image_bytes_in_pool(
    pool: &SqlitePool,
    root: &Path,
    url: &str,
    bytes: &[u8],
    content_type: &str,
    anilist_id: Option<i64>,
    pinned: bool,
    max_temporary_bytes: u64,
) -> AppResult<ImageCacheRecord> {
    let url_hash = url_sha256(url);
    let final_path = safe_image_file_path(root, &url_hash)?;
    tokio::fs::create_dir_all(root).await.map_err(|err| {
        AppError::ExternalApi(format!("Failed to create image cache directory: {err}"))
    })?;

    static TMP_SEQ: AtomicU64 = AtomicU64::new(1);
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_path = root.join(format!("{url_hash}.{}.{seq}.tmp", std::process::id()));

    let write_res = async {
        let mut file = tokio::fs::File::create(&tmp_path).await?;
        file.write_all(bytes).await?;
        file.flush().await?;
        Ok::<(), std::io::Error>(())
    }
    .await;

    if let Err(err) = write_res {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return Err(AppError::ExternalApi(format!(
            "Failed to write image temp file: {err}"
        )));
    }

    if cfg!(windows) && tokio::fs::try_exists(&final_path).await.unwrap_or(false) {
        let _ = tokio::fs::remove_file(&final_path).await;
    }
    if let Err(err) = tokio::fs::rename(&tmp_path, &final_path).await {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return Err(AppError::ExternalApi(format!(
            "Failed to atomically publish cached image: {err}"
        )));
    }

    let now = Utc::now().timestamp();
    let record = ImageCacheRecord {
        url_hash,
        url: url.to_string(),
        file_path: final_path.to_string_lossy().to_string(),
        content_type: content_type.to_string(),
        size_bytes: bytes.len() as u64,
        anilist_id,
        pinned,
        fetched_at: now,
        last_accessed_at: now,
    };

    if let Err(err) = upsert_record_in_pool(pool, &record).await {
        warn!(%err, "Failed to persist image_cache SQLite row");
    }

    if !pinned && max_temporary_bytes > 0 {
        if let Err(err) = enforce_lru_limit_in_pool(pool, max_temporary_bytes).await {
            warn!(%err, "image_cache LRU eviction failed");
        }
    }

    Ok(record)
}

/// Downloads and persists an image URL into the disk + SQLite cache (used by the background
/// library warm-up worker as well as on-demand preloading).
pub async fn ensure_image_cached(
    raw_url: &str,
    anilist_id: Option<i64>,
    pinned: bool,
) -> AppResult<ImageCacheRecord> {
    let source_url = validate_image_url(raw_url)?;
    verify_image_host_public(&source_url).await?;
    let hash = url_sha256(source_url.as_str());
    let root = image_cache_root();
    let pool = db::get_global_pool()
        .ok_or_else(|| AppError::ExternalApi("Database pool not initialized".into()))?;

    if let Some(mut existing) = lookup_record_in_pool(pool, &hash).await {
        let path = PathBuf::from(&existing.file_path);
        if tokio::fs::try_exists(&path).await.unwrap_or(false) {
            if pinned && !existing.pinned {
                existing.pinned = true;
                if existing.anilist_id.is_none() {
                    existing.anilist_id = anilist_id;
                }
                let _ = upsert_record_in_pool(pool, &existing).await;
            }
            touch_last_accessed_in_pool(pool, &hash).await;
            return Ok(existing);
        }
    }

    let response = fetch_image_following_safe_redirects(source_url.clone()).await?;
    let status = response.status();
    if !status.is_success() {
        return Err(AppError::ExternalApi(format!(
            "Image fetch failed with HTTP {status}"
        )));
    }
    if let Some(len) = response.content_length() {
        if len > IMAGE_MAX_BYTES {
            return Err(AppError::ExternalApi("Image exceeds maximum size".into()));
        }
    }
    let declared_ct = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(ToOwned::to_owned);

    let mut buffer = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        if buffer.len().saturating_add(chunk.len()) as u64 > IMAGE_MAX_BYTES {
            return Err(AppError::ExternalApi("Image exceeds maximum size".into()));
        }
        buffer.extend_from_slice(&chunk);
    }
    if buffer.is_empty() {
        return Err(AppError::ExternalApi("Empty image body".into()));
    }

    let safe_ct = sniff_safe_image_content_type(&buffer, declared_ct.as_deref())
        .ok_or_else(|| AppError::ExternalApi("Image failed content signature validation".into()))?;

    let max_bytes = AppConfig::active()
        .cache
        .image_cache_max_mb
        .saturating_mul(1024 * 1024);

    store_image_bytes_in_pool(
        pool,
        &root,
        source_url.as_str(),
        &buffer,
        safe_ct,
        anilist_id,
        pinned,
        max_bytes,
    )
    .await
}

/// Evicts least-recently-accessed **non-pinned** images (`pinned = 0`) until total
/// temporary image bytes are within `max_temporary_bytes`.
/// **Strictly preserves every entry with `pinned = 1`.**
pub async fn enforce_lru_limit_in_pool(
    pool: &SqlitePool,
    max_temporary_bytes: u64,
) -> Result<u64, sqlx::Error> {
    let mut temp_bytes: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(size_bytes), 0) FROM image_cache WHERE pinned = 0",
    )
    .fetch_one(pool)
    .await?;

    let limit = max_temporary_bytes as i64;
    if temp_bytes <= limit {
        return Ok(0);
    }

    let victims: Vec<(String, String, i64)> = sqlx::query_as(
        "SELECT url_hash, file_path, size_bytes
         FROM image_cache
         WHERE pinned = 0
         ORDER BY last_accessed_at ASC, fetched_at ASC",
    )
    .fetch_all(pool)
    .await?;

    let mut evicted: u64 = 0;
    for (url_hash, file_path, size_bytes) in victims {
        if temp_bytes <= limit {
            break;
        }
        let deleted = sqlx::query("DELETE FROM image_cache WHERE url_hash = ? AND pinned = 0")
            .bind(&url_hash)
            .execute(pool)
            .await?;
        if deleted.rows_affected() > 0 {
            let _ = tokio::fs::remove_file(&file_path).await;
            temp_bytes = temp_bytes.saturating_sub(size_bytes);
            evicted += 1;
        }
    }

    if evicted > 0 {
        info!(
            evicted,
            remaining_temp_bytes = temp_bytes.max(0),
            max_temporary_bytes,
            "Evicted temporary images by LRU (pinned entries preserved)"
        );
    }
    Ok(evicted)
}

pub async fn set_pinned_for_anilist_in_pool(
    pool: &SqlitePool,
    anilist_id: i64,
    urls: &[String],
    pinned: bool,
) -> Result<u64, sqlx::Error> {
    let pin_val = if pinned { 1_i64 } else { 0_i64 };
    let mut updated = sqlx::query("UPDATE image_cache SET pinned = ? WHERE anilist_id = ?")
        .bind(pin_val)
        .bind(anilist_id)
        .execute(pool)
        .await?
        .rows_affected();

    for url in urls {
        let trimmed = url.trim();
        if trimmed.is_empty() {
            continue;
        }
        let hash = url_sha256(trimmed);
        let res = sqlx::query(
            "UPDATE image_cache
             SET pinned = ?, anilist_id = COALESCE(anilist_id, ?)
             WHERE url_hash = ?",
        )
        .bind(pin_val)
        .bind(anilist_id)
        .bind(&hash)
        .execute(pool)
        .await?;
        updated += res.rows_affected();
    }
    Ok(updated)
}

/// Clears ONLY non-pinned temporary images (`pinned = 0`), strictly preserving pinned artwork.
pub async fn clear_temporary_images_in_pool(pool: &SqlitePool) -> Result<(u64, u64), sqlx::Error> {
    let rows: Vec<(String, String, i64)> = sqlx::query_as(
        "SELECT url_hash, file_path, size_bytes FROM image_cache WHERE pinned = 0",
    )
    .fetch_all(pool)
    .await?;

    let mut freed_bytes: u64 = 0;
    let mut removed_count: u64 = 0;
    for (url_hash, file_path, size_bytes) in rows {
        let deleted = sqlx::query("DELETE FROM image_cache WHERE url_hash = ? AND pinned = 0")
            .bind(&url_hash)
            .execute(pool)
            .await?;
        if deleted.rows_affected() > 0 {
            let _ = tokio::fs::remove_file(&file_path).await;
            freed_bytes = freed_bytes.saturating_add(size_bytes.max(0) as u64);
            removed_count += 1;
        }
    }

    // Also clean legacy proxy folder files that aren't indexed as pinned
    let legacy_dir = legacy_proxy_cache_dir();
    if let Ok(mut entries) = tokio::fs::read_dir(&legacy_dir).await {
        while let Ok(Some(entry)) = entries.next_entry().await {
            let path = entry.path();
            if path.is_file() {
                if let Ok(meta) = entry.metadata().await {
                    freed_bytes = freed_bytes.saturating_add(meta.len());
                }
                let _ = tokio::fs::remove_file(&path).await;
            }
        }
    }

    debug!(removed_count, freed_bytes, "Cleared temporary image cache");
    Ok((removed_count, freed_bytes))
}

pub async fn get_stats_in_pool(pool: &SqlitePool) -> ImageCacheStats {
    let pinned_row: (i64, i64) = sqlx::query_as(
        "SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM image_cache WHERE pinned = 1",
    )
    .fetch_one(pool)
    .await
    .unwrap_or((0, 0));

    let temp_row: (i64, i64) = sqlx::query_as(
        "SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM image_cache WHERE pinned = 0",
    )
    .fetch_one(pool)
    .await
    .unwrap_or((0, 0));

    let pinned_count = pinned_row.0.max(0) as u64;
    let pinned_bytes = pinned_row.1.max(0) as u64;
    let temporary_count = temp_row.0.max(0) as u64;
    let temporary_bytes = temp_row.1.max(0) as u64;

    ImageCacheStats {
        pinned_count,
        pinned_bytes,
        temporary_count,
        temporary_bytes,
        total_count: pinned_count + temporary_count,
        total_bytes: pinned_bytes + temporary_bytes,
        max_mb: AppConfig::active().cache.image_cache_max_mb,
    }
}

pub async fn get_stats() -> ImageCacheStats {
    match db::get_global_pool() {
        Some(pool) => get_stats_in_pool(pool).await,
        None => ImageCacheStats {
            max_mb: AppConfig::active().cache.image_cache_max_mb,
            ..Default::default()
        },
    }
}

#[allow(dead_code)]
pub fn format_http_age(fetched_at: i64) -> Option<DateTime<Utc>> {
    DateTime::from_timestamp(fetched_at, 0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn test_pool() -> SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        crate::db::run_migrations(&pool).await.unwrap();
        pool
    }

    #[tokio::test]
    async fn lru_eviction_deletes_oldest_temporary_and_strictly_preserves_pinned() {
        let pool = test_pool().await;
        let temp_dir = std::env::temp_dir().join(format!(
            "waluna_image_lru_test_{}",
            std::process::id()
        ));
        let _ = tokio::fs::remove_dir_all(&temp_dir).await;
        tokio::fs::create_dir_all(&temp_dir).await.unwrap();

        let png_bytes = vec![
            0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4, 5, 6, 7, 8,
        ];
        // Store 1 pinned image (1000 bytes) + 3 temporary images (400 bytes each = 1200 bytes)
        let mut pinned_data = png_bytes.clone();
        pinned_data.resize(1000, 0xAA);
        let pinned_rec = store_image_bytes_in_pool(
            &pool,
            &temp_dir,
            "https://cdn.example.test/pinned-cover.png",
            &pinned_data,
            "image/png",
            Some(21),
            true,
            500, // Even with tiny 500B temporary budget, pinned MUST survive!
        )
        .await
        .unwrap();

        let mut temp_data = png_bytes.clone();
        temp_data.resize(400, 0xBB);
        let t1 = store_image_bytes_in_pool(
            &pool,
            &temp_dir,
            "https://cdn.example.test/temp-1.png",
            &temp_data,
            "image/png",
            None,
            false,
            10_000,
        )
        .await
        .unwrap();
        let t2 = store_image_bytes_in_pool(
            &pool,
            &temp_dir,
            "https://cdn.example.test/temp-2.png",
            &temp_data,
            "image/png",
            None,
            false,
            10_000,
        )
        .await
        .unwrap();
        let t3 = store_image_bytes_in_pool(
            &pool,
            &temp_dir,
            "https://cdn.example.test/temp-3.png",
            &temp_data,
            "image/png",
            None,
            false,
            10_000,
        )
        .await
        .unwrap();

        // Force distinct last_accessed_at timestamps: t1 oldest, t2 middle, t3 newest
        sqlx::query("UPDATE image_cache SET last_accessed_at = 100 WHERE url_hash = ?")
            .bind(&t1.url_hash)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("UPDATE image_cache SET last_accessed_at = 200 WHERE url_hash = ?")
            .bind(&t2.url_hash)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("UPDATE image_cache SET last_accessed_at = 300 WHERE url_hash = ?")
            .bind(&t3.url_hash)
            .execute(&pool)
            .await
            .unwrap();
        // Make pinned image even older (timestamp = 1) to verify it's NEVER evicted
        sqlx::query("UPDATE image_cache SET last_accessed_at = 1 WHERE url_hash = ?")
            .bind(&pinned_rec.url_hash)
            .execute(&pool)
            .await
            .unwrap();

        // Enforce max 500 bytes for temporary -> must evict t1 & t2, keep t3 AND keep pinned!
        let evicted = enforce_lru_limit_in_pool(&pool, 500).await.unwrap();
        assert_eq!(evicted, 2);

        assert!(lookup_record_in_pool(&pool, &pinned_rec.url_hash).await.is_some());
        assert!(tokio::fs::try_exists(&pinned_rec.file_path).await.unwrap());
        assert!(lookup_record_in_pool(&pool, &t1.url_hash).await.is_none());
        assert!(!tokio::fs::try_exists(&t1.file_path).await.unwrap());
        assert!(lookup_record_in_pool(&pool, &t2.url_hash).await.is_none());
        assert!(lookup_record_in_pool(&pool, &t3.url_hash).await.is_some());

        let stats = get_stats_in_pool(&pool).await;
        assert_eq!(stats.pinned_count, 1);
        assert_eq!(stats.pinned_bytes, 1000);
        assert_eq!(stats.temporary_count, 1);
        assert_eq!(stats.temporary_bytes, 400);

        let _ = tokio::fs::remove_dir_all(&temp_dir).await;
    }

    #[test]
    fn sniffer_rejects_html_and_dangerous_svg() {
        assert!(sniff_safe_image_content_type(b"<html><script>alert(1)</script></html>", Some("image/png")).is_none());
        assert!(sniff_safe_image_content_type(b"<svg onload=alert(1)></svg>", Some("image/svg+xml")).is_none());
        assert_eq!(
            sniff_safe_image_content_type(b"\x89PNG\r\n\x1a\n1234", Some("image/png")),
            Some("image/png")
        );
    }

    #[test]
    fn sha256_path_guard_blocks_traversal() {
        let root = PathBuf::from("/cache/images");
        assert!(safe_image_file_path(&root, "../../etc/passwd").is_err());
        assert!(safe_image_file_path(&root, &url_sha256("https://example.test/a.jpg")).is_ok());
    }
}
