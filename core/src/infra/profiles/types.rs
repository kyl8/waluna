use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserProfile {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent_color: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(default)]
    pub preferences: ProfilePreferences,
    #[serde(default)]
    pub playback: ProfilePlayback,
}

impl UserProfile {
    pub fn default_profile(now: i64) -> Self {
        Self {
            id: "default".to_string(),
            name: "Default".to_string(),
            avatar: Some("waluna://avatar/default".to_string()),
            accent_color: Some("oklch(0.72 0.14 32)".to_string()),
            created_at: now,
            updated_at: now,
            preferences: ProfilePreferences::default(),
            playback: ProfilePlayback::default(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfilePreferences {
    pub language: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle_language: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_language: Option<String>,
    pub autoplay: bool,
    pub skip_intro: bool,
    pub mature_content: bool,
}

impl Default for ProfilePreferences {
    fn default() -> Self {
        Self {
            language: "pt-BR".to_string(),
            subtitle_language: Some("pt-BR".to_string()),
            audio_language: Some("ja-JP".to_string()),
            autoplay: true,
            skip_intro: true,
            mature_content: false,
        }
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfilePlayback {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preferred_quality: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preferred_player: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle_style: Option<HashMap<String, Value>>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfilesIndex {
    pub version: u32,
    #[serde(default)]
    pub profiles: Vec<UserProfile>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveProfileState {
    pub profile_id: String,
    pub updated_at: i64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProfileRequest {
    pub name: String,
    #[serde(default)]
    pub avatar: Option<String>,
    #[serde(default)]
    pub accent_color: Option<String>,
    #[serde(default)]
    pub preferences: Option<ProfilePreferences>,
    #[serde(default)]
    pub playback: Option<ProfilePlayback>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProfileRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub avatar: Option<Option<String>>,
    #[serde(default)]
    pub accent_color: Option<Option<String>>,
    #[serde(default)]
    pub preferences: Option<ProfilePreferences>,
    #[serde(default)]
    pub playback: Option<ProfilePlayback>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchProgress {
    pub profile_id: String,
    pub anilist_id: i32,
    pub episode_number: f64,
    pub position_seconds: f64,
    pub duration_seconds: f64,
    pub updated_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_id: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredCookie {
    pub name: String,
    pub value: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub domain: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
    #[serde(default)]
    pub http_only: bool,
    #[serde(default)]
    pub secure: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub same_site: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceSession {
    #[serde(default)]
    pub profile_id: String,
    #[serde(default)]
    pub source_id: String,
    #[serde(default)]
    pub cookies: Vec<StoredCookie>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub raw_cookie: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refresh_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub headers: Option<HashMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
    #[serde(default)]
    pub metadata: SourceSessionMetadata,
}

impl SourceSession {
    pub fn touch_for_save(&mut self, profile_id: &str, source_id: &str) {
        let now = now_ms();
        self.profile_id = profile_id.to_string();
        self.source_id = source_id.to_string();
        if self.metadata.created_at <= 0 {
            self.metadata.created_at = now;
        }
        self.metadata.updated_at = now;
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceSessionMetadata {
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_renew_attempt: Option<i64>,
    #[serde(default)]
    pub renew_failures: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_successful_request: Option<i64>,
}

impl Default for SourceSessionMetadata {
    fn default() -> Self {
        let now = now_ms();
        Self {
            created_at: now,
            updated_at: now,
            last_renew_attempt: None,
            renew_failures: 0,
            last_successful_request: None,
        }
    }
}

pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
