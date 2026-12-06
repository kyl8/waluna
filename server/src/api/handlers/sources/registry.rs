use axum::{
    body::{Body, Bytes},
    extract::{Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
    Json, Router,
};
use futures::StreamExt;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{hash_map::DefaultHasher, HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::path::{Path as StdPath, PathBuf};
use std::pin::Pin;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::sync::RwLock;
use tokio_util::io::ReaderStream;

use crate::infra::media::ffmpeg::{
    ffmpeg_path, run_ffmpeg_to_file, run_ffprobe, FfmpegPidGuard,
};
use crate::infra::media::{preferred_h264_encoder, H264Encoder};
use crate::infra::profiles::types::SourceSession;
use crate::infra::sources::types::SourceContentType;
use crate::infra::sources::{
    SourceContext, SourceInfo, SourceManager, SourceMatchRecord, SourceStatus, SourceType,
};
use crate::logging;
use crate::process::tokio_command_no_window;
use tracing::{info, warn};

const SOURCE_PROXY_TTL: Duration = Duration::from_secs(6 * 60 * 60);
const SOURCE_PROXY_MAX_ITEMS: usize = 256;
const SOURCE_METADATA_CACHE_MAX_ITEMS: usize = 128;
const SOURCE_PROXY_DEFAULT_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";
const SOURCE_SUBTITLE_PROBE_TIMEOUT: Duration = Duration::from_secs(12);
const SOURCE_SUBTITLE_EXTRACT_TIMEOUT: Duration = Duration::from_secs(90);
type SourceProbeCache =
    Arc<RwLock<HashMap<String, (Vec<SourceSubtitleTrack>, Vec<SourceAudioStream>)>>>;
type SourceProbeLocks = Arc<RwLock<HashMap<String, Arc<tokio::sync::Mutex<()>>>>>;
static SOURCE_PROXY_COUNTER: AtomicU64 = AtomicU64::new(1);
static SOURCE_PROXY_TARGETS: tokio::sync::OnceCell<
    Arc<RwLock<HashMap<String, SourceProxyTarget>>>,
> = tokio::sync::OnceCell::const_new();

/// Shared HTTP client so range requests reuse TCP/TLS connections instead of
/// re-handshaking on every chunk (a major source of proxy stutter).
static SOURCE_PROXY_CLIENT: tokio::sync::OnceCell<reqwest::Client> =
    tokio::sync::OnceCell::const_new();

/// Number of upstream chunks the read-ahead buffer keeps in flight. This is the
/// "prebuffer" that decouples player consumption from upstream (GDrive/Cloudflare)
/// jitter so the player doesn't starve between range requests. Kept small to bound
/// memory: MediaBunny opens many concurrent range requests, and each held buffer
/// multiplies, so a large value here can balloon RAM into the GBs.
const SOURCE_PROXY_READAHEAD_CHUNKS: usize = 16;

fn insert_bounded<K, V>(map: &mut HashMap<K, V>, key: K, value: V, max_items: usize)
where
    K: Eq + Hash + Clone,
{
    if map.len() >= max_items && !map.contains_key(&key) {
        if let Some(evicted) = map.keys().next().cloned() {
            map.remove(&evicted);
        }
    }
    map.insert(key, value);
}

/// In-memory cache of extracted subtitle bytes, keyed by "{cache_id}:{index}".
/// Nothing is written to disk — extracted tracks live only in memory and are
/// dropped when the process exits.
/// State exposed to the player while embedded subtitle tracks are extracted.
/// Jobs are sequential per source: the container's default track runs first,
/// then the remaining tracks continue in the background without multiplying
/// FFmpeg/network load.
static SOURCE_SUBTITLE_EXTRACTION_STATES: tokio::sync::OnceCell<
    Arc<RwLock<HashMap<String, SourceSubtitleExtractionState>>>,
> = tokio::sync::OnceCell::const_new();
static SOURCE_SUBTITLE_EXTRACTION_BATCHES: tokio::sync::OnceCell<Arc<RwLock<HashSet<String>>>> =
    tokio::sync::OnceCell::const_new();

/// In-memory cache of probe results (subtitle + audio tracks) keyed by cache_id,
/// so the player's repeated /subtitles polling doesn't re-run ffprobe every time.
static SOURCE_PROBE_MEM_CACHE: tokio::sync::OnceCell<SourceProbeCache> =
    tokio::sync::OnceCell::const_new();

/// Per-source singleflight locks. A source stream is probed by both the
/// subtitles endpoint and the player selection path; without coalescing, both
/// cache misses spawned an identical ffprobe process at the same time.
static SOURCE_PROBE_LOCKS: tokio::sync::OnceCell<SourceProbeLocks> =
    tokio::sync::OnceCell::const_new();

/// In-memory cache of whether a source's video stream must be transcoded for the
/// browser (e.g. 10-bit HEVC that WebCodecs can't decode). Populated during the
/// same ffprobe pass used for subtitles, keyed by cache_id.
static SOURCE_VIDEO_TRANSCODE_CACHE: tokio::sync::OnceCell<Arc<RwLock<HashMap<String, bool>>>> =
    tokio::sync::OnceCell::const_new();

async fn source_video_transcode_cache() -> Arc<RwLock<HashMap<String, bool>>> {
    SOURCE_VIDEO_TRANSCODE_CACHE
        .get_or_init(|| async { Arc::new(RwLock::new(HashMap::new())) })
        .await
        .clone()
}

/// In-memory cache of the source media duration (seconds), populated during the
/// probe. Used to inject the total duration into the player for progressive
/// transcode streams, whose fragmented MP4 header has no overall duration.
static SOURCE_DURATION_CACHE: tokio::sync::OnceCell<Arc<RwLock<HashMap<String, f64>>>> =
    tokio::sync::OnceCell::const_new();

async fn source_duration_cache() -> Arc<RwLock<HashMap<String, f64>>> {
    SOURCE_DURATION_CACHE
        .get_or_init(|| async { Arc::new(RwLock::new(HashMap::new())) })
        .await
        .clone()
}

/// Duration of each HLS segment, in seconds.
const SOURCE_HLS_SEGMENT_SECS_DEF: f64 = 6.0;
/// A normal sequential request is allowed to be this many segments ahead of
/// the latest fragment atomically published by the active FFmpeg. A larger gap
/// is a real seek and restarts the one producer near the requested position.
///
/// The producer itself is continuous: restarting it every short window under a
/// single `EXT-X-MAP` made WebView2 repeatedly reconfigure the same MSE decoder
/// and retain old native surface pools.
const SOURCE_TRANSCODE_SEEK_AHEAD_SEGMENTS: usize = 2;
/// Bound VOD ingestion to twice real time. Without `-readrate`, FFmpeg decodes
/// and encodes the complete 36-second look-ahead window as fast as the machine
/// allows, producing the short 30-50% CPU and large native-buffer spikes seen
/// on desktop. At 2x, the first six-second segment is still ready in roughly
/// three seconds and the producer remains safely ahead of 1x playback.
const SOURCE_TRANSCODE_READ_RATE: f64 = 2.0;
/// How long an idle transcode session lives before being cleaned up.
const SOURCE_TRANSCODE_SESSION_TTL: Duration = Duration::from_secs(15 * 60);

fn source_transcode_should_restart(
    child_running: bool,
    base_index: usize,
    latest_written: Option<usize>,
    requested_index: usize,
) -> bool {
    if !child_running || requested_index < base_index {
        return true;
    }

    let production_edge = latest_written.unwrap_or(base_index);
    requested_index > production_edge.saturating_add(SOURCE_TRANSCODE_SEEK_AHEAD_SEGMENTS)
}

fn source_transcode_readrate_args() -> [String; 2] {
    [
        "-readrate".to_string(),
        format!("{SOURCE_TRANSCODE_READ_RATE:.1}"),
    ]
}

fn source_transcode_decoder_args() -> [String; 2] {
    // `-hwaccel auto` let FFmpeg pick a hardware decoder independently from
    // the selected encoder. On WebView playback this created a second GPU
    // surface pool, dozens of decoder threads and hundreds of MiB of private
    // memory for every transcode session. Decode with a small bounded
    // software pool and keep hardware acceleration only where it pays: the
    // H.264 encoder selected below.
    ["-threads:v".to_string(), "2".to_string()]
}

/// An on-demand transcode session: exactly ONE continuous ffmpeg process reads
/// the remote source from a playback/seek boundary and writes CMAF fragments
/// into a transient directory. A real seek outside the current production edge
/// restarts that producer. The directory and child are destroyed with the
/// session.
struct TranscodeSession {
    dir: PathBuf,
    child: Option<tokio::process::Child>,
    ffmpeg_pid_guard: Option<FfmpegPidGuard>,
    base_index: usize,
    audio_stream_index: Option<i32>,
    audio_codec: Option<String>,
    encoder: H264Encoder,
    hardware_failed: bool,
    stopped: bool,
    last_access: Instant,
}

impl TranscodeSession {
    fn kill_child(&mut self) {
        if let Some(mut child) = self.child.take() {
            // Best-effort kill; on Windows tokio's kill terminates the process.
            let _ = child.start_kill();
            let pid_guard = self.ffmpeg_pid_guard.take();
            tokio::spawn(async move {
                let _pid_guard = pid_guard;
                let _ = child.wait().await;
            });
        }
    }

    async fn stop_child(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _pid_guard = self.ffmpeg_pid_guard.take();
            let _ = child.start_kill();
            let _ = child.wait().await;
        }
    }

    fn reap_finished_child(&mut self) -> Result<Option<std::process::ExitStatus>, String> {
        let Some(child) = self.child.as_mut() else {
            return Ok(None);
        };
        match child.try_wait() {
            Ok(Some(status)) => {
                self.child.take();
                self.ffmpeg_pid_guard.take();
                Ok(Some(status))
            }
            Ok(None) => Ok(None),
            Err(err) => Err(format!("Falha ao consultar FFmpeg: {}", err)),
        }
    }
}

impl Drop for TranscodeSession {
    fn drop(&mut self) {
        self.kill_child();
        let dir = self.dir.clone();
        // Remove the transient working directory.
        let _ = std::fs::remove_dir_all(&dir);
    }
}

type SourceTranscodeSessions =
    Arc<RwLock<HashMap<String, Arc<tokio::sync::Mutex<TranscodeSession>>>>>;

static SOURCE_TRANSCODE_SESSIONS: tokio::sync::OnceCell<SourceTranscodeSessions> =
    tokio::sync::OnceCell::const_new();

async fn source_transcode_sessions() -> SourceTranscodeSessions {
    SOURCE_TRANSCODE_SESSIONS
        .get_or_init(|| async { Arc::new(RwLock::new(HashMap::new())) })
        .await
        .clone()
}

fn source_transcode_dir(token: &str) -> PathBuf {
    // Sanitize token for filesystem use.
    let safe: String = token
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    std::env::temp_dir().join("waluna-transcode").join(safe)
}

#[derive(Debug, Default, Deserialize)]
pub struct SourceTranscodeQuery {
    audio: Option<i32>,
}

fn select_source_audio_index(
    tracks: &[SourceAudioStream],
    requested: Option<i32>,
) -> Result<Option<i32>, String> {
    match requested {
        Some(index) if tracks.iter().any(|track| track.index == index) => Ok(Some(index)),
        Some(index) => Err(format!("Faixa de áudio {} indisponível", index)),
        None => Ok(tracks.first().map(|track| track.index)),
    }
}

fn transcode_audio_map(audio_stream_index: Option<i32>) -> String {
    audio_stream_index
        .map(|index| format!("0:{}", index))
        .unwrap_or_else(|| "0:a:0?".to_string())
}

fn transcode_segment_uri(index: usize, audio_stream_index: Option<i32>) -> String {
    match audio_stream_index {
        Some(audio) => format!("hls/{}.m4s?audio={}", index, audio),
        None => format!("hls/{}.m4s", index),
    }
}

fn transcode_init_uri(audio_stream_index: Option<i32>) -> String {
    match audio_stream_index {
        Some(audio) => format!("hls/init.mp4?audio={}", audio),
        None => "hls/init.mp4".to_string(),
    }
}

fn transcode_audio_args(codec: Option<&str>) -> Vec<String> {
    if codec.is_some_and(|codec| codec.eq_ignore_ascii_case("aac")) {
        return vec![
            "-c:a".to_string(),
            "copy".to_string(),
            "-bsf:a".to_string(),
            "aac_adtstoasc".to_string(),
        ];
    }

    vec![
        "-c:a".to_string(),
        "aac".to_string(),
        "-b:a".to_string(),
        "128k".to_string(),
        "-ac".to_string(),
        "2".to_string(),
        "-threads:a".to_string(),
        "1".to_string(),
    ]
}

async fn reset_transcode_session(
    session: &mut TranscodeSession,
    audio_stream_index: Option<i32>,
    audio_codec: Option<String>,
) -> Result<(), String> {
    session.stop_child().await;
    if tokio::fs::metadata(&session.dir).await.is_ok() {
        tokio::fs::remove_dir_all(&session.dir)
            .await
            .map_err(|e| format!("Falha ao limpar transcode anterior: {}", e))?;
    }
    tokio::fs::create_dir_all(&session.dir)
        .await
        .map_err(|e| format!("Falha ao recriar dir de transcode: {}", e))?;
    session.base_index = 0;
    session.audio_stream_index = audio_stream_index;
    session.audio_codec = audio_codec;
    session.encoder = H264Encoder::SoftwareX264;
    session.hardware_failed = false;
    session.last_access = Instant::now();
    Ok(())
}

/// Decides whether a video stream needs to be transcoded to a browser-friendly
/// codec. The browser's WebCodecs (used by the MediaBunny renderer) can't decode
/// 10-bit / HDR content and many non-H.264 profiles, so we transcode those to
/// H.264 8-bit on the fly. This is generic: any pixel format that isn't 8-bit
/// 4:2:0, or any codec outside the safe set, triggers a transcode.
fn video_stream_needs_transcode(stream: &Value) -> bool {
    let codec = stream
        .get("codec_name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let pix_fmt = stream
        .get("pix_fmt")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let profile = stream
        .get("profile")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    // High bit depth / HDR pixel formats are not decodable by the browser.
    let high_bit_depth = pix_fmt.contains("10")
        || pix_fmt.contains("12")
        || pix_fmt.contains("p010")
        || profile.contains("10")
        || profile.contains("12")
        || profile.contains("hdr");
    if high_bit_depth {
        return true;
    }

    // Codecs the browser can reliably play back. h264/vp8/vp9/av1 (8-bit) are
    // generally fine; everything else (hevc 8-bit included, since support is
    // spotty in WebViews) is transcoded to be safe.
    matches!(
        codec.as_str(),
        "" | "hevc" | "h265" | "mpeg4" | "mpeg2video" | "vc1" | "wmv3" | "msmpeg4v3" | "rv40"
    )
}

async fn source_subtitle_extraction_states(
) -> Arc<RwLock<HashMap<String, SourceSubtitleExtractionState>>> {
    SOURCE_SUBTITLE_EXTRACTION_STATES
        .get_or_init(|| async { Arc::new(RwLock::new(HashMap::new())) })
        .await
        .clone()
}

async fn source_subtitle_extraction_batches() -> Arc<RwLock<HashSet<String>>> {
    SOURCE_SUBTITLE_EXTRACTION_BATCHES
        .get_or_init(|| async { Arc::new(RwLock::new(HashSet::new())) })
        .await
        .clone()
}

async fn source_probe_mem_cache(
) -> Arc<RwLock<HashMap<String, (Vec<SourceSubtitleTrack>, Vec<SourceAudioStream>)>>> {
    SOURCE_PROBE_MEM_CACHE
        .get_or_init(|| async { Arc::new(RwLock::new(HashMap::new())) })
        .await
        .clone()
}

async fn source_probe_lock(cache_id: &str) -> Arc<tokio::sync::Mutex<()>> {
    let locks = SOURCE_PROBE_LOCKS
        .get_or_init(|| async { Arc::new(RwLock::new(HashMap::new())) })
        .await
        .clone();
    let mut guard = locks.write().await;
    if let Some(lock) = guard.get(cache_id) {
        return lock.clone();
    }
    let lock = Arc::new(tokio::sync::Mutex::new(()));
    insert_bounded(
        &mut guard,
        cache_id.to_string(),
        lock.clone(),
        SOURCE_METADATA_CACHE_MAX_ITEMS,
    );
    lock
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
    fn register(&mut self, url: String) -> usize {
        if let Some(&id) = self.url_to_id.get(&url) {
            return id;
        }
        if self.urls.len() >= MAX_HLS_ASSETS_PER_TARGET {
            let overflow_id = self.urls.len() - 1;
            self.urls[overflow_id] = url;
            return overflow_id;
        }
        let id = self.urls.len();
        self.url_to_id.insert(url.clone(), id);
        self.urls.push(url);
        id
    }

    fn get(&self, id: usize) -> Option<&str> {
        self.urls.get(id).map(String::as_str)
    }
}

#[derive(Clone)]
struct SourceProxyTarget {
    url: String,
    local_proxy_url: Option<String>,
    stream_type: Option<String>,
    headers: HashMap<String, String>,
    content_type: Option<String>,
    subtitle_mode: Option<String>,
    hls_assets: Arc<RwLock<HlsAssetTable>>,
    created_at: Instant,
}

#[derive(Debug, Clone, Copy)]
struct SourceProxyByteRange {
    start: u64,
    end: Option<u64>,
}

#[derive(Debug, Clone, serde::Serialize)]
struct SourceSubtitleTrack {
    index: i32,
    codec_name: String,
    language: Option<String>,
    title: Option<String>,
    is_default: bool,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SourceSubtitleExtractionState {
    status: String,
    progress: u8,
    error: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize)]
struct SourceAudioStream {
    index: i32,
    codec_name: String,
    language: Option<String>,
    title: Option<String>,
    channels: Option<i32>,
    sample_rate: Option<i32>,
    bit_rate: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct CreateSourceRequest {
    pub id: String,
    pub name: String,
    pub description: String,
    pub source_type: String,
    pub priority: Option<i32>,
    pub endpoints: Option<Vec<String>>,
    pub icon_url: Option<String>,
    pub country: Option<String>,
    pub language: Option<Vec<String>>,
    pub content_type: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateSourceRequest {
    pub priority: Option<i32>,
    pub enabled: Option<bool>,
    pub status: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceSearchRequest {
    pub query: String,
    #[serde(default)]
    pub context: SourceContext,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceEpisodesRequest {
    #[serde(default)]
    pub anime: Option<Value>,
    #[serde(default)]
    pub anime_title: Option<String>,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub context: SourceContext,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentSourceInfoRequest {
    pub result: Value,
    #[serde(default)]
    pub context: SourceContext,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceStreamsRequest {
    #[serde(default)]
    pub episode: Option<Value>,
    #[serde(default)]
    pub anime_title: Option<String>,
    #[serde(default)]
    pub episode_number: Option<f64>,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub context: SourceContext,
    #[serde(default)]
    pub audio_preference: Option<String>,
    #[serde(default)]
    pub correlation_id: Option<String>,
    #[serde(default)]
    pub direct_playback: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceMatchRequest {
    pub anilist_id: i64,
    pub source_anime_id: String,
    #[serde(default)]
    pub source_title: Option<String>,
    #[serde(default)]
    pub matched_title: Option<String>,
    #[serde(default)]
    pub source_payload: Option<Value>,
}

pub async fn list_sources(State(manager): State<SourceManager>) -> impl IntoResponse {
    let sources = manager.list_all_sources().await;
    let stats = manager.get_statistics().await;

    Json(json!({
        "ok": true,
        "count": sources.len(),
        "statistics": stats,
        "data": sources
    }))
}

pub async fn list_source_auth(State(manager): State<SourceManager>) -> impl IntoResponse {
    let data = manager.list_auth_statuses().await;
    Json(json!({
        "ok": true,
        "count": data.len(),
        "data": data
    }))
}

pub async fn save_source_auth_session(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(payload): Json<SourceSession>,
) -> impl IntoResponse {
    match manager.save_source_session(&source_id, payload).await {
        Ok(session) => Json(json!({
            "ok": true,
            "data": session
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn start_source_browser_auth(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.start_source_auth_browser(&source_id).await {
        Ok(data) => Json(json!({
            "ok": true,
            "source": source_id,
            "data": data
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn capture_source_browser_auth(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.capture_source_auth_browser(&source_id).await {
        Ok(data) => Json(json!({
            "ok": true,
            "source": source_id,
            "data": data
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn remove_source_auth_session(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.remove_source_session(&source_id).await {
        Ok(deleted) => Json(json!({
            "ok": true,
            "deleted": deleted
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn test_source_auth(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.test_source_auth(&source_id).await {
        Ok(data) => Json(json!({
            "ok": true,
            "source": source_id,
            "data": data
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn source_auth_callback(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    let source_name = manager
        .list_all_sources()
        .await
        .into_iter()
        .find(|s| s.id == source_id)
        .map(|s| s.name)
        .unwrap_or_else(|| source_id.clone());

    let encode_script_json = |value: &str, fallback: &str| -> String {
        serde_json::to_string(value)
            .unwrap_or_else(|_| fallback.to_string())
            .replace('<', "\\u003c")
            .replace('>', "\\u003e")
            .replace('&', "\\u0026")
            .replace('\u{2028}', "\\u2028")
            .replace('\u{2029}', "\\u2029")
    };
    let encoded_id = encode_script_json(&source_id, "\"\"");
    let encoded_name = encode_script_json(&source_name, "\"Source\"");
    let html = format!(
        r##"<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Waluna Auth</title>
<style>
  :root {{ color-scheme: dark; }}
  body {{
    margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    background: #09090b; color: #f4f4f5;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }}
  .card {{
    width: min(420px, calc(100vw - 32px)); padding: 28px; border-radius: 16px;
    background: #111114; border: 1px solid #27272a; text-align: center;
    box-shadow: 0 24px 60px rgba(0,0,0,0.6);
  }}
  .dot {{
    width: 44px; height: 44px; border-radius: 999px; margin: 0 auto 16px;
    display: flex; align-items: center; justify-content: center;
    background: #18181b; border: 1px solid #27272a; font-size: 20px;
  }}
  h1 {{ margin: 0 0 8px; font-size: 18px; font-weight: 600; }}
  p {{ margin: 0; font-size: 14px; color: #a1a1aa; line-height: 1.5; }}
  .ok {{ border-color: rgba(16,185,129,.35); background: rgba(16,185,129,.12); color: #34d399; }}
  .err {{ border-color: rgba(239,68,68,.35); background: rgba(239,68,68,.12); color: #f87171; }}
  button {{
    margin-top: 18px; padding: 9px 18px; border-radius: 999px; border: 1px solid #3f3f46;
    background: #18181b; color: #f4f4f5; font-size: 13px; cursor: pointer;
  }}
</style>
</head>
<body>
  <div class="card">
    <div id="badge" class="dot">...</div>
    <h1 id="title">Conectando conta</h1>
    <p id="message">Validando credenciais e salvando sessão no Waluna...</p>
    <button id="closeBtn" type="button" hidden onclick="window.close()">Fechar janela</button>
  </div>
  <script>
    (async function () {{
      const sourceId = {encoded_id};
      const sourceName = {encoded_name};
      const badge = document.getElementById("badge");
      const title = document.getElementById("title");
      const message = document.getElementById("message");
      const closeBtn = document.getElementById("closeBtn");

      const showResult = (ok, heading, text) => {{
        badge.className = "dot " + (ok ? "ok" : "err");
        badge.textContent = ok ? "✓" : "!";
        title.textContent = heading;
        message.textContent = text;
        closeBtn.hidden = false;
        try {{
          if (window.opener) {{
            window.opener.postMessage({{ type: "waluna:source-auth-complete", sourceId, ok, error: ok ? null : text }}, "*");
          }}
        }} catch {{}}
        if (ok) setTimeout(() => {{ try {{ window.close(); }} catch {{}} }}, 900);
      }};

      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const searchParams = new URLSearchParams(window.location.search);
      const err = hashParams.get("error_description") || searchParams.get("error_description") || hashParams.get("error") || searchParams.get("error");
      if (err) {{
        showResult(false, "Falha no login", String(err));
        return;
      }}

      const accessToken = hashParams.get("access_token") || searchParams.get("access_token");
      const refreshToken = hashParams.get("refresh_token") || searchParams.get("refresh_token");
      const expiresAtRaw = Number(hashParams.get("expires_at") || searchParams.get("expires_at") || 0);
      const expiresInRaw = Number(hashParams.get("expires_in") || searchParams.get("expires_in") || 0);
      const expiresAt = expiresAtRaw > 0 ? expiresAtRaw * 1000 : (expiresInRaw > 0 ? Date.now() + expiresInRaw * 1000 : null);

      if (!accessToken) {{
        showResult(false, "Callback incompleto", "Nenhum token de autenticação foi recebido nesta URL.");
        return;
      }}

      try {{
        const saveRes = await fetch("/sources/" + encodeURIComponent(sourceId) + "/auth/session", {{
          method: "POST",
          headers: {{ "Content-Type": "application/json" }},
          body: JSON.stringify({{ accessToken, refreshToken, expiresAt, cookies: [] }})
        }});
        const saveJson = await saveRes.json();
        if (!saveRes.ok || !saveJson.ok) {{
          throw new Error(saveJson.error || "Falha ao salvar sessão");
        }}

        const testRes = await fetch("/sources/" + encodeURIComponent(sourceId) + "/auth/test", {{ method: "POST" }});
        const testJson = await testRes.json();
        if (!testRes.ok || !testJson.ok) {{
          throw new Error(testJson.error || "Sessão salva, mas a validação falhou.");
        }}

        history.replaceState(null, "", window.location.pathname);
        showResult(true, sourceName + " conectado", "Login concluído com sucesso! Você já pode voltar para o Waluna.");
      }} catch (e) {{
        showResult(false, "Não foi possível concluir", e && e.message ? e.message : String(e));
      }}
    }})();
  </script>
</body>
</html>"##
    );

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from(html))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

pub async fn reload_sources(State(manager): State<SourceManager>) -> impl IntoResponse {
    match manager.reload_sources().await {
        Ok(sources) => Json(json!({
            "ok": true,
            "count": sources.len(),
            "data": sources
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn search_source(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<SourceSearchRequest>,
) -> impl IntoResponse {
    match manager.search(&source_id, &req.query, req.context).await {
        Ok(mut results) => {
            if let Some(limit) = req.limit {
                results.truncate(limit);
            }
            Json(json!({
                "ok": true,
                "source": source_id,
                "query": req.query,
                "count": results.len(),
                "data": results
            }))
            .into_response()
        }
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "query": req.query,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn search_source_candidates(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<SourceSearchRequest>,
) -> impl IntoResponse {
    match manager.search(&source_id, &req.query, req.context).await {
        Ok(mut results) => {
            if let Some(limit) = req.limit {
                results.truncate(limit);
            }
            Json(json!({
                "ok": true,
                "source": source_id,
                "query": req.query,
                "count": results.len(),
                "data": results
            }))
            .into_response()
        }
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "query": req.query,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn get_source_match(
    State(manager): State<SourceManager>,
    Path((source_id, anilist_id)): Path<(String, i64)>,
) -> impl IntoResponse {
    match manager.get_source_match(&source_id, anilist_id).await {
        Ok(match_record) => Json(json!({
            "ok": true,
            "source": source_id,
            "anilistId": anilist_id,
            "data": match_record,
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "anilistId": anilist_id,
            "error": err.to_string(),
        }))
        .into_response(),
    }
}

pub async fn save_source_match(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<SourceMatchRequest>,
) -> impl IntoResponse {
    let record = SourceMatchRecord {
        source_id: source_id.clone(),
        anilist_id: req.anilist_id,
        source_anime_id: req.source_anime_id,
        source_title: req.source_title,
        matched_title: req.matched_title,
        confidence: Some(1.0),
        verified: true,
        chosen_by: "user".to_string(),
        source_payload: req.source_payload,
        created_at: None,
        updated_at: None,
    };

    match manager.save_source_match(record).await {
        Ok(saved) => Json(json!({
            "ok": true,
            "source": source_id,
            "data": saved,
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.to_string(),
        }))
        .into_response(),
    }
}

pub async fn remove_source_match(
    State(manager): State<SourceManager>,
    Path((source_id, anilist_id)): Path<(String, i64)>,
) -> impl IntoResponse {
    match manager.remove_source_match(&source_id, anilist_id).await {
        Ok(removed) => Json(json!({
            "ok": true,
            "source": source_id,
            "anilistId": anilist_id,
            "removed": removed,
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "anilistId": anilist_id,
            "error": err.to_string(),
        }))
        .into_response(),
    }
}

pub async fn clear_source_matches(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.clear_source_matches(Some(&source_id)).await {
        Ok(removed) => Json(json!({
            "ok": true,
            "source": source_id,
            "removed": removed,
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.to_string(),
        }))
        .into_response(),
    }
}

pub async fn clear_source_cache(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    manager.clear_runtime_cache(Some(&source_id)).await;
    Json(json!({
        "ok": true,
        "source": source_id,
    }))
}

pub async fn get_source_episodes(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<SourceEpisodesRequest>,
) -> impl IntoResponse {
    let title = req
        .anime_title
        .clone()
        .or_else(|| req.context.titles.first().cloned())
        .unwrap_or_default();

    let result = if let Some(anime) = req.anime {
        if anime.is_object() {
            manager
                .get_episodes(&source_id, anime, req.context)
                .await
                .map(|episodes| (Value::Null, episodes))
        } else if !title.is_empty() {
            manager
                .resolve_episodes(&source_id, &title, req.aliases, req.context)
                .await
                .map(|(matched, episodes)| {
                    (
                        serde_json::to_value(matched).unwrap_or(Value::Null),
                        episodes,
                    )
                })
        } else {
            manager
                .get_episodes(&source_id, anime, req.context)
                .await
                .map(|episodes| (Value::Null, episodes))
        }
    } else if !title.is_empty() {
        manager
            .resolve_episodes(&source_id, &title, req.aliases, req.context)
            .await
            .map(|(matched, episodes)| {
                (
                    serde_json::to_value(matched).unwrap_or(Value::Null),
                    episodes,
                )
            })
    } else {
        Err(crate::infra::sources::SourceError::new(
            crate::infra::sources::types::SourceErrorCode::InvalidJson,
            "Expected 'anime' or 'animeTitle' in request body",
        ))
    };

    match result {
        Ok((matched, episodes)) => Json(json!({
            "ok": true,
            "source": source_id,
            "animeTitle": title,
            "matched": matched,
            "count": episodes.len(),
            "episodes": episodes,
            "data": episodes
        }))
        .into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "animeTitle": title,
            "count": 0,
            "episodes": [],
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn get_content_source_info(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<ContentSourceInfoRequest>,
) -> impl IntoResponse {
    match manager
        .get_content_info(&source_id, req.result, req.context)
        .await
    {
        Ok(data) => Json(json!({ "ok": true, "source": source_id, "data": data })).into_response(),
        Err(err) => Json(json!({
            "ok": false,
            "source": source_id,
            "error": err.message,
            "code": err.code
        }))
        .into_response(),
    }
}

pub async fn get_source_streams(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(mut req): Json<SourceStreamsRequest>,
) -> impl IntoResponse {
    if req.context.audio_preference.is_none() {
        req.context.audio_preference = req.audio_preference.clone();
    }

    let title = req
        .anime_title
        .clone()
        .or_else(|| req.context.titles.first().cloned())
        .unwrap_or_default();
    let correlation_id = req.correlation_id.clone();
    let is_player_operation = correlation_id.is_some();
    if let Some(operation_id) = correlation_id.as_ref() {
        req.context.extra.insert(
            "__waluna_operation_id".to_string(),
            Value::String(operation_id.clone()),
        );
    }

    let observability = std::sync::Arc::clone(crate::observability::manager());
    let root_id = correlation_id
        .as_ref()
        .map(|id| crate::api::handlers::ws::ensure_player_root(id))
        .unwrap_or_else(|| {
            observability.start_detached(
                crate::observability::TaskSpec::new("player.open", "Abrindo episodio")
                    .message("Resolvendo fonte do episodio"),
            )
        });
    if !observability.has_task(&root_id) {
        observability.start_detached(
            crate::observability::TaskSpec::new("player.open", "Abrindo episodio")
                .id(root_id.clone())
                .message("Resolvendo fonte do episodio")
                .correlation_id(correlation_id.clone().unwrap_or_else(|| root_id.clone())),
        );
    }
    let resolve_task = observability.start_task(
        crate::observability::TaskSpec::new("media.resolve", "Resolver fonte")
            .id(format!("{root_id}:media.resolve"))
            .parent(root_id.clone())
            .message("Consultando a source e resolvendo o episodio")
            .weight(5.0)
            .correlation_id(correlation_id.clone().unwrap_or_else(|| root_id.clone())),
    );

    crate::api::handlers::ws::emit_stream_resolving(correlation_id.clone(), &source_id, &title);

    let result = if let Some(episode) = req.episode {
        let is_dir = episode
            .get("isDirectory")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
            || episode
                .get("is_directory")
                .and_then(|v| v.as_bool())
                .unwrap_or(false)
            || episode
                .get("raw")
                .and_then(|raw| raw.get("isDirectory"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false)
            || episode
                .get("raw")
                .and_then(|raw| raw.get("is_directory"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
        if is_dir {
            // Directory episode: open it first, find the real episode, then get streams
            let ep_number = req
                .episode_number
                .unwrap_or(req.context.episode.unwrap_or(1.0));
            let directory = serde_json::from_value(episode).unwrap_or_else(|_| {
                crate::infra::sources::types::EpisodeResult {
                    id: "directory".to_string(),
                    number: ep_number,
                    title: "Directory".to_string(),
                    url: None,
                    season: None,
                    poster: None,
                    air_date: None,
                    raw: Value::Null,
                }
            });
            match manager
                .resolve_episode_from_listing(
                    &source_id,
                    vec![directory],
                    ep_number,
                    req.context.clone(),
                )
                .await
            {
                Ok(real_ep) => {
                    let ep_val = serde_json::to_value(&real_ep).unwrap_or_default();
                    manager
                        .get_streams(&source_id, ep_val, req.context)
                        .await
                        .map(|streams| (Value::Null, Value::Null, streams))
                }
                Err(err) => Err(err),
            }
        } else {
            manager
                .get_streams(&source_id, episode, req.context)
                .await
                .map(|streams| (Value::Null, Value::Null, streams))
        }
    } else if !title.is_empty() {
        let episode_number = req
            .episode_number
            .unwrap_or(req.context.episode.unwrap_or(1.0));
        manager
            .resolve_streams(&source_id, &title, episode_number, req.aliases, req.context)
            .await
            .map(|(matched, episode, streams)| {
                (
                    serde_json::to_value(matched).unwrap_or(Value::Null),
                    serde_json::to_value(episode).unwrap_or(Value::Null),
                    streams,
                )
            })
    } else {
        Err(crate::infra::sources::SourceError::new(
            crate::infra::sources::types::SourceErrorCode::InvalidJson,
            "Expected 'episode' or 'animeTitle' in request body",
        ))
    };

    match result {
        Ok((matched, episode, streams)) => {
            resolve_task.complete();
            let proxy_task = observability.start_task(
                crate::observability::TaskSpec::new("stream.prepare", "Preparar stream")
                    .id(format!("{root_id}:stream.prepare"))
                    .parent(root_id.clone())
                    .message("Registrando URLs locais seguras para reproducao")
                    .weight(3.0)
                    .units(streams.len() as u64)
                    .correlation_id(correlation_id.clone().unwrap_or_else(|| root_id.clone())),
            );
            let streams = proxify_source_streams(&source_id, streams, !req.direct_playback).await;
            proxy_task.set_completed(streams.len() as u64);
            proxy_task.complete();
            if is_player_operation {
                observability
                    .mark_task_running(&format!("{root_id}:player.create"), "Criando player");
            } else {
                observability.complete_task(&root_id);
            }
            let qualities = qualities_from_streams(&streams);
            let best_stream = best_stream(&streams, &qualities);
            let best_url = best_stream
                .as_ref()
                .map(|stream| stream.url.clone())
                .or_else(|| best_stream_url(&qualities));
            let stream_type = best_stream.and_then(|stream| stream.stream_type.clone());
            crate::api::handlers::ws::emit_stream_ready(
                correlation_id,
                &source_id,
                best_url.as_deref(),
                stream_type.as_deref(),
            );

            let error_message = if best_url.is_none() {
                Some("Nenhum stream disponível para este episódio nesta fonte. Tente outra fonte ou outro episódio.")
            } else {
                None
            };

            Json(json!({
                "ok": best_url.is_some(),
                "source": source_id,
                "animeTitle": title,
                "matched": matched,
                "episode": episode,
                "count": streams.len(),
                "url": best_url,
                "streamType": stream_type,
                "qualities": qualities,
                "streams": streams,
                "data": streams,
                "error": error_message
            }))
            .into_response()
        }
        Err(err) => {
            resolve_task.fail(err.message.clone());
            observability.fail_task(&root_id, err.message.clone());
            crate::api::handlers::ws::emit_stream_failed(
                correlation_id,
                &source_id,
                format!("{:?}", err.code),
                err.message.clone(),
            );
            Json(json!({
                "ok": false,
                "source": source_id,
                "animeTitle": title,
                "url": null,
                "qualities": {},
                "streams": [],
                "error": err.message,
                "code": err.code
            }))
            .into_response()
        }
    }
}

pub async fn get_source(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.get_source(&source_id).await {
        Some(source) => Json(json!({
            "ok": true,
            "data": source
        }))
        .into_response(),
        None => Json(json!({
            "ok": false,
            "error": format!("Source '{}' not found", source_id)
        }))
        .into_response(),
    }
}

pub async fn list_by_type(
    State(manager): State<SourceManager>,
    Path(source_type): Path<String>,
) -> impl IntoResponse {
    let source_type = match source_type.to_lowercase().as_str() {
        "anime" => SourceType::Anime,
        "torrent" => SourceType::Torrent,
        "streaming" => SourceType::Streaming,
        _ => {
            return Json(json!({
                "ok": false,
                "error": "Invalid source type. Use: anime, torrent, streaming"
            }))
            .into_response()
        }
    };

    let sources = manager.list_sources_by_type(source_type).await;

    Json(json!({
        "ok": true,
        "type": source_type,
        "count": sources.len(),
        "data": sources
    }))
    .into_response()
}

pub async fn list_enabled(State(manager): State<SourceManager>) -> impl IntoResponse {
    let sources = manager.list_enabled_sources().await;

    Json(json!({
        "ok": true,
        "count": sources.len(),
        "data": sources
    }))
}

pub async fn list_by_priority(State(manager): State<SourceManager>) -> impl IntoResponse {
    let sources = manager.list_sources_by_priority().await;

    Json(json!({
        "ok": true,
        "count": sources.len(),
        "data": sources
    }))
}

pub async fn create_source(
    State(manager): State<SourceManager>,
    Json(req): Json<CreateSourceRequest>,
) -> impl IntoResponse {
    let source_type = match req.source_type.to_lowercase().as_str() {
        "anime" => SourceType::Anime,
        "torrent" => SourceType::Torrent,
        "streaming" => SourceType::Streaming,
        _ => {
            return Json(json!({
                "ok": false,
                "error": "Invalid source type"
            }))
            .into_response()
        }
    };

    let source = SourceInfo {
        id: req.id.clone(),
        name: req.name,
        description: req.description,
        source_type,
        content_type: req.content_type.as_deref().and_then(parse_content_type),
        status: SourceStatus::Active,
        enabled: true,
        priority: req.priority.unwrap_or(50),
        has_dubbed_filtering: false,
        has_images: true,
        content_source: false,
        auth_session_source: None,
        has_auth: false,
        auth: None,
        matching: Default::default(),
        endpoints: req.endpoints.unwrap_or_default(),
        icon_url: req.icon_url,
        country: req.country,
        language: req.language.unwrap_or_default(),
        version: "0.0.0".to_string(),
        runtime: "quickjs".to_string(),
        file: String::new(),
    };

    match manager.add_custom_source(source).await {
        Ok(_) => Json(json!({
            "ok": true,
            "message": format!("Source '{}' created successfully", req.id),
            "id": req.id
        }))
        .into_response(),
        Err(e) => Json(json!({
            "ok": false,
            "error": e
        }))
        .into_response(),
    }
}

fn parse_content_type(value: &str) -> Option<SourceContentType> {
    match value.to_lowercase().as_str() {
        "direct_streaming" | "directstreaming" => Some(SourceContentType::DirectStreaming),
        "magnet_links" | "magnetlinks" => Some(SourceContentType::MagnetLinks),
        "download_links" | "downloadlinks" => Some(SourceContentType::DownloadLinks),
        "embed_players" | "embedplayers" => Some(SourceContentType::EmbedPlayers),
        _ => None,
    }
}

pub async fn enable_source(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.enable_source(&source_id).await {
        Ok(_) => Json(json!({
            "ok": true,
            "message": format!("Source '{}' enabled", source_id),
            "id": source_id
        }))
        .into_response(),
        Err(e) => Json(json!({
            "ok": false,
            "error": e
        }))
        .into_response(),
    }
}

pub async fn disable_source(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.disable_source(&source_id).await {
        Ok(_) => Json(json!({
            "ok": true,
            "message": format!("Source '{}' disabled", source_id),
            "id": source_id
        }))
        .into_response(),
        Err(e) => Json(json!({
            "ok": false,
            "error": e
        }))
        .into_response(),
    }
}

pub async fn delete_source(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
) -> impl IntoResponse {
    match manager.remove_source(&source_id).await {
        Ok(_) => Json(json!({
            "ok": true,
            "message": format!("Source '{}' removed", source_id),
            "id": source_id
        }))
        .into_response(),
        Err(e) => Json(json!({
            "ok": false,
            "error": e
        }))
        .into_response(),
    }
}

pub async fn update_source(
    State(manager): State<SourceManager>,
    Path(source_id): Path<String>,
    Json(req): Json<UpdateSourceRequest>,
) -> impl IntoResponse {
    if let Some(priority) = req.priority {
        if let Err(e) = manager.set_source_priority(&source_id, priority).await {
            return Json(json!({
                "ok": false,
                "error": e
            }))
            .into_response();
        }
    }

    if let Some(enabled) = req.enabled {
        let result = if enabled {
            manager.enable_source(&source_id).await
        } else {
            manager.disable_source(&source_id).await
        };

        if let Err(e) = result {
            return Json(json!({
                "ok": false,
                "error": e
            }))
            .into_response();
        }
    }

    if let Some(status) = req.status {
        let status = match status.to_lowercase().as_str() {
            "active" => SourceStatus::Active,
            "inactive" => SourceStatus::Inactive,
            "error" => SourceStatus::Error,
            "maintenance" => SourceStatus::Maintenance,
            _ => {
                return Json(json!({
                    "ok": false,
                    "error": "Invalid status"
                }))
                .into_response()
            }
        };

        if let Err(e) = manager.set_source_status(&source_id, status).await {
            return Json(json!({
                "ok": false,
                "error": e
            }))
            .into_response();
        }
    }

    Json(json!({
        "ok": true,
        "message": format!("Source '{}' updated", source_id),
        "id": source_id
    }))
    .into_response()
}

pub async fn get_statistics(State(manager): State<SourceManager>) -> impl IntoResponse {
    let stats = manager.get_statistics().await;

    Json(json!({
        "ok": true,
        "data": stats
    }))
}

pub async fn proxy_source_stream(
    Path((_source_id, token)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    proxy_source_stream_impl(token, headers, false).await
}

pub async fn head_proxy_source_stream(
    Path((_source_id, token)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    proxy_source_stream_impl(token, headers, true).await
}

pub async fn proxy_source_hls_playlist(
    Path((source_id, token)): Path<(String, String)>,
) -> Response {
    proxy_source_hls_playlist_impl(source_id, token, None).await
}

pub async fn proxy_source_hls_asset(
    Path((source_id, token, asset_id, filename)): Path<(String, String, usize, String)>,
    headers: HeaderMap,
) -> Response {
    if filename.eq_ignore_ascii_case("playlist.m3u8") {
        return proxy_source_hls_playlist_impl(source_id, token, Some(asset_id)).await;
    }
    proxy_source_hls_segment_impl(token, asset_id, filename, headers).await
}

pub async fn get_proxy_source_subtitles(
    Path((_source_id, token)): Path<(String, String)>,
) -> Response {
    let store = source_proxy_store().await;
    let target = {
        let guard = store.read().await;
        guard.get(&token).cloned()
    };

    let Some(target) = target else {
        return source_subtitle_json(
            StatusCode::NOT_FOUND,
            json!({ "ok": false, "count": 0, "data": [], "error": "Source stream token expired or missing" }),
        );
    };

    if target.created_at.elapsed() > SOURCE_PROXY_TTL {
        store.write().await.remove(&token);
        return source_subtitle_json(
            StatusCode::NOT_FOUND,
            json!({ "ok": false, "count": 0, "data": [], "error": "Source stream token expired" }),
        );
    }

    if !should_probe_source_subtitles(&target) {
        info!(
            url = %target.url,
            subtitle_mode = ?target.subtitle_mode,
            content_type = ?target.content_type,
            "Skipping subtitle probe (mode/type indicates no softsubs)"
        );
        return source_subtitle_json(
            StatusCode::OK,
            json!({ "ok": true, "count": 0, "data": [], "audioTracks": [] }),
        );
    }

    match probe_source_tracks(&target).await {
        Ok((subtitles, audio_tracks)) => {
            ensure_source_subtitle_background_extraction(&target, &subtitles).await;
            let mut subtitle_data = Vec::with_capacity(subtitles.len());
            let mut extraction_complete = true;
            for subtitle in &subtitles {
                let extraction = source_subtitle_extraction_state(&target, subtitle).await;
                extraction_complete &= matches!(extraction.status.as_str(), "ready" | "error");
                subtitle_data.push(json!({
                    "index": subtitle.index,
                    "codec_name": subtitle.codec_name,
                    "language": subtitle.language,
                    "title": subtitle.title,
                    "default": subtitle.is_default,
                    "extractionStatus": extraction.status,
                    "extractionProgress": extraction.progress,
                    "extractionError": extraction.error,
                }));
            }
            let needs_video_transcode = source_needs_video_transcode(&target).await;
            let duration = source_media_duration(&target).await;
            source_subtitle_json(
                StatusCode::OK,
                json!({
                    "ok": true,
                    "count": subtitle_data.len(),
                    "data": subtitle_data,
                    "audioTracks": audio_tracks,
                    "needsVideoTranscode": needs_video_transcode,
                    "duration": duration,
                    "extractionComplete": extraction_complete,
                }),
            )
        }
        Err(err) => {
            warn!(error = %err, "Subtitle probe returned error to client");
            if is_upstream_auth_error(&err) {
                return source_subtitle_json(
                    StatusCode::UNAUTHORIZED,
                    json!({
                        "ok": false,
                        "code": "AUTH_REQUIRED",
                        "authRequired": true,
                        "count": 0,
                        "data": [],
                        "audioTracks": [],
                        "error": format!("AUTH_REQUIRED: {}", err),
                    }),
                );
            }
            source_subtitle_json(
                StatusCode::OK,
                json!({ "ok": true, "count": 0, "data": [], "audioTracks": [], "warning": err }),
            )
        }
    }
}

pub async fn get_proxy_source_subtitle(
    Path((_source_id, token, index)): Path<(String, String, i32)>,
) -> Response {
    let store = source_proxy_store().await;
    let target = {
        let guard = store.read().await;
        guard.get(&token).cloned()
    };

    let Some(target) = target else {
        return source_proxy_error(
            StatusCode::NOT_FOUND,
            "Source stream token expired or missing",
        );
    };

    if target.created_at.elapsed() > SOURCE_PROXY_TTL {
        store.write().await.remove(&token);
        return source_proxy_error(StatusCode::NOT_FOUND, "Source stream token expired");
    }

    match load_or_extract_source_subtitle(&target, index).await {
        Ok((bytes, content_type)) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, content_type)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(header::CACHE_CONTROL, "no-store, max-age=0")
            .body(Body::from(bytes))
            .unwrap(),
        Err(err) => source_proxy_error(StatusCode::NOT_FOUND, &err),
    }
}

/// Serves the raw PGS (`hdmv_pgs_subtitle`) bitmap subtitle stream of a proxied
/// source as a `.sup` blob, extracting it on demand and caching it on disk.
///
/// PGS is an image-based format that libass / Subtitle Octopus cannot render, so
/// the frontend renders it client-side with libbitsub. This endpoint only demuxes
/// the requested subtitle stream (`-c copy`) into the SUP container — no decoding,
/// no OCR, no burn-in.
pub async fn get_proxy_source_pgs(
    Path((_source_id, token, index)): Path<(String, String, i32)>,
) -> Response {
    let store = source_proxy_store().await;
    let target = {
        let guard = store.read().await;
        guard.get(&token).cloned()
    };

    let Some(target) = target else {
        return source_proxy_error(
            StatusCode::NOT_FOUND,
            "Source stream token expired or missing",
        );
    };

    if target.created_at.elapsed() > SOURCE_PROXY_TTL {
        store.write().await.remove(&token);
        return source_proxy_error(StatusCode::NOT_FOUND, "Source stream token expired");
    }

    match load_or_extract_source_pgs(&target, index).await {
        Ok((path, cache_hit)) => {
            let bytes = tokio::fs::metadata(&path)
                .await
                .map(|metadata| metadata.len())
                .unwrap_or(0);
            info!(stream = index, cache_hit, bytes, "[pgs] serving .sup");
            match stream_source_pgs_file(&path).await {
                Ok(response) => response,
                Err(error) => source_proxy_error(StatusCode::NOT_FOUND, &error),
            }
        }
        Err(err) => {
            warn!(stream = index, error = %err, "[pgs] extraction failed");
            source_proxy_error(StatusCode::NOT_FOUND, &err)
        }
    }
}

async fn stream_source_pgs_file(path: &StdPath) -> Result<Response, String> {
    let file = tokio::fs::File::open(path)
        .await
        .map_err(|error| format!("Falha ao abrir legenda PGS: {}", error))?;
    let bytes = file
        .metadata()
        .await
        .map_err(|error| format!("Falha ao medir legenda PGS: {}", error))?
        .len();
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/octet-stream")
        .header(header::CONTENT_LENGTH, bytes.to_string())
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "public, max-age=86400")
        .body(Body::from_stream(ReaderStream::new(file)))
        .map_err(|error| format!("Falha ao servir legenda PGS: {}", error))
}

/// Cache layout (version-tagged so a format change invalidates everything):
/// `{subtitles}/pgs-v1/{url+headers hash}/stream-{index}/subtitle.sup`.
/// The hash keys on the upstream URL + headers, so a different stream URL yields
/// a different directory (remote sources have no stable size/mtime to key on).
fn source_bitmap_cache_path(target: &SourceProxyTarget, index: i32, codec: &str) -> PathBuf {
    let cache_id = source_subtitle_cache_id(target);
    let file_name = if matches!(
        codec.to_ascii_lowercase().as_str(),
        "dvd_subtitle" | "dvdsub" | "vobsub"
    ) {
        "subtitle.mks"
    } else {
        "subtitle.sup"
    };
    crate::infra::cache::CacheManager::global()
        .paths()
        .subtitles
        .join("bitmap-v2")
        .join(cache_id)
        .join(format!("stream-{}", index))
        .join(file_name)
}

/// Returns the on-disk `.sup`/`.mks` path and whether it came from cache.
/// Demuxes with `-c copy`, never materializing the whole track in backend RAM.
async fn load_or_extract_source_pgs(
    target: &SourceProxyTarget,
    index: i32,
) -> Result<(PathBuf, bool), String> {
    // Confirm the requested global stream index really is a bitmap track before
    // spending an ffmpeg pass on it.
    let (subtitles, _) = probe_source_tracks(target).await?;
    let Some(stream) = subtitles.into_iter().find(|item| item.index == index) else {
        return Err(format!("Legenda {} não encontrada na source", index));
    };
    let codec = stream.codec_name.to_ascii_lowercase();
    if !is_source_pgs_codec(&codec) {
        return Err(format!(
            "Stream {} não é PGS (codec {})",
            index, stream.codec_name
        ));
    }

    let cache_path = source_bitmap_cache_path(target, index, &codec);
    if let Ok(meta) = std::fs::metadata(&cache_path) {
        if meta.len() > 0 {
            return Ok((cache_path, true));
        }
    }
    let is_vobsub = matches!(codec.as_str(), "dvd_subtitle" | "dvdsub" | "vobsub");

    info!(stream = index, codec = %stream.codec_name, "[bitmap-subtitle] cache miss");

    let mut args = vec![
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
    ];
    let (input_args, input_url) = source_ffmpeg_input(target);
    args.extend(input_args);
    args.extend([
        // Deep analysis so `-map 0:N` can reach a subtitle stream sitting after
        // video+audio in a large remote MKV (same rationale as the ASS path).
        "-analyzeduration".to_string(),
        "10000000".to_string(),
        "-probesize".to_string(),
        "10000000".to_string(),
        "-i".to_string(),
        input_url,
        // Use the GLOBAL ffprobe stream index directly (`0:N`), NOT `0:s:N`.
        "-map".to_string(),
        format!("0:{}", stream.index),
        // Copy the PGS packets verbatim into the SUP container — no decode/convert.
        "-c".to_string(),
        "copy".to_string(),
        "-f".to_string(),
        if is_vobsub {
            "matroska".to_string()
        } else {
            "sup".to_string()
        },
    ]);

    let bytes = tokio::time::timeout(
        SOURCE_SUBTITLE_EXTRACT_TIMEOUT,
        run_ffmpeg_to_file(
            &args.iter().map(|item| item.as_str()).collect::<Vec<_>>(),
            &cache_path,
        ),
    )
    .await
    .map_err(|_| "Timeout ao extrair legenda PGS da source".to_string())??;

    if bytes == 0 {
        return Err("Legenda PGS extraída vazia".to_string());
    }

    info!(stream = index, bytes, path = %cache_path.display(), "[pgs] extraction completed");

    Ok((cache_path, false))
}
/// Starts (or restarts) the single ffmpeg process for a session, transcoding the
/// remote source from `base_index` onward into the session's temp dir as HLS
/// segments. Any previous ffmpeg for this session is killed first.
async fn start_transcode_ffmpeg(
    session: &mut TranscodeSession,
    target: &SourceProxyTarget,
    base_index: usize,
) -> Result<(), String> {
    session.stop_child().await;
    std::fs::create_dir_all(&session.dir)
        .map_err(|e| format!("Falha ao criar dir de transcode: {}", e))?;

    let seg = SOURCE_HLS_SEGMENT_SECS_DEF;
    let start = base_index as f64 * seg;

    let playlist_path = session.dir.join("internal.m3u8");
    let segment_pattern = session.dir.join("seg_%05d.m4s");
    let init_path = session.dir.join("init.mp4");
    let ffmpeg_path = ffmpeg_path();
    let encoder = if session.hardware_failed {
        H264Encoder::SoftwareX264
    } else {
        preferred_h264_encoder(&ffmpeg_path).await
    };

    let mut args: Vec<String> = vec![
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        // A seek starts a new continuous producer in the same token-scoped dir.
        // Its init segment is intentionally replaced with the new producer's
        // header.
        "-y".to_string(),
    ];
    if start > 0.0 {
        // Fast input seek to the segment's start.
        args.extend(["-ss".to_string(), format!("{:.3}", start)]);
    }
    let (input_args, input_url) = source_ffmpeg_input(target);
    args.extend(input_args);
    // This is an input option and must remain before `-i`. It applies real
    // backpressure to remote VOD ingestion instead of letting FFmpeg fill its
    // decoder/encoder pipeline at unrestricted speed.
    args.extend(source_transcode_readrate_args());
    args.extend(source_transcode_decoder_args());
    args.extend([
        "-i".to_string(),
        input_url,
        "-map".to_string(),
        "0:v:0".to_string(),
        "-map".to_string(),
        transcode_audio_map(session.audio_stream_index),
        "-sn".to_string(),
        "-dn".to_string(),
    ]);
    args.extend(encoder.video_args(23));
    args.extend([
        "-force_key_frames".to_string(),
        format!("expr:gte(t,n_forced*{})", seg as u64),
    ]);
    args.extend(transcode_audio_args(session.audio_codec.as_deref()));
    args.extend([
        // Keep timestamps aligned to the real timeline so player time matches.
        "-output_ts_offset".to_string(),
        format!("{:.3}", start),
        "-f".to_string(),
        "hls".to_string(),
        "-hls_time".to_string(),
        format!("{}", seg as u64),
        "-hls_playlist_type".to_string(),
        "vod".to_string(),
        "-hls_flags".to_string(),
        "independent_segments+temp_file".to_string(),
        "-hls_segment_type".to_string(),
        "fmp4".to_string(),
        "-hls_fmp4_init_filename".to_string(),
        init_path.to_string_lossy().to_string(),
        "-start_number".to_string(),
        format!("{}", base_index),
        "-hls_segment_filename".to_string(),
        segment_pattern.to_string_lossy().to_string(),
        playlist_path.to_string_lossy().to_string(),
    ]);

    let safe_command = logging::sanitize_command(&ffmpeg_path, &args);
    let safe_url = logging::sanitize_value(&target.url);
    let mut command = tokio_command_no_window(&ffmpeg_path);
    command
        .args(&args)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .stdin(std::process::Stdio::null())
        .kill_on_drop(true);

    let child = command.spawn().map_err(|e| {
        warn!(
            base_index,
            source_url = %safe_url,
            command = %safe_command,
            error = %e,
            "source transcode FFmpeg spawn failed"
        );
        format!("Falha ao iniciar ffmpeg: {}", e)
    })?;

    // Track this transcode's PID so the app-shutdown hook (kill_all_ffmpeg) can
    // force-kill it — otherwise it orphans when the window closes mid-transcode.
    let pid = child.id();
    let pid_guard = FfmpegPidGuard::new(pid);
    info!(
        base_index,
        pid = ?pid,
        encoder = encoder.name(),
        continuous = true,
        source_url = %safe_url,
        command = %safe_command,
        "source transcode FFmpeg started"
    );

    session.child = Some(child);
    session.ffmpeg_pid_guard = Some(pid_guard);
    session.base_index = base_index;
    session.encoder = encoder;
    session.last_access = Instant::now();
    Ok(())
}

/// Returns the path of a segment file in the session dir.
fn segment_file_path(dir: &StdPath, index: usize) -> PathBuf {
    dir.join(format!("seg_{:05}.m4s", index))
}

fn init_file_path(dir: &StdPath) -> PathBuf {
    dir.join("init.mp4")
}

fn transcode_artifact_is_publishable(
    artifact_exists: bool,
    publication_barrier_exists: Option<bool>,
) -> bool {
    artifact_exists && publication_barrier_exists.unwrap_or(true)
}

/// Highest contiguous segment index currently written in the session dir,
/// starting from `base`. Returns None if the base segment isn't written yet.
fn latest_written_segment(dir: &StdPath, base: usize) -> Option<usize> {
    if !segment_file_path(dir, base).exists() {
        return None;
    }
    let mut latest = base;
    loop {
        let next = latest + 1;
        if segment_file_path(dir, next).exists() {
            latest = next;
        } else {
            break;
        }
    }
    Some(latest)
}

/// Removes idle transcode sessions (and their temp dirs / ffmpeg processes).
async fn cleanup_idle_transcode_sessions() {
    let sessions = source_transcode_sessions().await;
    let mut expired = Vec::new();
    {
        let guard = sessions.read().await;
        for (token, session) in guard.iter() {
            if let Ok(s) = session.try_lock() {
                if s.last_access.elapsed() > SOURCE_TRANSCODE_SESSION_TTL {
                    expired.push(token.clone());
                }
            }
        }
    }
    if !expired.is_empty() {
        let mut guard = sessions.write().await;
        for token in expired {
            guard.remove(&token); // Drop kills ffmpeg + removes dir.
        }
    }
}

/// Serves the VOD HLS playlist for a transcoded source. Lists every segment
/// up-front (from the probed duration) so the player knows the total length and
/// can seek; fragments are produced by one continuous FFmpeg process.
pub async fn transcode_source_playlist(
    Path((_source_id, token)): Path<(String, String)>,
    Query(query): Query<SourceTranscodeQuery>,
) -> Response {
    let store = source_proxy_store().await;
    let target = {
        let guard = store.read().await;
        guard.get(&token).cloned()
    };

    let Some(target) = target else {
        return source_proxy_error(
            StatusCode::NOT_FOUND,
            "Source stream token expired or missing",
        );
    };

    if target.created_at.elapsed() > SOURCE_PROXY_TTL {
        store.write().await.remove(&token);
        return source_proxy_error(StatusCode::NOT_FOUND, "Source stream token expired");
    }

    cleanup_idle_transcode_sessions().await;

    let duration = match source_media_duration(&target).await {
        Some(duration) => duration,
        None => {
            let _ = probe_source_tracks(&target).await;
            source_media_duration(&target).await.unwrap_or(0.0)
        }
    };
    if duration <= 0.0 {
        return source_proxy_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Duração da source indisponível para transcode HLS",
        );
    }

    let (_, audio_tracks) = match probe_source_tracks(&target).await {
        Ok(tracks) => tracks,
        Err(err) => {
            return source_proxy_error(StatusCode::INTERNAL_SERVER_ERROR, &err);
        }
    };
    let audio_stream_index = match select_source_audio_index(&audio_tracks, query.audio) {
        Ok(index) => index,
        Err(err) => return source_proxy_error(StatusCode::BAD_REQUEST, &err),
    };
    let audio_codec = audio_stream_index.and_then(|index| {
        audio_tracks
            .iter()
            .find(|track| track.index == index)
            .map(|track| track.codec_name.clone())
    });
    // Ensure a session exists and ffmpeg is running from segment 0.
    let sessions = source_transcode_sessions().await;
    let session = {
        let mut guard = sessions.write().await;
        guard
            .entry(token.clone())
            .or_insert_with(|| {
                Arc::new(tokio::sync::Mutex::new(TranscodeSession {
                    dir: source_transcode_dir(&token),
                    child: None,
                    ffmpeg_pid_guard: None,
                    base_index: 0,
                    audio_stream_index,
                    audio_codec: audio_codec.clone(),
                    encoder: H264Encoder::SoftwareX264,
                    hardware_failed: false,
                    stopped: false,
                    last_access: Instant::now(),
                }))
            })
            .clone()
    };
    {
        let mut s = session.lock().await;
        s.last_access = Instant::now();
        if s.audio_stream_index != audio_stream_index || s.audio_codec != audio_codec {
            if let Err(err) =
                reset_transcode_session(&mut s, audio_stream_index, audio_codec.clone()).await
            {
                return source_proxy_error(StatusCode::INTERNAL_SERVER_ERROR, &err);
            }
        }
    }

    let seg = SOURCE_HLS_SEGMENT_SECS_DEF;
    let segment_count = (duration / seg).ceil() as usize;
    // Keep segment URIs relative to the playlist. Mobile/browser clients may be
    // accessing the desktop through Vite `/api`, a LAN IP, or a future gateway;
    // absolute URLs here would leak the internal loopback backend host.
    let mut playlist = String::new();
    playlist.push_str("#EXTM3U\n");
    playlist.push_str("#EXT-X-VERSION:7\n");
    playlist.push_str(&format!("#EXT-X-TARGETDURATION:{}\n", seg.ceil() as u64));
    playlist.push_str("#EXT-X-MEDIA-SEQUENCE:0\n");
    playlist.push_str("#EXT-X-PLAYLIST-TYPE:VOD\n");
    playlist.push_str(&format!(
        "#EXT-X-MAP:URI=\"{}\"\n",
        transcode_init_uri(audio_stream_index)
    ));
    for index in 0..segment_count {
        let start = index as f64 * seg;
        let this_dur = if start + seg > duration {
            duration - start
        } else {
            seg
        };
        playlist.push_str(&format!("#EXTINF:{:.3},\n", this_dur));
        playlist.push_str(&transcode_segment_uri(index, audio_stream_index));
        playlist.push('\n');
    }
    playlist.push_str("#EXT-X-ENDLIST\n");

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/vnd.apple.mpegurl")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "no-store, max-age=0")
        .body(Body::from(playlist))
        .unwrap()
}

/// Serves a single HLS segment from the continuous transcode session. If the
/// segment hasn't been produced yet, waits briefly for ffmpeg to reach it; if it
/// is far ahead/behind the current ffmpeg position (a seek), restarts ffmpeg from
/// that segment. Only ONE ffmpeg runs per session, so seeking can't pile up
/// orphan processes.
pub async fn transcode_source_segment(
    Path((_source_id, token, segment)): Path<(String, String, String)>,
    Query(query): Query<SourceTranscodeQuery>,
) -> Response {
    let store = source_proxy_store().await;
    let target = {
        let guard = store.read().await;
        guard.get(&token).cloned()
    };
    let Some(target) = target else {
        return source_proxy_error(
            StatusCode::NOT_FOUND,
            "Source stream token expired or missing",
        );
    };
    if target.created_at.elapsed() > SOURCE_PROXY_TTL {
        store.write().await.remove(&token);
        return source_proxy_error(StatusCode::NOT_FOUND, "Source stream token expired");
    }

    let is_init_segment = segment == "init.mp4";
    let index = if is_init_segment {
        0
    } else {
        segment
            .strip_suffix(".m4s")
            .and_then(|value| value.parse::<usize>().ok())
            .unwrap_or(usize::MAX)
    };
    if index == usize::MAX {
        return source_proxy_error(StatusCode::BAD_REQUEST, "Segmento inválido");
    }

    let (_, audio_tracks) = match probe_source_tracks(&target).await {
        Ok(tracks) => tracks,
        Err(err) => {
            return source_proxy_error(StatusCode::INTERNAL_SERVER_ERROR, &err);
        }
    };
    let audio_stream_index = match select_source_audio_index(&audio_tracks, query.audio) {
        Ok(index) => index,
        Err(err) => return source_proxy_error(StatusCode::BAD_REQUEST, &err),
    };
    let audio_codec = audio_stream_index.and_then(|index| {
        audio_tracks
            .iter()
            .find(|track| track.index == index)
            .map(|track| track.codec_name.clone())
    });
    let sessions = source_transcode_sessions().await;
    let session = {
        let mut guard = sessions.write().await;
        guard
            .entry(token.clone())
            .or_insert_with(|| {
                Arc::new(tokio::sync::Mutex::new(TranscodeSession {
                    dir: source_transcode_dir(&token),
                    child: None,
                    ffmpeg_pid_guard: None,
                    base_index: 0,
                    audio_stream_index,
                    audio_codec: audio_codec.clone(),
                    encoder: H264Encoder::SoftwareX264,
                    hardware_failed: false,
                    stopped: false,
                    last_access: Instant::now(),
                }))
            })
            .clone()
    };

    let dir = {
        let s = session.lock().await;
        s.dir.clone()
    };

    // Decide whether we need to (re)start ffmpeg from this index. We restart when:
    // - no ffmpeg is running, or
    // - the requested segment is before the current base, or
    // - it is far ahead of the fragment currently being produced.
    //
    // Sequential requests never rotate FFmpeg. Reusing one encoder/init
    // segment avoids repeated MediaSource/decoder reconfiguration in WebView2.
    let init_barrier_index = {
        let mut s = session.lock().await;
        s.last_access = Instant::now();
        if s.audio_stream_index != audio_stream_index || s.audio_codec != audio_codec {
            return source_proxy_error(
                StatusCode::CONFLICT,
                "Faixa de áudio pertence a uma sessão anterior",
            );
        }
        if let Err(err) = s.reap_finished_child() {
            return source_proxy_error(StatusCode::INTERNAL_SERVER_ERROR, &err);
        }
        let requested_path = if is_init_segment {
            init_file_path(&s.dir)
        } else {
            segment_file_path(&s.dir, index)
        };
        let requested_ready = if is_init_segment {
            transcode_artifact_is_publishable(
                requested_path.exists(),
                Some(segment_file_path(&s.dir, s.base_index).exists()),
            )
        } else {
            requested_path.exists()
        };
        let latest_written = latest_written_segment(&s.dir, s.base_index);
        let needs_restart = !is_init_segment
            && source_transcode_should_restart(
                s.child.is_some(),
                s.base_index,
                latest_written,
                index,
            );
        let needs_initial_start = is_init_segment && s.child.is_none();
        if s.stopped {
            return source_proxy_error(StatusCode::GONE, "Transcode encerrado");
        }
        if (needs_restart || needs_initial_start) && !requested_ready {
            if let Err(err) = start_transcode_ffmpeg(&mut s, &target, index).await {
                return source_proxy_error(StatusCode::INTERNAL_SERVER_ERROR, &err);
            }
        }
        s.base_index
    };

    // FFmpeg opens the fMP4 init output before it has produced the complete
    // moov box. `temp_file` makes media fragments atomic, but does not make
    // that init file atomic. Never expose the init merely because it exists:
    // the first completed/renamed fragment is our publication barrier and
    // proves the init output was flushed and closed.
    let path = if is_init_segment {
        init_file_path(&dir)
    } else {
        segment_file_path(&dir, index)
    };
    let publication_barrier = if is_init_segment {
        Some(segment_file_path(&dir, init_barrier_index))
    } else {
        None
    };
    let deadline = Instant::now() + Duration::from_secs(60);
    loop {
        let barrier_ready = publication_barrier.as_ref().map(|barrier| barrier.exists());
        if transcode_artifact_is_publishable(path.exists(), barrier_ready) {
            break;
        }
        {
            let mut s = session.lock().await;
            if s.stopped {
                return source_proxy_error(StatusCode::GONE, "Transcode encerrado");
            }
            match s.reap_finished_child() {
                Ok(Some(status)) if !status.success() && s.encoder.is_hardware() => {
                    warn!(
                        encoder = s.encoder.name(),
                        index,
                        status = %status,
                        "hardware source transcode failed; retrying with x264"
                    );
                    s.hardware_failed = true;
                    if let Err(err) = start_transcode_ffmpeg(&mut s, &target, index).await {
                        return source_proxy_error(StatusCode::INTERNAL_SERVER_ERROR, &err);
                    }
                }
                Ok(Some(status)) if !status.success() => {
                    return source_proxy_error(
                        StatusCode::INTERNAL_SERVER_ERROR,
                        &format!("FFmpeg encerrou antes do segmento: {}", status),
                    );
                }
                Ok(Some(_)) => {
                    if !is_init_segment && s.base_index <= index && !path.exists() {
                        return source_proxy_error(
                            StatusCode::NOT_FOUND,
                            "Segmento além do fim do vídeo",
                        );
                    }
                    if let Err(err) = start_transcode_ffmpeg(&mut s, &target, index).await {
                        return source_proxy_error(StatusCode::INTERNAL_SERVER_ERROR, &err);
                    }
                }
                Ok(_) => {}
                Err(err) => {
                    return source_proxy_error(StatusCode::INTERNAL_SERVER_ERROR, &err);
                }
            }
        }
        if Instant::now() >= deadline {
            return source_proxy_error(StatusCode::GATEWAY_TIMEOUT, "Segmento demorou demais");
        }
        tokio::time::sleep(Duration::from_millis(150)).await;
    }

    let file_len = tokio::fs::metadata(&path)
        .await
        .map(|metadata| metadata.len())
        .ok();
    match tokio::fs::File::open(&path).await {
        Ok(file) => {
            let mut builder = Response::builder()
                .status(StatusCode::OK)
                .header(
                    header::CONTENT_TYPE,
                    if is_init_segment {
                        "video/mp4"
                    } else {
                        "video/iso.segment"
                    },
                )
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .header(header::CACHE_CONTROL, "no-store, max-age=0");
            if let Some(len) = file_len {
                builder = builder.header(header::CONTENT_LENGTH, len.to_string());
            }
            builder.body(Body::from_stream(ReaderStream::new(file))).unwrap()
        }
        Err(err) => {
            warn!(error = %err, index, "Failed to open transcoded segment");
            source_proxy_error(StatusCode::INTERNAL_SERVER_ERROR, "Falha ao ler segmento")
        }
    }
}

pub async fn stop_source_transcode(
    Path((_source_id, token)): Path<(String, String)>,
) -> Json<serde_json::Value> {
    let sessions = source_transcode_sessions().await;
    let session = sessions.write().await.remove(&token);
    let stopped = session.is_some();

    if let Some(session) = session {
        let mut session = session.lock().await;
        session.stopped = true;
        session.stop_child().await;
        let _ = tokio::fs::remove_dir_all(&session.dir).await;
    }

    info!(
        token = %logging::sanitize_value(&token),
        stopped,
        "source transcode stop requested"
    );
    Json(json!({
        "ok": true,
        "stopped": stopped,
    }))
}

/// Returns transcode session status (latest ready segment + duration) for the
/// player's seek/loading UX.
pub async fn transcode_source_status(
    Path((_source_id, token)): Path<(String, String)>,
) -> Response {
    let sessions = source_transcode_sessions().await;
    let session = {
        let guard = sessions.read().await;
        guard.get(&token).cloned()
    };

    let (latest, base) = match &session {
        Some(session) => {
            let s = session.lock().await;
            (latest_written_segment(&s.dir, s.base_index), s.base_index)
        }
        None => (None, 0),
    };

    let store = source_proxy_store().await;
    let target = {
        let guard = store.read().await;
        guard.get(&token).cloned()
    };
    let duration = match target {
        Some(target) => source_media_duration(&target).await.unwrap_or(0.0),
        None => 0.0,
    };

    let seg = SOURCE_HLS_SEGMENT_SECS_DEF;
    let latest_index = latest.map(|l| l as i64).unwrap_or(-1);
    let segment_count = if duration > 0.0 {
        (duration / seg).ceil() as i64
    } else {
        0
    };
    let is_complete = latest_index >= 0 && latest_index >= segment_count - 1;

    source_subtitle_json(
        StatusCode::OK,
        json!({
            "ok": true,
            "latest_segment_index": latest_index,
            "base_index": base,
            "segment_count": segment_count,
            "segment_duration": seg,
            "duration": duration,
            "is_complete": is_complete,
        }),
    )
}

async fn proxify_source_streams(
    source_id: &str,
    streams: Vec<crate::infra::sources::StreamResult>,
    prewarm_probe: bool,
) -> Vec<crate::infra::sources::StreamResult> {
    let mut out = Vec::with_capacity(streams.len());
    for mut stream in streams {
        // Some installed source bundles predate the header metadata contract and
        // return AnimeFire's token URL without its required CDN headers.  Keep
        // this compatibility fallback at the proxy boundary (where the headers
        // are consumed) so those bundles do not turn every playback into 401.
        if stream.headers.is_empty() {
            apply_source_header_compatibility(source_id, &stream.url, &mut stream.headers);
        }
        if should_proxy_stream(&stream) {
            let is_hls = is_hls_source_stream(&stream);
            // Compute browser-native playability from the ORIGINAL url/content
            // type before proxying strips that signal. The frontend uses this to
            // decide whether it can use the native <video> engine (mp4/webm) or
            // must use MediaBunny (mkv/avi/ts… which Chromium can't play).
            let native = !is_hls && original_is_browser_playable(&stream);
            let token = register_source_proxy_target(source_id, &stream, prewarm_probe).await;
            stream.url = if is_hls {
                format!(
                    "{}/sources/{}/proxy/{}/playlist.m3u8",
                    source_proxy_base_url(),
                    source_id,
                    token
                )
            } else {
                format!(
                    "{}/sources/{}/proxy/{}{}",
                    source_proxy_base_url(),
                    source_id,
                    token,
                    if native { "?native=1" } else { "" }
                )
            };
            stream.stream_type = Some(if is_hls { "hls" } else { "direct" }.to_string());
        }
        stream.headers.clear();
        out.push(stream);
    }
    out
}

fn apply_source_header_compatibility(
    source_id: &str,
    url: &str,
    headers: &mut std::collections::HashMap<String, String>,
) {
    if !source_id.eq_ignore_ascii_case("animefire") {
        return;
    }

    let lower = url.to_ascii_lowercase();
    if lower.contains("lightspeedst.net/") {
        headers.insert(
            "user-agent".to_string(),
            crate::infra::sources::quickjs_runtime::DEFAULT_USER_AGENT.to_string(),
        );
        headers.insert("referer".to_string(), "https://animefire.io/".to_string());
        headers.insert(
            "accept-language".to_string(),
            "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7".to_string(),
        );
    } else if lower.contains("akumast.net/") {
        headers.insert(
            "user-agent".to_string(),
            crate::infra::sources::quickjs_runtime::DEFAULT_USER_AGENT.to_string(),
        );
        headers.insert("origin".to_string(), "https://animefire.one".to_string());
        headers.insert("referer".to_string(), "https://animefire.one/".to_string());
        headers.insert(
            "accept-language".to_string(),
            "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7".to_string(),
        );
    }
}

fn is_hls_source_stream(stream: &crate::infra::sources::StreamResult) -> bool {
    stream
        .stream_type
        .as_deref()
        .is_some_and(|kind| kind.eq_ignore_ascii_case("hls"))
        || stream.url.to_ascii_lowercase().contains(".m3u8")
}

/// Whether the original (pre-proxy) source is a container the browser can play
/// natively (mp4/webm). MKV/AVI/TS and unknown containers return false and must
/// be played through MediaBunny.
fn original_is_browser_playable(stream: &crate::infra::sources::StreamResult) -> bool {
    let url = stream.url.to_ascii_lowercase();
    let path = url.split(['?', '#']).next().unwrap_or(&url);
    let ext_ok = path.ends_with(".mp4")
        || path.ends_with(".m4v")
        || path.ends_with(".webm")
        || url.contains("type=video/mp4")
        || url.contains("type=video/webm");
    let ct = stream_raw_string(&stream.raw, "contentType")
        .unwrap_or_default()
        .to_ascii_lowercase();
    let ct_ok = ct.contains("mp4") || ct.contains("webm");
    ext_ok || ct_ok
}

fn source_proxy_base_url() -> String {
    std::env::var("WALUNA_API_URL")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "http://127.0.0.1:8080".to_string())
        .trim_end_matches('/')
        .to_string()
}

fn loopback_proxy_base_url() -> String {
    let base = source_proxy_base_url();
    if let Ok(mut parsed) = url::Url::parse(&base) {
        if matches!(parsed.host_str(), Some("0.0.0.0" | "::" | "[::]")) {
            let _ = parsed.set_host(Some("127.0.0.1"));
            return parsed.to_string().trim_end_matches('/').to_string();
        }
    }
    base
}

fn should_proxy_stream(stream: &crate::infra::sources::StreamResult) -> bool {
    if !stream.headers.is_empty() {
        return true;
    }

    match stream.stream_type.as_deref().map(str::to_ascii_lowercase) {
        Some(kind) if matches!(kind.as_str(), "embed" | "magnet" | "torrent") => false,
        Some(kind) if matches!(kind.as_str(), "hls" | "proxy" | "direct") => {
            is_http_source_url(&stream.url)
        }
        None => is_direct_media_url(&stream.url) || stream.url.to_ascii_lowercase().contains(".m3u8"),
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
    prewarm_probe: bool,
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
    let local_proxy_url = (!stream.headers.is_empty() && !is_hls_source_stream(stream)).then(|| {
        format!(
            "{}/sources/{}/proxy/{}",
            loopback_proxy_base_url(),
            source_id,
            token
        )
    });
    let target = SourceProxyTarget {
        url: stream.url.clone(),
        local_proxy_url,
        stream_type: stream.stream_type.clone(),
        headers: stream.headers.clone(),
        content_type: stream_raw_string(&stream.raw, "contentType"),
        subtitle_mode: stream_raw_string(&stream.raw, "subtitleMode"),
        hls_assets: Arc::new(RwLock::new(HlsAssetTable::default())),
        created_at: now,
    };
    guard.insert(token.clone(), target.clone());
    drop(guard);

    // Warm the subtitle probe in the background so the player's /subtitles request
    // is served from cache instead of triggering a cold ffprobe on first poll.
    if prewarm_probe && should_probe_source_subtitles(&target) {
        tokio::spawn(async move {
            let _ = probe_source_tracks(&target).await;
        });
    }

    token
}

async fn source_proxy_store() -> Arc<RwLock<HashMap<String, SourceProxyTarget>>> {
    SOURCE_PROXY_TARGETS
        .get_or_init(|| async { Arc::new(RwLock::new(HashMap::new())) })
        .await
        .clone()
}

async fn get_valid_source_proxy_target(token: &str) -> Result<SourceProxyTarget, Response> {
    let store = source_proxy_store().await;
    let target = {
        let guard = store.read().await;
        guard.get(token).cloned()
    };

    let Some(target) = target else {
        return Err(source_proxy_error(
            StatusCode::NOT_FOUND,
            "Source stream token expired or missing",
        ));
    };

    if target.created_at.elapsed() > SOURCE_PROXY_TTL {
        store.write().await.remove(token);
        return Err(source_proxy_error(
            StatusCode::NOT_FOUND,
            "Source stream token expired",
        ));
    }

    Ok(target)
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

    let status = StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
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
        Err(_) => return source_proxy_error(StatusCode::GATEWAY_TIMEOUT, "HLS playlist body timed out"),
    };

    let asset_prefix = if asset_id.is_some() { ".." } else { "hls-asset" };
    let rewritten = rewrite_hls_playlist(asset_prefix, &final_url, &body, &target).await;
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/vnd.apple.mpegurl; charset=utf-8")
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
) -> String {
    let mut table = target.hls_assets.write().await;
    rewrite_hls_playlist_with_table(asset_prefix, base_url, playlist, &mut table)
}

fn rewrite_hls_playlist_with_table(
    asset_prefix: &str,
    base_url: &url::Url,
    playlist: &str,
    table: &mut HlsAssetTable,
) -> String {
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
                ));
                continue;
            }
            if trimmed.starts_with("#EXT-X-MAP") {
                out.push(rewrite_hls_uri_attribute(
                    raw_line,
                    base_url,
                    asset_prefix,
                    "init.mp4",
                    table,
                ));
                continue;
            }
            if trimmed.starts_with("#EXT-X-KEY") {
                out.push(rewrite_hls_uri_attribute(
                    raw_line,
                    base_url,
                    asset_prefix,
                    "key.bin",
                    table,
                ));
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

        let asset_id = table.register(resolved);
        // Use relative paths so HLS playlists work both directly on `/sources/...`
        // and behind `/api/sources/...` reverse proxies (e.g. Android via Vite dev proxy).
        out.push(format!("{}/{}/{}", asset_prefix, asset_id, asset_name));
    }

    out.join("\n")
}

fn looks_like_hls_playlist_uri(uri: &str) -> bool {
    let path = uri.split(['?', '#']).next().unwrap_or(uri).to_ascii_lowercase();
    path.ends_with(".m3u8") || path.ends_with("/p.jpg") || path.ends_with("/h.jpg")
}

fn rewrite_hls_uri_attribute(
    line: &str,
    base_url: &url::Url,
    asset_prefix: &str,
    asset_name: &str,
    table: &mut HlsAssetTable,
) -> String {
    let Some(uri_start) = line.find("URI=\"") else {
        return line.to_string();
    };
    let value_start = uri_start + 5;
    let Some(rel_end) = line[value_start..].find('"') else {
        return line.to_string();
    };
    let raw_uri = &line[value_start..value_start + rel_end];
    let resolved = base_url
        .join(raw_uri)
        .map(|u| u.to_string())
        .unwrap_or_else(|_| raw_uri.to_string());
    let asset_id = table.register(resolved);
    let proxied = format!("{}/{}/{}", asset_prefix, asset_id, asset_name);
    format!(
        "{}{}{}",
        &line[..value_start],
        proxied,
        &line[value_start + rel_end..]
    )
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

    let head_total_from_range = if head_only
        && requested_range.is_none()
        && upstream_status == StatusCode::PARTIAL_CONTENT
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

fn is_upstream_auth_error(error: &str) -> bool {
    let lower = error.to_ascii_lowercase();
    lower.contains("auth_required")
        || lower.contains("authorization failed")
        || lower.contains("401 unauthorized")
        || lower.contains("403 forbidden")
        || lower.contains("not authenticated")
}

fn source_subtitle_json(status: StatusCode, payload: Value) -> Response {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(Body::from(payload.to_string()))
        .unwrap()
}

async fn probe_source_tracks(
    target: &SourceProxyTarget,
) -> Result<(Vec<SourceSubtitleTrack>, Vec<SourceAudioStream>), String> {
    let cache_id = source_subtitle_cache_id(target);

    // Serve cached probe results so repeated /subtitles polling doesn't re-run ffprobe.
    {
        let cache = source_probe_mem_cache().await;
        let guard = cache.read().await;
        if let Some(cached) = guard.get(&cache_id) {
            return Ok(cached.clone());
        }
    }

    let probe_lock = source_probe_lock(&cache_id).await;
    let _probe_guard = probe_lock.lock().await;

    // Another caller may have populated the cache while this request waited.
    {
        let cache = source_probe_mem_cache().await;
        let guard = cache.read().await;
        if let Some(cached) = guard.get(&cache_id) {
            return Ok(cached.clone());
        }
    }

    let mut args = vec![
        "-v".to_string(),
        "error".to_string(),
        // Give ffprobe enough of the container to find all embedded streams on a
        // remote MKV, but cap it so it returns quickly instead of hanging on a
        // slow upstream (which previously caused the 12s timeout / empty result).
        "-analyzeduration".to_string(),
        "10000000".to_string(), // 10s of stream time
        "-probesize".to_string(),
        "10000000".to_string(), // 10 MB
        "-print_format".to_string(),
        "json".to_string(),
        "-show_streams".to_string(),
        "-show_format".to_string(),
    ];
    let (input_args, input_url) = source_ffmpeg_input(target);
    args.extend(input_args);
    args.push(input_url);

    info!(
        url = %target.url,
        has_headers = !target.headers.is_empty(),
        "Probing source subtitle tracks"
    );

    let json = match tokio::time::timeout(
        SOURCE_SUBTITLE_PROBE_TIMEOUT,
        run_ffprobe(&args.iter().map(|item| item.as_str()).collect::<Vec<_>>()),
    )
    .await
    {
        Ok(Ok(json)) => json,
        Ok(Err(err)) => {
            warn!(error = %err, url = %target.url, "ffprobe failed for source subtitles");
            return Err(err);
        }
        Err(_) => {
            warn!(url = %target.url, "ffprobe timed out for source subtitles");
            return Err("Timeout ao verificar softsubs da source".to_string());
        }
    };

    let mut subtitles = Vec::new();
    let mut audio_tracks = Vec::new();
    let mut video_needs_transcode = false;

    if let Some(streams) = json.get("streams").and_then(|value| value.as_array()) {
        for stream in streams {
            let Some(index) = stream.get("index").and_then(|value| value.as_i64()) else {
                continue;
            };
            let codec_name = stream
                .get("codec_name")
                .and_then(|value| value.as_str())
                .unwrap_or("unknown")
                .to_string();
            let codec_type = stream
                .get("codec_type")
                .and_then(|value| value.as_str())
                .unwrap_or("");
            let language = stream
                .get("tags")
                .and_then(|tags| tags.get("language"))
                .and_then(|value| value.as_str())
                .map(str::to_string);
            let title = stream
                .get("tags")
                .and_then(|tags| tags.get("title"))
                .and_then(|value| value.as_str())
                .map(str::to_string);

            if codec_type == "video" {
                // Ignore cover-art / thumbnail streams (they are tagged as video).
                let is_attached_pic = stream
                    .get("disposition")
                    .and_then(|d| d.get("attached_pic"))
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0)
                    == 1;
                if !is_attached_pic && video_stream_needs_transcode(stream) {
                    video_needs_transcode = true;
                }
            }

            if codec_type == "subtitle" {
                let is_default = stream
                    .get("disposition")
                    .and_then(|disposition| disposition.get("default"))
                    .and_then(|value| value.as_i64())
                    .unwrap_or(0)
                    == 1;
                subtitles.push(SourceSubtitleTrack {
                    index: index as i32,
                    codec_name,
                    language,
                    title,
                    is_default,
                });
            } else if codec_type == "audio" {
                let channels = stream
                    .get("channels")
                    .and_then(|value| value.as_i64())
                    .map(|value| value as i32);
                let sample_rate = stream
                    .get("sample_rate")
                    .and_then(|value| value.as_str())
                    .and_then(|value| value.parse::<i32>().ok());
                let bit_rate = stream
                    .get("bit_rate")
                    .and_then(|value| value.as_str())
                    .and_then(|value| value.parse::<i64>().ok());

                audio_tracks.push(SourceAudioStream {
                    index: index as i32,
                    codec_name,
                    language,
                    title,
                    channels,
                    sample_rate,
                    bit_rate,
                });
            }
        }
    }

    // Only cache non-empty results so a transient empty probe doesn't get stuck.
    if !subtitles.is_empty() || !audio_tracks.is_empty() {
        let cache = source_probe_mem_cache().await;
        let mut guard = cache.write().await;
        insert_bounded(
            &mut guard,
            cache_id.clone(),
            (subtitles.clone(), audio_tracks.clone()),
            SOURCE_METADATA_CACHE_MAX_ITEMS,
        );
    }

    // Always cache the video transcode decision (it's authoritative once probed).
    {
        let cache = source_video_transcode_cache().await;
        let mut guard = cache.write().await;
        insert_bounded(
            &mut guard,
            cache_id.clone(),
            video_needs_transcode,
            SOURCE_METADATA_CACHE_MAX_ITEMS,
        );
    }

    // Cache the media duration (from format, falling back to the longest stream)
    // so the player can show total time for progressive transcode streams.
    let duration = json
        .get("format")
        .and_then(|format| format.get("duration"))
        .and_then(|value| value.as_str())
        .and_then(|value| value.parse::<f64>().ok())
        .or_else(|| {
            json.get("streams")
                .and_then(|s| s.as_array())
                .and_then(|streams| {
                    streams
                        .iter()
                        .filter_map(|s| {
                            s.get("duration")
                                .and_then(|v| v.as_str())
                                .and_then(|v| v.parse::<f64>().ok())
                        })
                        .fold(None, |acc: Option<f64>, d| {
                            Some(acc.map_or(d, |a| a.max(d)))
                        })
                })
        })
        .unwrap_or(0.0);
    if duration > 0.0 {
        let cache = source_duration_cache().await;
        let mut guard = cache.write().await;
        insert_bounded(
            &mut guard,
            cache_id,
            duration,
            SOURCE_METADATA_CACHE_MAX_ITEMS,
        );
    }

    info!(
        subtitles = subtitles.len(),
        audio = audio_tracks.len(),
        video_needs_transcode,
        url = %target.url,
        "Source probe finished"
    );

    Ok((subtitles, audio_tracks))
}

/// Returns whether the source stream behind this token needs video transcoding
/// for browser playback. Runs/uses the cached probe.
async fn source_needs_video_transcode(target: &SourceProxyTarget) -> bool {
    let cache_id = source_subtitle_cache_id(target);
    {
        let cache = source_video_transcode_cache().await;
        let guard = cache.read().await;
        if let Some(&decision) = guard.get(&cache_id) {
            return decision;
        }
    }
    // Not probed yet — run the probe (it populates the transcode cache as a side effect).
    let _ = probe_source_tracks(target).await;
    let cache = source_video_transcode_cache().await;
    let guard = cache.read().await;
    guard.get(&cache_id).copied().unwrap_or(false)
}

/// Returns the cached media duration (seconds) for this source stream, if known.
async fn source_media_duration(target: &SourceProxyTarget) -> Option<f64> {
    let cache_id = source_subtitle_cache_id(target);
    let cache = source_duration_cache().await;
    let guard = cache.read().await;
    guard.get(&cache_id).copied().filter(|&d| d > 0.0)
}

fn source_subtitle_extraction_key(target: &SourceProxyTarget, index: i32) -> String {
    format!("{}:{}", source_subtitle_cache_id(target), index)
}

fn source_text_subtitle_cache_path(target: &SourceProxyTarget, index: i32) -> PathBuf {
    crate::infra::cache::CacheManager::global()
        .paths()
        .subtitles
        .join("source-text-v1")
        .join(source_subtitle_cache_id(target))
        .join(format!("stream-{}", index))
        .join("subtitle.ass")
}

fn is_source_pgs_codec(codec: &str) -> bool {
    matches!(
        codec.to_ascii_lowercase().as_str(),
        "hdmv_pgs_subtitle" | "pgssub" | "pgs" | "dvd_subtitle" | "dvdsub" | "vobsub"
    )
}

fn subtitle_cache_ready(path: &StdPath) -> bool {
    std::fs::metadata(path)
        .map(|metadata| metadata.len() > 0)
        .unwrap_or(false)
}

async fn update_source_subtitle_extraction_state(
    key: String,
    status: &str,
    progress: u8,
    error: Option<String>,
) {
    let states = source_subtitle_extraction_states().await;
    let mut guard = states.write().await;
    insert_bounded(
        &mut guard,
        key,
        SourceSubtitleExtractionState {
            status: status.to_string(),
            progress: progress.min(100),
            error,
        },
        SOURCE_METADATA_CACHE_MAX_ITEMS * 12,
    );
}

async fn source_subtitle_extraction_state(
    target: &SourceProxyTarget,
    track: &SourceSubtitleTrack,
) -> SourceSubtitleExtractionState {
    let key = source_subtitle_extraction_key(target, track.index);
    let cache_path = if is_source_pgs_codec(&track.codec_name) {
        source_bitmap_cache_path(target, track.index, &track.codec_name)
    } else {
        source_text_subtitle_cache_path(target, track.index)
    };
    if subtitle_cache_ready(&cache_path) {
        return SourceSubtitleExtractionState {
            status: "ready".to_string(),
            progress: 100,
            error: None,
        };
    }

    let states = source_subtitle_extraction_states().await;
    let guard = states.read().await;
    guard
        .get(&key)
        .cloned()
        .unwrap_or(SourceSubtitleExtractionState {
            status: "queued".to_string(),
            progress: 0,
            error: None,
        })
}

async fn extract_source_text_subtitle_to_cache(
    target: &SourceProxyTarget,
    stream: &SourceSubtitleTrack,
    duration: f64,
) -> Result<PathBuf, String> {
    let cache_path = source_text_subtitle_cache_path(target, stream.index);
    if subtitle_cache_ready(&cache_path) {
        return Ok(cache_path);
    }

    let parent = cache_path
        .parent()
        .ok_or_else(|| "Caminho de cache de legenda inválido".to_string())?;
    tokio::fs::create_dir_all(parent)
        .await
        .map_err(|error| format!("Falha ao criar cache de legenda: {}", error))?;
    let temp_path = cache_path.with_extension("ass.partial");
    let _ = tokio::fs::remove_file(&temp_path).await;

    let codec = stream.codec_name.to_ascii_lowercase();
    let mut args = vec![
        "-nostdin".to_string(),
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-progress".to_string(),
        "pipe:1".to_string(),
        "-nostats".to_string(),
    ];
    let (input_args, input_url) = source_ffmpeg_input(target);
    args.extend(input_args);
    args.extend([
        "-analyzeduration".to_string(),
        "2000000".to_string(),
        "-probesize".to_string(),
        "2000000".to_string(),
        "-threads".to_string(),
        "1".to_string(),
        "-i".to_string(),
        input_url,
        "-map".to_string(),
        format!("0:{}", stream.index),
        "-c:s".to_string(),
        if codec == "ass" {
            "copy".to_string()
        } else {
            "ass".to_string()
        },
        "-f".to_string(),
        "ass".to_string(),
        "-y".to_string(),
        temp_path.to_string_lossy().to_string(),
    ]);

    let ffmpeg_path = ffmpeg_path();
    let mut command = tokio_command_no_window(&ffmpeg_path);
    command
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = command
        .spawn()
        .map_err(|error| format!("Falha ao iniciar extração de legenda: {}", error))?;
    let _pid_guard = FfmpegPidGuard::new(child.id());
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "FFmpeg não abriu canal de progresso".to_string())?;
    let stderr = child.stderr.take();
    let stderr_task = tokio::spawn(async move {
        match stderr {
            Some(stderr) => {
                logging::read_limited_to_string(stderr, logging::MAX_SUBPROCESS_STDERR_BYTES)
                    .await
                    .trim()
                    .to_string()
            }
            None => String::new(),
        }
    });
    let state_key = source_subtitle_extraction_key(target, stream.index);

    let extraction = async {
        let mut lines = BufReader::new(stdout).lines();
        while let Some(line) = lines
            .next_line()
            .await
            .map_err(|error| format!("Falha ao ler progresso da legenda: {}", error))?
        {
            let Some((name, value)) = line.split_once('=') else {
                continue;
            };
            if matches!(name, "out_time_us" | "out_time_ms") {
                if let Ok(micros) = value.parse::<f64>() {
                    let seconds = micros / 1_000_000.0;
                    let progress = if duration > 0.0 {
                        ((seconds / duration) * 100.0).round().clamp(1.0, 99.0) as u8
                    } else {
                        50
                    };
                    update_source_subtitle_extraction_state(
                        state_key.clone(),
                        "extracting",
                        progress,
                        None,
                    )
                    .await;
                }
            }
        }

        child
            .wait()
            .await
            .map_err(|error| format!("Falha ao aguardar FFmpeg: {}", error))
    };

    let status = match tokio::time::timeout(SOURCE_SUBTITLE_EXTRACT_TIMEOUT, extraction).await {
        Ok(result) => result?,
        Err(_) => {
            let _ = tokio::fs::remove_file(&temp_path).await;
            return Err("Timeout ao extrair softsubs da source".to_string());
        }
    };
    let stderr = stderr_task.await.unwrap_or_default();
    if !status.success() {
        let _ = tokio::fs::remove_file(&temp_path).await;
        return Err(if stderr.is_empty() {
            format!("FFmpeg encerrou com status {}", status)
        } else {
            stderr
        });
    }
    if !subtitle_cache_ready(&temp_path) {
        let _ = tokio::fs::remove_file(&temp_path).await;
        return Err("Legenda extraída vazia".to_string());
    }

    if tokio::fs::metadata(&cache_path).await.is_ok() {
        let _ = tokio::fs::remove_file(&cache_path).await;
    }
    tokio::fs::rename(&temp_path, &cache_path)
        .await
        .map_err(|error| format!("Falha ao finalizar cache de legenda: {}", error))?;
    Ok(cache_path)
}

async fn ensure_source_subtitle_background_extraction(
    target: &SourceProxyTarget,
    tracks: &[SourceSubtitleTrack],
) {
    if tracks.is_empty() {
        return;
    }

    let cache_id = source_subtitle_cache_id(target);
    for track in tracks {
        let key = source_subtitle_extraction_key(target, track.index);
        let cache_path = if is_source_pgs_codec(&track.codec_name) {
            source_bitmap_cache_path(target, track.index, &track.codec_name)
        } else {
            source_text_subtitle_cache_path(target, track.index)
        };
        let ready = subtitle_cache_ready(&cache_path);
        let states = source_subtitle_extraction_states().await;
        let mut guard = states.write().await;
        if ready {
            insert_bounded(
                &mut guard,
                key,
                SourceSubtitleExtractionState {
                    status: "ready".to_string(),
                    progress: 100,
                    error: None,
                },
                SOURCE_METADATA_CACHE_MAX_ITEMS * 12,
            );
        } else if !guard.contains_key(&key) {
            insert_bounded(
                &mut guard,
                key,
                SourceSubtitleExtractionState {
                    status: "queued".to_string(),
                    progress: 0,
                    error: None,
                },
                SOURCE_METADATA_CACHE_MAX_ITEMS * 12,
            );
        }
    }

    let batches = source_subtitle_extraction_batches().await;
    {
        let mut guard = batches.write().await;
        if !guard.insert(cache_id.clone()) {
            return;
        }
    }

    let target = target.clone();
    let mut tracks = tracks.to_vec();
    tracks.sort_by_key(|track| (!track.is_default, track.index));
    tokio::spawn(async move {
        let duration = source_media_duration(&target).await.unwrap_or(0.0);
        for track in tracks {
            let state_key = source_subtitle_extraction_key(&target, track.index);
            let current = source_subtitle_extraction_state(&target, &track).await;
            if matches!(current.status.as_str(), "ready" | "error") {
                continue;
            }

            update_source_subtitle_extraction_state(state_key.clone(), "extracting", 1, None).await;
            let result = if is_source_pgs_codec(&track.codec_name) {
                load_or_extract_source_pgs(&target, track.index)
                    .await
                    .map(|(path, _)| path)
            } else {
                extract_source_text_subtitle_to_cache(&target, &track, duration).await
            };

            match result {
                Ok(path) if subtitle_cache_ready(&path) => {
                    update_source_subtitle_extraction_state(state_key, "ready", 100, None).await;
                }
                Ok(_) => {
                    update_source_subtitle_extraction_state(
                        state_key,
                        "error",
                        0,
                        Some("Legenda extraída vazia".to_string()),
                    )
                    .await;
                }
                Err(error) => {
                    warn!(
                        stream = track.index,
                        error = %error,
                        "Background subtitle extraction failed"
                    );
                    update_source_subtitle_extraction_state(state_key, "error", 0, Some(error))
                        .await;
                }
            }
        }

        source_subtitle_extraction_batches()
            .await
            .write()
            .await
            .remove(&cache_id);
    });
}

async fn load_or_extract_source_subtitle(
    target: &SourceProxyTarget,
    index: i32,
) -> Result<(Vec<u8>, &'static str), String> {
    let (subtitles, _) = probe_source_tracks(target).await?;
    let Some(stream) = subtitles.iter().find(|item| item.index == index) else {
        return Err(format!("Legenda {} não encontrada na source", index));
    };
    if is_source_pgs_codec(&stream.codec_name) {
        return Err(format!(
            "Legenda {} é PGS e deve usar o endpoint de bitmap",
            index
        ));
    }

    ensure_source_subtitle_background_extraction(target, &subtitles).await;
    let deadline = Instant::now() + SOURCE_SUBTITLE_EXTRACT_TIMEOUT;
    loop {
        let state = source_subtitle_extraction_state(target, stream).await;
        match state.status.as_str() {
            "ready" => break,
            "error" => {
                return Err(state
                    .error
                    .unwrap_or_else(|| "Falha ao extrair legenda".to_string()))
            }
            _ if Instant::now() >= deadline => {
                return Err("Timeout aguardando extração da legenda".to_string())
            }
            _ => tokio::time::sleep(Duration::from_millis(200)).await,
        }
    }

    let bytes = tokio::fs::read(source_text_subtitle_cache_path(target, index))
        .await
        .map_err(|error| format!("Falha ao ler legenda extraída: {}", error))?;
    if bytes.is_empty() {
        return Err("Legenda extraída vazia".to_string());
    }
    Ok((bytes, "text/plain; charset=utf-8"))
}

fn should_probe_source_subtitles(target: &SourceProxyTarget) -> bool {
    if target
        .stream_type
        .as_deref()
        .is_some_and(|kind| kind.eq_ignore_ascii_case("hls"))
    {
        return false;
    }
    match target.subtitle_mode.as_deref().map(str::to_ascii_lowercase) {
        // Only an explicit "hard"/"none" opts out of probing. Everything else —
        // including an unset/unknown/"auto" mode — falls through to a probe, since
        // ffprobe is the authoritative source of whether soft subtitles exist.
        // This keeps new sources working without having to guess hard/soft from
        // opaque filenames or URLs.
        Some(mode) if matches!(mode.as_str(), "hard" | "hardsub" | "hardcoded" | "none") => {
            return false
        }
        _ => {}
    }

    // Skip probing for stream types that are inherently not remuxable containers
    // (HLS playlists, embeds, magnets/torrents are handled elsewhere).
    let content_type = target
        .content_type
        .as_deref()
        .unwrap_or("")
        .to_ascii_lowercase();
    if content_type.contains("mpegurl") || content_type.contains("dash+xml") {
        return false;
    }

    // Probe by default for proxied streams: the cost is a single cached ffprobe
    // call, and it's the only reliable way to know if there are embedded subs.
    true
}

/// Resolves FFmpeg/ffprobe input flags and target URL. Routing authenticated
/// sources through the local Axum proxy keeps large cookies/JWTs in `reqwest`
/// and avoids FFmpeg's fixed `-headers` buffer limit (`overlong headers`).
fn source_ffmpeg_input(target: &SourceProxyTarget) -> (Vec<String>, String) {
    let mut args = vec![
        "-reconnect".to_string(),
        "1".to_string(),
        "-reconnect_streamed".to_string(),
        "1".to_string(),
        "-reconnect_on_network_error".to_string(),
        "1".to_string(),
        "-reconnect_delay_max".to_string(),
        "5".to_string(),
        "-rw_timeout".to_string(),
        "15000000".to_string(),
    ];

    if let Some(proxy_url) = target.local_proxy_url.as_ref().filter(|u| !u.is_empty()) {
        return (args, proxy_url.clone());
    }

    let has_user_agent = target
        .headers
        .keys()
        .any(|key| key.eq_ignore_ascii_case("user-agent"));
    if !has_user_agent {
        args.extend([
            "-user_agent".to_string(),
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36".to_string(),
        ]);
    }

    let headers = source_ffmpeg_headers(&target.headers);
    if !headers.is_empty() {
        args.extend(["-headers".to_string(), headers]);
    }

    (args, target.url.clone())
}

fn source_ffmpeg_headers(headers: &HashMap<String, String>) -> String {
    let mut lines = headers
        .iter()
        .filter(|(key, _)| is_safe_upstream_header(key))
        .map(|(key, value)| format!("{}: {}\r\n", key, value))
        .collect::<String>();
    if !has_upstream_header(headers, "user-agent") {
        lines.push_str(&format!(
            "User-Agent: {}\r\n",
            SOURCE_PROXY_DEFAULT_USER_AGENT
        ));
    }
    lines
}

fn has_upstream_header(headers: &HashMap<String, String>, name: &str) -> bool {
    headers.keys().any(|key| key.eq_ignore_ascii_case(name))
}

fn source_subtitle_cache_id(target: &SourceProxyTarget) -> String {
    let mut hasher = DefaultHasher::new();
    target.url.hash(&mut hasher);
    let mut headers: Vec<_> = target.headers.iter().collect();
    headers.sort_by(|left, right| left.0.cmp(right.0));
    for (key, value) in headers {
        key.hash(&mut hasher);
        value.hash(&mut hasher);
    }
    format!("source-{:016x}", hasher.finish())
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

fn qualities_from_streams(
    streams: &[crate::infra::sources::StreamResult],
) -> std::collections::HashMap<String, String> {
    streams
        .iter()
        .enumerate()
        .map(|(index, stream)| {
            let key = stream
                .quality
                .clone()
                .or_else(|| stream.resolution.clone())
                .unwrap_or_else(|| format!("Auto {}", index + 1));
            (key, stream.url.clone())
        })
        .collect()
}

fn best_stream_url(qualities: &std::collections::HashMap<String, String>) -> Option<String> {
    let preferred = ["1080", "fhd", "full", "720", "hd", "auto"];
    for needle in preferred {
        if let Some((_, url)) = qualities
            .iter()
            .find(|(quality, _)| quality.to_ascii_lowercase().contains(needle))
        {
            return Some(url.clone());
        }
    }
    qualities.values().next().cloned()
}

fn best_stream<'a>(
    streams: &'a [crate::infra::sources::StreamResult],
    qualities: &std::collections::HashMap<String, String>,
) -> Option<&'a crate::infra::sources::StreamResult> {
    best_stream_url(qualities)
        .and_then(|url| streams.iter().find(|stream| stream.url == url))
        .or_else(|| streams.first())
}

pub fn router(manager: SourceManager) -> Router {
    Router::new()
        .route("/search", get(super::unified::unified_search))
        .route("/auth", get(list_source_auth))
        .route("/reload", post(reload_sources))
        .route("/:id/search", post(search_source))
        .route("/:id/candidates", post(search_source_candidates))
        .route("/:id/cache", delete(clear_source_cache))
        .route(
            "/:id/matches",
            post(save_source_match).delete(clear_source_matches),
        )
        .route(
            "/:id/matches/:anilist_id",
            get(get_source_match).delete(remove_source_match),
        )
        .route("/:id/episodes", post(get_source_episodes))
        .route("/:id/info", post(get_content_source_info))
        .route("/:id/streams", post(get_source_streams))
        .route(
            "/:id/auth/session",
            post(save_source_auth_session).delete(remove_source_auth_session),
        )
        .route("/:id/auth/browser/start", post(start_source_browser_auth))
        .route(
            "/:id/auth/browser/capture",
            post(capture_source_browser_auth),
        )
        .route("/:id/auth/test", post(test_source_auth))
        .route("/:id/auth/callback", get(source_auth_callback))
        .route(
            "/:id/proxy/:token",
            get(proxy_source_stream).head(head_proxy_source_stream),
        )
        .route(
            "/:id/proxy/:token/playlist.m3u8",
            get(proxy_source_hls_playlist),
        )
        .route(
            "/:id/proxy/:token/hls-asset/:asset_id/:filename",
            get(proxy_source_hls_asset),
        )
        .route(
            "/:id/proxy/:token/subtitles",
            get(get_proxy_source_subtitles),
        )
        .route(
            "/:id/proxy/:token/sub/:index",
            get(get_proxy_source_subtitle),
        )
        .route("/:id/proxy/:token/pgs/:index", get(get_proxy_source_pgs))
        .route(
            "/:id/proxy/:token/transcode.m3u8",
            get(transcode_source_playlist),
        )
        .route(
            "/:id/proxy/:token/hls/:segment",
            get(transcode_source_segment),
        )
        .route(
            "/:id/proxy/:token/transcode/status",
            get(transcode_source_status),
        )
        .route(
            "/:id/proxy/:token/transcode/stop",
            post(stop_source_transcode),
        )
        .route("/", get(list_sources))
        .route("/stats", get(get_statistics))
        .route("/enabled", get(list_enabled))
        .route("/priority", get(list_by_priority))
        .route("/type/:type", get(list_by_type))
        .route("/:id", get(get_source))
        .route("/", post(create_source))
        .route("/:id/enable", post(enable_source))
        .route("/:id/disable", post(disable_source))
        .route("/:id", delete(delete_source))
        .route("/:id", axum::routing::patch(update_source))
        .with_state(manager)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn audio_track(index: i32) -> SourceAudioStream {
        SourceAudioStream {
            index,
            codec_name: "opus".to_string(),
            language: None,
            title: None,
            channels: Some(2),
            sample_rate: Some(48_000),
            bit_rate: None,
        }
    }

    #[test]
    fn animefire_proxy_compatibility_headers_are_added_only_for_cdn_urls() {
        let mut headers = std::collections::HashMap::new();
        apply_source_header_compatibility(
            "animefire",
            "https://lightspeedst.net/video.mp4?token=test",
            &mut headers,
        );
        assert_eq!(
            headers.get("referer").map(String::as_str),
            Some("https://animefire.io/")
        );
        assert!(headers.contains_key("user-agent"));

        let mut hls_headers = std::collections::HashMap::new();
        apply_source_header_compatibility(
            "animefire",
            "https://akumast.net/i/token/h.jpg",
            &mut hls_headers,
        );
        assert_eq!(
            hls_headers.get("referer").map(String::as_str),
            Some("https://animefire.one/")
        );
        assert_eq!(
            hls_headers.get("origin").map(String::as_str),
            Some("https://animefire.one")
        );

        let mut other = std::collections::HashMap::new();
        apply_source_header_compatibility("animefire", "https://example.com/video.mp4", &mut other);
        assert!(other.is_empty());
    }

    #[test]
    fn hls_playlist_rewriter_maps_disguised_jpg_variants_and_segments_to_proxy() {
        let master = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100\n3km8y5UfHj0/p.jpg\n";
        let master_url = url::Url::parse("https://akumast.net/i/tok123/h.jpg").unwrap();
        let mut table = HlsAssetTable::default();
        let rewritten_master = rewrite_hls_playlist_with_table(
            "hls-asset",
            &master_url,
            master,
            &mut table,
        );
        assert!(rewritten_master.contains("hls-asset/0/playlist.m3u8"));
        assert!(!rewritten_master.contains("/sources/"));
        let api_master =
            url::Url::parse("http://192.168.1.7:3000/api/sources/animefire/proxy/tok-1/playlist.m3u8")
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
        let rewritten_media = rewrite_hls_playlist_with_table(
            "..",
            &media_url,
            media,
            &mut table,
        );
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
    fn source_transcode_defaults_to_first_audio_stream() {
        let tracks = vec![audio_track(4), audio_track(7)];
        assert_eq!(select_source_audio_index(&tracks, None).unwrap(), Some(4));
        assert_eq!(transcode_audio_map(Some(4)), "0:4");
    }

    #[test]
    fn source_transcode_accepts_only_a_real_global_stream_index() {
        let tracks = vec![audio_track(4), audio_track(7)];
        assert_eq!(
            select_source_audio_index(&tracks, Some(7)).unwrap(),
            Some(7)
        );
        assert!(select_source_audio_index(&tracks, Some(1)).is_err());
    }

    #[test]
    fn source_transcode_playlist_keeps_audio_on_segment_requests() {
        assert_eq!(transcode_segment_uri(12, Some(7)), "hls/12.m4s?audio=7");
        assert_eq!(transcode_segment_uri(12, None), "hls/12.m4s");
        assert_eq!(transcode_init_uri(Some(7)), "hls/init.mp4?audio=7");
        assert_eq!(transcode_init_uri(None), "hls/init.mp4");
    }

    #[test]
    fn source_transcode_never_publishes_a_partial_fmp4_init() {
        assert!(!transcode_artifact_is_publishable(false, Some(false)));
        assert!(!transcode_artifact_is_publishable(true, Some(false)));
        assert!(transcode_artifact_is_publishable(true, Some(true)));
        assert!(transcode_artifact_is_publishable(true, None));
    }

    #[test]
    fn source_transcode_copies_aac_and_bounds_other_audio_codecs() {
        let aac = transcode_audio_args(Some("aac"));
        assert!(aac.windows(2).any(|pair| pair == ["-c:a", "copy"]));
        assert!(aac
            .windows(2)
            .any(|pair| pair == ["-bsf:a", "aac_adtstoasc"]));
        let opus = transcode_audio_args(Some("opus"));
        assert!(opus.windows(2).any(|pair| pair == ["-c:a", "aac"]));
        assert!(opus.windows(2).any(|pair| pair == ["-threads:a", "1"]));
    }

    #[test]
    fn bitmap_subtitle_router_accepts_pgs_and_vobsub() {
        assert!(is_source_pgs_codec("hdmv_pgs_subtitle"));
        assert!(is_source_pgs_codec("dvd_subtitle"));
        assert!(!is_source_pgs_codec("ass"));
    }

    #[test]
    fn source_transcode_keeps_one_continuous_producer_for_sequential_playback() {
        assert!(!source_transcode_should_restart(true, 10, None, 10));
        assert!(!source_transcode_should_restart(true, 10, Some(12), 14));
        assert!(!source_transcode_should_restart(true, 10, Some(14), 15));
    }

    #[test]
    fn source_transcode_restarts_only_for_missing_process_or_real_seek() {
        assert!(source_transcode_should_restart(false, 10, None, 10));
        assert!(source_transcode_should_restart(true, 10, Some(14), 9));
        assert!(source_transcode_should_restart(true, 10, Some(14), 17));
    }

    #[test]
    fn source_transcode_paces_vod_ingestion_without_falling_behind_playback() {
        assert_eq!(
            source_transcode_readrate_args(),
            ["-readrate".to_string(), "2.0".to_string()]
        );
    }

    #[test]
    fn source_transcode_avoids_the_unbounded_auto_hardware_decoder_pool() {
        assert_eq!(
            source_transcode_decoder_args(),
            ["-threads:v".to_string(), "2".to_string()]
        );
        assert!(!source_transcode_decoder_args()
            .iter()
            .any(|argument| argument == "-hwaccel"));
    }

    #[test]
    fn subtitle_probe_detects_upstream_auth_errors() {
        assert!(is_upstream_auth_error(
            "Erro do ffprobe: https://nuvem.anitsu.moe/api/download: Server returned 401 Unauthorized (authorization failed)"
        ));
        assert!(is_upstream_auth_error("AUTH_REQUIRED: session missing"));
        assert!(!is_upstream_auth_error(
            "Timeout ao verificar softsubs da source"
        ));
    }

    #[test]
    fn source_ffmpeg_input_prefers_local_proxy_to_avoid_overlong_headers() {
        let mut headers = HashMap::new();
        headers.insert("authorization".to_string(), format!("Bearer {}", "x".repeat(3000)));
        headers.insert("cookie".to_string(), format!("sb-auth={}", "y".repeat(3000)));

        let proxied = SourceProxyTarget {
            url: "https://nuvem.anitsu.moe/api/download?path=ep1.mkv".to_string(),
            local_proxy_url: Some("http://127.0.0.1:8080/sources/anitsu/proxy/tok-1".to_string()),
            stream_type: Some("proxy".to_string()),
            headers: headers.clone(),
            content_type: Some("video/x-matroska".to_string()),
            subtitle_mode: Some("probe".to_string()),
            hls_assets: Arc::new(RwLock::new(HlsAssetTable::default())),
            created_at: Instant::now(),
        };

        let (args, url) = source_ffmpeg_input(&proxied);
        assert_eq!(url, "http://127.0.0.1:8080/sources/anitsu/proxy/tok-1");
        assert!(!args.iter().any(|arg| arg == "-headers"));

        let direct = SourceProxyTarget {
            local_proxy_url: None,
            ..proxied
        };
        let (direct_args, direct_url) = source_ffmpeg_input(&direct);
        assert_eq!(
            direct_url,
            "https://nuvem.anitsu.moe/api/download?path=ep1.mkv"
        );
        assert!(direct_args.iter().any(|arg| arg == "-headers"));
    }
}
