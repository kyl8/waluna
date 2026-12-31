use std::collections::{HashMap, HashSet};
use std::time::Duration;

use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use tracing::{debug, warn};
use unicode_normalization::UnicodeNormalization;

use crate::infra::external::circuit_breaker::{circuit_breakers, parse_retry_after};

pub const KARA_MOE_API_BASE: &str = "https://kara.moe/api";
pub const KARA_MOE_MEDIA_BASE: &str = "https://kara.moe/downloads/medias";
pub const WALUNA_USER_AGENT: &str = concat!(
    "Waluna/",
    env!("CARGO_PKG_VERSION"),
    " (https://github.com/kyl8/waluna)"
);

const KARA_CONNECT_TIMEOUT: Duration = Duration::from_secs(6);
const KARA_API_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_429_RETRIES: usize = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OstLyricSyllable {
    pub text: String,
    pub start_sec: f64,
    pub end_sec: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OstLyricLine {
    pub start_sec: f64,
    pub end_sec: f64,
    pub text: String,
    pub syllables: Vec<OstLyricSyllable>,
}

#[derive(Debug, Clone, Deserialize)]
struct KaraDetailWithLyrics {
    #[serde(default)]
    lyrics: Vec<KaraRawLyricLine>,
}

#[derive(Debug, Clone, Deserialize)]
struct KaraRawLyricLine {
    #[serde(default)]
    start: f64,
    #[serde(default)]
    end: f64,
    #[serde(default)]
    text: String,
    #[serde(default, rename = "fullText")]
    full_text: Vec<KaraRawSyllable>,
}

#[derive(Debug, Clone, Deserialize)]
struct KaraRawSyllable {
    #[serde(default)]
    text: String,
    #[serde(default)]
    tags: Vec<HashMap<String, serde_json::Value>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OstTrack {
    pub kid: String,
    pub title: String,
    pub singers: Vec<String>,
    pub artist_display: String,
    /// Canonical category: "OP", "ED", "IN", or "OST"
    pub song_type: String,
    pub song_order: Option<u32>,
    /// Short badge label such as "OP 1", "ED 2", "IN", "OST"
    pub badge: String,
    pub duration_sec: u32,
    pub mediafile: String,
    pub hardsub_file: Option<String>,
    pub has_video: bool,
    pub media_is_video: bool,
    #[serde(default)]
    pub preview_url: Option<String>,
    pub version: Option<String>,
    #[serde(default)]
    pub cached: bool,
    pub stream_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct OstTrackGroups {
    pub openings: Vec<OstTrack>,
    pub endings: Vec<OstTrack>,
    pub inserts: Vec<OstTrack>,
}

impl OstTrackGroups {
    pub fn total_count(&self) -> usize {
        self.openings.len() + self.endings.len() + self.inserts.len()
    }

    pub fn is_empty(&self) -> bool {
        self.total_count() == 0
    }

    pub fn all_tracks_mut(&mut self) -> impl Iterator<Item = &mut OstTrack> {
        self.openings
            .iter_mut()
            .chain(self.endings.iter_mut())
            .chain(self.inserts.iter_mut())
    }

    pub fn all_tracks(&self) -> impl Iterator<Item = &OstTrack> {
        self.openings
            .iter()
            .chain(self.endings.iter())
            .chain(self.inserts.iter())
    }
}

#[derive(Debug, Clone)]
pub struct MediaHint {
    pub mediafile: String,
    pub hardsub_file: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct AnimeTitleHints {
    pub romaji: Option<String>,
    pub english: Option<String>,
    pub native: Option<String>,
}

impl AnimeTitleHints {
    pub fn candidate_queries(&self) -> Vec<String> {
        let mut out = Vec::new();
        let mut seen = HashSet::new();
        for raw in [&self.romaji, &self.english, &self.native] {
            if let Some(title) = raw.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                let norm = normalize_title(title);
                if !norm.is_empty() && seen.insert(norm) {
                    out.push(title.to_string());
                }
            }
        }
        out
    }

    pub fn normalized_set(&self) -> HashSet<String> {
        let mut set = HashSet::new();
        for raw in [&self.romaji, &self.english, &self.native] {
            if let Some(title) = raw.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                let norm = normalize_title(title);
                if !norm.is_empty() {
                    set.insert(norm);
                }
            }
        }
        set
    }
}

// --- kara.moe Wire Models ---

#[derive(Debug, Deserialize)]
struct KaraTagsResponse {
    #[serde(default)]
    content: Vec<KaraTag>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct KaraTag {
    pub tid: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub short: Option<String>,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub i18n: HashMap<String, String>,
    #[serde(default)]
    pub external_database_ids: Option<KaraExternalDbIds>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct KaraExternalDbIds {
    #[serde(default)]
    pub anilist: Option<i64>,
    #[serde(default)]
    pub myanimelist: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct KaraSearchResponse {
    #[serde(default)]
    content: Vec<KaraItem>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct KaraItem {
    pub kid: String,
    #[serde(default)]
    pub titles: HashMap<String, String>,
    #[serde(default)]
    pub titles_default_language: Option<String>,
    #[serde(default)]
    pub songorder: Option<i64>,
    #[serde(default)]
    pub duration: Option<f64>,
    #[serde(default)]
    pub mediafile: String,
    #[serde(default)]
    pub mediasize: Option<u64>,
    #[serde(default)]
    pub hardsubbed_mediafile: Option<String>,
    #[serde(default)]
    pub songtypes: Vec<KaraNamedTag>,
    #[serde(default)]
    pub singers: Vec<KaraNamedTag>,
    #[serde(default)]
    pub singergroups: Vec<KaraNamedTag>,
    #[serde(default)]
    pub series: Vec<KaraSeriesRef>,
    #[serde(default)]
    pub versions: Vec<KaraNamedTag>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct KaraNamedTag {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub short: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct KaraSeriesRef {
    #[serde(default)]
    pub tid: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub i18n: HashMap<String, String>,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub external_database_ids: Option<KaraExternalDbIds>,
}

pub fn build_kara_http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .connect_timeout(KARA_CONNECT_TIMEOUT)
        .timeout(KARA_API_TIMEOUT)
        .user_agent(WALUNA_USER_AGENT)
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

pub fn build_kara_stream_client() -> reqwest::Client {
    reqwest::Client::builder()
        .connect_timeout(KARA_CONNECT_TIMEOUT)
        .user_agent(WALUNA_USER_AGENT)
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

pub fn upstream_media_url(mediafile: &str) -> String {
    let encoded = urlencoding::encode(mediafile);
    format!("{KARA_MOE_MEDIA_BASE}/{encoded}")
}

pub fn upstream_hardsub_url(kid: &str) -> String {
    format!("{KARA_MOE_API_BASE}/karas/{kid}/hardsub")
}

pub fn derive_preview_url(
    kid: &str,
    media_is_video: bool,
    mediasize: Option<u64>,
    hardsub_file: Option<&str>,
) -> Option<String> {
    if !media_is_video || kid.trim().is_empty() {
        return None;
    }
    let resolved_size = mediasize.filter(|&s| s > 0).or_else(|| {
        let hs = hardsub_file?.trim();
        let mut parts = hs.split('.');
        let _kid_part = parts.next()?;
        let size_part = parts.next()?;
        size_part.parse::<u64>().ok().filter(|&s| s > 0)
    })?;
    Some(format!("https://kara.moe/previews/{kid}.{resolved_size}.33.avif"))
}

/// Normalizes an anime/song title for strict matching:
/// decomposes Unicode (NFD), strips diacritics, lowercases, and keeps only alphanumeric/CJK chars.
pub fn normalize_title(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut prev_space = true;
    for ch in raw.nfkd() {
        // Skip combining diacritical marks
        if ('\u{0300}'..='\u{036F}').contains(&ch) {
            continue;
        }
        if ch.is_alphanumeric() {
            for lower in ch.to_lowercase() {
                out.push(lower);
            }
            prev_space = false;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    out.trim().to_string()
}

pub fn is_video_filename(filename: &str) -> bool {
    let lower = filename.to_ascii_lowercase();
    lower.ends_with(".mp4")
        || lower.ends_with(".webm")
        || lower.ends_with(".mkv")
        || lower.ends_with(".mov")
        || lower.ends_with(".m4v")
}

pub fn guess_ost_content_type(filename: &str) -> &'static str {
    let lower = filename.to_ascii_lowercase();
    if lower.ends_with(".mp4") || lower.ends_with(".m4v") {
        "video/mp4"
    } else if lower.ends_with(".webm") {
        "video/webm"
    } else if lower.ends_with(".mkv") {
        "video/x-matroska"
    } else if lower.ends_with(".mp3") {
        "audio/mpeg"
    } else if lower.ends_with(".m4a") || lower.ends_with(".aac") {
        "audio/mp4"
    } else if lower.ends_with(".ogg") || lower.ends_with(".opus") {
        "audio/ogg"
    } else if lower.ends_with(".flac") {
        "audio/flac"
    } else {
        "application/octet-stream"
    }
}

pub fn file_extension_or_default(filename: &str) -> String {
    std::path::Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.trim().to_ascii_lowercase())
        .filter(|e| !e.is_empty() && e.len() <= 8 && e.chars().all(|c| c.is_ascii_alphanumeric()))
        .unwrap_or_else(|| "mp4".to_string())
}

/// Selects the best matching series tag for `anime_id` + `titles`, strictly avoiding false positives.
pub(crate) fn select_best_series_tag<'a>(
    tags: &'a [KaraTag],
    anime_id: i64,
    titles: &AnimeTitleHints,
) -> Option<&'a KaraTag> {
    // 1. Exact AniList external_database_ids match (gold standard, zero false positives).
    if anime_id > 0 {
        if let Some(exact_id) = tags.iter().find(|tag| {
            tag.external_database_ids
                .as_ref()
                .and_then(|ids| ids.anilist)
                == Some(anime_id)
        }) {
            return Some(exact_id);
        }
    }

    let wanted = titles.normalized_set();
    if wanted.is_empty() {
        return None;
    }

    // 2. Exact normalized title match, rejecting tags explicitly bound to a DIFFERENT AniList ID.
    let mut best: Option<(&KaraTag, u8)> = None;
    for tag in tags {
        if anime_id > 0 {
            if let Some(tag_al_id) = tag
                .external_database_ids
                .as_ref()
                .and_then(|ids| ids.anilist)
            {
                if tag_al_id != anime_id {
                    continue;
                }
            }
        }

        let mut score: u8 = 0;
        let name_norm = normalize_title(&tag.name);
        if !name_norm.is_empty() && wanted.contains(&name_norm) {
            score = score.max(100);
        }
        for val in tag.i18n.values() {
            let norm = normalize_title(val);
            if !norm.is_empty() && wanted.contains(&norm) {
                score = score.max(95);
            }
        }
        for alias in &tag.aliases {
            let norm = normalize_title(alias);
            if !norm.is_empty() && wanted.contains(&norm) {
                score = score.max(85);
            }
        }
        if let Some(short) = tag.short.as_deref() {
            let norm = normalize_title(short);
            if norm.len() >= 4 && wanted.contains(&norm) {
                score = score.max(75);
            }
        }

        if score > 0 {
            match best {
                Some((_, best_score)) if best_score >= score => {}
                _ => best = Some((tag, score)),
            }
        }
    }

    best.map(|(tag, _)| tag)
}

fn kara_matches_series_strict(
    item: &KaraItem,
    anime_id: i64,
    wanted_titles: &HashSet<String>,
) -> bool {
    for series in &item.series {
        if anime_id > 0 {
            if let Some(al_id) = series
                .external_database_ids
                .as_ref()
                .and_then(|ids| ids.anilist)
            {
                if al_id == anime_id {
                    return true;
                }
                // Explicit mismatch on AniList ID
                continue;
            }
        }
        if wanted_titles.contains(&normalize_title(&series.name)) {
            return true;
        }
        if series
            .i18n
            .values()
            .any(|v| wanted_titles.contains(&normalize_title(v)))
        {
            return true;
        }
        if series
            .aliases
            .iter()
            .any(|a| wanted_titles.contains(&normalize_title(a)))
        {
            return true;
        }
    }
    false
}

fn pick_track_title(item: &KaraItem) -> String {
    if let Some(default_lang) = item.titles_default_language.as_deref() {
        if let Some(val) = item.titles.get(default_lang).filter(|s| !s.trim().is_empty()) {
            return val.trim().to_string();
        }
    }
    for lang in ["eng", "qro", "jpn", "fre"] {
        if let Some(val) = item.titles.get(lang).filter(|s| !s.trim().is_empty()) {
            return val.trim().to_string();
        }
    }
    item.titles
        .values()
        .find(|s| !s.trim().is_empty())
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|| "Untitled".to_string())
}

fn classify_song_type(songtypes: &[KaraNamedTag]) -> &'static str {
    let mut found_in = false;
    let mut found_ost = false;
    for st in songtypes {
        let code = st
            .short
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&st.name)
            .trim()
            .to_ascii_uppercase();
        let name_upper = st.name.trim().to_ascii_uppercase();
        if code == "OP" || name_upper == "OP" || name_upper.contains("OPENING") {
            return "OP";
        }
        if code == "ED" || name_upper == "ED" || name_upper.contains("ENDING") {
            return "ED";
        }
        if code == "IN" || code == "IS" || name_upper == "IN" || name_upper.contains("INSERT") {
            found_in = true;
        }
        if code == "OST" || code == "AUDIO" || code == "BGM" || name_upper.contains("OST") {
            found_ost = true;
        }
    }
    if found_in {
        "IN"
    } else if found_ost {
        "OST"
    } else {
        "IN"
    }
}

fn is_instrumental_version(versions: &[KaraNamedTag]) -> bool {
    versions.iter().any(|v| {
        let lower = v.name.to_ascii_lowercase();
        lower.contains("off vocal")
            || lower.contains("instrumental")
            || lower.contains("karaoke")
    })
}

fn format_version_label(versions: &[KaraNamedTag]) -> Option<String> {
    let labels: Vec<&str> = versions
        .iter()
        .map(|v| v.name.trim())
        .filter(|v| !v.is_empty() && !v.eq_ignore_ascii_case("default"))
        .collect();
    if labels.is_empty() {
        None
    } else {
        Some(labels.join(" · "))
    }
}

pub(crate) fn group_and_normalize_tracks(items: Vec<KaraItem>) -> OstTrackGroups {
    // First pass: see which (song_type, normalized_title) keys have a vocal (non-instrumental) version
    let mut vocal_keys: HashSet<(String, String)> = HashSet::new();
    for item in &items {
        if item.kid.trim().is_empty() || item.mediafile.trim().is_empty() {
            continue;
        }
        if !is_instrumental_version(&item.versions) {
            let st = classify_song_type(&item.songtypes).to_string();
            let nt = normalize_title(&pick_track_title(item));
            vocal_keys.insert((st, nt));
        }
    }

    let mut seen_kids: HashSet<String> = HashSet::new();
    let mut seen_signatures: HashSet<(String, Option<u32>, String, Option<String>)> = HashSet::new();
    let mut openings = Vec::new();
    let mut endings = Vec::new();
    let mut inserts = Vec::new();

    for item in items {
        let kid = item.kid.trim().to_string();
        let mediafile = item.mediafile.trim().to_string();
        if kid.is_empty() || mediafile.is_empty() || !seen_kids.insert(kid.clone()) {
            continue;
        }

        let song_type = classify_song_type(&item.songtypes).to_string();
        let title = pick_track_title(&item);
        let norm_title = normalize_title(&title);

        // Skip Off Vocal / Instrumental duplicates when a vocal version exists
        if is_instrumental_version(&item.versions)
            && vocal_keys.contains(&(song_type.clone(), norm_title.clone()))
        {
            continue;
        }

        let song_order = item.songorder.and_then(|o| (o > 0).then_some(o as u32));
        let version = format_version_label(&item.versions);
        let sig = (
            song_type.clone(),
            song_order,
            norm_title,
            version.as_deref().map(|v| v.to_ascii_lowercase()),
        );
        if !seen_signatures.insert(sig) {
            continue;
        }

        let badge = match song_order {
            Some(order) if matches!(song_type.as_str(), "OP" | "ED") => {
                format!("{song_type} {order}")
            }
            Some(order) => format!("{song_type} {order}"),
            None => song_type.clone(),
        };

        let mut singers: Vec<String> = Vec::new();
        let mut seen_singers: HashSet<String> = HashSet::new();
        for tag in item.singers.iter().chain(item.singergroups.iter()) {
            let name = tag.name.trim();
            if !name.is_empty() && seen_singers.insert(name.to_ascii_lowercase()) {
                singers.push(name.to_string());
            }
        }
        let artist_display = singers.join(", ");
        let duration_sec = item
            .duration
            .filter(|d| d.is_finite() && *d > 0.0)
            .map(|d| d.round() as u32)
            .unwrap_or(0);
        let hardsub_file = item
            .hardsubbed_mediafile
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        let media_is_video = is_video_filename(&mediafile);
        let has_video = media_is_video || hardsub_file.is_some();
        let preview_url = derive_preview_url(
            &kid,
            media_is_video,
            item.mediasize,
            hardsub_file.as_deref(),
        );
        let stream_url = format!("/api/v1/ost/stream/{kid}");

        let track = OstTrack {
            kid,
            title,
            singers,
            artist_display,
            song_type: song_type.clone(),
            song_order,
            badge,
            duration_sec,
            mediafile,
            hardsub_file,
            has_video,
            media_is_video,
            preview_url,
            version,
            cached: false,
            stream_url,
        };

        match song_type.as_str() {
            "OP" => openings.push(track),
            "ED" => endings.push(track),
            _ => inserts.push(track),
        }
    }

    let sort_tracks = |list: &mut Vec<OstTrack>| {
        list.sort_by(|a, b| {
            let a_ord = a.song_order.unwrap_or(u32::MAX);
            let b_ord = b.song_order.unwrap_or(u32::MAX);
            let a_is_default = a.version.is_none();
            let b_is_default = b.version.is_none();
            a_ord
                .cmp(&b_ord)
                .then_with(|| b_is_default.cmp(&a_is_default))
                .then_with(|| a.title.to_ascii_lowercase().cmp(&b.title.to_ascii_lowercase()))
        });
    };

    sort_tracks(&mut openings);
    sort_tracks(&mut endings);
    sort_tracks(&mut inserts);

    OstTrackGroups {
        openings,
        endings,
        inserts,
    }
}

async fn get_json_with_resilience<T: serde::de::DeserializeOwned>(
    client: &reqwest::Client,
    url: &str,
) -> Result<T, String> {
    let breaker = &circuit_breakers().kara_moe;
    let mut backoff_ms: u64 = 400;

    for attempt in 0..=MAX_429_RETRIES {
        let permit = breaker
            .try_acquire()
            .map_err(|retry| format!("kara.moe circuit breaker open (retry in {retry}s)"))?;

        let response = match client.get(url).send().await {
            Ok(resp) => resp,
            Err(err) => {
                permit.record_failure(format!("network: {err}"), None);
                return Err(format!("kara.moe request failed: {err}"));
            }
        };

        let status = response.status();
        let headers = response.headers().clone();

        if status == StatusCode::TOO_MANY_REQUESTS {
            let retry_after = parse_retry_after(&headers);
            let short_wait = retry_after
                .filter(|d| *d <= Duration::from_secs(4))
                .unwrap_or_else(|| Duration::from_millis(backoff_ms));
            if attempt < MAX_429_RETRIES && retry_after.is_none_or(|d| d <= Duration::from_secs(4)) {
                drop(permit);
                debug!(attempt, wait_ms = short_wait.as_millis() as u64, "kara.moe 429, backing off");
                tokio::time::sleep(short_wait).await;
                backoff_ms = (backoff_ms * 2).min(3000);
                continue;
            }
            permit.record_status(status, &headers);
            return Err("kara.moe rate-limited (HTTP 429)".to_string());
        }

        if status.is_server_error() {
            permit.record_status(status, &headers);
            return Err(format!("kara.moe server error HTTP {}", status.as_u16()));
        }

        if !status.is_success() {
            permit.record_status(status, &headers);
            return Err(format!("kara.moe returned HTTP {}", status.as_u16()));
        }

        permit.record_success();
        return response
            .json::<T>()
            .await
            .map_err(|err| format!("kara.moe JSON parse failed: {err}"));
    }

    Err("kara.moe rate-limited after retries".to_string())
}

/// Fetches soundtrack groups for an anime from `kara.moe` using series tags first
/// (matching AniList ID or exact normalized title), falling back to strict search.
pub async fn fetch_anime_tracks_from_kara_moe(
    client: &reqwest::Client,
    anime_id: i64,
    titles: &AnimeTitleHints,
) -> Result<OstTrackGroups, String> {
    let queries = titles.candidate_queries();
    if queries.is_empty() {
        return Ok(OstTrackGroups::default());
    }

    let mut matched_tag: Option<KaraTag> = None;
    let mut last_err: Option<String> = None;

    for query in &queries {
        let encoded = urlencoding::encode(query);
        let url = format!("{KARA_MOE_API_BASE}/karas/tags?filter={encoded}&type=1");
        match get_json_with_resilience::<KaraTagsResponse>(client, &url).await {
            Ok(resp) => {
                if let Some(tag) = select_best_series_tag(&resp.content, anime_id, titles) {
                    matched_tag = Some(tag.clone());
                    break;
                }
            }
            Err(err) => {
                warn!(%err, query = %query, "kara.moe tag lookup failed");
                last_err = Some(err);
                if circuit_breakers().kara_moe.is_open() {
                    return Err(last_err.unwrap_or_else(|| "kara.moe unavailable".into()));
                }
            }
        }
    }

    if let Some(tag) = matched_tag {
        let encoded_tid = urlencoding::encode(&tag.tid);
        let search_url =
            format!("{KARA_MOE_API_BASE}/karas/search?q=t:{encoded_tid}~1&size=100");
        let resp = get_json_with_resilience::<KaraSearchResponse>(client, &search_url).await?;
        return Ok(group_and_normalize_tracks(resp.content));
    }

    // Fallback: direct kara search using primary query, strictly filtered by series match
    let wanted_titles = titles.normalized_set();
    if let Some(primary) = queries.first() {
        let encoded = urlencoding::encode(primary);
        let url = format!("{KARA_MOE_API_BASE}/karas/search?filter={encoded}&size=50");
        match get_json_with_resilience::<KaraSearchResponse>(client, &url).await {
            Ok(resp) => {
                let filtered: Vec<KaraItem> = resp
                    .content
                    .into_iter()
                    .filter(|item| kara_matches_series_strict(item, anime_id, &wanted_titles))
                    .collect();
                return Ok(group_and_normalize_tracks(filtered));
            }
            Err(err) => {
                return Err(last_err.unwrap_or(err));
            }
        }
    }

    if let Some(err) = last_err {
        return Err(err);
    }

    Ok(OstTrackGroups::default())
}

pub async fn fetch_kara_media_hint(
    client: &reqwest::Client,
    kid: &str,
) -> Result<MediaHint, String> {
    let encoded = urlencoding::encode(kid);
    let url = format!("{KARA_MOE_API_BASE}/karas/{encoded}");
    let item = get_json_with_resilience::<KaraItem>(client, &url).await?;
    if item.mediafile.trim().is_empty() {
        return Err("kara.moe track has no mediafile".to_string());
    }
    Ok(MediaHint {
        mediafile: item.mediafile.trim().to_string(),
        hardsub_file: item
            .hardsubbed_mediafile
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned),
    })
}

pub async fn fetch_kara_lyrics(
    client: &reqwest::Client,
    kid: &str,
) -> Result<Vec<OstLyricLine>, String> {
    let encoded = urlencoding::encode(kid);
    let url = format!("{KARA_MOE_API_BASE}/karas/{encoded}");
    let detail = get_json_with_resilience::<KaraDetailWithLyrics>(client, &url).await?;

    let mut lines = Vec::with_capacity(detail.lyrics.len());
    for raw in detail.lyrics {
        let text = raw.text.trim().to_string();
        if text.is_empty() || !raw.start.is_finite() || !raw.end.is_finite() || raw.end <= raw.start
        {
            continue;
        }
        let mut cursor = raw.start;
        let mut syllables = Vec::with_capacity(raw.full_text.len());
        for seg in raw.full_text {
            if seg.text.is_empty() {
                continue;
            }
            let dur_cs: f64 = seg
                .tags
                .iter()
                .filter_map(|tag| {
                    tag.get("k")
                        .or_else(|| tag.get("kf"))
                        .or_else(|| tag.get("K"))
                        .or_else(|| tag.get("ko"))
                        .and_then(|v| v.as_f64().or_else(|| v.as_str()?.parse::<f64>().ok()))
                })
                .sum();
            let dur_sec = (dur_cs / 100.0).max(0.0);
            let seg_start = cursor;
            let seg_end = if dur_sec > 0.0 {
                (cursor + dur_sec).min(raw.end)
            } else {
                raw.end
            };
            cursor = seg_end;
            syllables.push(OstLyricSyllable {
                text: seg.text,
                start_sec: seg_start,
                end_sec: seg_end,
            });
        }

        lines.push(OstLyricLine {
            start_sec: raw.start,
            end_sec: raw.end,
            text,
            syllables,
        });
    }

    lines.sort_by(|a, b| {
        a.start_sec
            .partial_cmp(&b.start_sec)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    Ok(lines)
}
