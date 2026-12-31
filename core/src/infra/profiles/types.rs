use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::infra::cosmetics::{
    NameStyleConfig, ProfileThemeConfig, ResolvedAvatarDecoration, ResolvedNameplate,
    ResolvedProfileEffect,
};

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProfileCosmetics {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar_frame: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name_style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name_font: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title_style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title_font: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub banner_effect: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub selected_title: Option<String>,
    #[serde(default)]
    pub unlocked_all: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_level: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_level_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_title_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_title_color_end: Option<String>,
    #[serde(default)]
    pub custom_title_animated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_badge_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_badge_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_badge_color_end: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_badge_font: Option<String>,
    #[serde(default)]
    pub custom_badge_animated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_name_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_name_color_end: Option<String>,
    #[serde(default)]
    pub custom_name_animated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_frame_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_frame_color_end: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_frame_style: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserProfile {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bio: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub banner: Option<String>,
    #[serde(default)]
    pub has_pin: bool,
    #[serde(default)]
    pub top_favorites: Vec<String>,
    #[serde(default)]
    pub pinned_badges: Vec<String>,
    #[serde(default)]
    pub cosmetics: ProfileCosmetics,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar_decoration: Option<ResolvedAvatarDecoration>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nameplate: Option<ResolvedNameplate>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile_effect: Option<ResolvedProfileEffect>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile_theme: Option<ProfileThemeConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name_style: Option<NameStyleConfig>,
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
            bio: None,
            banner: None,
            has_pin: false,
            top_favorites: Vec::new(),
            pinned_badges: Vec::new(),
            cosmetics: ProfileCosmetics::default(),
            avatar_decoration: None,
            nameplate: None,
            profile_effect: None,
            profile_theme: None,
            name_style: None,
            created_at: now,
            updated_at: now,
            preferences: ProfilePreferences::default(),
            playback: ProfilePlayback::default(),
        }
    }
}

fn default_language() -> String {
    "pt-BR".to_string()
}

fn default_true() -> bool {
    true
}

fn default_blur_action() -> String {
    "pip".to_string()
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfilePreferences {
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle_language: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_language: Option<String>,
    #[serde(default = "default_true")]
    pub autoplay: bool,
    #[serde(default = "default_true")]
    pub skip_intro: bool,
    #[serde(default)]
    pub mature_content: bool,
    #[serde(default)]
    pub skip_fillers: bool,
    #[serde(default)]
    pub skip_outro: bool,
    #[serde(default)]
    pub exponential_volume: bool,
    #[serde(default = "default_blur_action")]
    pub on_window_blur_action: String,
    #[serde(default)]
    pub auto_resume_on_focus: bool,
    #[serde(default)]
    pub subtitle_delay: f64,
}

impl Default for ProfilePreferences {
    fn default() -> Self {
        Self {
            language: default_language(),
            subtitle_language: Some("pt-BR".to_string()),
            audio_language: Some("ja-JP".to_string()),
            autoplay: true,
            skip_intro: true,
            mature_content: false,
            skip_fillers: false,
            skip_outro: false,
            exponential_volume: false,
            on_window_blur_action: default_blur_action(),
            auto_resume_on_focus: false,
            subtitle_delay: 0.0,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skip_fillers: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skip_outro: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exponential_volume: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on_window_blur_action: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_resume_on_focus: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle_delay: Option<f64>,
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
    pub bio: Option<String>,
    #[serde(default)]
    pub banner: Option<String>,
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
    pub bio: Option<Option<String>>,
    #[serde(default)]
    pub banner: Option<Option<String>>,
    #[serde(default)]
    pub top_favorites: Option<Vec<String>>,
    #[serde(default)]
    pub pinned_badges: Option<Vec<String>>,
    #[serde(default)]
    pub cosmetics: Option<ProfileCosmetics>,
    #[serde(default)]
    pub preferences: Option<ProfilePreferences>,
    #[serde(default)]
    pub playback: Option<ProfilePlayback>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetPinRequest {
    pub pin: String,
    #[serde(default)]
    pub current_pin: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifyPinRequest {
    pub pin: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadMediaBase64Request {
    #[serde(default)]
    pub data_base64: Option<String>,
    #[serde(default)]
    pub url: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileTrackerSummary {
    pub profile_id: String,
    pub provider: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
    pub has_token: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
    #[serde(default)]
    pub config: Value,
    pub updated_at: i64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertProfileTrackerRequest {
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub access_token: Option<String>,
    #[serde(default)]
    pub refresh_token: Option<String>,
    #[serde(default)]
    pub expires_at: Option<i64>,
    #[serde(default)]
    pub config: Option<Value>,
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
