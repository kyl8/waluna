use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryState {
    pub version: u32,
    pub active_profile_id: String,
    #[serde(default)]
    pub profiles: Vec<LibraryProfile>,
    #[serde(default)]
    pub anime: Vec<LibraryAnime>,
    #[serde(default)]
    pub history: Vec<LibraryHistoryEntry>,
    #[serde(default)]
    pub custom_lists: Vec<LibraryCustomList>,
}

impl Default for LibraryState {
    fn default() -> Self {
        Self {
            version: 1,
            active_profile_id: "default".to_string(),
            profiles: vec![LibraryProfile {
                id: "default".to_string(),
                name: "Principal".to_string(),
                created_at: now_ms(),
                updated_at: now_ms(),
            }],
            anime: Vec::new(),
            history: Vec::new(),
            custom_lists: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryProfile {
    pub id: String,
    pub name: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryAnime {
    pub anilist_id: i32,
    pub title: String,
    pub poster: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub banner: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_episodes: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_id: Option<String>,
    #[serde(default)]
    pub progress: LibraryProgress,
    #[serde(default)]
    pub status: LibraryStatus,
    #[serde(default)]
    pub favorite: bool,
    pub updated_at: i64,
    pub created_at: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[derive(Default)]
pub struct LibraryProgress {
    #[serde(default)]
    pub watched_episodes: Vec<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_episode: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub episode_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_episode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_time: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
    #[serde(default)]
    pub completed: bool,
    #[serde(default)]
    pub started: bool,
}

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub enum LibraryStatus {
    #[default]
    #[serde(rename = "watching")]
    Watching,
    #[serde(rename = "planned")]
    Planned,
    #[serde(rename = "completed")]
    Completed,
    #[serde(rename = "paused")]
    Paused,
    #[serde(rename = "dropped")]
    Dropped,
    #[serde(rename = "favorite")]
    Favorite,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryHistoryEntry {
    pub id: String,
    pub anilist_id: i32,
    pub title: String,
    pub poster: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub banner: Option<String>,
    pub episode_number: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub episode_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_episode: Option<String>,
    pub current_time: f64,
    pub duration: f64,
    pub progress_percent: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_id: Option<String>,
    pub watched_at: i64,
}

/// Cursor opaco para a UI: `sort_value` representa o timestamp da ordenacao e
/// `tie_breaker` torna a janela estavel quando varios registros compartilham o
/// mesmo timestamp.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryPageCursor {
    pub sort_value: i64,
    pub tie_breaker: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryCustomList {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub anilist_ids: Vec<i32>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLibraryAnimeRequest {
    pub anilist_id: i32,
    pub title: String,
    pub poster: String,
    #[serde(default)]
    pub banner: Option<String>,
    #[serde(default)]
    pub total_episodes: Option<i32>,
    #[serde(default)]
    pub source_id: Option<String>,
    #[serde(default)]
    pub status: Option<LibraryStatus>,
    #[serde(default)]
    pub favorite: Option<bool>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchLibraryAnimeRequest {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub poster: Option<String>,
    #[serde(default)]
    pub banner: Option<String>,
    #[serde(default)]
    pub total_episodes: Option<i32>,
    #[serde(default)]
    pub source_id: Option<String>,
    #[serde(default)]
    pub progress: Option<LibraryProgress>,
    #[serde(default)]
    pub status: Option<LibraryStatus>,
    #[serde(default)]
    pub favorite: Option<bool>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryProgressRequest {
    pub anilist_id: i32,
    pub title: String,
    pub poster: String,
    #[serde(default)]
    pub banner: Option<String>,
    #[serde(default)]
    pub total_episodes: Option<i32>,
    #[serde(default)]
    pub source_id: Option<String>,
    #[serde(default)]
    pub source_episode: Option<String>,
    pub episode_number: f64,
    #[serde(default)]
    pub episode_title: Option<String>,
    #[serde(default)]
    pub current_time: Option<f64>,
    #[serde(default)]
    pub duration: Option<f64>,
    #[serde(default)]
    pub completed: Option<bool>,
}

pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
