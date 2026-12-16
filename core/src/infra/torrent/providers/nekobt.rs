use super::{
    model::{nekobt_video_codec, nekobt_video_type},
    NekoBtMedia, NekoBtMediaEpisode, Torrent, TorrentFile, TorrentGroup, TorrentGroupMember,
    TorrentOrigin, TorrentProvider, TorrentProviderCapabilities, TorrentProviderError,
    TorrentProviderErrorKind, TorrentProviderId, TorrentQuality, TorrentRelease,
    TorrentSearchOptions, TorrentSearchPage, TorrentUploader,
};
use crate::db;
use async_trait::async_trait;
use reqwest::{
    header::{HeaderValue, COOKIE},
    Client, StatusCode,
};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use std::sync::OnceLock;
use std::time::Duration;

pub const NEKOBT_API_BASE_URL: &str = "https://nekobt.to/api/v1";
const NEKOBT_MEDIA_CACHE_TTL: Duration = Duration::from_secs(6 * 60 * 60);
static NEKOBT_HTTP_CLIENT: OnceLock<Client> = OnceLock::new();

fn shared_nekobt_http_client() -> Client {
    NEKOBT_HTTP_CLIENT
        .get_or_init(|| {
            Client::builder()
                .timeout(Duration::from_secs(15))
                .pool_max_idle_per_host(4)
                .pool_idle_timeout(Duration::from_secs(90))
                .tcp_keepalive(Duration::from_secs(60))
                .user_agent("Waluna/2.0 torrent-provider")
                .build()
                .unwrap_or_else(|_| Client::new())
        })
        .clone()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum NekoBtConnectionStatus {
    Connected,
    InvalidApiKey,
    RateLimited,
    Unavailable,
}

pub struct NekoBtProvider {
    client: Client,
    api_key: Option<String>,
    base_url: String,
}

impl NekoBtProvider {
    pub fn new(api_key: Option<String>) -> Self {
        Self {
            client: shared_nekobt_http_client(),
            api_key: clean(api_key),
            base_url: NEKOBT_API_BASE_URL.to_string(),
        }
    }

    pub async fn test_api_key(api_key: &str) -> NekoBtConnectionStatus {
        let provider = Self::new(Some(api_key.to_string()));
        match provider.get_json::<Value>("/users/@me", &[]).await {
            Ok(_) => NekoBtConnectionStatus::Connected,
            Err(error) => match error.kind {
                TorrentProviderErrorKind::MissingApiKey
                | TorrentProviderErrorKind::InvalidApiKey => NekoBtConnectionStatus::InvalidApiKey,
                TorrentProviderErrorKind::RateLimited => NekoBtConnectionStatus::RateLimited,
                _ => NekoBtConnectionStatus::Unavailable,
            },
        }
    }

    pub async fn get_media_details(&self, id: &str) -> Result<NekoBtMedia, TorrentProviderError> {
        let id = id.trim();
        if id.is_empty() {
            return Err(TorrentProviderError::new(
                TorrentProviderErrorKind::InvalidRequest,
                "nekoBT media ID is required",
            ));
        }

        if let Some(cached) =
            db::cache_get_json("nekobt-media-v1", id, Some(NEKOBT_MEDIA_CACHE_TTL))
                .await
                .and_then(|value| serde_json::from_value::<NekoBtMedia>(value).ok())
        {
            return Ok(cached);
        }

        let raw: NekoBtMediaRaw = self
            .get_json(&format!("/media/{}", urlencoding::encode(id)), &[])
            .await?;
        let media = map_nekobt_media(id, raw);
        if let Ok(value) = serde_json::to_value(&media) {
            let _ = db::cache_set_json("nekobt-media-v1", id, &value, NEKOBT_MEDIA_CACHE_TTL).await;
        }
        Ok(media)
    }

    async fn get_json<T: DeserializeOwned>(
        &self,
        path: &str,
        params: &[(String, String)],
    ) -> Result<T, TorrentProviderError> {
        let api_key = self.api_key.as_deref().ok_or_else(|| {
            TorrentProviderError::new(
                TorrentProviderErrorKind::MissingApiKey,
                "nekoBT API key is not configured",
            )
        })?;
        let mut cookie = HeaderValue::from_str(&format!("ssid={api_key}")).map_err(|_| {
            TorrentProviderError::new(
                TorrentProviderErrorKind::InvalidApiKey,
                "nekoBT API key cannot be encoded as a cookie",
            )
        })?;
        cookie.set_sensitive(true);

        let request_tracker = crate::observability::RequestTracker::new(
            "nekobt",
            "GET",
            format!("{}{}", self.base_url, path),
        );
        let response = match self
            .client
            .get(format!("{}{}", self.base_url, path))
            .header(COOKIE, cookie)
            .query(params)
            .send()
            .await
        {
            Ok(response) => response,
            Err(error) => {
                request_tracker.fail(error.to_string());
                return Err(error.into());
            }
        };
        let status = response.status();
        let retry_after_header = response
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.parse::<f64>().ok());
        let bytes = match response.bytes().await {
            Ok(bytes) => bytes,
            Err(error) => {
                request_tracker.fail(error.to_string());
                return Err(error.into());
            }
        };
        request_tracker.finish(status.as_u16(), Some(bytes.len() as u64), None, 0, None);
        let envelope = serde_json::from_slice::<NekoBtEnvelope<T>>(&bytes).ok();

        if status == StatusCode::UNAUTHORIZED {
            return Err(TorrentProviderError::new(
                TorrentProviderErrorKind::InvalidApiKey,
                "nekoBT returned 401 Unauthorized",
            ));
        }
        if status == StatusCode::TOO_MANY_REQUESTS {
            let retry_after = envelope
                .as_ref()
                .and_then(|value| value.retry_after)
                .or(retry_after_header);
            return Err(TorrentProviderError::new(
                TorrentProviderErrorKind::RateLimited,
                "nekoBT rate limit exceeded",
            )
            .with_retry_after(retry_after));
        }
        if status == StatusCode::BAD_REQUEST {
            return Err(TorrentProviderError::new(
                TorrentProviderErrorKind::InvalidRequest,
                envelope
                    .as_ref()
                    .and_then(|value| value.message.clone())
                    .unwrap_or_else(|| "nekoBT rejected search parameters".to_string()),
            ));
        }
        if status == StatusCode::NOT_FOUND {
            return Err(TorrentProviderError::new(
                TorrentProviderErrorKind::NotFound,
                "nekoBT torrent not found",
            ));
        }
        if status.is_server_error() {
            return Err(TorrentProviderError::new(
                TorrentProviderErrorKind::Temporary,
                format!("nekoBT returned HTTP {status}"),
            ));
        }
        if !status.is_success() {
            return Err(TorrentProviderError::new(
                TorrentProviderErrorKind::Internal,
                format!("unexpected nekoBT HTTP status {status}"),
            ));
        }

        let envelope = envelope.ok_or_else(|| {
            TorrentProviderError::new(
                TorrentProviderErrorKind::Internal,
                "nekoBT returned invalid JSON",
            )
        })?;
        if envelope.error {
            return Err(TorrentProviderError::new(
                TorrentProviderErrorKind::Internal,
                envelope
                    .message
                    .unwrap_or_else(|| "nekoBT returned an API error".to_string()),
            ));
        }
        envelope.data.ok_or_else(|| {
            TorrentProviderError::new(
                TorrentProviderErrorKind::Internal,
                "nekoBT response did not contain data",
            )
        })
    }
}

#[async_trait]
impl TorrentProvider for NekoBtProvider {
    fn id(&self) -> TorrentProviderId {
        TorrentProviderId::NekoBt
    }

    fn capabilities(&self) -> TorrentProviderCapabilities {
        TorrentProviderCapabilities::nekobt()
    }

    async fn search(
        &self,
        query: &str,
        options: &TorrentSearchOptions,
    ) -> Result<TorrentSearchPage, TorrentProviderError> {
        let params = search_params(query, options);
        let data: NekoBtSearchData = self.get_json("/torrents/search", &params).await?;
        let results = data
            .results
            .into_iter()
            .map(map_nekobt_torrent)
            .collect::<Result<Vec<_>, _>>()?;
        Ok(TorrentSearchPage {
            provider: TorrentProviderId::NekoBt,
            results,
            more: data.more,
        })
    }

    async fn get_torrent_details(&self, id: &str) -> Result<Torrent, TorrentProviderError> {
        if id.trim().is_empty() {
            return Err(TorrentProviderError::new(
                TorrentProviderErrorKind::InvalidRequest,
                "torrent ID is required",
            ));
        }
        let raw: NekoBtTorrent = self
            .get_json(&format!("/torrents/{}", urlencoding::encode(id)), &[])
            .await?;
        map_nekobt_torrent(raw)
    }
}

fn search_params(query: &str, options: &TorrentSearchOptions) -> Vec<(String, String)> {
    let mut params = Vec::new();
    push_nonempty(&mut params, "query", Some(query.to_string()));
    push_value(&mut params, "limit", options.limit);
    push_value(&mut params, "offset", options.offset);
    push_nonempty(
        &mut params,
        "sort_by",
        options.sort.map(|sort| sort.as_str().to_string()),
    );
    push_value(&mut params, "category", options.category);
    push_csv(&mut params, "media_id", &options.media_ids);
    push_csv(&mut params, "tvdbid", &options.tvdb_ids);
    push_csv(&mut params, "tmdbid", &options.tmdb_ids);
    push_csv(&mut params, "episode_ids", &options.episode_ids);
    push_value(&mut params, "episode_match_any", options.episode_match_any);
    push_csv_display(&mut params, "levels", &options.levels);
    push_csv_display(&mut params, "video_codec", &options.video_codecs);
    push_csv_display(&mut params, "video_type", &options.video_types);
    push_csv(&mut params, "audio_lang", &options.audio_languages);
    push_csv(&mut params, "fansub_lang", &options.fansub_languages);
    push_csv(&mut params, "sub_lang", &options.subtitle_languages);
    push_value(&mut params, "hardsub", options.hardsub);
    push_value(&mut params, "batch", options.batch);
    push_value(&mut params, "otl", options.original_translation);
    push_value(&mut params, "mtl", options.machine_translation);
    push_value(&mut params, "upgraded", options.upgraded);
    push_csv(&mut params, "group_id", &options.group_ids);
    push_csv(&mut params, "uploader_id", &options.uploader_ids);
    push_nonempty(&mut params, "before", options.before.clone());
    push_nonempty(&mut params, "after", options.after.clone());
    params
}

fn push_value<T: ToString>(params: &mut Vec<(String, String)>, key: &str, value: Option<T>) {
    if let Some(value) = value {
        params.push((key.to_string(), value.to_string()));
    }
}

fn push_nonempty(params: &mut Vec<(String, String)>, key: &str, value: Option<String>) {
    if let Some(value) = value.filter(|value| !value.trim().is_empty()) {
        params.push((key.to_string(), value));
    }
}

fn push_csv(params: &mut Vec<(String, String)>, key: &str, values: &[String]) {
    if !values.is_empty() {
        params.push((key.to_string(), values.join(",")));
    }
}

fn push_csv_display<T: ToString>(params: &mut Vec<(String, String)>, key: &str, values: &[T]) {
    if !values.is_empty() {
        params.push((
            key.to_string(),
            values
                .iter()
                .map(ToString::to_string)
                .collect::<Vec<_>>()
                .join(","),
        ));
    }
}

#[derive(Debug, Deserialize)]
#[serde(bound(deserialize = "T: Deserialize<'de>"))]
struct NekoBtEnvelope<T> {
    #[serde(default)]
    error: bool,
    #[serde(default)]
    data: Option<T>,
    #[serde(default)]
    message: Option<String>,
    #[serde(default)]
    retry_after: Option<f64>,
}

#[derive(Debug, Deserialize)]
struct NekoBtSearchData {
    #[serde(default)]
    results: Vec<NekoBtTorrent>,
    #[serde(default)]
    more: bool,
}

#[derive(Debug, Deserialize)]
struct NekoBtMediaRaw {
    title: String,
    #[serde(default)]
    year: Option<Value>,
    #[serde(default)]
    genres: Vec<String>,
    #[serde(default)]
    overview: Option<String>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    banner_url: Option<String>,
    #[serde(default)]
    runtime: Option<Value>,
    #[serde(default, rename = "tvdbId")]
    tvdb_id: Option<Value>,
    #[serde(default, rename = "tmdbId")]
    tmdb_id: Option<Value>,
    #[serde(default, rename = "imdbId")]
    imdb_id: Option<String>,
    #[serde(default)]
    alternate_titles: Vec<String>,
    #[serde(default)]
    notes: Option<String>,
    #[serde(default)]
    episodes: Vec<NekoBtMediaEpisodeRaw>,
}

#[derive(Debug, Deserialize)]
struct NekoBtMediaEpisodeRaw {
    id: Value,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    season: Option<Value>,
    #[serde(default)]
    episode: Option<Value>,
    #[serde(default)]
    absolute: Option<Value>,
    #[serde(default)]
    overview: Option<String>,
    #[serde(default)]
    runtime: Option<Value>,
    #[serde(default, rename = "airDateUtc")]
    air_date_utc: Option<String>,
    #[serde(default, rename = "tvdbId")]
    tvdb_id: Option<Value>,
}

#[derive(Debug, Deserialize)]
struct NekoBtTorrent {
    id: String,
    title: String,
    #[serde(default)]
    auto_title: Option<String>,
    #[serde(default)]
    uploaded_at: Option<Value>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    mediainfo: Option<String>,
    #[serde(default)]
    has_mediainfo: Option<bool>,
    #[serde(default)]
    category: Option<Value>,
    #[serde(default)]
    hardsub: Option<bool>,
    #[serde(default)]
    batch: Option<bool>,
    #[serde(default)]
    level: Option<Value>,
    #[serde(default)]
    mtl: Option<bool>,
    #[serde(default)]
    otl: Option<bool>,
    #[serde(default)]
    filesize: Option<Value>,
    #[serde(default)]
    media_id: Option<String>,
    #[serde(default)]
    media_episode_ids: Vec<Value>,
    #[serde(default)]
    audio_lang: Option<String>,
    #[serde(default)]
    sub_lang: Option<String>,
    #[serde(default)]
    fsub_lang: Option<String>,
    #[serde(default)]
    video_codec: Option<Value>,
    #[serde(default)]
    video_type: Option<Value>,
    #[serde(default)]
    files: Option<Vec<NekoBtFile>>,
    #[serde(default)]
    magnet: Option<String>,
    #[serde(default)]
    private_magnet: Option<String>,
    #[serde(default)]
    infohash: Option<String>,
    #[serde(default)]
    uploader: Option<NekoBtUploader>,
    #[serde(default)]
    groups: Vec<NekoBtGroup>,
    #[serde(default)]
    imported: Option<Value>,
    #[serde(default)]
    seeders: Option<Value>,
    #[serde(default)]
    leechers: Option<Value>,
    #[serde(default)]
    completed: Option<Value>,
    #[serde(default)]
    activity: Option<Value>,
    #[serde(default)]
    torrent_health: Option<Value>,
    #[serde(default)]
    upgraded: Option<Value>,
    #[serde(default)]
    animetosho: Option<Value>,
    #[serde(default)]
    screenshots: Vec<String>,
    #[serde(default)]
    nyaa_upload_time: Option<Value>,
}

fn map_nekobt_media(id: &str, raw: NekoBtMediaRaw) -> NekoBtMedia {
    NekoBtMedia {
        id: id.to_string(),
        title: raw.title,
        year: value_i64(raw.year.as_ref()),
        genres: raw.genres,
        overview: clean(raw.overview),
        status: clean(raw.status),
        banner_url: clean(raw.banner_url),
        runtime: value_i64(raw.runtime.as_ref()),
        tvdb_id: value_i64(raw.tvdb_id.as_ref()),
        tmdb_id: value_i64(raw.tmdb_id.as_ref()),
        imdb_id: clean(raw.imdb_id),
        alternate_titles: raw.alternate_titles,
        notes: clean(raw.notes),
        episodes: raw
            .episodes
            .into_iter()
            .filter_map(|episode| {
                Some(NekoBtMediaEpisode {
                    id: value_string(&episode.id)?,
                    title: clean(episode.title),
                    season: value_i64(episode.season.as_ref()),
                    episode: value_i64(episode.episode.as_ref()),
                    absolute: value_i64(episode.absolute.as_ref()),
                    overview: clean(episode.overview),
                    runtime: value_i64(episode.runtime.as_ref()),
                    air_date_utc: clean(episode.air_date_utc),
                    tvdb_id: value_i64(episode.tvdb_id.as_ref()),
                })
            })
            .collect(),
    }
}

#[derive(Debug, Deserialize)]
struct NekoBtFile {
    path: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    length: Option<Value>,
    #[serde(default)]
    offset: Option<Value>,
}

#[derive(Debug, Deserialize)]
struct NekoBtUploader {
    id: String,
    #[serde(default)]
    username: Option<String>,
    #[serde(default)]
    display_name: Option<String>,
    #[serde(default)]
    pfp_hash: Option<String>,
}

#[derive(Debug, Deserialize)]
struct NekoBtGroup {
    id: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    display_name: Option<String>,
    #[serde(default)]
    tag: Option<String>,
    #[serde(default)]
    tagline: Option<String>,
    #[serde(default)]
    pfp_hash: Option<String>,
    #[serde(default)]
    uploading_group: Option<bool>,
    #[serde(default)]
    role: Option<String>,
    #[serde(default)]
    members: Vec<NekoBtGroupMember>,
}

#[derive(Debug, Deserialize)]
struct NekoBtGroupMember {
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    username: Option<String>,
    #[serde(default)]
    display_name: Option<String>,
    #[serde(default)]
    role: Option<String>,
    #[serde(default)]
    weight: Option<i64>,
}

fn map_nekobt_torrent(raw: NekoBtTorrent) -> Result<Torrent, TorrentProviderError> {
    let magnet = clean(raw.private_magnet)
        .or_else(|| clean(raw.magnet))
        .ok_or_else(|| {
            TorrentProviderError::new(
                TorrentProviderErrorKind::Internal,
                "nekoBT torrent response did not contain a magnet",
            )
        })?;
    let forced_subtitle_languages = forced_subtitle_languages(raw.animetosho.as_ref());
    let files = raw.files.map(|files| {
        files
            .into_iter()
            .enumerate()
            .map(|(index, file)| {
                let name = clean(file.name).unwrap_or_else(|| {
                    file.path
                        .rsplit(['/', '\\'])
                        .next()
                        .unwrap_or(file.path.as_str())
                        .to_string()
                });
                TorrentFile {
                    index,
                    path: file.path,
                    name,
                    length: value_u64(file.length.as_ref()).unwrap_or(0),
                    offset: value_u64(file.offset.as_ref()),
                }
            })
            .collect()
    });
    let uploader = raw.uploader.map(|uploader| TorrentUploader {
        id: uploader.id,
        username: clean(uploader.username),
        display_name: clean(uploader.display_name),
        picture_hash: clean(uploader.pfp_hash),
    });
    let groups = raw
        .groups
        .into_iter()
        .map(|group| TorrentGroup {
            id: group.id,
            name: clean(group.name),
            display_name: clean(group.display_name),
            tag: clean(group.tag),
            tagline: clean(group.tagline),
            picture_hash: clean(group.pfp_hash),
            uploading_group: group.uploading_group,
            role: clean(group.role),
            members: group
                .members
                .into_iter()
                .map(|member| TorrentGroupMember {
                    id: member.id,
                    username: clean(member.username),
                    display_name: clean(member.display_name),
                    role: clean(member.role),
                    weight: member.weight,
                })
                .collect(),
        })
        .collect();
    let video_codec = value_u64(raw.video_codec.as_ref())
        .and_then(|value| u8::try_from(value).ok())
        .and_then(nekobt_video_codec);
    let video_type = value_u64(raw.video_type.as_ref())
        .and_then(|value| u8::try_from(value).ok())
        .and_then(nekobt_video_type);
    let size_bytes = value_u64(raw.filesize.as_ref());
    let size_label = size_bytes.filter(|&bytes| bytes > 0).map(format_size_bytes);

    Ok(Torrent {
        provider: TorrentProviderId::NekoBt,
        id: Some(raw.id),
        title: raw.title,
        auto_title: clean(raw.auto_title),
        magnet,
        infohash: clean(raw.infohash),
        link: None,
        size_bytes,
        size_label,
        uploaded_at: value_i64(raw.uploaded_at.as_ref()),
        seeders: value_u64(raw.seeders.as_ref()).unwrap_or(0),
        leechers: value_u64(raw.leechers.as_ref()).unwrap_or(0),
        completed: value_u64(raw.completed.as_ref()).unwrap_or(0),
        category: value_u64(raw.category.as_ref()).and_then(|value| u8::try_from(value).ok()),
        media_id: clean(raw.media_id),
        media_episode_ids: raw
            .media_episode_ids
            .iter()
            .filter_map(value_string)
            .collect(),
        quality: TorrentQuality {
            video_type,
            video_codec,
            audio_languages: split_languages(raw.audio_lang),
            subtitle_languages: split_languages(raw.sub_lang),
            fansub_languages: split_languages(raw.fsub_lang),
            forced_subtitle_languages,
            hardsub: raw.hardsub,
        },
        release: TorrentRelease {
            batch: raw.batch,
            level: value_i64(raw.level.as_ref()).and_then(|value| i8::try_from(value).ok()),
            original_translation: raw.otl,
            machine_translation: raw.mtl,
            uploader,
            groups,
        },
        health: value_u64(raw.torrent_health.as_ref()),
        activity: value_u64(raw.activity.as_ref()),
        description: clean(raw.description),
        files,
        mediainfo: clean(raw.mediainfo),
        has_mediainfo: raw.has_mediainfo,
        screenshots: raw.screenshots,
        animetosho: raw.animetosho,
        upgraded_to: raw.upgraded.as_ref().and_then(value_string),
        origin: TorrentOrigin {
            imported_from_nyaa: value_u64(raw.imported.as_ref()),
            nyaa_uploaded_at: value_i64(raw.nyaa_upload_time.as_ref()),
        },
        fallback_metadata: None,
        capabilities: TorrentProviderCapabilities::nekobt(),
    })
}

fn forced_subtitle_languages(animetosho: Option<&Value>) -> Vec<String> {
    let mut languages = Vec::new();
    let Some(files) = animetosho.and_then(Value::as_array) else {
        return languages;
    };
    for subtitle in files
        .iter()
        .filter_map(|file| file.get("subs").and_then(Value::as_array))
        .flatten()
    {
        if subtitle.get("forced").and_then(Value::as_bool) != Some(true) {
            continue;
        }
        let Some(language) = subtitle
            .get("lang")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
        else {
            continue;
        };
        if !languages.iter().any(|existing| existing == language) {
            languages.push(language.to_string());
        }
    }
    languages
}

fn split_languages(value: Option<String>) -> Vec<String> {
    value
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
        .collect()
}

fn clean(value: Option<String>) -> Option<String> {
    value
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn format_size_bytes(bytes: u64) -> String {
    const UNITS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut value = bytes as f64;
    let mut unit = 0;
    while value >= 1024.0 && unit + 1 < UNITS.len() {
        value /= 1024.0;
        unit += 1;
    }
    if unit == 0 {
        format!("{bytes} B")
    } else {
        format!("{value:.1} {}", UNITS[unit])
    }
}

fn value_u64(value: Option<&Value>) -> Option<u64> {
    let value = value?;
    value
        .as_u64()
        .or_else(|| value.as_str()?.trim().parse::<u64>().ok())
}

fn value_i64(value: Option<&Value>) -> Option<i64> {
    let value = value?;
    value
        .as_i64()
        .or_else(|| value.as_str()?.trim().parse::<i64>().ok())
}

fn value_string(value: &Value) -> Option<String> {
    value
        .as_str()
        .map(ToString::to_string)
        .or_else(|| value.as_i64().map(|value| value.to_string()))
        .or_else(|| value.as_u64().map(|value| value.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn search_mapping_uses_private_magnet_and_structured_metadata() {
        let raw: NekoBtTorrent = serde_json::from_value(json!({
            "id": "123",
            "uploaded_at": "1765432000000",
            "title": "Title containing 1080p x265",
            "magnet": "magnet:?xt=urn:btih:public",
            "private_magnet": "magnet:?xt=urn:btih:private",
            "filesize": "7738622751",
            "audio_lang": "ja,en",
            "sub_lang": "en",
            "fsub_lang": "pt-br",
            "video_codec": 2,
            "video_type": 9,
            "hardsub": false,
            "batch": true,
            "level": 3,
            "seeders": "12",
            "leechers": "2",
            "completed": "90",
            "upgraded": "456",
            "groups": [],
            "media_episode_ids": ["7"]
        }))
        .unwrap();
        let torrent = map_nekobt_torrent(raw).unwrap();
        assert_eq!(torrent.magnet, "magnet:?xt=urn:btih:private");
        assert_eq!(torrent.size_bytes, Some(7738622751));
        assert_eq!(torrent.size_label.as_deref(), Some("7.2 GB"));
        assert_eq!(torrent.quality.video_codec.unwrap().name, "H265");
        assert_eq!(torrent.quality.video_type.unwrap().name, "WEB-DL");
        assert_eq!(torrent.quality.fansub_languages, vec!["pt-br"]);
        assert_eq!(torrent.release.batch, Some(true));
        assert_eq!(torrent.upgraded_to.as_deref(), Some("456"));
        assert!(torrent.files.is_none());
    }

    #[test]
    fn details_mapping_preserves_heavy_optional_metadata_and_forced_tracks() {
        let raw: NekoBtTorrent = serde_json::from_value(json!({
            "id": "123",
            "title": "Torrent",
            "magnet": "magnet:?xt=urn:btih:public",
            "description": "description",
            "mediainfo": "General...",
            "files": [{"path":"folder/episode.mkv","name":"episode.mkv","length":592,"offset":0}],
            "activity": "5557",
            "torrent_health": "100",
            "screenshots": ["https://storage.animetosho.org/one.png"],
            "animetosho": [{
                "file_id": 1,
                "subs": [
                    {"lang":"eng","forced":true},
                    {"lang":"jpn","forced":false}
                ]
            }],
            "groups": [],
            "media_episode_ids": []
        }))
        .unwrap();
        let torrent = map_nekobt_torrent(raw).unwrap();
        assert_eq!(torrent.files.unwrap()[0].index, 0);
        assert_eq!(torrent.health, Some(100));
        assert_eq!(torrent.activity, Some(5557));
        assert_eq!(torrent.quality.forced_subtitle_languages, vec!["eng"]);
        assert_eq!(torrent.screenshots.len(), 1);
        assert_eq!(torrent.mediainfo.as_deref(), Some("General..."));
    }

    #[test]
    fn missing_optional_metadata_remains_empty() {
        let raw: NekoBtTorrent = serde_json::from_value(json!({
            "id": "123",
            "title": "Torrent",
            "magnet": "magnet:?xt=urn:btih:public"
        }))
        .unwrap();
        let torrent = map_nekobt_torrent(raw).unwrap();
        assert!(torrent.description.is_none());
        assert!(torrent.files.is_none());
        assert!(torrent.quality.video_codec.is_none());
        assert!(torrent.screenshots.is_empty());
    }

    #[test]
    fn media_mapping_preserves_structured_episode_identity() {
        let raw: NekoBtMediaRaw = serde_json::from_value(json!({
            "title": "Example Anime",
            "year": 2026,
            "genres": ["Animation", "Anime"],
            "banner_url": "https://example.test/poster.jpg",
            "tvdbId": 1234,
            "tmdbId": 5678,
            "episodes": [{
                "id": 48690,
                "title": "Episode title",
                "season": 1,
                "episode": 7,
                "absolute": 19,
                "airDateUtc": "2026-08-12T21:00:00Z",
                "tvdbId": 9999
            }]
        }))
        .unwrap();

        let media = map_nekobt_media("s1234", raw);
        assert_eq!(media.id, "s1234");
        assert_eq!(media.tvdb_id, Some(1234));
        assert_eq!(media.episodes[0].id, "48690");
        assert_eq!(media.episodes[0].episode, Some(7));
        assert_eq!(media.episodes[0].absolute, Some(19));
    }

    #[test]
    fn search_options_use_documented_parameter_names() {
        let options = TorrentSearchOptions {
            video_codecs: vec![2],
            video_types: vec![9, 13],
            audio_languages: vec!["ja".to_string()],
            fansub_languages: vec!["en".to_string()],
            hardsub: Some(false),
            batch: Some(true),
            ..TorrentSearchOptions::default()
        };
        let params = search_params("aria", &options);
        assert!(params.contains(&("video_codec".to_string(), "2".to_string())));
        assert!(params.contains(&("video_type".to_string(), "9,13".to_string())));
        assert!(params.contains(&("fansub_lang".to_string(), "en".to_string())));
        assert!(params.contains(&("hardsub".to_string(), "false".to_string())));
    }
}
