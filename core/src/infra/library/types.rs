use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryAnime {
    pub entry_id: i64,
    pub anilist_id: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mal_id: Option<i64>,
    pub title: String,
    pub poster: String,
    pub cover_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub banner: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_episodes: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_id: Option<String>,
    #[serde(default)]
    pub progress: LibraryProgress,
    pub episodes_watched: i32,
    pub current_episode: i32,
    pub last_position_ms: i64,
    pub duration_ms: i64,
    pub score: f64,
    pub rewatch_count: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub completed_at: Option<i64>,
    #[serde(default)]
    pub status: LibraryStatus,
    #[serde(default)]
    pub favorite: bool,
    pub updated_at: i64,
    pub created_at: i64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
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
    #[serde(rename = "watching", alias = "WATCHING", alias = "CURRENT", alias = "current")]
    Watching,
    #[serde(rename = "planned", alias = "PLANNING", alias = "planning", alias = "PLANNED")]
    Planned,
    #[serde(rename = "completed", alias = "COMPLETED")]
    Completed,
    #[serde(rename = "paused", alias = "PAUSED", alias = "ON_HOLD", alias = "on-hold")]
    Paused,
    #[serde(rename = "dropped", alias = "DROPPED")]
    Dropped,
    #[serde(rename = "favorite", alias = "FAVORITE")]
    Favorite,
}

impl LibraryStatus {
    pub fn to_db_status(self) -> &'static str {
        match self {
            Self::Watching => "WATCHING",
            Self::Planned => "PLANNING",
            Self::Completed => "COMPLETED",
            Self::Paused => "PAUSED",
            Self::Dropped => "DROPPED",
            Self::Favorite => "PLANNING",
        }
    }

    pub fn from_db_status(raw: &str) -> Self {
        match raw.trim().to_ascii_uppercase().as_str() {
            "WATCHING" | "CURRENT" => Self::Watching,
            "COMPLETED" | "COMPLETE" => Self::Completed,
            "PLANNING" | "PLANNED" => Self::Planned,
            "PAUSED" | "ON-HOLD" | "ON_HOLD" => Self::Paused,
            "DROPPED" => Self::Dropped,
            _ => Self::PlanningFallback(),
        }
    }

    #[allow(non_snake_case)]
    const fn PlanningFallback() -> Self {
        Self::Planned
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryHistoryEntry {
    pub id: String,
    pub history_id: i64,
    pub entry_id: i64,
    pub anilist_id: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mal_id: Option<i64>,
    pub title: String,
    pub poster: String,
    pub cover_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub banner: Option<String>,
    pub episode_number: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub episode_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_episode: Option<String>,
    pub current_time: f64,
    pub duration: f64,
    pub position_ms: i64,
    pub duration_ms: i64,
    pub progress_percent: f64,
    pub completed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_id: Option<String>,
    pub watched_at: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryPageCursor {
    pub sort_value: i64,
    pub tie_breaker: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLibraryAnimeRequest {
    pub anilist_id: i32,
    #[serde(default)]
    pub mal_id: Option<i64>,
    pub title: String,
    #[serde(default)]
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
    #[serde(default)]
    pub score: Option<f64>,
    #[serde(default)]
    pub episodes_watched: Option<i32>,
    #[serde(default)]
    pub rewatch_count: Option<i32>,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub started_at: Option<i64>,
    #[serde(default)]
    pub completed_at: Option<i64>,
}

/// Preserved with its exact 8 fields for Lua plugin runtime compatibility.
#[derive(Clone, Debug, Default, Deserialize)]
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

/// Extended patch payload accepted by HTTP `PATCH /library/anime/:id`.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchLibraryEntryRequest {
    #[serde(flatten)]
    pub base: PatchLibraryAnimeRequest,
    #[serde(default)]
    pub mal_id: Option<i64>,
    #[serde(default)]
    pub episodes_watched: Option<i32>,
    #[serde(default)]
    pub current_episode: Option<i32>,
    #[serde(default)]
    pub last_position_ms: Option<i64>,
    #[serde(default)]
    pub duration_ms: Option<i64>,
    #[serde(default)]
    pub score: Option<f64>,
    #[serde(default)]
    pub rewatch_count: Option<i32>,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub started_at: Option<Option<i64>>,
    #[serde(default)]
    pub completed_at: Option<Option<i64>>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryProgressRequest {
    pub anilist_id: i32,
    #[serde(default)]
    pub mal_id: Option<i64>,
    pub title: String,
    #[serde(default)]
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
    pub position_ms: Option<i64>,
    #[serde(default)]
    pub duration_ms: Option<i64>,
    #[serde(default)]
    pub completed: Option<bool>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrobbleResult {
    pub scrobbled: bool,
    pub episode: i32,
    pub status: String,
    pub progress: i32,
    pub entry: LibraryAnime,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryStats {
    pub total_anime: i64,
    pub total_episodes: i64,
    pub days_watched: f64,
    pub mean_score: f64,
    pub scored_count: i64,
    pub continue_watching: i64,
    pub watching: i64,
    pub planned: i64,
    pub completed: i64,
    pub paused: i64,
    pub dropped: i64,
    pub favorites: i64,
    pub history: i64,
}

pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
