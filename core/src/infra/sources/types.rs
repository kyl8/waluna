use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
#[derive(Default)]
pub enum SourceType {
    #[default]
    Anime,
    Torrent,
    Streaming,
    Catalog,
    Subtitles,
    Debrid,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceSettingOption {
    pub value: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceSettingSchema {
    pub key: String,
    pub label: String,
    #[serde(rename = "type")]
    pub setting_type: String,
    #[serde(default)]
    pub default: Option<Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<SourceSettingOption>,
    #[serde(default)]
    pub secret: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
#[derive(Default)]
pub enum SourceStatus {
    #[default]
    Active,
    Inactive,
    Error,
    Maintenance,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SourceContentType {
    DirectStreaming,
    MagnetLinks,
    DownloadLinks,
    EmbedPlayers,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
#[derive(Default)]
pub enum SourceAuthType {
    #[default]
    None,
    Cookie,
    Oauth,
    Browser,
    Jwt,
    Custom,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceAuthConfig {
    #[serde(rename = "type", default)]
    pub auth_type: SourceAuthType,
    #[serde(default)]
    pub login_url: Option<String>,
    #[serde(default)]
    pub renew_url: Option<String>,
    #[serde(default)]
    pub test_url: Option<String>,
    #[serde(default)]
    pub renew_headers: Option<HashMap<String, String>>,
    #[serde(default)]
    pub mobile: Option<SourceMobileAuthConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub desktop: Option<SourceDesktopAuthConfig>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceDesktopAuthConfig {
    #[serde(default)]
    pub account_url: Option<String>,
    #[serde(default)]
    pub supabase_pkce: Option<SourceSupabasePkceConfig>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceSupabasePkceConfig {
    pub authorization_url: String,
    pub token_url: String,
    pub redirect_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceMobileAuthConfig {
    pub start_url: String,
    #[serde(default = "default_mobile_auth_mode")]
    pub mode: String,
    #[serde(default)]
    pub capture_hosts: Vec<String>,
    #[serde(default)]
    pub cookie_name_prefixes: Vec<String>,
    #[serde(default = "default_access_token_param")]
    pub access_token_param: String,
    #[serde(default = "default_refresh_token_param")]
    pub refresh_token_param: String,
}

fn default_mobile_auth_mode() -> String {
    "external_callback".to_string()
}

fn default_access_token_param() -> String {
    "access_token".to_string()
}

fn default_refresh_token_param() -> String {
    "refresh_token".to_string()
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceCandidateRequirements {
    #[serde(default)]
    pub is_directory: bool,
    #[serde(default)]
    pub id_pattern: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceMatchingConfig {
    #[serde(default = "default_requires_manual_selection")]
    pub requires_manual_selection: bool,
    #[serde(default = "default_candidate_id_fields")]
    pub candidate_id_fields: Vec<String>,
    #[serde(default)]
    pub candidate_requirements: SourceCandidateRequirements,
}

impl Default for SourceMatchingConfig {
    fn default() -> Self {
        Self {
            requires_manual_selection: default_requires_manual_selection(),
            candidate_id_fields: default_candidate_id_fields(),
            candidate_requirements: SourceCandidateRequirements::default(),
        }
    }
}

fn default_requires_manual_selection() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub file: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub source_type: SourceType,
    #[serde(default)]
    pub content_type: Option<SourceContentType>,
    #[serde(default = "default_enabled")]
    pub enabled: bool,
    #[serde(default = "default_priority")]
    pub priority: i32,
    #[serde(default = "default_has_dubbed_filtering")]
    pub has_dubbed_filtering: bool,
    #[serde(default = "default_has_images")]
    pub has_images: bool,
    #[serde(default)]
    pub content_source: bool,
    #[serde(default)]
    pub auth_session_source: Option<String>,
    #[serde(default)]
    pub has_auth: bool,
    #[serde(default)]
    pub auth: Option<SourceAuthConfig>,
    #[serde(default)]
    pub matching: SourceMatchingConfig,
    #[serde(default)]
    pub endpoints: Vec<String>,
    #[serde(default)]
    pub icon_url: Option<String>,
    #[serde(default)]
    pub country: Option<String>,
    #[serde(default)]
    pub language: Vec<String>,
    #[serde(default = "default_timeout_ms")]
    pub timeout_ms: u64,
    #[serde(default)]
    pub settings: Vec<SourceSettingSchema>,
    #[serde(default)]
    pub platforms: Vec<String>,
    #[serde(default)]
    pub nsfw: bool,
}

fn default_enabled() -> bool {
    true
}

fn default_priority() -> i32 {
    50
}

fn default_timeout_ms() -> u64 {
    20_000
}

fn default_has_dubbed_filtering() -> bool {
    false
}

fn default_has_images() -> bool {
    true
}

fn default_candidate_id_fields() -> Vec<String> {
    ["url", "href", "id", "path"]
        .into_iter()
        .map(str::to_string)
        .collect()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SourceInfo {
    pub id: String,
    pub name: String,
    pub description: String,
    pub source_type: SourceType,
    pub content_type: Option<SourceContentType>,
    pub status: SourceStatus,
    pub enabled: bool,
    pub priority: i32,
    #[serde(default = "default_has_dubbed_filtering")]
    pub has_dubbed_filtering: bool,
    #[serde(default = "default_has_images")]
    pub has_images: bool,
    #[serde(default)]
    pub content_source: bool,
    #[serde(default)]
    pub auth_session_source: Option<String>,
    #[serde(default)]
    pub has_auth: bool,
    #[serde(default)]
    pub auth: Option<SourceAuthConfig>,
    #[serde(default)]
    pub matching: SourceMatchingConfig,
    pub endpoints: Vec<String>,
    pub icon_url: Option<String>,
    pub country: Option<String>,
    pub language: Vec<String>,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub runtime: String,
    #[serde(default)]
    pub file: String,
    #[serde(default)]
    pub settings: Vec<SourceSettingSchema>,
    #[serde(default)]
    pub platforms: Vec<String>,
    #[serde(default)]
    pub nsfw: bool,
}

impl SourceInfo {
    pub fn from_manifest(manifest: &SourceManifest, file: String) -> Self {
        Self {
            id: manifest.id.clone(),
            name: manifest.name.clone(),
            description: manifest
                .description
                .clone()
                .unwrap_or_else(|| format!("{} plugin source", manifest.name)),
            source_type: manifest.source_type,
            content_type: manifest.content_type,
            status: SourceStatus::Active,
            enabled: manifest.enabled,
            priority: manifest.priority,
            has_dubbed_filtering: manifest.has_dubbed_filtering,
            has_images: manifest.has_images,
            content_source: manifest.content_source,
            auth_session_source: manifest.auth_session_source.clone(),
            has_auth: manifest.has_auth,
            auth: manifest.auth.clone(),
            matching: manifest.matching.clone(),
            endpoints: if manifest.endpoints.is_empty() {
                vec![
                    format!("/sources/{}/search", manifest.id),
                    format!("/sources/{}/episodes", manifest.id),
                    format!("/sources/{}/streams", manifest.id),
                ]
            } else {
                manifest.endpoints.clone()
            },
            icon_url: manifest.icon_url.clone(),
            country: manifest.country.clone(),
            language: manifest.language.clone(),
            version: manifest.version.clone(),
            runtime: "quickjs".to_string(),
            file,
            settings: manifest.settings.clone(),
            platforms: manifest.platforms.clone(),
            nsfw: manifest.nsfw,
        }
    }
}

#[cfg(test)]
mod auth_config_tests {
    use super::SourceManifest;

    #[test]
    fn mobile_auth_contract_is_manifest_driven() {
        let manifest: SourceManifest = serde_json::from_str(
            r#"{
                "id":"example-auth",
                "name":"Example Auth",
                "version":"1.0.0",
                "file":"./example-auth.js",
                "hasAuth":true,
                "auth":{
                    "type":"browser",
                    "loginUrl":"https://example.invalid/login",
                    "mobile":{
                        "startUrl":"https://example.invalid/login",
                        "mode":"embedded_cookie",
                        "captureHosts":["example.invalid"],
                        "cookieNamePrefixes":["session-"],
                        "accessTokenParam":"jwt",
                        "refreshTokenParam":"renew"
                    }
                }
            }"#,
        )
        .unwrap();

        let mobile = manifest.auth.unwrap().mobile.unwrap();
        assert_eq!(mobile.start_url, "https://example.invalid/login");
        assert_eq!(mobile.mode, "embedded_cookie");
        assert_eq!(mobile.capture_hosts, ["example.invalid"]);
        assert_eq!(mobile.cookie_name_prefixes, ["session-"]);
        assert_eq!(mobile.access_token_param, "jwt");
        assert_eq!(mobile.refresh_token_param, "renew");
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceContext {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_auth: Option<RuntimeSourceAuthContext>,
    #[serde(default)]
    pub anilist_id: Option<i64>,
    #[serde(default)]
    pub mal_id: Option<i64>,
    #[serde(default)]
    pub titles: Vec<String>,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub year: Option<i32>,
    #[serde(default)]
    pub format: Option<String>,
    #[serde(default)]
    pub episode: Option<f64>,
    #[serde(default)]
    pub season: Option<i32>,
    #[serde(default)]
    pub audio_preference: Option<String>,
    #[serde(default)]
    pub extra: HashMap<String, Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeSourceAuthContext {
    pub profile_id: String,
    pub source_id: String,
    pub has_auth: bool,
    #[serde(default)]
    pub auth: Option<SourceAuthConfig>,
    pub source_auth_dir: String,
    pub session_path: String,
    pub cache_base_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    #[serde(default)]
    pub id: Option<String>,
    pub title: String,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub poster: Option<String>,
    #[serde(default)]
    pub year: Option<i32>,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub source_id: Option<String>,
    #[serde(default)]
    pub raw: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EpisodeResult {
    pub id: String,
    pub number: f64,
    pub title: String,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub season: Option<i32>,
    #[serde(default)]
    pub poster: Option<String>,
    #[serde(default)]
    pub air_date: Option<String>,
    #[serde(default)]
    pub raw: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleResult {
    pub url: String,
    #[serde(default)]
    pub lang: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub format: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamResult {
    #[serde(default)]
    pub id: Option<String>,
    pub url: String,
    #[serde(default)]
    pub stream_type: Option<String>,
    #[serde(default)]
    pub quality: Option<String>,
    #[serde(default)]
    pub resolution: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    #[serde(default)]
    pub subtitles: Vec<SubtitleResult>,
    #[serde(default)]
    pub raw: Value,
}

#[derive(Debug, Clone)]
pub struct LoadedSource {
    pub manifest: SourceManifest,
    pub info: SourceInfo,
    pub absolute_file: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SourceErrorCode {
    SourceNotFound,
    SourceDisabled,
    ManifestInvalid,
    MethodMissing,
    RuntimeUnavailable,
    RuntimeCrashed,
    Timeout,
    InvalidJson,
    AuthRequired,
    RateLimited,
    JsError,
}

#[derive(Debug, Clone, Serialize)]
pub struct SourceError {
    pub code: SourceErrorCode,
    pub message: String,
}

impl SourceError {
    pub fn new(code: SourceErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn not_found(id: &str) -> Self {
        Self::new(
            SourceErrorCode::SourceNotFound,
            format!("Source '{}' not found", id),
        )
    }
}

impl std::fmt::Display for SourceError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{:?}: {}", self.code, self.message)
    }
}

impl std::error::Error for SourceError {}
