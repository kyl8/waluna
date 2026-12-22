use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{anyhow, Context, Result};
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use chrono::{Datelike, NaiveDate, TimeZone, Utc};
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::SqlitePool;

use crate::db::repositories::{library as lib_repo, progress as prog_repo, settings as settings_repo};

use super::types::now_ms;

pub const BACKUP_CONFIG_SETTINGS_KEY: &str = "library_backup_config";
const MAX_IMPORT_BYTES: usize = 32 * 1024 * 1024;
const ANILIST_GRAPHQL_URL: &str = "https://graphql.anilist.co";

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ImportMode {
    #[default]
    Merge,
    Overwrite,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ExportFormat {
    MalXml,
    MalXmlGz,
    #[default]
    AnilistJson,
}

impl ExportFormat {
    pub fn parse(raw: Option<&str>) -> Result<Self> {
        match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
            Some("mal_xml") | Some("mal") | Some("xml") => Ok(Self::MalXml),
            Some("mal_xml_gz") | Some("mal_gz") | Some("xml_gz") => Ok(Self::MalXmlGz),
            Some("anilist_json") | Some("anilist") | Some("json") | None => Ok(Self::AnilistJson),
            Some(other) => Err(anyhow!("Formato de exportação inválido: {other}")),
        }
    }

    pub fn content_type(self) -> &'static str {
        match self {
            Self::MalXml => "application/xml; charset=utf-8",
            Self::MalXmlGz => "application/gzip",
            Self::AnilistJson => "application/json; charset=utf-8",
        }
    }

    pub fn filename(self, date_tag: &str) -> String {
        match self {
            Self::MalXml => format!("waluna_mal_{date_tag}.xml"),
            Self::MalXmlGz => format!("waluna_mal_{date_tag}.xml.gz"),
            Self::AnilistJson => format!("waluna_anilist_{date_tag}.json"),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BackupInterval {
    #[default]
    Daily,
    Weekly,
}

impl BackupInterval {
    pub fn interval_ms(self) -> i64 {
        match self {
            Self::Daily => 24 * 60 * 60 * 1000,
            Self::Weekly => 7 * 24 * 60 * 60 * 1000,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BackupFormat {
    #[default]
    Both,
    MalXml,
    AnilistJson,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryBackupConfig {
    pub enabled: bool,
    pub interval: BackupInterval,
    pub format: BackupFormat,
    pub max_files: usize,
    pub last_backup_at: Option<i64>,
    pub last_backed_up_updated_at: Option<i64>,
}

impl Default for LibraryBackupConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            interval: BackupInterval::Daily,
            format: BackupFormat::Both,
            max_files: 7,
            last_backup_at: None,
            last_backed_up_updated_at: None,
        }
    }
}

impl LibraryBackupConfig {
    pub fn normalized(mut self) -> Self {
        self.max_files = self.max_files.clamp(5, 7);
        self
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateBackupConfigRequest {
    pub enabled: Option<bool>,
    pub interval: Option<BackupInterval>,
    pub format: Option<BackupFormat>,
    pub max_files: Option<usize>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFileInfo {
    pub name: String,
    pub size_bytes: u64,
    pub modified_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupConfigResponse {
    #[serde(flatten)]
    pub config: LibraryBackupConfig,
    pub backups_dir: String,
    pub files: Vec<BackupFileInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRunResult {
    pub ran: bool,
    pub reason: String,
    pub files: Vec<String>,
    pub config: LibraryBackupConfig,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewAnilistRequest {
    pub username: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnilistUserSummary {
    pub id: Option<i64>,
    pub name: String,
    pub avatar_url: Option<String>,
    pub banner_url: Option<String>,
    #[serde(default)]
    pub site_url: Option<String>,
}

#[derive(Debug)]
pub enum AnilistFetchError {
    RateLimited { retry_after_secs: u64, message: String },
    Unauthorized { message: String },
    Other(anyhow::Error),
}

impl std::fmt::Display for AnilistFetchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::RateLimited { message, .. } => write!(f, "{message}"),
            Self::Unauthorized { message } => write!(f, "{message}"),
            Self::Other(err) => write!(f, "{err}"),
        }
    }
}

impl std::error::Error for AnilistFetchError {}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnilistFacetCount {
    pub key: String,
    pub label: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnilistPreviewItem {
    pub anilist_id: i64,
    pub status: String,
    pub custom_lists: Vec<String>,
    pub genres: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnilistImportPreview {
    pub user: AnilistUserSummary,
    pub total_entries: usize,
    pub statuses: Vec<AnilistFacetCount>,
    pub custom_lists: Vec<AnilistFacetCount>,
    pub genres: Vec<AnilistFacetCount>,
    pub items: Vec<AnilistPreviewItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportAnilistRequest {
    pub username: String,
    #[serde(default)]
    pub mode: ImportMode,
    #[serde(default)]
    pub statuses: Option<Vec<String>>,
    #[serde(default)]
    pub custom_lists: Option<Vec<String>>,
    #[serde(default)]
    pub genres: Option<Vec<String>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportFileRequest {
    #[serde(default)]
    pub format: Option<String>,
    #[serde(default)]
    pub mode: ImportMode,
    #[serde(default)]
    pub content_base64: Option<String>,
    #[serde(default)]
    pub content: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub source: String,
    pub mode: ImportMode,
    pub imported: usize,
    pub updated: usize,
    pub skipped: usize,
    pub total: usize,
}

#[derive(Debug, Clone)]
pub struct ImportedEntry {
    pub anilist_id: Option<i64>,
    pub mal_id: Option<i64>,
    pub title: String,
    pub cover_url: Option<String>,
    pub banner_url: Option<String>,
    pub source_id: Option<String>,
    pub status: String,
    pub progress: i64,
    pub total_episodes: Option<i64>,
    pub score: f64,
    pub is_favorite: bool,
    pub rewatch_count: i64,
    pub notes: Option<String>,
    pub started_at: Option<i64>,
    pub completed_at: Option<i64>,
    pub updated_at: i64,
}

#[derive(Debug, Clone)]
pub struct ImportedHistoryItem {
    pub anilist_id: Option<i64>,
    pub mal_id: Option<i64>,
    pub episode: i64,
    pub episode_title: Option<String>,
    pub position_ms: i64,
    pub duration_ms: i64,
    pub completed: bool,
    pub watched_at: i64,
}

#[derive(Debug, Clone, Default)]
pub struct ParsedImportBundle {
    pub source_label: String,
    pub entries: Vec<ImportedEntry>,
    pub history: Vec<ImportedHistoryItem>,
}

// ============================================================================
// Export: Official MyAnimeList XML & AniList-compatible JSON
// ============================================================================

pub fn export_mal_xml(entries: &[lib_repo::LibraryEntryRow], username: &str) -> String {
    let mut watching = 0usize;
    let mut completed = 0usize;
    let mut onhold = 0usize;
    let mut dropped = 0usize;
    let mut plantowatch = 0usize;

    for e in entries {
        match e.status.as_str() {
            "WATCHING" => watching += 1,
            "COMPLETED" => completed += 1,
            "PAUSED" => onhold += 1,
            "DROPPED" => dropped += 1,
            _ => plantowatch += 1,
        }
    }

    let mut out = String::with_capacity(512 + entries.len() * 480);
    out.push_str("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
    out.push_str("<myanimelist>\n");
    out.push_str("  <myinfo>\n");
    out.push_str("    <user_id>0</user_id>\n");
    out.push_str(&format!(
        "    <user_name>{}</user_name>\n",
        escape_xml_text(username)
    ));
    out.push_str("    <user_export_type>1</user_export_type>\n");
    out.push_str(&format!(
        "    <user_total_anime>{}</user_total_anime>\n",
        entries.len()
    ));
    out.push_str(&format!(
        "    <user_total_watching>{watching}</user_total_watching>\n"
    ));
    out.push_str(&format!(
        "    <user_total_completed>{completed}</user_total_completed>\n"
    ));
    out.push_str(&format!(
        "    <user_total_onhold>{onhold}</user_total_onhold>\n"
    ));
    out.push_str(&format!(
        "    <user_total_dropped>{dropped}</user_total_dropped>\n"
    ));
    out.push_str(&format!(
        "    <user_total_plantowatch>{plantowatch}</user_total_plantowatch>\n"
    ));
    out.push_str("  </myinfo>\n");

    for entry in entries {
        let mal_id = entry.mal_id.unwrap_or(0);
        let total_eps = entry.total_episodes.unwrap_or(0).max(0);
        let watched = entry.progress.max(0);
        let score = entry.score.round().clamp(0.0, 10.0) as i32;
        let mal_status = db_status_to_mal(&entry.status);
        let start_date = format_mal_date(entry.started_at);
        let finish_date = format_mal_date(entry.completed_at);
        let comments = entry.notes.as_deref().unwrap_or("");

        out.push_str("  <anime>\n");
        out.push_str(&format!(
            "    <series_animedb_id>{mal_id}</series_animedb_id>\n"
        ));
        out.push_str(&format!(
            "    <series_title><![CDATA[{}]]></series_title>\n",
            escape_cdata(&entry.title)
        ));
        out.push_str("    <series_type>TV</series_type>\n");
        out.push_str(&format!(
            "    <series_episodes>{total_eps}</series_episodes>\n"
        ));
        out.push_str("    <my_id>0</my_id>\n");
        out.push_str(&format!(
            "    <my_watched_episodes>{watched}</my_watched_episodes>\n"
        ));
        out.push_str(&format!(
            "    <my_start_date>{start_date}</my_start_date>\n"
        ));
        out.push_str(&format!(
            "    <my_finish_date>{finish_date}</my_finish_date>\n"
        ));
        out.push_str("    <my_rated></my_rated>\n");
        out.push_str(&format!("    <my_score>{score}</my_score>\n"));
        out.push_str("    <my_storage></my_storage>\n");
        out.push_str(&format!("    <my_status>{mal_status}</my_status>\n"));
        out.push_str(&format!(
            "    <my_comments><![CDATA[{}]]></my_comments>\n",
            escape_cdata(comments)
        ));
        out.push_str(&format!(
            "    <my_times_watched>{}</my_times_watched>\n",
            entry.rewatch_count.max(0)
        ));
        out.push_str("    <my_rewatch_value></my_rewatch_value>\n");
        out.push_str("    <my_tags><![CDATA[]]></my_tags>\n");
        out.push_str("    <my_rewatching>0</my_rewatching>\n");
        out.push_str("    <my_rewatching_ep>0</my_rewatching_ep>\n");
        out.push_str("    <update_on_import>1</update_on_import>\n");
        out.push_str("  </anime>\n");
    }

    out.push_str("</myanimelist>\n");
    out
}

pub fn gzip_bytes(data: &[u8]) -> Result<Vec<u8>> {
    let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(data)?;
    Ok(encoder.finish()?)
}

pub fn export_anilist_json(
    profile_id: &str,
    entries: &[lib_repo::LibraryEntryRow],
    history: &[prog_repo::LibraryHistoryRow],
) -> Result<String> {
    let groups = [
        ("Watching", "CURRENT", "WATCHING"),
        ("Completed", "COMPLETED", "COMPLETED"),
        ("Planning", "PLANNING", "PLANNING"),
        ("Paused", "PAUSED", "PAUSED"),
        ("Dropped", "DROPPED", "DROPPED"),
    ];

    let lists: Vec<Value> = groups
        .iter()
        .map(|(name, anilist_status, db_status)| {
            let group_entries: Vec<Value> = entries
                .iter()
                .filter(|e| e.status == *db_status)
                .map(|e| {
                    json!({
                        "anilistId": e.anilist_id,
                        "malId": e.mal_id,
                        "title": e.title,
                        "coverUrl": e.cover_url,
                        "bannerUrl": e.banner_url,
                        "sourceId": e.source_id,
                        "status": anilist_status,
                        "progress": e.progress,
                        "totalEpisodes": e.total_episodes,
                        "score": round_one_decimal(e.score),
                        "isFavorite": e.is_favorite != 0,
                        "rewatchCount": e.rewatch_count,
                        "notes": e.notes,
                        "startedAt": e.started_at,
                        "completedAt": e.completed_at,
                        "addedAt": e.added_at,
                        "updatedAt": e.updated_at,
                    })
                })
                .collect();
            json!({
                "name": name,
                "status": anilist_status,
                "entries": group_entries,
            })
        })
        .collect();

    let history_json: Vec<Value> = history
        .iter()
        .map(|h| {
            json!({
                "anilistId": h.anilist_id,
                "malId": h.mal_id,
                "title": h.title,
                "episode": h.episode,
                "episodeTitle": h.episode_title,
                "positionMs": h.position_ms,
                "durationMs": h.duration_ms,
                "completed": h.completed != 0,
                "watchedAt": h.watched_at,
            })
        })
        .collect();

    let doc = json!({
        "schema": "waluna-anilist-v1",
        "exportedAt": now_ms(),
        "profileId": profile_id,
        "lists": lists,
        "history": history_json,
    });

    Ok(serde_json::to_string_pretty(&doc)?)
}

// ============================================================================
// Import: File Parser (Gzip / MAL XML / AniList & Waluna JSON)
// ============================================================================

pub fn parse_import_file(
    raw_bytes: &[u8],
    format_hint: Option<&str>,
) -> Result<ParsedImportBundle> {
    if raw_bytes.is_empty() {
        return Err(anyhow!("Arquivo de importação vazio"));
    }
    if raw_bytes.len() > MAX_IMPORT_BYTES {
        return Err(anyhow!("Arquivo excede o limite de 32 MB"));
    }

    let decompressed: Vec<u8> = if raw_bytes.len() >= 2 && raw_bytes[0] == 0x1f && raw_bytes[1] == 0x8b
    {
        let mut decoder = GzDecoder::new(raw_bytes);
        let mut out = Vec::new();
        decoder
            .by_ref()
            .take((MAX_IMPORT_BYTES as u64) + 1)
            .read_to_end(&mut out)
            .context("Falha ao descompactar arquivo .gz")?;
        if out.len() > MAX_IMPORT_BYTES {
            return Err(anyhow!("Conteúdo descompactado excede o limite de 32 MB"));
        }
        out
    } else {
        raw_bytes.to_vec()
    };

    let text = String::from_utf8(decompressed)
        .context("Arquivo de importação não está em UTF-8 válido")?;
    let trimmed = text.trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return Err(anyhow!("Arquivo de importação sem conteúdo"));
    }

    let hint = format_hint
        .map(str::trim)
        .map(str::to_ascii_lowercase)
        .unwrap_or_else(|| "auto".to_string());

    let detected_xml = match hint.as_str() {
        "mal_xml" | "mal" | "xml" => true,
        "anilist_json" | "anilist" | "json" => false,
        _ => trimmed.starts_with('<'),
    };

    if detected_xml {
        parse_mal_xml(trimmed)
    } else {
        parse_anilist_or_waluna_json(trimmed)
    }
}

pub fn parse_mal_xml(xml: &str) -> Result<ParsedImportBundle> {
    let mut entries = Vec::new();
    let now = now_ms();
    let mut cursor = xml;

    while let Some(start) = cursor.find("<anime>") {
        let after_start = &cursor[start + "<anime>".len()..];
        let Some(end) = after_start.find("</anime>") else {
            break;
        };
        let block = &after_start[..end];
        cursor = &after_start[end + "</anime>".len()..];

        let mal_id = extract_xml_tag(block, "series_animedb_id")
            .and_then(|s| s.trim().parse::<i64>().ok())
            .filter(|&v| v > 0);
        let title = extract_xml_tag(block, "series_title")
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let Some(title) = title else {
            continue;
        };
        let total_episodes = extract_xml_tag(block, "series_episodes")
            .and_then(|s| s.trim().parse::<i64>().ok())
            .filter(|&v| v > 0);
        let progress = extract_xml_tag(block, "my_watched_episodes")
            .and_then(|s| s.trim().parse::<i64>().ok())
            .unwrap_or(0)
            .max(0);
        let score = extract_xml_tag(block, "my_score")
            .and_then(|s| s.trim().parse::<f64>().ok())
            .unwrap_or(0.0)
            .clamp(0.0, 10.0);
        let status = extract_xml_tag(block, "my_status")
            .map(|s| mal_status_to_db(&s))
            .unwrap_or("PLANNING")
            .to_string();
        let rewatch_count = extract_xml_tag(block, "my_times_watched")
            .and_then(|s| s.trim().parse::<i64>().ok())
            .unwrap_or(0)
            .max(0);
        let notes = extract_xml_tag(block, "my_comments")
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let started_at =
            extract_xml_tag(block, "my_start_date").and_then(|s| parse_mal_date(&s));
        let completed_at =
            extract_xml_tag(block, "my_finish_date").and_then(|s| parse_mal_date(&s));

        entries.push(ImportedEntry {
            anilist_id: None,
            mal_id,
            title,
            cover_url: None,
            banner_url: None,
            source_id: None,
            status,
            progress,
            total_episodes,
            score: round_one_decimal(score),
            is_favorite: false,
            rewatch_count,
            notes,
            started_at,
            completed_at,
            updated_at: now,
        });
    }

    if entries.is_empty() && !xml.contains("<myanimelist") {
        return Err(anyhow!("XML inválido: tag <myanimelist> não encontrada"));
    }

    Ok(ParsedImportBundle {
        source_label: "mal_xml".to_string(),
        entries,
        history: Vec::new(),
    })
}

pub fn parse_anilist_or_waluna_json(text: &str) -> Result<ParsedImportBundle> {
    let root: Value = serde_json::from_str(text).context("JSON de importação inválido")?;
    let now = now_ms();
    let mut entries = Vec::new();
    let mut history = Vec::new();

    // Case 1: Waluna AniList JSON (`waluna-anilist-v1`) or raw AniList GraphQL export
    let collection = root
        .pointer("/data/MediaListCollection")
        .or_else(|| root.get("MediaListCollection"))
        .unwrap_or(&root);

    let score_format = collection
        .pointer("/user/mediaListOptions/scoreFormat")
        .and_then(Value::as_str)
        .unwrap_or("POINT_10_DECIMAL");

    let favorite_ids = extract_favorite_ids(collection);

    if let Some(lists) = collection.get("lists").and_then(Value::as_array) {
        for list in lists {
            let list_status = list.get("status").and_then(Value::as_str);
            if let Some(list_entries) = list.get("entries").and_then(Value::as_array) {
                for raw_entry in list_entries {
                    if let Some(parsed) = parse_json_entry(
                        raw_entry,
                        list_status,
                        score_format,
                        &favorite_ids,
                        now,
                    ) {
                        entries.push(parsed);
                    }
                }
            }
        }
    } else if let Some(arr) = root.as_array() {
        for raw_entry in arr {
            if let Some(parsed) =
                parse_json_entry(raw_entry, None, score_format, &favorite_ids, now)
            {
                entries.push(parsed);
            }
        }
    } else if let Some(arr) = root.get("entries").and_then(Value::as_array) {
        for raw_entry in arr {
            if let Some(parsed) =
                parse_json_entry(raw_entry, None, score_format, &favorite_ids, now)
            {
                entries.push(parsed);
            }
        }
    } else {
        return Err(anyhow!(
            "Estrutura JSON não reconhecida (esperado formato Waluna/AniList)"
        ));
    }

    if let Some(hist_arr) = root.get("history").and_then(Value::as_array) {
        for item in hist_arr {
            let episode = item
                .get("episode")
                .or_else(|| item.get("episodeNumber"))
                .and_then(Value::as_i64)
                .unwrap_or(0);
            if episode <= 0 {
                continue;
            }
            history.push(ImportedHistoryItem {
                anilist_id: item
                    .get("anilistId")
                    .and_then(Value::as_i64)
                    .filter(|&v| v > 0),
                mal_id: item
                    .get("malId")
                    .and_then(Value::as_i64)
                    .filter(|&v| v > 0),
                episode,
                episode_title: item
                    .get("episodeTitle")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                position_ms: item
                    .get("positionMs")
                    .and_then(Value::as_i64)
                    .unwrap_or(0)
                    .max(0),
                duration_ms: item
                    .get("durationMs")
                    .and_then(Value::as_i64)
                    .unwrap_or(0)
                    .max(0),
                completed: item
                    .get("completed")
                    .and_then(Value::as_bool)
                    .unwrap_or(true),
                watched_at: item
                    .get("watchedAt")
                    .and_then(Value::as_i64)
                    .unwrap_or(now),
            });
        }
    }

    Ok(ParsedImportBundle {
        source_label: "anilist_json".to_string(),
        entries,
        history,
    })
}

// ============================================================================
// Import: AniList Public GraphQL Fetcher
// ============================================================================

const ANILIST_LIST_QUERY: &str = r#"
query ($userName: String!) {
  MediaListCollection(userName: $userName, type: ANIME) {
    user {
      id
      name
      siteUrl
      avatar {
        large
        medium
      }
      bannerImage
      mediaListOptions {
        scoreFormat
      }
      favourites {
        anime(page: 1, perPage: 50) {
          pageInfo {
            hasNextPage
          }
          nodes {
            id
          }
        }
      }
    }
    lists {
      name
      isCustomList
      status
      entries {
        status
        score
        progress
        repeat
        notes
        updatedAt
        startedAt { year month day }
        completedAt { year month day }
        media {
          id
          idMal
          episodes
          genres
          title { romaji english native }
          coverImage { extraLarge large }
          bannerImage
        }
      }
    }
  }
}
"#;

const ANILIST_USER_PROFILE_QUERY: &str = r#"
query ($userName: String!) {
  User(name: $userName) {
    id
    name
    siteUrl
    avatar {
      large
      medium
    }
    bannerImage
  }
}
"#;

const ANILIST_VIEWER_QUERY: &str = r#"
query {
  Viewer {
    id
    name
    siteUrl
    avatar {
      large
      medium
    }
    bannerImage
  }
}
"#;

const ANILIST_SAVE_MEDIA_LIST_ENTRY_MUTATION: &str = r#"
mutation ($mediaId: Int!, $status: MediaListStatus, $progress: Int, $scoreRaw: Int, $repeat: Int, $notes: String, $startedAt: FuzzyDateInput, $completedAt: FuzzyDateInput) {
  SaveMediaListEntry(
    mediaId: $mediaId
    status: $status
    progress: $progress
    scoreRaw: $scoreRaw
    repeat: $repeat
    notes: $notes
    startedAt: $startedAt
    completedAt: $completedAt
  ) {
    id
    mediaId
    status
    progress
    score
    notes
    startedAt { year month day }
    completedAt { year month day }
    updatedAt
  }
}
"#;

const ANILIST_FIND_MEDIA_LIST_ENTRY_QUERY: &str = r#"
query ($userId: Int!, $mediaId: Int!) {
  MediaList(userId: $userId, mediaId: $mediaId) {
    id
  }
}
"#;

const ANILIST_DELETE_MEDIA_LIST_ENTRY_MUTATION: &str = r#"
mutation ($id: Int!) {
  DeleteMediaListEntry(id: $id) {
    deleted
  }
}
"#;

const ANILIST_FAVOURITES_PAGE_QUERY: &str = r#"
query ($userName: String!, $page: Int!) {
  User(name: $userName) {
    favourites {
      anime(page: $page, perPage: 50) {
        pageInfo {
          hasNextPage
        }
        nodes {
          id
        }
      }
    }
  }
}
"#;

struct AnilistRichEntry {
    entry: ImportedEntry,
    custom_lists: Vec<String>,
    genres: Vec<String>,
}

struct AnilistCollectionData {
    user: AnilistUserSummary,
    entries: Vec<AnilistRichEntry>,
}

fn parse_retry_after_secs(headers: &reqwest::header::HeaderMap) -> u64 {
    headers
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok())
        .map(|s| s.clamp(60, 3600))
        .unwrap_or(180)
}

pub async fn fetch_anilist_user_profile(
    username: &str,
) -> std::result::Result<AnilistUserSummary, AnilistFetchError> {
    let trimmed = username.trim();
    if trimmed.is_empty() || trimmed.len() > 64 {
        return Err(AnilistFetchError::Other(anyhow!(
            "Nome de usuário AniList inválido"
        )));
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Waluna/1.0")
        .build()
        .map_err(|e| AnilistFetchError::Other(e.into()))?;

    let response = client
        .post(ANILIST_GRAPHQL_URL)
        .json(&json!({
            "query": ANILIST_USER_PROFILE_QUERY,
            "variables": { "userName": trimmed }
        }))
        .send()
        .await
        .map_err(|e| {
            AnilistFetchError::Other(anyhow!("Falha ao conectar na API pública do AniList: {e}"))
        })?;

    let status = response.status();
    if status.as_u16() == 429 {
        let retry_after_secs = parse_retry_after_secs(response.headers());
        return Err(AnilistFetchError::RateLimited {
            retry_after_secs,
            message: format!("Limite da API do AniList atingido (tente novamente em {retry_after_secs}s)"),
        });
    }

    let payload: Value = response
        .json()
        .await
        .map_err(|e| AnilistFetchError::Other(anyhow!("Resposta inválida da API do AniList: {e}")))?;

    if !status.is_success() || payload.get("errors").is_some() {
        let message = payload
            .pointer("/errors/0/message")
            .and_then(Value::as_str)
            .unwrap_or("Usuário não encontrado no AniList");
        return Err(AnilistFetchError::Other(anyhow!("{message}")));
    }

    let Some(user) = payload.pointer("/data/User") else {
        return Err(AnilistFetchError::Other(anyhow!(
            "Usuário não encontrado no AniList"
        )));
    };

    let name = user
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or(trimmed)
        .to_string();
    Ok(AnilistUserSummary {
        id: user.get("id").and_then(Value::as_i64),
        site_url: user
            .get("siteUrl")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| Some(format!("https://anilist.co/user/{name}"))),
        name,
        avatar_url: user
            .pointer("/avatar/large")
            .or_else(|| user.pointer("/avatar/medium"))
            .and_then(Value::as_str)
            .map(str::to_string),
        banner_url: user
            .get("bannerImage")
            .and_then(Value::as_str)
            .map(str::to_string),
    })
}

async fn fetch_anilist_collection_checked(
    username: &str,
) -> std::result::Result<AnilistCollectionData, AnilistFetchError> {
    let trimmed = username.trim();
    if trimmed.is_empty() || trimmed.len() > 64 {
        return Err(AnilistFetchError::Other(anyhow!(
            "Nome de usuário AniList inválido"
        )));
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(25))
        .user_agent("Waluna/1.0")
        .build()
        .map_err(|e| AnilistFetchError::Other(e.into()))?;

    let response = client
        .post(ANILIST_GRAPHQL_URL)
        .json(&json!({
            "query": ANILIST_LIST_QUERY,
            "variables": { "userName": trimmed }
        }))
        .send()
        .await
        .map_err(|e| {
            AnilistFetchError::Other(anyhow!("Falha ao conectar na API pública do AniList: {e}"))
        })?;

    let status = response.status();
    if status.as_u16() == 429 {
        let retry_after_secs = parse_retry_after_secs(response.headers());
        return Err(AnilistFetchError::RateLimited {
            retry_after_secs,
            message: format!("Limite da API do AniList atingido (aguarde {retry_after_secs}s)"),
        });
    }

    let payload: Value = response
        .json()
        .await
        .map_err(|e| AnilistFetchError::Other(anyhow!("Resposta inválida da API do AniList: {e}")))?;

    if !status.is_success() || payload.get("errors").is_some() {
        let message = payload
            .pointer("/errors/0/message")
            .and_then(Value::as_str)
            .unwrap_or("Usuário não encontrado ou lista privada no AniList");
        return Err(AnilistFetchError::Other(anyhow!("{message}")));
    }

    let Some(collection) = payload.pointer("/data/MediaListCollection") else {
        return Err(AnilistFetchError::Other(anyhow!(
            "Coleção de animes não encontrada no AniList"
        )));
    };

    let resolved_name = collection
        .pointer("/user/name")
        .and_then(Value::as_str)
        .unwrap_or(trimmed)
        .to_string();
    let user = AnilistUserSummary {
        id: collection.pointer("/user/id").and_then(Value::as_i64),
        site_url: collection
            .pointer("/user/siteUrl")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| Some(format!("https://anilist.co/user/{resolved_name}"))),
        name: resolved_name,
        avatar_url: collection
            .pointer("/user/avatar/large")
            .or_else(|| collection.pointer("/user/avatar/medium"))
            .and_then(Value::as_str)
            .map(str::to_string),
        banner_url: collection
            .pointer("/user/bannerImage")
            .and_then(Value::as_str)
            .map(str::to_string),
    };

    let mut favorite_ids = extract_favorite_ids(collection);
    let mut has_more_favs = collection
        .pointer("/user/favourites/anime/pageInfo/hasNextPage")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let mut fav_page = 2_i32;

    while has_more_favs && fav_page <= 5 {
        if let Ok(resp) = client
            .post(ANILIST_GRAPHQL_URL)
            .json(&json!({
                "query": ANILIST_FAVOURITES_PAGE_QUERY,
                "variables": { "userName": trimmed, "page": fav_page }
            }))
            .send()
            .await
        {
            if let Ok(fav_json) = resp.json::<Value>().await {
                if let Some(nodes) = fav_json
                    .pointer("/data/User/favourites/anime/nodes")
                    .and_then(Value::as_array)
                {
                    for node in nodes {
                        if let Some(id) = node.get("id").and_then(Value::as_i64) {
                            favorite_ids.insert(id);
                        }
                    }
                }
                has_more_favs = fav_json
                    .pointer("/data/User/favourites/anime/pageInfo/hasNextPage")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
            } else {
                break;
            }
        } else {
            break;
        }
        fav_page += 1;
    }

    let score_format = collection
        .pointer("/user/mediaListOptions/scoreFormat")
        .and_then(Value::as_str)
        .unwrap_or("POINT_10_DECIMAL");
    let now = now_ms();
    let mut entries: Vec<AnilistRichEntry> = Vec::new();
    let mut index_by_id: HashMap<i64, usize> = HashMap::new();

    if let Some(lists) = collection.get("lists").and_then(Value::as_array) {
        for list in lists {
            let list_status = list.get("status").and_then(Value::as_str);
            let is_custom = list
                .get("isCustomList")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let custom_name = if is_custom {
                list.get("name")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|name| !name.is_empty())
                    .map(str::to_string)
            } else {
                None
            };

            if let Some(list_entries) = list.get("entries").and_then(Value::as_array) {
                for raw_entry in list_entries {
                    let Some(parsed) = parse_json_entry(
                        raw_entry,
                        list_status,
                        score_format,
                        &favorite_ids,
                        now,
                    ) else {
                        continue;
                    };

                    let genres: Vec<String> = raw_entry
                        .pointer("/media/genres")
                        .and_then(Value::as_array)
                        .map(|arr| {
                            arr.iter()
                                .filter_map(Value::as_str)
                                .map(str::trim)
                                .filter(|g| !g.is_empty())
                                .map(str::to_string)
                                .collect()
                        })
                        .unwrap_or_default();

                    if let Some(aid) = parsed.anilist_id {
                        if let Some(&existing_idx) = index_by_id.get(&aid) {
                            if let Some(ref cname) = custom_name {
                                let target = &mut entries[existing_idx];
                                if !target.custom_lists.iter().any(|c| c == cname) {
                                    target.custom_lists.push(cname.clone());
                                }
                            }
                            if entries[existing_idx].genres.is_empty() && !genres.is_empty() {
                                entries[existing_idx].genres = genres;
                            }
                            continue;
                        }
                        index_by_id.insert(aid, entries.len());
                    }

                    let mut custom_lists = Vec::new();
                    if let Some(ref cname) = custom_name {
                        custom_lists.push(cname.clone());
                    }
                    entries.push(AnilistRichEntry {
                        entry: parsed,
                        custom_lists,
                        genres,
                    });
                }
            }
        }
    }

    Ok(AnilistCollectionData { user, entries })
}

async fn fetch_anilist_collection(username: &str) -> Result<AnilistCollectionData> {
    fetch_anilist_collection_checked(username)
        .await
        .map_err(|err| anyhow!("{err}"))
}

pub async fn fetch_anilist_user_list_for_sync(
    username: &str,
) -> std::result::Result<(AnilistUserSummary, ParsedImportBundle), AnilistFetchError> {
    let collection = fetch_anilist_collection_checked(username).await?;
    let user = collection.user;
    let bundle = ParsedImportBundle {
        source_label: format!("anilist:{}", user.name),
        entries: collection.entries.into_iter().map(|r| r.entry).collect(),
        history: Vec::new(),
    };
    Ok((user, bundle))
}

pub fn waluna_status_to_anilist(status: &str) -> &'static str {
    match status.trim().to_ascii_uppercase().as_str() {
        "WATCHING" | "CURRENT" => "CURRENT",
        "COMPLETED" => "COMPLETED",
        "PAUSED" | "ON_HOLD" => "PAUSED",
        "DROPPED" => "DROPPED",
        "REPEATING" => "REPEATING",
        _ => "PLANNING",
    }
}

pub async fn fetch_anilist_viewer(
    access_token: &str,
) -> std::result::Result<AnilistUserSummary, AnilistFetchError> {
    let token = access_token.trim();
    if token.is_empty() {
        return Err(AnilistFetchError::Unauthorized {
            message: "Token OAuth do AniList obrigatório".to_string(),
        });
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Waluna/1.0")
        .build()
        .map_err(|e| AnilistFetchError::Other(e.into()))?;

    let response = client
        .post(ANILIST_GRAPHQL_URL)
        .bearer_auth(token)
        .json(&json!({ "query": ANILIST_VIEWER_QUERY }))
        .send()
        .await
        .map_err(|e| {
            AnilistFetchError::Other(anyhow!("Falha ao conectar na API do AniList: {e}"))
        })?;

    let status = response.status();
    if status.as_u16() == 401 {
        return Err(AnilistFetchError::Unauthorized {
            message: "Token do AniList inválido ou expirado".to_string(),
        });
    }
    if status.as_u16() == 429 {
        let retry_after_secs = parse_retry_after_secs(response.headers());
        return Err(AnilistFetchError::RateLimited {
            retry_after_secs,
            message: format!("Limite da API do AniList atingido (tente novamente em {retry_after_secs}s)"),
        });
    }

    let payload: Value = response
        .json()
        .await
        .map_err(|e| AnilistFetchError::Other(anyhow!("Resposta inválida da API do AniList: {e}")))?;

    if !status.is_success() || payload.get("errors").is_some() {
        let message = payload
            .pointer("/errors/0/message")
            .and_then(Value::as_str)
            .unwrap_or("Falha ao validar token do AniList");
        if status.as_u16() == 401 || message.to_ascii_lowercase().contains("invalid token") {
            return Err(AnilistFetchError::Unauthorized {
                message: message.to_string(),
            });
        }
        return Err(AnilistFetchError::Other(anyhow!("{message}")));
    }

    let Some(viewer) = payload.pointer("/data/Viewer") else {
        return Err(AnilistFetchError::Unauthorized {
            message: "Não foi possível obter a conta autenticada do AniList".to_string(),
        });
    };

    let name = viewer
        .get("name")
        .and_then(Value::as_str)
        .ok_or_else(|| AnilistFetchError::Other(anyhow!("Viewer sem nome no AniList")))?
        .to_string();

    Ok(AnilistUserSummary {
        id: viewer.get("id").and_then(Value::as_i64),
        site_url: viewer
            .get("siteUrl")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| Some(format!("https://anilist.co/user/{name}"))),
        name,
        avatar_url: viewer
            .pointer("/avatar/large")
            .or_else(|| viewer.pointer("/avatar/medium"))
            .and_then(Value::as_str)
            .map(str::to_string),
        banner_url: viewer
            .get("bannerImage")
            .and_then(Value::as_str)
            .map(str::to_string),
    })
}

pub fn epoch_ms_to_anilist_fuzzy_date(epoch_ms: Option<i64>) -> Value {
    if let Some(ms) = epoch_ms.filter(|&v| v > 0) {
        if let Some(dt) = Utc.timestamp_millis_opt(ms).single() {
            return json!({
                "year": dt.year(),
                "month": dt.month(),
                "day": dt.day(),
            });
        }
    }
    json!({
        "year": Value::Null,
        "month": Value::Null,
        "day": Value::Null,
    })
}

pub fn epoch_ms_to_ymd(epoch_ms: Option<i64>) -> Option<(i32, u32, u32)> {
    let ms = epoch_ms.filter(|&v| v > 0)?;
    let dt = Utc.timestamp_millis_opt(ms).single()?;
    Some((dt.year(), dt.month(), dt.day()))
}

#[allow(clippy::too_many_arguments)]
pub async fn save_anilist_media_list_entry(
    access_token: &str,
    media_id: i64,
    status: &str,
    progress: i64,
    score: f64,
    rewatch_count: i64,
    notes: Option<&str>,
    started_at: Option<i64>,
    completed_at: Option<i64>,
) -> std::result::Result<(), AnilistFetchError> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Waluna/1.0")
        .build()
        .map_err(|e| AnilistFetchError::Other(e.into()))?;

    let score_raw = ((score.clamp(0.0, 10.0) * 10.0).round() as i64).clamp(0, 100);
    let variables = json!({
        "mediaId": media_id,
        "status": waluna_status_to_anilist(status),
        "progress": progress.max(0),
        "scoreRaw": score_raw,
        "repeat": rewatch_count.max(0),
        "notes": notes.unwrap_or(""),
        "startedAt": epoch_ms_to_anilist_fuzzy_date(started_at),
        "completedAt": epoch_ms_to_anilist_fuzzy_date(completed_at),
    });

    let response = client
        .post(ANILIST_GRAPHQL_URL)
        .bearer_auth(access_token.trim())
        .json(&json!({
            "query": ANILIST_SAVE_MEDIA_LIST_ENTRY_MUTATION,
            "variables": variables,
        }))
        .send()
        .await
        .map_err(|e| AnilistFetchError::Other(anyhow!("Falha de rede ao enviar ao AniList: {e}")))?;

    let http_status = response.status();
    if http_status.as_u16() == 401 {
        return Err(AnilistFetchError::Unauthorized {
            message: "Token do AniList expirado ou inválido".to_string(),
        });
    }
    if http_status.as_u16() == 429 {
        let retry_after_secs = parse_retry_after_secs(response.headers());
        return Err(AnilistFetchError::RateLimited {
            retry_after_secs,
            message: format!("Limite da API do AniList atingido (tente novamente em {retry_after_secs}s)"),
        });
    }

    let payload: Value = response
        .json()
        .await
        .map_err(|e| AnilistFetchError::Other(anyhow!("Resposta inválida do AniList: {e}")))?;

    if !http_status.is_success() || payload.get("errors").is_some() {
        let message = payload
            .pointer("/errors/0/message")
            .and_then(Value::as_str)
            .unwrap_or("Falha ao atualizar entrada no AniList");
        if http_status.as_u16() == 401 || message.to_ascii_lowercase().contains("invalid token") {
            return Err(AnilistFetchError::Unauthorized {
                message: message.to_string(),
            });
        }
        return Err(AnilistFetchError::Other(anyhow!("{message}")));
    }

    Ok(())
}

pub async fn delete_anilist_media_list_entry(
    access_token: &str,
    user_id: i64,
    media_id: i64,
) -> std::result::Result<(), AnilistFetchError> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Waluna/1.0")
        .build()
        .map_err(|e| AnilistFetchError::Other(e.into()))?;

    // Look up entry id first
    let lookup_res = client
        .post(ANILIST_GRAPHQL_URL)
        .bearer_auth(access_token.trim())
        .json(&json!({
            "query": ANILIST_FIND_MEDIA_LIST_ENTRY_QUERY,
            "variables": { "userId": user_id, "mediaId": media_id },
        }))
        .send()
        .await
        .map_err(|e| AnilistFetchError::Other(anyhow!("Falha de rede ao consultar AniList: {e}")))?;

    let lookup_status = lookup_res.status();
    if lookup_status.as_u16() == 401 {
        return Err(AnilistFetchError::Unauthorized {
            message: "Token do AniList expirado ou inválido".to_string(),
        });
    }
    if lookup_status.as_u16() == 429 {
        let retry_after_secs = parse_retry_after_secs(lookup_res.headers());
        return Err(AnilistFetchError::RateLimited {
            retry_after_secs,
            message: format!("Limite da API do AniList atingido (tente novamente em {retry_after_secs}s)"),
        });
    }
    if lookup_status.as_u16() == 404 {
        return Ok(());
    }

    let lookup_json: Value = lookup_res
        .json()
        .await
        .map_err(|e| AnilistFetchError::Other(anyhow!("Resposta inválida do AniList: {e}")))?;
    let Some(entry_id) = lookup_json.pointer("/data/MediaList/id").and_then(Value::as_i64) else {
        // Already absent on AniList
        return Ok(());
    };

    let del_res = client
        .post(ANILIST_GRAPHQL_URL)
        .bearer_auth(access_token.trim())
        .json(&json!({
            "query": ANILIST_DELETE_MEDIA_LIST_ENTRY_MUTATION,
            "variables": { "id": entry_id },
        }))
        .send()
        .await
        .map_err(|e| AnilistFetchError::Other(anyhow!("Falha de rede ao remover no AniList: {e}")))?;

    let del_status = del_res.status();
    if del_status.as_u16() == 401 {
        return Err(AnilistFetchError::Unauthorized {
            message: "Token do AniList expirado ou inválido".to_string(),
        });
    }
    if del_status.as_u16() == 429 {
        let retry_after_secs = parse_retry_after_secs(del_res.headers());
        return Err(AnilistFetchError::RateLimited {
            retry_after_secs,
            message: format!("Limite da API do AniList atingido (tente novamente em {retry_after_secs}s)"),
        });
    }
    if !del_status.is_success() {
        return Err(AnilistFetchError::Other(anyhow!(
            "Falha ao remover entrada do AniList (HTTP {})",
            del_status.as_u16()
        )));
    }
    Ok(())
}

fn status_display_label(status: &str) -> &'static str {
    match status {
        "WATCHING" => "Assistindo",
        "PLANNING" => "Planejados",
        "COMPLETED" => "Completos",
        "PAUSED" => "Pausados",
        "DROPPED" => "Dropados",
        _ => "Outros",
    }
}

pub async fn preview_anilist_user_list(username: &str) -> Result<AnilistImportPreview> {
    let collection = fetch_anilist_collection(username).await?;

    let mut status_counts: HashMap<String, usize> = HashMap::new();
    let mut custom_counts: HashMap<String, usize> = HashMap::new();
    let mut genre_counts: HashMap<String, usize> = HashMap::new();
    let mut items = Vec::with_capacity(collection.entries.len());

    for rich in &collection.entries {
        *status_counts.entry(rich.entry.status.clone()).or_insert(0) += 1;
        for cname in &rich.custom_lists {
            *custom_counts.entry(cname.clone()).or_insert(0) += 1;
        }
        for genre in &rich.genres {
            *genre_counts.entry(genre.clone()).or_insert(0) += 1;
        }
        if let Some(aid) = rich.entry.anilist_id {
            items.push(AnilistPreviewItem {
                anilist_id: aid,
                status: rich.entry.status.clone(),
                custom_lists: rich.custom_lists.clone(),
                genres: rich.genres.clone(),
            });
        }
    }

    let status_order = ["WATCHING", "PLANNING", "COMPLETED", "PAUSED", "DROPPED"];
    let statuses = status_order
        .iter()
        .filter_map(|key| {
            let count = status_counts.get(*key).copied().unwrap_or(0);
            (count > 0).then(|| AnilistFacetCount {
                key: (*key).to_string(),
                label: status_display_label(key).to_string(),
                count,
            })
        })
        .collect();

    let mut custom_lists: Vec<AnilistFacetCount> = custom_counts
        .into_iter()
        .map(|(name, count)| AnilistFacetCount {
            key: name.clone(),
            label: name,
            count,
        })
        .collect();
    custom_lists.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.label.cmp(&b.label)));

    let mut genres: Vec<AnilistFacetCount> = genre_counts
        .into_iter()
        .map(|(name, count)| AnilistFacetCount {
            key: name.clone(),
            label: name,
            count,
        })
        .collect();
    genres.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.label.cmp(&b.label)));

    Ok(AnilistImportPreview {
        user: collection.user,
        total_entries: collection.entries.len(),
        statuses,
        custom_lists,
        genres,
        items,
    })
}

fn normalize_status_filter(raw: &str) -> String {
    match raw.trim().to_ascii_uppercase().as_str() {
        "CURRENT" | "REPEATING" | "WATCHING" => "WATCHING".to_string(),
        "PLANNED" | "PLANNING" => "PLANNING".to_string(),
        "COMPLETED" => "COMPLETED".to_string(),
        "PAUSED" | "ON_HOLD" | "ON-HOLD" => "PAUSED".to_string(),
        "DROPPED" => "DROPPED".to_string(),
        other => other.to_string(),
    }
}

pub async fn fetch_anilist_user_list_filtered(
    req: &ImportAnilistRequest,
) -> Result<ParsedImportBundle> {
    let collection = fetch_anilist_collection(&req.username).await?;
    let has_list_filter = req.statuses.is_some() || req.custom_lists.is_some();

    let allowed_statuses: HashSet<String> = req
        .statuses
        .as_deref()
        .unwrap_or(&[])
        .iter()
        .map(|s| normalize_status_filter(s))
        .collect();
    let allowed_custom: HashSet<String> = req
        .custom_lists
        .as_deref()
        .unwrap_or(&[])
        .iter()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    let allowed_genres: HashSet<String> = req
        .genres
        .as_deref()
        .unwrap_or(&[])
        .iter()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect();

    let entries = collection
        .entries
        .into_iter()
        .filter(|rich| {
            if has_list_filter {
                let status_match = allowed_statuses.contains(&rich.entry.status);
                let custom_match = rich
                    .custom_lists
                    .iter()
                    .any(|c| allowed_custom.contains(&c.trim().to_ascii_lowercase()));
                if !status_match && !custom_match {
                    return false;
                }
            }
            if !allowed_genres.is_empty() {
                let genre_match = rich
                    .genres
                    .iter()
                    .any(|g| allowed_genres.contains(&g.trim().to_ascii_lowercase()));
                if !genre_match {
                    return false;
                }
            }
            true
        })
        .map(|rich| rich.entry)
        .collect();

    Ok(ParsedImportBundle {
        source_label: format!("anilist:{}", collection.user.name),
        entries,
        history: Vec::new(),
    })
}

pub async fn fetch_anilist_user_list(username: &str) -> Result<ParsedImportBundle> {
    fetch_anilist_user_list_filtered(&ImportAnilistRequest {
        username: username.to_string(),
        mode: ImportMode::Merge,
        statuses: None,
        custom_lists: None,
        genres: None,
    })
    .await
}

// ============================================================================
// Apply Import: Atomic Transaction (Merge Seguro vs Overwrite)
// ============================================================================

pub async fn apply_import_bundle(
    pool: &SqlitePool,
    profile_id: &str,
    bundle: ParsedImportBundle,
    mode: ImportMode,
) -> Result<ImportReport> {
    let total = bundle.entries.len();
    let mut imported = 0usize;
    let mut updated = 0usize;
    let mut skipped = 0usize;
    let now = now_ms();

    let mut tx = pool.begin().await?;

    sqlx::query(
        "INSERT OR IGNORE INTO profiles (id, name, created_at, updated_at) VALUES (?, 'Principal', ?, ?)",
    )
    .bind(profile_id)
    .bind(now)
    .bind(now)
    .execute(&mut *tx)
    .await?;

    if mode == ImportMode::Overwrite {
        sqlx::query("DELETE FROM library_entries WHERE profile_id = ?")
            .bind(profile_id)
            .execute(&mut *tx)
            .await?;
    }

    for item in bundle.entries {
        if item.title.trim().is_empty() || (item.anilist_id.is_none() && item.mal_id.is_none()) {
            skipped += 1;
            continue;
        }

        let existing =
            lib_repo::find_existing_tx(&mut tx, profile_id, item.anilist_id, item.mal_id).await?;

        let row_to_save = match (mode, existing) {
            (ImportMode::Merge, Some(ex)) => {
                let incoming_newer = item.updated_at > ex.updated_at;
                let merged_progress = ex.progress.max(item.progress);
                let merged_total = item.total_episodes.or(ex.total_episodes);
                let merged_favorite = if ex.is_favorite != 0 || item.is_favorite {
                    1
                } else {
                    0
                };
                let merged_notes = match ex.notes.as_deref().map(str::trim) {
                    Some(existing_note) if !existing_note.is_empty() => ex.notes.clone(),
                    _ => item.notes.clone(),
                };
                let merged_status = if incoming_newer {
                    item.status.clone()
                } else {
                    ex.status.clone()
                };
                let merged_status = if let Some(tot) = merged_total.filter(|&v| v > 0) {
                    if merged_progress >= tot && merged_status == "WATCHING" {
                        "COMPLETED".to_string()
                    } else {
                        merged_status
                    }
                } else {
                    merged_status
                };
                let merged_score = if incoming_newer && item.score > 0.0 {
                    item.score
                } else if ex.score > 0.0 {
                    ex.score
                } else {
                    item.score
                };
                let merged_rewatch = ex.rewatch_count.max(item.rewatch_count);
                let merged_started = if incoming_newer && item.started_at.is_some() {
                    item.started_at
                } else {
                    ex.started_at.or(item.started_at)
                };
                let merged_completed = if incoming_newer && item.completed_at.is_some() {
                    item.completed_at
                } else if merged_status == "COMPLETED" {
                    ex.completed_at.or(item.completed_at).or(Some(now))
                } else if incoming_newer {
                    item.completed_at
                } else {
                    ex.completed_at
                };

                updated += 1;
                lib_repo::LibraryEntryRow {
                    id: ex.id,
                    profile_id: profile_id.to_string(),
                    anilist_id: ex.anilist_id.or(item.anilist_id),
                    mal_id: ex.mal_id.or(item.mal_id),
                    title: if incoming_newer && !item.title.is_empty() {
                        item.title
                    } else {
                        ex.title
                    },
                    cover_url: ex.cover_url.or(item.cover_url),
                    banner_url: ex.banner_url.or(item.banner_url),
                    source_id: ex.source_id.or(item.source_id),
                    status: merged_status,
                    progress: merged_progress,
                    total_episodes: merged_total,
                    score: round_one_decimal(merged_score),
                    is_favorite: merged_favorite,
                    rewatch_count: merged_rewatch,
                    notes: merged_notes,
                    current_episode: ex.current_episode.max(merged_progress),
                    episode_title: ex.episode_title,
                    source_episode: ex.source_episode,
                    last_position_ms: ex.last_position_ms,
                    duration_ms: ex.duration_ms,
                    started_at: merged_started,
                    completed_at: merged_completed,
                    added_at: ex.added_at,
                    updated_at: ex.updated_at.max(item.updated_at),
                }
            }
            (_, existing_opt) => {
                let id = existing_opt.as_ref().map(|e| e.id).unwrap_or(0);
                if id > 0 {
                    updated += 1;
                } else {
                    imported += 1;
                }
                lib_repo::LibraryEntryRow {
                    id,
                    profile_id: profile_id.to_string(),
                    anilist_id: item.anilist_id,
                    mal_id: item.mal_id,
                    title: item.title,
                    cover_url: item.cover_url,
                    banner_url: item.banner_url,
                    source_id: item.source_id,
                    status: item.status,
                    progress: item.progress,
                    total_episodes: item.total_episodes,
                    score: round_one_decimal(item.score),
                    is_favorite: if item.is_favorite { 1 } else { 0 },
                    rewatch_count: item.rewatch_count,
                    notes: item.notes,
                    current_episode: item.progress,
                    episode_title: None,
                    source_episode: None,
                    last_position_ms: 0,
                    duration_ms: 0,
                    started_at: item.started_at,
                    completed_at: item.completed_at,
                    added_at: existing_opt.as_ref().map(|e| e.added_at).unwrap_or(now),
                    updated_at: item.updated_at,
                }
            }
        };

        let _ = lib_repo::save_entry_tx(&mut tx, &row_to_save).await?;
    }

    for hist in bundle.history {
        let Some(entry) =
            lib_repo::find_existing_tx(&mut tx, profile_id, hist.anilist_id, hist.mal_id).await?
        else {
            continue;
        };
        if hist.completed {
            let _ = prog_repo::append_completed_history_tx(
                &mut tx,
                profile_id,
                entry.id,
                hist.episode,
                hist.episode_title.as_deref(),
                hist.position_ms,
                hist.duration_ms,
                hist.watched_at,
            )
            .await?;
        } else {
            prog_repo::insert_raw_history_tx(
                &mut tx,
                profile_id,
                entry.id,
                hist.episode,
                hist.episode_title.as_deref(),
                hist.position_ms,
                hist.duration_ms,
                false,
                hist.watched_at,
            )
            .await?;
        }
    }

    tx.commit().await?;

    Ok(ImportReport {
        source: bundle.source_label,
        mode,
        imported,
        updated,
        skipped,
        total,
    })
}

pub fn decode_file_import_payload(req: &ImportFileRequest) -> Result<Vec<u8>> {
    if let Some(b64) = req.content_base64.as_deref().map(str::trim) {
        if !b64.is_empty() {
            let cleaned = b64
                .split_once(",")
                .filter(|(prefix, _)| prefix.starts_with("data:"))
                .map(|(_, data)| data)
                .unwrap_or(b64);
            return BASE64_STANDARD
                .decode(cleaned)
                .context("Conteúdo base64 inválido");
        }
    }
    if let Some(content) = req.content.as_deref() {
        if !content.trim().is_empty() {
            return Ok(content.as_bytes().to_vec());
        }
    }
    Err(anyhow!("Nenhum conteúdo fornecido para importação"))
}

// ============================================================================
// Periodic Native Backups: Config, Atomic Write, Rotation
// ============================================================================

pub async fn load_backup_config(pool: &SqlitePool) -> LibraryBackupConfig {
    match settings_repo::get(pool, BACKUP_CONFIG_SETTINGS_KEY).await {
        Ok(Some(raw)) => serde_json::from_str::<LibraryBackupConfig>(&raw)
            .map(LibraryBackupConfig::normalized)
            .unwrap_or_default(),
        _ => LibraryBackupConfig::default(),
    }
}

pub async fn save_backup_config(pool: &SqlitePool, config: &LibraryBackupConfig) -> Result<()> {
    let normalized = config.clone().normalized();
    let json = serde_json::to_string(&normalized)?;
    settings_repo::set(pool, BACKUP_CONFIG_SETTINGS_KEY, &json, now_ms()).await
}

pub fn backups_directory(data_dir: &Path) -> PathBuf {
    data_dir.join("backups")
}

pub fn list_backup_files(data_dir: &Path) -> Vec<BackupFileInfo> {
    let dir = backups_directory(data_dir);
    let Ok(read_dir) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut files = Vec::new();
    for entry in read_dir.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if !name.starts_with("waluna_backup_") || name.ends_with(".tmp") {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            let modified_at = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            files.push(BackupFileInfo {
                name: name.to_string(),
                size_bytes: meta.len(),
                modified_at,
            });
        }
    }
    files.sort_by(|a, b| b.modified_at.cmp(&a.modified_at).then_with(|| b.name.cmp(&a.name)));
    files
}

pub async fn run_backup_if_needed(
    pool: &SqlitePool,
    profile_id: &str,
    data_dir: &Path,
    force: bool,
) -> Result<BackupRunResult> {
    let mut config = load_backup_config(pool).await;
    let now = now_ms();
    let max_updated = lib_repo::max_updated_at(pool, profile_id).await?;

    if !force {
        if !config.enabled {
            return Ok(BackupRunResult {
                ran: false,
                reason: "disabled".to_string(),
                files: Vec::new(),
                config,
            });
        }
        if let Some(last_at) = config.last_backup_at {
            if now.saturating_sub(last_at) < config.interval.interval_ms() {
                return Ok(BackupRunResult {
                    ran: false,
                    reason: "interval_not_elapsed".to_string(),
                    files: Vec::new(),
                    config,
                });
            }
        }
        if max_updated == 0 || max_updated <= config.last_backed_up_updated_at.unwrap_or(0) {
            return Ok(BackupRunResult {
                ran: false,
                reason: "no_changes".to_string(),
                files: Vec::new(),
                config,
            });
        }
    }

    let entries = lib_repo::get_by_profile(pool, profile_id).await?;
    let history = prog_repo::get_all_history_for_profile(pool, profile_id).await?;
    let date_tag = Utc::now().format("%Y-%m-%d").to_string();
    let dir = backups_directory(data_dir);
    let max_files = config.max_files.clamp(5, 7);

    let xml_payload = matches!(config.format, BackupFormat::Both | BackupFormat::MalXml)
        .then(|| export_mal_xml(&entries, "Waluna"));
    let json_payload = matches!(
        config.format,
        BackupFormat::Both | BackupFormat::AnilistJson
    )
    .then(|| export_anilist_json(profile_id, &entries, &history))
    .transpose()?;

    let written_files = tokio::task::spawn_blocking(move || -> Result<Vec<String>> {
        fs::create_dir_all(&dir)?;
        let mut written = Vec::new();
        if let Some(xml) = xml_payload {
            let name = format!("waluna_backup_{date_tag}.xml");
            atomic_write_file(&dir.join(&name), xml.as_bytes())?;
            written.push(name);
            rotate_backups(&dir, ".xml", max_files);
        }
        if let Some(json) = json_payload {
            let name = format!("waluna_backup_{date_tag}.json");
            atomic_write_file(&dir.join(&name), json.as_bytes())?;
            written.push(name);
            rotate_backups(&dir, ".json", max_files);
        }
        Ok(written)
    })
    .await??;

    config.last_backup_at = Some(now);
    config.last_backed_up_updated_at = Some(max_updated);
    save_backup_config(pool, &config).await?;

    Ok(BackupRunResult {
        ran: true,
        reason: if force { "manual" } else { "scheduled" }.to_string(),
        files: written_files,
        config,
    })
}

fn atomic_write_file(target: &Path, bytes: &[u8]) -> Result<()> {
    let tmp_name = format!(
        "{}.tmp",
        target
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("waluna_backup")
    );
    let tmp_path = target.with_file_name(tmp_name);
    {
        let mut file = fs::File::create(&tmp_path)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }
    if target.exists() {
        let _ = fs::remove_file(target);
    }
    fs::rename(&tmp_path, target)?;
    Ok(())
}

fn rotate_backups(dir: &Path, ext: &str, max_files: usize) {
    let Ok(read_dir) = fs::read_dir(dir) else {
        return;
    };
    let mut matching: Vec<PathBuf> = read_dir
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with("waluna_backup_") && n.ends_with(ext))
        })
        .collect();

    matching.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
    for old in matching.into_iter().skip(max_files) {
        let _ = fs::remove_file(old);
    }
}

// ============================================================================
// Helpers: Normalization, XML Tag Extraction, Dates, Scores
// ============================================================================

pub fn normalize_anilist_score(raw_score: f64, score_format: &str) -> f64 {
    if !raw_score.is_finite() || raw_score <= 0.0 {
        return 0.0;
    }
    let normalized = match score_format.trim().to_ascii_uppercase().as_str() {
        "POINT_100" => raw_score / 10.0,
        "POINT_5" => raw_score * 2.0,
        "POINT_3" => match raw_score.round() as i32 {
            1 => 3.3,
            2 => 6.7,
            3 => 10.0,
            _ => (raw_score / 3.0) * 10.0,
        },
        _ => {
            if raw_score > 10.0 {
                raw_score / 10.0
            } else {
                raw_score
            }
        }
    };
    round_one_decimal(normalized.clamp(0.0, 10.0))
}

fn round_one_decimal(value: f64) -> f64 {
    if !value.is_finite() {
        return 0.0;
    }
    (value * 10.0).round() / 10.0
}

fn parse_json_entry(
    raw: &Value,
    list_status: Option<&str>,
    score_format: &str,
    favorite_ids: &HashSet<i64>,
    now: i64,
) -> Option<ImportedEntry> {
    let media = raw.get("media");
    let anilist_id = raw
        .get("anilistId")
        .or_else(|| media.and_then(|m| m.get("id")))
        .and_then(Value::as_i64)
        .filter(|&v| v > 0);
    let mal_id = raw
        .get("malId")
        .or_else(|| media.and_then(|m| m.get("idMal")))
        .and_then(Value::as_i64)
        .filter(|&v| v > 0);

    let title = raw
        .get("title")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned)
        .or_else(|| {
            media.and_then(|m| {
                m.pointer("/title/english")
                    .or_else(|| m.pointer("/title/romaji"))
                    .or_else(|| m.pointer("/title/native"))
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned)
            })
        })
        .filter(|t| !t.trim().is_empty())?;

    let cover_url = raw
        .get("coverUrl")
        .or_else(|| raw.get("poster"))
        .and_then(Value::as_str)
        .map(ToOwned::to_owned)
        .or_else(|| {
            media.and_then(|m| {
                m.pointer("/coverImage/extraLarge")
                    .or_else(|| m.pointer("/coverImage/large"))
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned)
            })
        });

    let banner_url = raw
        .get("bannerUrl")
        .or_else(|| raw.get("banner"))
        .and_then(Value::as_str)
        .map(ToOwned::to_owned)
        .or_else(|| {
            media
                .and_then(|m| m.get("bannerImage"))
                .and_then(Value::as_str)
                .map(ToOwned::to_owned)
        });

    let raw_status = raw
        .get("status")
        .and_then(Value::as_str)
        .or(list_status)
        .unwrap_or("PLANNING");
    let is_repeating = raw_status.eq_ignore_ascii_case("REPEATING");
    let status = anilist_status_to_db(raw_status).to_string();

    let progress = raw
        .get("progress")
        .and_then(Value::as_i64)
        .unwrap_or(0)
        .max(0);
    let total_episodes = raw
        .get("totalEpisodes")
        .or_else(|| media.and_then(|m| m.get("episodes")))
        .and_then(Value::as_i64)
        .filter(|&v| v > 0);
    let raw_score = raw.get("score").and_then(Value::as_f64).unwrap_or(0.0);
    let score = normalize_anilist_score(raw_score, score_format);

    let repeat_raw = raw
        .get("rewatchCount")
        .or_else(|| raw.get("repeat"))
        .and_then(Value::as_i64)
        .unwrap_or(0)
        .max(0);
    let rewatch_count = if is_repeating {
        repeat_raw.max(1)
    } else {
        repeat_raw
    };

    let notes = raw
        .get("notes")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    let is_favorite = raw
        .get("isFavorite")
        .or_else(|| raw.get("favorite"))
        .and_then(Value::as_bool)
        .unwrap_or(false)
        || anilist_id.is_some_and(|id| favorite_ids.contains(&id));

    let started_at = parse_json_timestamp(raw.get("startedAt"));
    let completed_at = parse_json_timestamp(raw.get("completedAt"));
    let updated_at = raw
        .get("updatedAt")
        .and_then(Value::as_i64)
        .map(|ts| if ts > 0 && ts < 10_000_000_000 { ts * 1000 } else { ts })
        .filter(|&ts| ts > 0)
        .unwrap_or(now);

    Some(ImportedEntry {
        anilist_id,
        mal_id,
        title,
        cover_url,
        banner_url,
        source_id: raw
            .get("sourceId")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned),
        status,
        progress,
        total_episodes,
        score,
        is_favorite,
        rewatch_count,
        notes,
        started_at,
        completed_at,
        updated_at,
    })
}

fn extract_favorite_ids(collection: &Value) -> HashSet<i64> {
    let mut ids = HashSet::new();
    if let Some(nodes) = collection
        .pointer("/user/favourites/anime/nodes")
        .and_then(Value::as_array)
    {
        for node in nodes {
            if let Some(id) = node.get("id").and_then(Value::as_i64) {
                ids.insert(id);
            }
        }
    }
    ids
}

fn parse_json_timestamp(val: Option<&Value>) -> Option<i64> {
    let val = val?;
    if let Some(ts) = val.as_i64() {
        if ts <= 0 {
            return None;
        }
        return Some(if ts < 10_000_000_000 { ts * 1000 } else { ts });
    }
    if let Some(obj) = val.as_object() {
        let year = obj.get("year").and_then(Value::as_i64)? as i32;
        if year <= 0 {
            return None;
        }
        let month = obj
            .get("month")
            .and_then(Value::as_u64)
            .unwrap_or(1)
            .clamp(1, 12) as u32;
        let day = obj
            .get("day")
            .and_then(Value::as_u64)
            .unwrap_or(1)
            .clamp(1, 31) as u32;
        let date = NaiveDate::from_ymd_opt(year, month, day)?;
        return date
            .and_hms_opt(0, 0, 0)
            .map(|dt| Utc.from_utc_datetime(&dt).timestamp_millis());
    }
    None
}

fn db_status_to_mal(status: &str) -> &'static str {
    match status {
        "WATCHING" => "Watching",
        "COMPLETED" => "Completed",
        "PAUSED" => "On-Hold",
        "DROPPED" => "Dropped",
        _ => "Plan to Watch",
    }
}

fn mal_status_to_db(status: &str) -> &'static str {
    match status.trim().to_ascii_lowercase().as_str() {
        "watching" | "current" => "WATCHING",
        "completed" => "COMPLETED",
        "on-hold" | "on hold" | "paused" => "PAUSED",
        "dropped" => "DROPPED",
        _ => "PLANNING",
    }
}

fn anilist_status_to_db(status: &str) -> &'static str {
    match status.trim().to_ascii_uppercase().as_str() {
        "CURRENT" | "WATCHING" | "REPEATING" => "WATCHING",
        "COMPLETED" => "COMPLETED",
        "PAUSED" | "ON-HOLD" | "ON_HOLD" => "PAUSED",
        "DROPPED" => "DROPPED",
        _ => "PLANNING",
    }
}

fn format_mal_date(epoch_ms: Option<i64>) -> String {
    let Some(ms) = epoch_ms.filter(|&v| v > 0) else {
        return "0000-00-00".to_string();
    };
    Utc.timestamp_millis_opt(ms)
        .single()
        .map(|dt| dt.format("%Y-%m-%d").to_string())
        .unwrap_or_else(|| "0000-00-00".to_string())
}

fn parse_mal_date(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "0000-00-00" {
        return None;
    }
    let date = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d").ok()?;
    date.and_hms_opt(0, 0, 0)
        .map(|dt| Utc.from_utc_datetime(&dt).timestamp_millis())
}

fn escape_cdata(text: &str) -> String {
    text.replace("]]>", "]]]]><![CDATA[>")
}

fn escape_xml_text(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn extract_xml_tag(block: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let start = block.find(&open)? + open.len();
    let rest = &block[start..];
    let end = rest.find(&close)?;
    let raw = rest[..end].trim();
    if let Some(stripped) = raw.strip_prefix("<![CDATA[") {
        let inner = stripped
            .strip_suffix("]]>")
            .unwrap_or(stripped)
            .replace("]]]]><![CDATA[>", "]]>");
        return Some(inner);
    }
    Some(unescape_xml_entities(raw))
}

fn unescape_xml_entities(text: &str) -> String {
    text.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&#039;", "'")
        .replace("&amp;", "&")
}

#[cfg(test)]
mod tests {
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};

    use super::*;

    async fn test_pool() -> SqlitePool {
        let options = SqliteConnectOptions::new()
            .filename(":memory:")
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        sqlx::raw_sql(include_str!("../../../migrations/001_initial_schema.sql"))
            .execute(&pool)
            .await
            .unwrap();
        sqlx::raw_sql(include_str!("../../../migrations/006_library_v2.sql"))
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('default', 'Default', 1, 1)",
        )
        .execute(&pool)
        .await
        .unwrap();
        pool
    }

    #[test]
    fn normalizes_all_anilist_score_formats() {
        assert_eq!(normalize_anilist_score(85.0, "POINT_100"), 8.5);
        assert_eq!(normalize_anilist_score(4.0, "POINT_5"), 8.0);
        assert_eq!(normalize_anilist_score(3.0, "POINT_3"), 10.0);
        assert_eq!(normalize_anilist_score(2.0, "POINT_3"), 6.7);
        assert_eq!(normalize_anilist_score(1.0, "POINT_3"), 3.3);
        assert_eq!(normalize_anilist_score(8.7, "POINT_10_DECIMAL"), 8.7);
        assert_eq!(normalize_anilist_score(9.0, "POINT_10"), 9.0);
        assert_eq!(normalize_anilist_score(0.0, "POINT_100"), 0.0);
    }

    #[test]
    fn converts_epoch_ms_to_anilist_fuzzy_date() {
        let dt = NaiveDate::from_ymd_opt(2025, 4, 18)
            .unwrap()
            .and_hms_opt(12, 0, 0)
            .unwrap();
        let ms = Utc.from_utc_datetime(&dt).timestamp_millis();
        assert_eq!(
            epoch_ms_to_anilist_fuzzy_date(Some(ms)),
            json!({ "year": 2025, "month": 4, "day": 18 })
        );
        assert_eq!(
            epoch_ms_to_anilist_fuzzy_date(None),
            json!({ "year": null, "month": null, "day": null })
        );
    }

    #[test]
    fn mal_xml_and_gzip_roundtrip_preserves_fields() {
        let entry = lib_repo::LibraryEntryRow {
            id: 1,
            profile_id: "default".to_string(),
            anilist_id: Some(154587),
            mal_id: Some(52991),
            title: "Sousou no Frieren ]]> Special".to_string(),
            cover_url: Some("https://img/cover.jpg".to_string()),
            banner_url: None,
            source_id: None,
            status: "COMPLETED".to_string(),
            progress: 28,
            total_episodes: Some(28),
            score: 9.6,
            is_favorite: 1,
            rewatch_count: 2,
            notes: Some("Masterpiece & top 1".to_string()),
            current_episode: 28,
            episode_title: None,
            source_episode: None,
            last_position_ms: 0,
            duration_ms: 0,
            started_at: Some(1704067200000),
            completed_at: Some(1711929600000),
            added_at: 1704067200000,
            updated_at: 1711929600000,
        };

        let xml = export_mal_xml(&[entry], "Waluna");
        assert!(xml.contains("<series_animedb_id>52991</series_animedb_id>"));
        assert!(xml.contains("<my_status>Completed</my_status>"));
        assert!(xml.contains("<my_score>10</my_score>"));
        assert!(xml.contains("<my_start_date>2024-01-01</my_start_date>"));
        assert!(xml.contains("<update_on_import>1</update_on_import>"));

        let gz = gzip_bytes(xml.as_bytes()).unwrap();
        let parsed = parse_import_file(&gz, Some("auto")).unwrap();
        assert_eq!(parsed.source_label, "mal_xml");
        assert_eq!(parsed.entries.len(), 1);
        let item = &parsed.entries[0];
        assert_eq!(item.mal_id, Some(52991));
        assert_eq!(item.title, "Sousou no Frieren ]]> Special");
        assert_eq!(item.progress, 28);
        assert_eq!(item.total_episodes, Some(28));
        assert_eq!(item.status, "COMPLETED");
        assert_eq!(item.score, 10.0);
        assert_eq!(item.rewatch_count, 2);
        assert_eq!(item.notes.as_deref(), Some("Masterpiece & top 1"));
    }

    #[tokio::test]
    async fn safe_merge_keeps_max_progress_local_favorite_and_notes() {
        let pool = test_pool().await;
        let initial = ParsedImportBundle {
            source_label: "seed".to_string(),
            entries: vec![ImportedEntry {
                anilist_id: Some(21),
                mal_id: Some(21),
                title: "One Piece".to_string(),
                cover_url: Some("cover1".to_string()),
                banner_url: None,
                source_id: None,
                status: "WATCHING".to_string(),
                progress: 120,
                total_episodes: None,
                score: 8.5,
                is_favorite: true,
                rewatch_count: 0,
                notes: Some("Nota local importante".to_string()),
                started_at: Some(1000),
                completed_at: None,
                updated_at: 5000,
            }],
            history: Vec::new(),
        };
        apply_import_bundle(&pool, "default", initial, ImportMode::Merge)
            .await
            .unwrap();

        let incoming = ParsedImportBundle {
            source_label: "anilist_json".to_string(),
            entries: vec![ImportedEntry {
                anilist_id: Some(21),
                mal_id: Some(21),
                title: "One Piece".to_string(),
                cover_url: Some("cover2".to_string()),
                banner_url: Some("banner2".to_string()),
                source_id: None,
                status: "PAUSED".to_string(),
                progress: 90,
                total_episodes: Some(1100),
                score: 9.2,
                is_favorite: false,
                rewatch_count: 1,
                notes: Some("Nota externa".to_string()),
                started_at: Some(1000),
                completed_at: None,
                updated_at: 9000,
            }],
            history: Vec::new(),
        };
        let report = apply_import_bundle(&pool, "default", incoming, ImportMode::Merge)
            .await
            .unwrap();
        assert_eq!(report.updated, 1);

        let row = lib_repo::get_item(&pool, "default", 21)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(row.progress, 120); // max(120, 90)
        assert_eq!(row.is_favorite, 1); // local favorite preserved
        assert_eq!(row.notes.as_deref(), Some("Nota local importante")); // local non-empty note preserved
        assert_eq!(row.status, "PAUSED"); // newer updated_at wins status
        assert_eq!(row.score, 9.2); // newer updated_at wins score
        assert_eq!(row.banner_url.as_deref(), Some("banner2"));
    }

    #[tokio::test]
    async fn backup_skips_when_unchanged_and_rotates_old_files() {
        let pool = test_pool().await;
        let tmp_dir = std::env::temp_dir().join(format!("waluna_backup_test_{}", now_ms()));
        let _ = fs::create_dir_all(&tmp_dir);

        let res_empty = run_backup_if_needed(&pool, "default", &tmp_dir, false)
            .await
            .unwrap();
        assert!(!res_empty.ran);
        assert_eq!(res_empty.reason, "no_changes");

        sqlx::query(
            "INSERT INTO library_entries
             (profile_id, anilist_id, mal_id, title, status, progress, score, is_favorite, added_at, updated_at)
             VALUES ('default', 1, 1, 'Cowboy Bebop', 'COMPLETED', 26, 9.5, 1, 1000, 2000)",
        )
        .execute(&pool)
        .await
        .unwrap();

        let res_run = run_backup_if_needed(&pool, "default", &tmp_dir, false)
            .await
            .unwrap();
        assert!(res_run.ran);
        assert_eq!(res_run.files.len(), 2);

        // Second run immediately should skip because interval hasn't elapsed
        let res_skip = run_backup_if_needed(&pool, "default", &tmp_dir, false)
            .await
            .unwrap();
        assert!(!res_skip.ran);

        // Verify rotation keeps at most max_files
        let dir = backups_directory(&tmp_dir);
        for day in 1..=9 {
            let path = dir.join(format!("waluna_backup_2025-01-0{day}.xml"));
            fs::write(path, "<myanimelist/>").unwrap();
        }
        rotate_backups(&dir, ".xml", 5);
        let xml_count = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().ends_with(".xml"))
            .count();
        assert_eq!(xml_count, 5);

        let _ = fs::remove_dir_all(&tmp_dir);
    }
}
