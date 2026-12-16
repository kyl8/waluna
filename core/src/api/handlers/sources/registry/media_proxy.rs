use axum::{
    body::{Body, Bytes},
    extract::Path,
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::Response,
};
use futures::StreamExt;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, VecDeque},
    pin::Pin,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex as StdMutex,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::sync::RwLock;

const SOURCE_PROXY_TTL: Duration = Duration::from_secs(6 * 60 * 60);
const SOURCE_PROXY_MAX_ITEMS: usize = 256;
const SOURCE_PROXY_DEFAULT_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";
static SOURCE_PROXY_COUNTER: AtomicU64 = AtomicU64::new(1);
static SOURCE_PROXY_TARGETS: tokio::sync::OnceCell<
    Arc<RwLock<HashMap<String, SourceProxyTarget>>>,
> = tokio::sync::OnceCell::const_new();

/// Shared HTTP client so range requests reuse TCP/TLS connections instead of
/// re-handshaking on every chunk (a major source of proxy stutter).
static SOURCE_PROXY_CLIENT: tokio::sync::OnceCell<reqwest::Client> =
    tokio::sync::OnceCell::const_new();

// Keep the read-ahead bounded: concurrent ranges each hold a buffer.
const SOURCE_PROXY_READAHEAD_CHUNKS: usize = 16;

// Shared byte-range cache so bytes already downloaded/buffered by the main player
// (and MKV headers / trailing Cues) are served instantaneously (<1ms) to thumbnail
// previews and backward seeks without re-downloading from upstream cloud hosts.
const PROXY_CACHE_CHUNK_SIZE: usize = 64 * 1024;
const PROXY_CACHE_MAX_CHUNKS_PER_TARGET: usize = 768; // ~48 MiB cap per active stream
const PROXY_CACHE_PINNED_HEAD_CHUNKS: u64 = 24; // First 1.5 MiB (MKV header/tracks/chapters)
const PROXY_CACHE_MAX_TAIL_BYTES: usize = 4 * 1024 * 1024; // Last 4 MiB (MKV Cues + trailing attachments)
const PROXY_CACHE_MAX_RECENT_SLICES: usize = 16; // Unaligned MKV Cue/seek entry points (~8 MiB max)
const PROXY_CACHE_MAX_SLICE_BYTES: usize = 512 * 1024;
const PROXY_CACHE_ACTIVE_TARGETS: usize = 1;

#[derive(Default)]
struct SparseRangeCacheInner {
    total_size: Option<u64>,
    content_type: Option<String>,
    blocks: HashMap<u64, Bytes>,
    eviction_order: VecDeque<u64>,
    recent_slices: VecDeque<(u64, Bytes)>,
    tail_slice: Option<(u64, Bytes)>,
}

#[derive(Default)]
struct SparseRangeCache {
    inner: StdMutex<SparseRangeCacheInner>,
}

impl SparseRangeCache {
    fn metadata(&self) -> (Option<u64>, Option<String>) {
        self.inner
            .lock()
            .map(|guard| (guard.total_size, guard.content_type.clone()))
            .unwrap_or((None, None))
    }

    fn set_metadata(&self, total_size: Option<u64>, content_type: Option<String>) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(size) = total_size.filter(|&s| s > 0) {
                guard.total_size = Some(size);
            }
            if guard.content_type.is_none() {
                if let Some(ct) = content_type.filter(|s| !s.trim().is_empty()) {
                    guard.content_type = Some(ct);
                }
            }
        }
    }

    fn insert_block(&self, block_idx: u64, data: Bytes) {
        let Ok(mut guard) = self.inner.lock() else {
            return;
        };
        if guard.blocks.contains_key(&block_idx) {
            return;
        }
        let is_pinned = block_idx < PROXY_CACHE_PINNED_HEAD_CHUNKS
            || guard.total_size.is_some_and(|total| {
                let last_block = total.saturating_sub(1) / PROXY_CACHE_CHUNK_SIZE as u64;
                block_idx + 4 >= last_block
            });
        while guard.blocks.len() >= PROXY_CACHE_MAX_CHUNKS_PER_TARGET {
            let Some(oldest) = guard.eviction_order.pop_front() else {
                break;
            };
            guard.blocks.remove(&oldest);
        }
        guard.blocks.insert(block_idx, data);
        if !is_pinned {
            guard.eviction_order.push_back(block_idx);
        }
    }

    fn insert_tail_slice(&self, start: u64, data: Bytes) {
        if data.is_empty() || data.len() > PROXY_CACHE_MAX_TAIL_BYTES {
            return;
        }
        if let Ok(mut guard) = self.inner.lock() {
            let replace = match &guard.tail_slice {
                Some((existing_start, existing_data)) => {
                    start < *existing_start || data.len() > existing_data.len()
                }
                None => true,
            };
            if replace {
                guard.tail_slice = Some((start, data));
            }
        }
    }

    fn insert_recent_slice(&self, start: u64, data: Bytes) {
        if data.is_empty() || data.len() > PROXY_CACHE_MAX_SLICE_BYTES {
            return;
        }
        if let Ok(mut guard) = self.inner.lock() {
            if guard
                .recent_slices
                .iter()
                .any(|(s, d)| *s <= start && *s + d.len() as u64 >= start + data.len() as u64)
            {
                return;
            }
            while guard.recent_slices.len() >= PROXY_CACHE_MAX_RECENT_SLICES {
                guard.recent_slices.pop_front();
            }
            guard.recent_slices.push_back((start, data));
        }
    }

    fn read_at(&self, offset: u64, end_inclusive: u64) -> Option<Bytes> {
        if offset > end_inclusive {
            return None;
        }
        let guard = self.inner.lock().ok()?;
        let chunk_size = PROXY_CACHE_CHUNK_SIZE as u64;
        let block_idx = offset / chunk_size;
        let in_block = (offset % chunk_size) as usize;
        if let Some(block) = guard.blocks.get(&block_idx) {
            if in_block < block.len() {
                let remaining_req = (end_inclusive - offset + 1) as usize;
                let take = remaining_req.min(block.len() - in_block);
                return Some(block.slice(in_block..in_block + take));
            }
        }
        for (slice_start, slice_bytes) in guard.recent_slices.iter().rev() {
            let slice_end = *slice_start + slice_bytes.len() as u64;
            if offset >= *slice_start && offset < slice_end {
                let rel = (offset - *slice_start) as usize;
                let remaining_req = (end_inclusive - offset + 1) as usize;
                let take = remaining_req.min(slice_bytes.len() - rel);
                return Some(slice_bytes.slice(rel..rel + take));
            }
        }
        if let Some((tail_start, tail_bytes)) = &guard.tail_slice {
            let tail_end = *tail_start + tail_bytes.len() as u64;
            if offset >= *tail_start && offset < tail_end {
                let rel = (offset - *tail_start) as usize;
                let remaining_req = (end_inclusive - offset + 1) as usize;
                let take = remaining_req.min(tail_bytes.len() - rel);
                return Some(tail_bytes.slice(rel..rel + take));
            }
        }
        None
    }

    fn block_count(&self) -> usize {
        self.inner
            .lock()
            .map(|guard| guard.blocks.len())
            .unwrap_or(0)
    }

    fn clear(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.blocks.clear();
            guard.eviction_order.clear();
            guard.recent_slices.clear();
            guard.tail_slice = None;
        }
    }
}

struct BlockTeeWriter {
    cache: Arc<SparseRangeCache>,
    total_size: Option<u64>,
    cursor: u64,
    active_block: Option<(u64, Vec<u8>)>,
    leading_slice: Option<(u64, Vec<u8>)>,
    tail_capture: Option<(u64, Vec<u8>)>,
}

impl BlockTeeWriter {
    fn new(cache: Arc<SparseRangeCache>, start: u64, total_size: Option<u64>) -> Self {
        let tail_capture = total_size.and_then(|total| {
            let remaining = total.saturating_sub(start);
            if remaining > 0 && remaining <= PROXY_CACHE_MAX_TAIL_BYTES as u64 {
                Some((start, Vec::with_capacity(remaining as usize)))
            } else {
                None
            }
        });
        // Capture unaligned seek entry points (e.g., MKV Cue offsets) so repeating
        // or nearby seeks hit RAM even if the consumer disconnects before a full aligned block.
        let leading_slice = if start % (PROXY_CACHE_CHUNK_SIZE as u64) != 0 {
            Some((start, Vec::with_capacity(PROXY_CACHE_CHUNK_SIZE)))
        } else {
            None
        };
        Self {
            cache,
            total_size,
            cursor: start,
            active_block: None,
            leading_slice,
            tail_capture,
        }
    }

    fn flush_partial_captures(&mut self) {
        if let Some((start, buf)) = self.leading_slice.take() {
            if !buf.is_empty() {
                self.cache.insert_recent_slice(start, Bytes::from(buf));
            }
        }
        if let Some((start, buf)) = self.tail_capture.take() {
            if buf.len() >= 1024 {
                self.cache.insert_tail_slice(start, Bytes::from(buf));
            }
        }
    }

    fn push(&mut self, bytes: &[u8]) {
        if bytes.is_empty() {
            return;
        }
        if let Some((lead_start, buf)) = self.leading_slice.as_mut() {
            let remaining = PROXY_CACHE_MAX_SLICE_BYTES.saturating_sub(buf.len());
            if remaining > 0 {
                let take = bytes.len().min(remaining);
                buf.extend_from_slice(&bytes[..take]);
            }
            if buf.len() >= PROXY_CACHE_MAX_SLICE_BYTES {
                let start = *lead_start;
                let finished = std::mem::take(buf);
                self.cache.insert_recent_slice(start, Bytes::from(finished));
                self.leading_slice = None;
            }
        }
        if let Some((tail_start, buf)) = self.tail_capture.as_mut() {
            if buf.len() + bytes.len() <= PROXY_CACHE_MAX_TAIL_BYTES {
                buf.extend_from_slice(bytes);
                if let Some(total) = self.total_size {
                    if *tail_start + buf.len() as u64 == total {
                        let start = *tail_start;
                        let finished = std::mem::take(buf);
                        self.cache.insert_tail_slice(start, Bytes::from(finished));
                        self.tail_capture = None;
                    }
                }
            } else {
                self.tail_capture = None;
            }
        }

        let chunk_size = PROXY_CACHE_CHUNK_SIZE as u64;
        let mut slice = bytes;
        while !slice.is_empty() {
            let block_idx = self.cursor / chunk_size;
            let offset_in_block = (self.cursor % chunk_size) as usize;
            let expected_block_len = self
                .total_size
                .map(|total| {
                    let block_start = block_idx * chunk_size;
                    total.saturating_sub(block_start).min(chunk_size) as usize
                })
                .unwrap_or(PROXY_CACHE_CHUNK_SIZE);

            if expected_block_len == 0 {
                break;
            }

            if offset_in_block == 0 && self.active_block.is_none() {
                if slice.len() >= expected_block_len {
                    self.cache
                        .insert_block(block_idx, Bytes::copy_from_slice(&slice[..expected_block_len]));
                    slice = &slice[expected_block_len..];
                    self.cursor += expected_block_len as u64;
                    continue;
                }
                let mut buf = Vec::with_capacity(expected_block_len);
                buf.extend_from_slice(slice);
                self.cursor += slice.len() as u64;
                self.active_block = Some((block_idx, buf));
                break;
            }

            if let Some((active_idx, mut buf)) = self.active_block.take() {
                if active_idx == block_idx && buf.len() == offset_in_block {
                    let need = expected_block_len.saturating_sub(buf.len());
                    let take = slice.len().min(need);
                    buf.extend_from_slice(&slice[..take]);
                    slice = &slice[take..];
                    self.cursor += take as u64;
                    if buf.len() >= expected_block_len {
                        self.cache.insert_block(block_idx, Bytes::from(buf));
                    } else {
                        self.active_block = Some((active_idx, buf));
                    }
                    continue;
                }
            }

            // Started mid-block: advance to the next aligned block boundary.
            let skip = (expected_block_len - offset_in_block).min(slice.len());
            slice = &slice[skip..];
            self.cursor += skip as u64;
        }
    }
}

impl Drop for BlockTeeWriter {
    fn drop(&mut self) {
        self.flush_partial_captures();
    }
}

async fn source_proxy_client() -> reqwest::Client {
    SOURCE_PROXY_CLIENT
        .get_or_init(|| async {
            reqwest::Client::builder()
                .pool_max_idle_per_host(8)
                .pool_idle_timeout(Duration::from_secs(90))
                .tcp_keepalive(Duration::from_secs(60))
                .connect_timeout(Duration::from_secs(15))
                .build()
                .unwrap_or_else(|_| reqwest::Client::new())
        })
        .await
        .clone()
}

#[derive(Default)]
struct HlsAssetTable {
    urls: Vec<String>,
    url_to_id: HashMap<String, usize>,
}

const MAX_HLS_ASSETS_PER_TARGET: usize = 8192;

impl HlsAssetTable {
    fn register(&mut self, url: String) -> Option<usize> {
        if let Some(&id) = self.url_to_id.get(&url) {
            return Some(id);
        }
        if self.urls.len() >= MAX_HLS_ASSETS_PER_TARGET {
            return None;
        }
        let id = self.urls.len();
        self.url_to_id.insert(url.clone(), id);
        self.urls.push(url);
        Some(id)
    }

    fn get(&self, id: usize) -> Option<&str> {
        self.urls.get(id).map(String::as_str)
    }
}

#[derive(Clone)]
struct SourceProxyTarget {
    url: String,
    headers: HashMap<String, String>,
    content_type: Option<String>,
    hls_assets: Arc<RwLock<HlsAssetTable>>,
    byte_cache: Arc<SparseRangeCache>,
    created_at: Instant,
}

#[derive(Debug, Clone, Copy)]
struct SourceProxyByteRange {
    start: u64,
    end: Option<u64>,
}

pub(super) async fn proxy_source_stream(
    Path((_source_id, token)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    proxy_source_stream_impl(token, headers, false).await
}

pub(super) async fn head_proxy_source_stream(
    Path((_source_id, token)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    proxy_source_stream_impl(token, headers, true).await
}

pub(super) async fn proxy_source_hls_playlist(
    Path((source_id, token)): Path<(String, String)>,
) -> Response {
    proxy_source_hls_playlist_impl(source_id, token, None).await
}

pub(super) async fn proxy_source_hls_asset(
    Path((source_id, token, asset_id, filename)): Path<(String, String, usize, String)>,
    headers: HeaderMap,
) -> Response {
    if filename.eq_ignore_ascii_case("playlist.m3u8") {
        return proxy_source_hls_playlist_impl(source_id, token, Some(asset_id)).await;
    }
    proxy_source_hls_segment_impl(token, asset_id, filename, headers).await
}

pub(super) async fn proxify_source_streams(
    source_id: &str,
    streams: Vec<crate::infra::sources::StreamResult>,
) -> Vec<crate::infra::sources::StreamResult> {
    let mut out = Vec::with_capacity(streams.len());
    for mut stream in streams {
        if should_proxy_stream(&stream) {
            let is_hls = is_hls_source_stream(&stream);
            let token = register_source_proxy_target(source_id, &stream).await;
            stream.url = if is_hls {
                format!(
                    "{}/sources/{}/proxy/{}/playlist.m3u8",
                    source_proxy_base_url(),
                    source_id,
                    token
                )
            } else {
                format!(
                    "{}/sources/{}/proxy/{}",
                    source_proxy_base_url(),
                    source_id,
                    token
                )
            };
            stream.stream_type = Some(if is_hls { "hls" } else { "direct" }.to_string());
        }
        stream.headers.clear();
        out.push(stream);
    }
    out
}

fn is_hls_source_stream(stream: &crate::infra::sources::StreamResult) -> bool {
    stream
        .stream_type
        .as_deref()
        .is_some_and(|kind| kind.eq_ignore_ascii_case("hls"))
        || stream.url.to_ascii_lowercase().contains(".m3u8")
}

fn source_proxy_base_url() -> String {
    std::env::var("WALUNA_API_URL")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "http://127.0.0.1:8080".to_string())
        .trim_end_matches('/')
        .to_string()
}

fn should_proxy_stream(stream: &crate::infra::sources::StreamResult) -> bool {
    if !is_http_source_url(&stream.url) {
        return false;
    }
    match stream.stream_type.as_deref().map(str::to_ascii_lowercase) {
        Some(kind) if matches!(kind.as_str(), "embed" | "magnet" | "torrent") => false,
        _ if !stream.headers.is_empty() => true,
        Some(kind) if matches!(kind.as_str(), "hls" | "proxy" | "direct") => true,
        None => {
            is_direct_media_url(&stream.url) || stream.url.to_ascii_lowercase().contains(".m3u8")
        }
        _ => false,
    }
}

fn is_http_source_url(url: &str) -> bool {
    url.starts_with("http://") || url.starts_with("https://")
}

fn is_direct_media_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    is_http_source_url(&lower)
        && (lower.contains("type=video/")
            || lower.contains("type=audio/")
            || lower.split(['?', '#']).next().is_some_and(|path| {
                path.ends_with(".mp4")
                    || path.ends_with(".webm")
                    || path.ends_with(".m4v")
                    || path.ends_with(".mov")
                    || path.ends_with(".mkv")
            }))
}
/// Reads a string value from a stream's `raw` payload. The source runtime stores
/// the entire JS stream object in `StreamResult.raw`, so keys the source put under
/// its own `raw: { ... }` end up nested at `raw.raw.<key>`. Check both the nested
/// `raw` object and the top level so either manifest shape works.
fn stream_raw_string(raw: &Value, key: &str) -> Option<String> {
    raw.get("raw")
        .and_then(|nested| nested.get(key))
        .and_then(|value| value.as_str())
        .or_else(|| raw.get(key).and_then(|value| value.as_str()))
        .map(str::to_string)
}

async fn register_source_proxy_target(
    source_id: &str,
    stream: &crate::infra::sources::StreamResult,
) -> String {
    let store = source_proxy_store().await;
    let now = Instant::now();
    let token = format!(
        "{}-{}-{}",
        source_id,
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_millis())
            .unwrap_or_default(),
        SOURCE_PROXY_COUNTER.fetch_add(1, Ordering::Relaxed)
    );

    let mut guard = store.write().await;
    guard.retain(|_, target| target.created_at.elapsed() <= SOURCE_PROXY_TTL);
    if guard.len() >= SOURCE_PROXY_MAX_ITEMS {
        if let Some(oldest_token) = guard
            .iter()
            .min_by_key(|(_, target)| target.created_at)
            .map(|(token, _)| token.clone())
        {
            guard.remove(&oldest_token);
        }
    }
    // Keep byte caches populated only on the most recent active streams so RAM
    // stays bounded across long binge-watching sessions.
    let mut cached_targets: Vec<(Instant, Arc<SparseRangeCache>)> = guard
        .values()
        .map(|target| (target.created_at, Arc::clone(&target.byte_cache)))
        .collect();
    if cached_targets.len() >= PROXY_CACHE_ACTIVE_TARGETS {
        cached_targets.sort_by_key(|(created_at, _)| *created_at);
        let to_clear = cached_targets
            .len()
            .saturating_sub(PROXY_CACHE_ACTIVE_TARGETS.saturating_sub(1));
        for (_, old_cache) in cached_targets.into_iter().take(to_clear) {
            old_cache.clear();
        }
    }
    let target = SourceProxyTarget {
        url: stream.url.clone(),
        headers: stream.headers.clone(),
        content_type: stream_raw_string(&stream.raw, "contentType"),
        hls_assets: Arc::new(RwLock::new(HlsAssetTable::default())),
        byte_cache: Arc::new(SparseRangeCache::default()),
        created_at: now,
    };
    guard.insert(token.clone(), target);
    token
}

async fn source_proxy_store() -> Arc<RwLock<HashMap<String, SourceProxyTarget>>> {
    SOURCE_PROXY_TARGETS
        .get_or_init(|| async { Arc::new(RwLock::new(HashMap::new())) })
        .await
        .clone()
}

async fn source_proxy_target(token: &str) -> Result<SourceProxyTarget, &'static str> {
    let store = source_proxy_store().await;
    let target = store
        .read()
        .await
        .get(token)
        .cloned()
        .ok_or("Source stream token expired or missing")?;
    if target.created_at.elapsed() > SOURCE_PROXY_TTL {
        store.write().await.remove(token);
        return Err("Source stream token expired");
    }
    Ok(target)
}

async fn get_valid_source_proxy_target(token: &str) -> Result<SourceProxyTarget, Response> {
    source_proxy_target(token)
        .await
        .map_err(|message| source_proxy_error(StatusCode::NOT_FOUND, message))
}

fn apply_proxy_request_headers(
    mut request: reqwest::RequestBuilder,
    headers: &HashMap<String, String>,
) -> reqwest::RequestBuilder {
    if !has_upstream_header(headers, "user-agent") {
        request = request.header(reqwest::header::USER_AGENT, SOURCE_PROXY_DEFAULT_USER_AGENT);
    }
    for (key, value) in headers {
        if is_safe_upstream_header(key) {
            request = request.header(key, value);
        }
    }
    request
}

async fn proxy_source_hls_playlist_impl(
    _source_id: String,
    token: String,
    asset_id: Option<usize>,
) -> Response {
    let target = match get_valid_source_proxy_target(&token).await {
        Ok(target) => target,
        Err(response) => return response,
    };

    let upstream_url = match asset_id {
        Some(id) => {
            let assets = target.hls_assets.read().await;
            let Some(url) = assets.get(id) else {
                return source_proxy_error(StatusCode::NOT_FOUND, "HLS playlist asset not found");
            };
            url.to_string()
        }
        None => target.url.clone(),
    };

    let client = source_proxy_client().await;
    let request = apply_proxy_request_headers(client.get(&upstream_url), &target.headers);
    let upstream = match tokio::time::timeout(Duration::from_secs(20), request.send()).await {
        Ok(Ok(response)) => response,
        Ok(Err(err)) => return source_proxy_error(StatusCode::BAD_GATEWAY, &err.to_string()),
        Err(_) => return source_proxy_error(StatusCode::GATEWAY_TIMEOUT, "HLS playlist timed out"),
    };

    let status =
        StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let final_url = upstream.url().clone();
    if !upstream.status().is_success() {
        return source_proxy_error(
            status,
            &format!("Upstream HLS playlist returned HTTP {}", status.as_u16()),
        );
    }

    let body = match tokio::time::timeout(Duration::from_secs(20), upstream.text()).await {
        Ok(Ok(text)) => text,
        Ok(Err(err)) => return source_proxy_error(StatusCode::BAD_GATEWAY, &err.to_string()),
        Err(_) => {
            return source_proxy_error(StatusCode::GATEWAY_TIMEOUT, "HLS playlist body timed out")
        }
    };

    let asset_prefix = if asset_id.is_some() {
        ".."
    } else {
        "hls-asset"
    };
    let Some(rewritten) = rewrite_hls_playlist(asset_prefix, &final_url, &body, &target).await
    else {
        return source_proxy_error(
            StatusCode::BAD_GATEWAY,
            "Upstream HLS playlist has too many assets",
        );
    };
    Response::builder()
        .status(StatusCode::OK)
        .header(
            header::CONTENT_TYPE,
            "application/vnd.apple.mpegurl; charset=utf-8",
        )
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "no-store, max-age=0")
        .body(Body::from(rewritten))
        .unwrap()
}

async fn proxy_source_hls_segment_impl(
    token: String,
    asset_id: usize,
    filename: String,
    headers: HeaderMap,
) -> Response {
    let target = match get_valid_source_proxy_target(&token).await {
        Ok(target) => target,
        Err(response) => return response,
    };

    let upstream_url = {
        let assets = target.hls_assets.read().await;
        let Some(url) = assets.get(asset_id) else {
            return source_proxy_error(StatusCode::NOT_FOUND, "HLS segment asset not found");
        };
        url.to_string()
    };

    let client = source_proxy_client().await;
    let mut request = apply_proxy_request_headers(client.get(&upstream_url), &target.headers);
    if let Some(range) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        request = request.header(reqwest::header::RANGE, range);
    }

    let upstream = match tokio::time::timeout(Duration::from_secs(30), request.send()).await {
        Ok(Ok(response)) => response,
        Ok(Err(err)) => return source_proxy_error(StatusCode::BAD_GATEWAY, &err.to_string()),
        Err(_) => return source_proxy_error(StatusCode::GATEWAY_TIMEOUT, "HLS segment timed out"),
    };

    let upstream_status =
        StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let upstream_headers = upstream.headers().clone();
    let raw_content_type = upstream_headers
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();

    let mut byte_stream = upstream.bytes_stream();
    let first_chunk = if upstream_status.is_success() {
        match tokio::time::timeout(Duration::from_secs(20), byte_stream.next()).await {
            Ok(Some(Ok(bytes))) => Some(bytes),
            Ok(Some(Err(err))) => {
                return source_proxy_error(StatusCode::BAD_GATEWAY, &err.to_string())
            }
            Ok(None) => None,
            Err(_) => {
                return source_proxy_error(StatusCode::GATEWAY_TIMEOUT, "HLS segment timed out")
            }
        }
    } else {
        None
    };

    let effective_content_type = resolve_hls_segment_content_type(
        &filename,
        raw_content_type,
        first_chunk.as_deref().unwrap_or(&[]),
    );

    let mut builder = Response::builder()
        .status(upstream_status)
        .header(header::CONTENT_TYPE, effective_content_type)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Accept-Ranges, Content-Length, Content-Range, Content-Type",
        )
        .header(header::CACHE_CONTROL, "no-store, max-age=0");

    for source_header in [
        reqwest::header::CONTENT_LENGTH,
        reqwest::header::CONTENT_RANGE,
        reqwest::header::CONTENT_ENCODING,
    ] {
        if let Some(value) = upstream_headers.get(&source_header) {
            if let Ok(value) = HeaderValue::from_bytes(value.as_bytes()) {
                builder = builder.header(source_header.as_str(), value);
            }
        }
    }

    let head = match first_chunk {
        Some(chunk) => futures::stream::iter(vec![Ok::<Bytes, reqwest::Error>(chunk)]),
        None => futures::stream::iter(Vec::<Result<Bytes, reqwest::Error>>::new()),
    };
    builder
        .body(Body::from_stream(buffered_source_proxy_stream(
            head.chain(byte_stream),
        )))
        .unwrap()
}

fn resolve_hls_segment_content_type(
    filename: &str,
    upstream_ct: &str,
    first_bytes: &[u8],
) -> &'static str {
    if filename.eq_ignore_ascii_case("key.bin") {
        return "application/octet-stream";
    }
    if filename.eq_ignore_ascii_case("init.mp4") {
        return "video/mp4";
    }
    let normalized = upstream_ct.to_ascii_lowercase();
    if normalized.starts_with("video/") && normalized != "video/mp2t" {
        if first_bytes.first() == Some(&0x47) {
            return "video/mp2t";
        }
        return "video/mp4";
    }
    if normalized == "video/mp2t" || first_bytes.first() == Some(&0x47) {
        return "video/mp2t";
    }
    // Providers like AnimeFire/akumast disguise CMAF/fMP4 segments under
    // `image/jpeg` with `.jpg` URLs; normalize the MIME type for MSE/hls.js.
    "video/mp4"
}

async fn rewrite_hls_playlist(
    asset_prefix: &str,
    base_url: &url::Url,
    playlist: &str,
    target: &SourceProxyTarget,
) -> Option<String> {
    let mut table = target.hls_assets.write().await;
    let previous_len = table.urls.len();
    let rewritten = rewrite_hls_playlist_with_table(asset_prefix, base_url, playlist, &mut table);
    if rewritten.is_none() {
        // Failed playlists never consume slots needed by another variant.
        table.urls.truncate(previous_len);
        table.url_to_id.retain(|_, id| *id < previous_len);
    }
    rewritten
}

fn rewrite_hls_playlist_with_table(
    asset_prefix: &str,
    base_url: &url::Url,
    playlist: &str,
    table: &mut HlsAssetTable,
) -> Option<String> {
    let mut out = Vec::new();
    let mut expect_variant_playlist = false;

    for raw_line in playlist.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            out.push(String::new());
            continue;
        }

        if trimmed.starts_with('#') {
            if trimmed.starts_with("#EXT-X-STREAM-INF") {
                expect_variant_playlist = true;
                out.push(raw_line.to_string());
                continue;
            }
            if trimmed.starts_with("#EXT-X-I-FRAME-STREAM-INF")
                || trimmed.starts_with("#EXT-X-MEDIA")
            {
                out.push(rewrite_hls_uri_attribute(
                    raw_line,
                    base_url,
                    asset_prefix,
                    "playlist.m3u8",
                    table,
                )?);
                continue;
            }
            if trimmed.starts_with("#EXT-X-MAP") {
                out.push(rewrite_hls_uri_attribute(
                    raw_line,
                    base_url,
                    asset_prefix,
                    "init.mp4",
                    table,
                )?);
                continue;
            }
            if trimmed.starts_with("#EXT-X-KEY") {
                out.push(rewrite_hls_uri_attribute(
                    raw_line,
                    base_url,
                    asset_prefix,
                    "key.bin",
                    table,
                )?);
                continue;
            }
            out.push(raw_line.to_string());
            continue;
        }

        let resolved = base_url
            .join(trimmed)
            .map(|u| u.to_string())
            .unwrap_or_else(|_| trimmed.to_string());
        let asset_name = if expect_variant_playlist || looks_like_hls_playlist_uri(&resolved) {
            "playlist.m3u8"
        } else {
            "seg.m4s"
        };
        expect_variant_playlist = false;

        let asset_id = table.register(resolved)?;
        // Use relative paths so HLS playlists work both directly on `/sources/...`
        // and behind `/api/sources/...` reverse proxies (e.g. Android via Vite dev proxy).
        out.push(format!("{}/{}/{}", asset_prefix, asset_id, asset_name));
    }

    Some(out.join("\n"))
}

fn looks_like_hls_playlist_uri(uri: &str) -> bool {
    let path = uri
        .split(['?', '#'])
        .next()
        .unwrap_or(uri)
        .to_ascii_lowercase();
    path.ends_with(".m3u8") || path.ends_with("/p.jpg") || path.ends_with("/h.jpg")
}

fn rewrite_hls_uri_attribute(
    line: &str,
    base_url: &url::Url,
    asset_prefix: &str,
    asset_name: &str,
    table: &mut HlsAssetTable,
) -> Option<String> {
    let Some(uri_start) = line.find("URI=\"") else {
        return Some(line.to_string());
    };
    let value_start = uri_start + 5;
    let Some(rel_end) = line[value_start..].find('"') else {
        return Some(line.to_string());
    };
    let raw_uri = &line[value_start..value_start + rel_end];
    let resolved = base_url
        .join(raw_uri)
        .map(|u| u.to_string())
        .unwrap_or_else(|_| raw_uri.to_string());
    let asset_id = table.register(resolved)?;
    let proxied = format!("{}/{}/{}", asset_prefix, asset_id, asset_name);
    Some(format!(
        "{}{}{}",
        &line[..value_start],
        proxied,
        &line[value_start + rel_end..]
    ))
}

async fn proxy_source_stream_impl(token: String, headers: HeaderMap, head_only: bool) -> Response {
    let target = match get_valid_source_proxy_target(&token).await {
        Ok(target) => target,
        Err(response) => return response,
    };

    let incoming_range = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok());
    let requested_range = parse_source_proxy_range(incoming_range);

    // Fast path: serve HEAD metadata or already-buffered byte ranges straight from
    // the shared local cache (<1ms) without making a redundant upstream request.
    let (cached_total, cached_ct) = target.byte_cache.metadata();
    if let Some(total) = cached_total.filter(|&t| t > 0) {
        let ct = cached_ct
            .or_else(|| target.content_type.clone())
            .unwrap_or_else(|| "application/octet-stream".to_string());
        let safe_ct = HeaderValue::from_str(ct.trim())
            .unwrap_or_else(|_| HeaderValue::from_static("application/octet-stream"));
        if head_only {
            let mut builder = Response::builder()
                .status(if requested_range.is_some() {
                    StatusCode::PARTIAL_CONTENT
                } else {
                    StatusCode::OK
                })
                .header(header::CONTENT_TYPE, safe_ct)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .header(
                    header::ACCESS_CONTROL_EXPOSE_HEADERS,
                    "Accept-Ranges, Content-Length, Content-Range, Content-Type",
                )
                .header(header::CACHE_CONTROL, "no-store, max-age=0");
            if let Some(range) = requested_range {
                if range.start >= total {
                    return Response::builder()
                        .status(StatusCode::RANGE_NOT_SATISFIABLE)
                        .header(header::CONTENT_RANGE, format!("bytes */{}", total))
                        .header(header::ACCEPT_RANGES, "bytes")
                        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                        .body(Body::empty())
                        .unwrap();
                }
                let end = range.end.unwrap_or(total - 1).min(total - 1);
                builder = builder
                    .header(header::CONTENT_LENGTH, (end - range.start + 1).to_string())
                    .header(
                        header::CONTENT_RANGE,
                        format!("bytes {}-{}/{}", range.start, end, total),
                    );
            } else {
                builder = builder.header(header::CONTENT_LENGTH, total.to_string());
            }
            return builder.body(Body::empty()).unwrap();
        }

        let start = requested_range.map(|r| r.start).unwrap_or(0);
        if start >= total {
            return Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{}", total))
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .body(Body::empty())
                .unwrap();
        }
        let end = requested_range
            .and_then(|r| r.end)
            .unwrap_or(total - 1)
            .min(total - 1);
        if end >= start && target.byte_cache.read_at(start, end).is_some() {
            tracing::debug!(
                start,
                end,
                total,
                blocks = target.byte_cache.block_count(),
                "Source proxy range served from local byte cache"
            );
            let status = if requested_range.is_some() {
                StatusCode::PARTIAL_CONTENT
            } else {
                StatusCode::OK
            };
            let mut builder = Response::builder()
                .status(status)
                .header(header::CONTENT_TYPE, safe_ct)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .header(
                    header::ACCESS_CONTROL_EXPOSE_HEADERS,
                    "Accept-Ranges, Content-Length, Content-Range, Content-Type",
                )
                .header(header::CACHE_CONTROL, "no-store, max-age=0")
                .header(header::CONTENT_LENGTH, (end - start + 1).to_string());
            if requested_range.is_some() {
                builder = builder.header(
                    header::CONTENT_RANGE,
                    format!("bytes {}-{}/{}", start, end, total),
                );
            }
            return builder
                .body(Body::from_stream(cached_then_upstream_stream(
                    target, start, end, total,
                )))
                .unwrap();
        }
    }

    let client = source_proxy_client().await;
    let mut request = apply_proxy_request_headers(client.get(&target.url), &target.headers);

    if let Some(range) = incoming_range {
        request = request.header(reqwest::header::RANGE, range);
    } else if head_only {
        request = request.header(reqwest::header::RANGE, "bytes=0-0");
    }

    let upstream = match tokio::time::timeout(Duration::from_secs(30), request.send()).await {
        Ok(Ok(response)) => response,
        Ok(Err(err)) => return source_proxy_error(StatusCode::BAD_GATEWAY, &err.to_string()),
        Err(_) => {
            return source_proxy_error(StatusCode::GATEWAY_TIMEOUT, "Source stream timed out")
        }
    };

    // If upstream ignored Range and returned a plain 200 without Content-Length,
    // the browser can't tell the stream is seekable and buffers the whole video
    // in RAM. Probe the size with a HEAD so we can synthesize a 206 / advertise
    // Content-Length, letting the <video> element evict played data.
    let fallback_total = if !head_only
        && upstream.status().as_u16() == 200
        && upstream
            .headers()
            .get(reqwest::header::CONTENT_LENGTH)
            .is_none()
    {
        head_probe_content_length(&client, &target).await
    } else {
        None
    };

    build_source_proxy_response(
        upstream,
        target.content_type,
        Some(target.byte_cache),
        head_only,
        requested_range,
        fallback_total,
    )
    .await
}

/// Best-effort HEAD probe to learn the upstream total byte size when a GET
/// response omits Content-Length. Returns None on any failure (host blocks HEAD,
/// timeout, non-success), in which case the caller falls back to passthrough.
async fn head_probe_content_length(
    client: &reqwest::Client,
    target: &SourceProxyTarget,
) -> Option<u64> {
    let request = apply_proxy_request_headers(client.head(&target.url), &target.headers);
    let resp = tokio::time::timeout(Duration::from_secs(10), request.send())
        .await
        .ok()?
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.headers()
        .get(reqwest::header::CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok())
}

fn parse_content_range_header(value: Option<&str>) -> Option<(u64, u64, u64)> {
    let trimmed = value?.trim();
    let raw = trimmed
        .strip_prefix("bytes ")
        .or_else(|| trimmed.strip_prefix("Bytes "))
        .or_else(|| trimmed.strip_prefix("BYTES "))?;
    let (range_part, total_part) = raw.split_once('/')?;
    let total = total_part.trim().parse::<u64>().ok()?;
    let (start_s, end_s) = range_part.split_once('-')?;
    let start = start_s.trim().parse::<u64>().ok()?;
    let end = end_s.trim().parse::<u64>().ok()?;
    Some((start, end, total))
}

async fn build_source_proxy_response(
    upstream: reqwest::Response,
    fallback_content_type: Option<String>,
    byte_cache: Option<Arc<SparseRangeCache>>,
    head_only: bool,
    requested_range: Option<SourceProxyByteRange>,
    fallback_total: Option<u64>,
) -> Response {
    let upstream_status =
        StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let headers = upstream.headers().clone();
    let content_type = headers
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string)
        .or(fallback_content_type)
        .unwrap_or_else(|| "application/octet-stream".to_string());
    let upstream_content_length = headers
        .get(reqwest::header::CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok());
    // When upstream returns 200 without Content-Length, fall back to the size
    // learned via a HEAD probe so we can still synthesize a seekable 206.
    let effective_content_length = upstream_content_length.or(fallback_total);

    let synthetic_range = if upstream_status == StatusCode::OK {
        requested_range.and_then(|range| {
            let total = effective_content_length?;
            if total == 0 || range.start >= total {
                return None;
            }
            let end = range.end.unwrap_or(total.saturating_sub(1)).min(total - 1);
            if end < range.start {
                return None;
            }
            Some((range.start, end, total))
        })
    } else {
        None
    };

    if let (StatusCode::OK, Some(range), Some(total)) =
        (upstream_status, requested_range, effective_content_length)
    {
        if total > 0 && range.start >= total {
            return Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{}", total))
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .body(Body::empty())
                .unwrap();
        }
    }

    let safe_content_type = HeaderValue::from_str(content_type.trim())
        .unwrap_or_else(|_| HeaderValue::from_static("application/octet-stream"));

    let head_total_from_range =
        if head_only && requested_range.is_none() && upstream_status == StatusCode::PARTIAL_CONTENT
        {
            headers
                .get(reqwest::header::CONTENT_RANGE)
                .and_then(|value| value.to_str().ok())
                .and_then(|value| value.rsplit('/').next())
                .and_then(|value| value.trim().parse::<u64>().ok())
        } else {
            None
        };

    let status = if head_total_from_range.is_some() {
        StatusCode::OK
    } else if synthetic_range.is_some() {
        StatusCode::PARTIAL_CONTENT
    } else {
        upstream_status
    };

    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, safe_content_type)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Accept-Ranges, Content-Length, Content-Range, Content-Type",
        )
        .header(header::CACHE_CONTROL, "no-store, max-age=0");

    if let Some(total) = head_total_from_range {
        builder = builder.header(header::CONTENT_LENGTH, total.to_string());
    } else if let Some((start, end, total)) = synthetic_range {
        builder = builder
            .header(header::CONTENT_LENGTH, (end - start + 1).to_string())
            .header(
                header::CONTENT_RANGE,
                format!("bytes {}-{}/{}", start, end, total),
            );
    } else {
        for source_header in [
            reqwest::header::CONTENT_LENGTH,
            reqwest::header::CONTENT_RANGE,
            reqwest::header::CONTENT_ENCODING,
        ] {
            if let Some(value) = headers.get(&source_header) {
                if let Ok(value) = HeaderValue::from_bytes(value.as_bytes()) {
                    builder = builder.header(source_header.as_str(), value);
                }
            }
        }
        // Advertise the HEAD-probed size when upstream sent a 200 with no
        // Content-Length and no Content-Encoding, so the browser knows the
        // stream is seekable and issues Range requests (which hit the 206 path)
        // instead of buffering the whole file in RAM.
        if upstream_content_length.is_none()
            && headers.get(reqwest::header::CONTENT_ENCODING).is_none()
        {
            if let Some(total) = fallback_total {
                builder = builder.header(header::CONTENT_LENGTH, total.to_string());
            }
        }
    }

    let parsed_upstream_range = parse_content_range_header(
        headers
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|value| value.to_str().ok()),
    );
    let can_cache_bytes = headers
        .get(reqwest::header::CONTENT_ENCODING)
        .and_then(|value| value.to_str().ok())
        .map(|enc| enc.trim().eq_ignore_ascii_case("identity"))
        .unwrap_or(true);
    let known_total = parsed_upstream_range
        .map(|(_, _, total)| total)
        .or_else(|| {
            if upstream_status == StatusCode::OK {
                effective_content_length
            } else {
                None
            }
        });
    tracing::debug!(
        status = upstream_status.as_u16(),
        can_cache_bytes,
        known_total = ?known_total,
        requested_start = ?requested_range.map(|r| r.start),
        blocks = byte_cache.as_ref().map(|c| c.block_count()).unwrap_or(0),
        "Source proxy upstream range response"
    );
    if can_cache_bytes {
        if let Some(cache) = byte_cache.as_ref() {
            cache.set_metadata(known_total, Some(content_type.clone()));
        }
    }

    if head_only {
        return builder.body(Body::empty()).unwrap();
    }

    if let Some((start, end, _total)) = synthetic_range {
        let length = end - start + 1;
        let tee = if can_cache_bytes {
            byte_cache.map(|cache| BlockTeeWriter::new(cache, start, known_total))
        } else {
            None
        };
        return builder
            .body(Body::from_stream(buffered_source_proxy_stream_with_tee(
                slice_source_proxy_stream(upstream.bytes_stream(), start, length),
                tee,
            )))
            .unwrap();
    }

    let stream_start = match (upstream_status, parsed_upstream_range) {
        (StatusCode::PARTIAL_CONTENT, Some((start, _, _))) => Some(start),
        (StatusCode::OK, _) => Some(0),
        _ => None,
    };
    let tee = if can_cache_bytes {
        stream_start.and_then(|start| {
            byte_cache.map(|cache| BlockTeeWriter::new(cache, start, known_total))
        })
    } else {
        None
    };

    builder
        .body(Body::from_stream(buffered_source_proxy_stream_with_tee(
            upstream.bytes_stream(),
            tee,
        )))
        .unwrap()
}

fn parse_source_proxy_range(value: Option<&str>) -> Option<SourceProxyByteRange> {
    let value = value?.trim();
    let range = value.strip_prefix("bytes=")?;
    if range.contains(',') {
        return None;
    }

    let (start, end) = range.split_once('-')?;
    if start.trim().is_empty() {
        return None;
    }

    let start = start.trim().parse::<u64>().ok()?;
    let end = if end.trim().is_empty() {
        None
    } else {
        Some(end.trim().parse::<u64>().ok()?)
    };

    Some(SourceProxyByteRange { start, end })
}

/// Wraps an upstream byte stream with a bounded read-ahead buffer. A background
/// task eagerly pulls up to `SOURCE_PROXY_READAHEAD_CHUNKS` chunks from the origin
/// while the player consumes at its own pace, smoothing out upstream latency
/// spikes (GDrive/Cloudflare) that would otherwise starve the player and stutter.
fn buffered_source_proxy_stream(
    stream: impl futures::Stream<Item = Result<Bytes, reqwest::Error>> + Send + 'static,
) -> impl futures::Stream<Item = Result<Bytes, std::io::Error>> + Send + 'static {
    buffered_source_proxy_stream_with_tee(stream, None)
}

fn buffered_source_proxy_stream_with_tee(
    stream: impl futures::Stream<Item = Result<Bytes, reqwest::Error>> + Send + 'static,
    mut tee: Option<BlockTeeWriter>,
) -> impl futures::Stream<Item = Result<Bytes, std::io::Error>> + Send + 'static {
    let (tx, rx) =
        tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(SOURCE_PROXY_READAHEAD_CHUNKS);

    tokio::spawn(async move {
        let mut stream = Box::pin(stream);
        loop {
            let item = tokio::select! {
                biased;
                _ = tx.closed() => break,
                next = stream.next() => match next {
                    Some(item) => item,
                    None => break,
                },
            };
            let mapped = item.map_err(std::io::Error::other);
            if let (Ok(ref bytes), Some(writer)) = (&mapped, tee.as_mut()) {
                writer.push(bytes);
            }
            let is_err = mapped.is_err();
            // If the receiver is gone (player disconnected / seeked), stop pulling.
            if tx.send(mapped).await.is_err() {
                break;
            }
            if is_err {
                break;
            }
        }
    });

    futures::stream::unfold(rx, |mut rx| async move {
        rx.recv().await.map(|item| (item, rx))
    })
}

/// Serves contiguous bytes from the shared local cache immediately (<1ms),
/// and only opens an upstream continuation Range request if the consumer reads
/// past the cached frontier (also teeing the continuation back into the cache).
fn cached_then_upstream_stream(
    target: SourceProxyTarget,
    start: u64,
    end: u64,
    total: u64,
) -> impl futures::Stream<Item = Result<Bytes, std::io::Error>> + Send + 'static {
    let (tx, rx) =
        tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(SOURCE_PROXY_READAHEAD_CHUNKS);

    tokio::spawn(async move {
        let mut cursor = start;
        while cursor <= end {
            if tx.is_closed() {
                return;
            }
            if let Some(chunk) = target.byte_cache.read_at(cursor, end) {
                let len = chunk.len() as u64;
                if tx.send(Ok(chunk)).await.is_err() {
                    return;
                }
                cursor += len;
                continue;
            }
            // Reached the frontier of locally cached bytes; seamlessly continue from upstream.
            let client = source_proxy_client().await;
            let request = apply_proxy_request_headers(client.get(&target.url), &target.headers)
                .header(reqwest::header::RANGE, format!("bytes={}-{}", cursor, end));
            let upstream = match tokio::time::timeout(Duration::from_secs(30), request.send()).await
            {
                Ok(Ok(resp)) if resp.status().is_success() => resp,
                Ok(Ok(resp)) => {
                    let _ = tx
                        .send(Err(std::io::Error::other(format!(
                            "Upstream continuation returned HTTP {}",
                            resp.status().as_u16()
                        ))))
                        .await;
                    return;
                }
                Ok(Err(err)) => {
                    let _ = tx.send(Err(std::io::Error::other(err))).await;
                    return;
                }
                Err(_) => {
                    let _ = tx
                        .send(Err(std::io::Error::new(
                            std::io::ErrorKind::TimedOut,
                            "Upstream continuation timed out",
                        )))
                        .await;
                    return;
                }
            };
            let upstream_status = upstream.status().as_u16();
            let mut tee = BlockTeeWriter::new(Arc::clone(&target.byte_cache), cursor, Some(total));
            let mut stream: Pin<
                Box<dyn futures::Stream<Item = Result<Bytes, reqwest::Error>> + Send>,
            > = if upstream_status == 200 {
                Box::pin(slice_source_proxy_stream(
                    upstream.bytes_stream(),
                    cursor,
                    end - cursor + 1,
                ))
            } else {
                Box::pin(upstream.bytes_stream())
            };
            loop {
                let item = tokio::select! {
                    biased;
                    _ = tx.closed() => return,
                    next = stream.next() => match next {
                        Some(item) => item,
                        None => return,
                    },
                };
                let mapped = item.map_err(std::io::Error::other);
                if let Ok(ref bytes) = mapped {
                    tee.push(bytes);
                }
                let is_err = mapped.is_err();
                if tx.send(mapped).await.is_err() || is_err {
                    return;
                }
            }
        }
    });

    futures::stream::unfold(rx, |mut rx| async move {
        rx.recv().await.map(|item| (item, rx))
    })
}

fn slice_source_proxy_stream(
    stream: impl futures::Stream<Item = Result<Bytes, reqwest::Error>> + Send + 'static,
    skip_bytes: u64,
    take_bytes: u64,
) -> impl futures::Stream<Item = Result<Bytes, reqwest::Error>> + Send + 'static {
    type BoxedSourceStream =
        Pin<Box<dyn futures::Stream<Item = Result<Bytes, reqwest::Error>> + Send>>;

    futures::stream::unfold(
        (
            Box::pin(stream) as BoxedSourceStream,
            skip_bytes,
            take_bytes,
        ),
        |(mut stream, mut skip, mut remaining)| async move {
            while remaining > 0 {
                match stream.next().await {
                    Some(Ok(chunk)) => {
                        let chunk_len = chunk.len() as u64;
                        if skip >= chunk_len {
                            skip -= chunk_len;
                            continue;
                        }

                        let start = skip as usize;
                        skip = 0;
                        let available = chunk_len - start as u64;
                        let take = available.min(remaining) as usize;
                        remaining -= take as u64;

                        return Some((
                            Ok(chunk.slice(start..start + take)),
                            (stream, skip, remaining),
                        ));
                    }
                    Some(Err(err)) => return Some((Err(err), (stream, skip, 0))),
                    None => return None,
                }
            }

            None
        },
    )
}

fn source_proxy_error(status: StatusCode, message: &str) -> Response {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(Body::from(
            json!({
                "ok": false,
                "error": message,
            })
            .to_string(),
        ))
        .unwrap()
}

fn has_upstream_header(headers: &HashMap<String, String>, name: &str) -> bool {
    headers.keys().any(|key| key.eq_ignore_ascii_case(name))
}

fn is_safe_upstream_header(name: &str) -> bool {
    let normalized = name.to_ascii_lowercase();
    matches!(
        normalized.as_str(),
        "accept"
            | "accept-language"
            | "authorization"
            | "cache-control"
            | "cookie"
            | "origin"
            | "pragma"
            | "priority"
            | "referer"
            | "sec-ch-ua"
            | "sec-ch-ua-mobile"
            | "sec-ch-ua-platform"
            | "sec-fetch-dest"
            | "sec-fetch-mode"
            | "sec-fetch-site"
            | "sec-fetch-user"
            | "sec-gpc"
            | "upgrade-insecure-requests"
            | "user-agent"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hls_asset_limit_preserves_existing_ids() {
        let mut table = HlsAssetTable::default();
        for id in 0..MAX_HLS_ASSETS_PER_TARGET {
            assert_eq!(table.register(id.to_string()), Some(id));
        }
        let last = MAX_HLS_ASSETS_PER_TARGET - 1;
        assert_eq!(table.register("overflow".to_string()), None);
        assert_eq!(table.get(last), Some(last.to_string().as_str()));
        assert_eq!(table.register(last.to_string()), Some(last));
    }

    #[test]
    fn hls_playlist_rewriter_maps_disguised_jpg_variants_and_segments_to_proxy() {
        let master = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100\n3km8y5UfHj0/p.jpg\n";
        let master_url = url::Url::parse("https://akumast.net/i/tok123/h.jpg").unwrap();
        let mut table = HlsAssetTable::default();
        let rewritten_master =
            rewrite_hls_playlist_with_table("hls-asset", &master_url, master, &mut table).unwrap();
        assert!(rewritten_master.contains("hls-asset/0/playlist.m3u8"));
        assert!(!rewritten_master.contains("/sources/"));
        let api_master = url::Url::parse(
            "http://192.168.1.7:3000/api/sources/animefire/proxy/tok-1/playlist.m3u8",
        )
        .unwrap();
        let resolved_variant = api_master.join("hls-asset/0/playlist.m3u8").unwrap();
        assert_eq!(
            resolved_variant.as_str(),
            "http://192.168.1.7:3000/api/sources/animefire/proxy/tok-1/hls-asset/0/playlist.m3u8"
        );
        assert_eq!(
            table.get(0),
            Some("https://akumast.net/i/tok123/3km8y5UfHj0/p.jpg")
        );

        let media = "#EXTM3U\n#EXT-X-MAP:URI=\"i.jpg\"\n#EXTINF:6.0,\n1.jpg\n";
        let media_url = url::Url::parse("https://akumast.net/i/tok123/3km8y5UfHj0/p.jpg").unwrap();
        let rewritten_media =
            rewrite_hls_playlist_with_table("..", &media_url, media, &mut table).unwrap();
        assert!(rewritten_media.contains("#EXT-X-MAP:URI=\"../1/init.mp4\""));
        assert!(rewritten_media.contains("../2/seg.m4s"));
        assert_eq!(
            resolved_variant.join("../1/init.mp4").unwrap().as_str(),
            "http://192.168.1.7:3000/api/sources/animefire/proxy/tok-1/hls-asset/1/init.mp4"
        );
        assert_eq!(
            resolved_variant.join("../2/seg.m4s").unwrap().as_str(),
            "http://192.168.1.7:3000/api/sources/animefire/proxy/tok-1/hls-asset/2/seg.m4s"
        );
        assert_eq!(
            resolve_hls_segment_content_type("seg.m4s", "image/jpeg", &[0x00, 0x00, 0x00, 0x18]),
            "video/mp4"
        );
        assert_eq!(
            resolve_hls_segment_content_type("seg.m4s", "image/jpeg", &[0x47, 0x40]),
            "video/mp2t"
        );
    }

    #[test]
    fn sparse_range_cache_reuses_buffered_blocks_and_tail_cues_with_bounded_memory() {
        let cache = Arc::new(SparseRangeCache::default());
        let total = (PROXY_CACHE_CHUNK_SIZE as u64) * 3 + 1234;
        cache.set_metadata(Some(total), Some("video/x-matroska".to_string()));

        // Stream first 2 blocks in irregular chunk sizes (simulating main player playback).
        let mut writer = BlockTeeWriter::new(Arc::clone(&cache), 0, Some(total));
        let payload: Vec<u8> = (0..(PROXY_CACHE_CHUNK_SIZE * 2))
            .map(|i| (i % 251) as u8)
            .collect();
        for piece in payload.chunks(37_000) {
            writer.push(piece);
        }

        // Reading anywhere inside the buffered region hits RAM immediately.
        let hit = cache.read_at(100_000, 100_000 + 4095).unwrap();
        assert_eq!(hit.len(), 4096);
        assert_eq!(&hit[..], &payload[100_000..104_096]);

        // Unbuffered region misses cleanly.
        assert!(cache.read_at((PROXY_CACHE_CHUNK_SIZE as u64) * 2 + 10, total - 1).is_none());

        // Tail MKV Cues slice at an unaligned offset near EOF is captured and served.
        let tail_start = total - 2048;
        let tail_data: Vec<u8> = (0..2048).map(|i| (255 - (i % 251)) as u8).collect();
        let mut tail_writer = BlockTeeWriter::new(Arc::clone(&cache), tail_start, Some(total));
        tail_writer.push(&tail_data[..1000]);
        tail_writer.push(&tail_data[1000..]);
        let tail_hit = cache.read_at(tail_start + 100, total - 1).unwrap();
        assert_eq!(&tail_hit[..], &tail_data[100..]);

        assert_eq!(
            parse_content_range_header(Some("bytes 100-199/1000")),
            Some((100, 199, 1000))
        );
    }
}
