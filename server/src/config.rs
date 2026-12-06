use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

static ACTIVE_APP_CONFIG: OnceLock<AppConfig> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AppConfig {
    pub server: ServerConfig,
    pub subtitles: SubtitlesConfig,
    pub media: MediaConfig,
    pub cache: CacheConfig,
    #[serde(default)]
    pub discord: DiscordConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerConfig {
    pub host: String,
    pub port: u16,
    #[serde(default)]
    pub worker_threads: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubtitlesConfig {
    pub worker_url: String,
    pub fallback_font: String,
    pub wasm_url: String,
    pub default_font_size: u32,
    pub default_font_name: String,
    pub default_font_weight: u32,
    pub sub_template_url: String,
    pub enable_ocr: bool,
    pub max_subtitle_size_mb: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaConfig {
    pub ffmpeg_path: String,
    pub ffprobe_path: String,
    pub hls_segment_duration: u32,
    pub hls_segment_type: String,
    pub video_codec: String,
    pub audio_codec: String,
    pub video_bitrate: String,
    pub audio_bitrate: String,
    pub preset: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CacheConfig {
    pub base_dir: String,
    pub downloads_dir: String,
    pub hls_dir: String,
    pub subtitles_dir: String,
    pub ttl_seconds: u64,
    pub max_size_gb: u32,
    #[serde(default = "default_anilist_ttl_seconds")]
    pub anilist_ttl_seconds: u64,
    #[serde(default = "default_anizip_ttl_seconds")]
    pub anizip_ttl_seconds: u64,
    #[serde(default = "default_anizip_mapping_ttl_seconds")]
    pub anizip_mapping_ttl_seconds: u64,
    #[serde(default = "default_tmdb_ttl_seconds")]
    pub tmdb_ttl_seconds: u64,
    #[serde(default = "default_merged_anime_ttl_seconds")]
    pub merged_anime_ttl_seconds: u64,
    #[serde(default = "default_negative_ttl_seconds")]
    pub negative_ttl_seconds: u64,
    #[serde(default = "default_stale_ttl_seconds")]
    pub stale_ttl_seconds: u64,
}

const fn default_anilist_ttl_seconds() -> u64 {
    6 * 60 * 60
}

const fn default_anizip_ttl_seconds() -> u64 {
    24 * 60 * 60
}

const fn default_anizip_mapping_ttl_seconds() -> u64 {
    14 * 24 * 60 * 60
}

const fn default_tmdb_ttl_seconds() -> u64 {
    7 * 24 * 60 * 60
}

const fn default_merged_anime_ttl_seconds() -> u64 {
    60 * 60
}

const fn default_negative_ttl_seconds() -> u64 {
    12 * 60 * 60
}

const fn default_stale_ttl_seconds() -> u64 {
    30 * 24 * 60 * 60
}

/// Configuracao do Discord Rich Presence.
///
/// `app_id` deve apontar para uma aplicacao do Discord criada em
/// https://discord.com/developers/applications. E publico (nao e segredo)
/// e pode ser comitado no repositorio. Variavel de ambiente
/// `WALUNA_DISCORD_APP_ID` sobrescreve este valor.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DiscordConfig {
    #[serde(default)]
    pub app_id: Option<String>,
}

impl DiscordConfig {
    /// Resolve o app id efetivo: env var tem prioridade sobre config.toml.
    /// Retorna `None` quando ambos forem vazios.
    pub fn resolved_app_id(&self) -> Option<String> {
        if let Ok(value) = std::env::var("WALUNA_DISCORD_APP_ID") {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
        self.app_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    }
}

impl Default for ServerConfig {
    fn default() -> Self {
        Self {
            host: "127.0.0.1".to_string(),
            port: 8080,
            worker_threads: None,
        }
    }
}

impl Default for SubtitlesConfig {
    fn default() -> Self {
        Self {
            worker_url: "/assets/subtitles-octopus-worker.js".to_string(),
            fallback_font: "/assets/fonts/SourceHanSansCN-Bold.woff2".to_string(),
            wasm_url: "/assets/subtitles-octopus.wasm".to_string(),
            default_font_size: 20,
            default_font_name: "Arial".to_string(),
            default_font_weight: 400,
            sub_template_url: "/config/subtitle-template".to_string(),
            enable_ocr: false,
            max_subtitle_size_mb: 50,
        }
    }
}

impl Default for MediaConfig {
    fn default() -> Self {
        Self {
            ffmpeg_path: "./ffmpeg/bin/ffmpeg.exe".to_string(),
            ffprobe_path: "./ffmpeg/bin/ffprobe.exe".to_string(),
            hls_segment_duration: 1,
            hls_segment_type: "mpegts".to_string(),
            video_codec: "libx264".to_string(),
            audio_codec: "aac".to_string(),
            video_bitrate: "2500k".to_string(),
            audio_bitrate: "128k".to_string(),
            preset: "veryfast".to_string(),
        }
    }
}

impl Default for CacheConfig {
    fn default() -> Self {
        Self {
            base_dir: "./cache".to_string(),
            downloads_dir: "./cache/downloads".to_string(),
            hls_dir: "./cache/hls".to_string(),
            subtitles_dir: "./cache/subtitles".to_string(),
            ttl_seconds: 3600,
            max_size_gb: 100,
            anilist_ttl_seconds: default_anilist_ttl_seconds(),
            anizip_ttl_seconds: default_anizip_ttl_seconds(),
            anizip_mapping_ttl_seconds: default_anizip_mapping_ttl_seconds(),
            tmdb_ttl_seconds: default_tmdb_ttl_seconds(),
            merged_anime_ttl_seconds: default_merged_anime_ttl_seconds(),
            negative_ttl_seconds: default_negative_ttl_seconds(),
            stale_ttl_seconds: default_stale_ttl_seconds(),
        }
    }
}

impl AppConfig {
    pub fn set_active(config: AppConfig) {
        let _ = ACTIVE_APP_CONFIG.set(config);
    }

    pub fn active() -> Self {
        ACTIVE_APP_CONFIG.get().cloned().unwrap_or_else(Self::load)
    }

    pub fn load() -> Self {
        if let Ok(content) = std::fs::read_to_string("config.toml") {
            match toml::from_str(&content) {
                Ok(config) => {
                    tracing::info!("Configuração carregada de config.toml");
                    return config;
                }
                Err(e) => {
                    tracing::warn!("Erro ao parsear config.toml: {}, usando padrão", e);
                }
            }
        }

        tracing::info!("Usando configuração padrão");
        Self::default()
    }

    /// Carrega `AppConfig` de um caminho especifico. Retorna `None` se o
    /// arquivo nao existir ou estiver invalido. Util para o desktop ler o
    /// `config.toml` bundled como resource do Tauri.
    pub fn load_from(path: &std::path::Path) -> Option<Self> {
        let content = std::fs::read_to_string(path).ok()?;
        match toml::from_str(&content) {
            Ok(cfg) => Some(cfg),
            Err(err) => {
                tracing::warn!(
                    path = %path.display(),
                    error = %err,
                    "Erro ao parsear config bundled, ignorando"
                );
                None
            }
        }
    }

    pub fn init_cache_dirs(&self) -> std::io::Result<()> {
        let manager = crate::infra::cache::CacheManager::from_config(&self.cache);
        crate::infra::cache::set_global_cache_manager(manager.clone());
        manager.prepare_startup().map_err(std::io::Error::other)?;
        tracing::info!("Diretórios de cache preparados com recovery");
        Ok(())
    }

    pub fn libass_config_json(&self) -> serde_json::Value {
        serde_json::json!({
            "workerUrl": self.subtitles.worker_url,
            "fallbackFont": self.subtitles.fallback_font,
            "wasmUrl": self.subtitles.wasm_url,
            "defaultFontSize": self.subtitles.default_font_size,
            "defaultFontName": self.subtitles.default_font_name,
            "defaultFontWeight": self.subtitles.default_font_weight,
            "subTemplateUrl": self.subtitles.sub_template_url,
            "enableOcr": self.subtitles.enable_ocr,
            "maxSubtitleSizeMb": self.subtitles.max_subtitle_size_mb,
        })
    }

    pub fn media_config_json(&self) -> serde_json::Value {
        serde_json::json!({
            "ffmpegPath": self.media.ffmpeg_path,
            "ffprobePath": self.media.ffprobe_path,
            "hlsSegmentDuration": self.media.hls_segment_duration,
            "hlsSegmentType": self.media.hls_segment_type,
            "videoCodec": self.media.video_codec,
            "audioCodec": self.media.audio_codec,
            "videoBitrate": self.media.video_bitrate,
            "audioBitrate": self.media.audio_bitrate,
            "preset": self.media.preset,
        })
    }

    pub fn cache_config_json(&self) -> serde_json::Value {
        serde_json::json!({
            "baseDir": self.cache.base_dir,
            "downloadsDir": self.cache.downloads_dir,
            "hlsDir": self.cache.hls_dir,
            "subtitlesDir": self.cache.subtitles_dir,
            "ttlSeconds": self.cache.ttl_seconds,
            "maxSizeGb": self.cache.max_size_gb,
            "anilistTtlSeconds": self.cache.anilist_ttl_seconds,
            "anizipTtlSeconds": self.cache.anizip_ttl_seconds,
            "anizipMappingTtlSeconds": self.cache.anizip_mapping_ttl_seconds,
            "tmdbTtlSeconds": self.cache.tmdb_ttl_seconds,
            "mergedAnimeTtlSeconds": self.cache.merged_anime_ttl_seconds,
            "negativeTtlSeconds": self.cache.negative_ttl_seconds,
            "staleTtlSeconds": self.cache.stale_ttl_seconds,
        })
    }

    pub fn full_config_json(&self) -> serde_json::Value {
        serde_json::json!({
            "ok": true,
            "server": {
                "host": self.server.host,
                "port": self.server.port,
                "workerThreads": self.server.worker_threads,
            },
            "subtitles": self.libass_config_json(),
            "media": self.media_config_json(),
            "cache": self.cache_config_json(),
        })
    }
}

pub fn get_default_subtitle_template() -> &'static str {
    r#"[Script Info]
Title: Default Subtitle Template
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
YCbCr Matrix: TV.601

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,2,10,10,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"#
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_default_config() {
        let config = AppConfig::default();
        assert_eq!(config.server.port, 8080);
        assert_eq!(config.subtitles.default_font_size, 20);
        assert_eq!(config.media.video_codec, "libx264");
    }

    #[test]
    fn test_libass_config_json() {
        let config = AppConfig::default();
        let json = config.libass_config_json();
        assert_eq!(json["defaultFontSize"], 20);
    }

    #[test]
    fn test_media_config_json() {
        let config = AppConfig::default();
        let json = config.media_config_json();
        assert_eq!(json["videoCodec"], "libx264");
        assert_eq!(json["audioCodec"], "aac");
    }

    #[test]
    fn test_full_config_json() {
        let config = AppConfig::default();
        let json = config.full_config_json();
        assert!(json["ok"].as_bool().unwrap());
        assert_eq!(json["server"]["port"], 8080);
    }

    #[test]
    fn test_subtitle_template() {
        let template = get_default_subtitle_template();
        assert!(template.contains("[Script Info]"));
        assert!(template.contains("[V4+ Styles]"));
        assert!(template.contains("[Events]"));
    }
}
