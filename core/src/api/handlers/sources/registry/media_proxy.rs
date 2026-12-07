use axum::{
    body::{Body, Bytes},
    extract::Path,
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::Response,
};
use futures::StreamExt;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    pin::Pin,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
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
    let target = SourceProxyTarget {
        url: stream.url.clone(),
        headers: stream.headers.clone(),
        content_type: stream_raw_string(&stream.raw, "contentType"),
        hls_assets: Arc::new(RwLock::new(HlsAssetTable::default())),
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

    let client = source_proxy_client().await;
    let mut request = apply_proxy_request_headers(client.get(&target.url), &target.headers);

    let incoming_range = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok());
    let requested_range = parse_source_proxy_range(incoming_range);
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

async fn build_source_proxy_response(
    upstream: reqwest::Response,
    fallback_content_type: Option<String>,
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

    if head_only {
        return builder.body(Body::empty()).unwrap();
    }

    if let Some((start, end, _total)) = synthetic_range {
        let length = end - start + 1;
        return builder
            .body(Body::from_stream(buffered_source_proxy_stream(
                slice_source_proxy_stream(upstream.bytes_stream(), start, length),
            )))
            .unwrap();
    }

    builder
        .body(Body::from_stream(buffered_source_proxy_stream(
            upstream.bytes_stream(),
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
}
