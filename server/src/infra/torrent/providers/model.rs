use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{fmt, str::FromStr};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TorrentProviderId {
    NekoBt,
    Nyaa,
}

impl TorrentProviderId {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::NekoBt => "nekobt",
            Self::Nyaa => "nyaa",
        }
    }
}

impl fmt::Display for TorrentProviderId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for TorrentProviderId {
    type Err = ();

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value.trim().to_ascii_lowercase().as_str() {
            "nekobt" | "neko" => Ok(Self::NekoBt),
            "nyaa" | "nyaa.si" | "nyaasi" => Ok(Self::Nyaa),
            _ => Err(()),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TorrentSort {
    Best,
    Latest,
    Oldest,
    Rss,
    Seeders,
    SeedersAsc,
    Leechers,
    LeechersAsc,
    Downloads,
    DownloadsAsc,
    Comments,
    CommentsAsc,
    Filesize,
    FilesizeAsc,
}

impl TorrentSort {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Best => "best",
            Self::Latest => "latest",
            Self::Oldest => "oldest",
            Self::Rss => "rss",
            Self::Seeders => "seeders",
            Self::SeedersAsc => "seeders_asc",
            Self::Leechers => "leechers",
            Self::LeechersAsc => "leechers_asc",
            Self::Downloads => "downloads",
            Self::DownloadsAsc => "downloads_asc",
            Self::Comments => "comments",
            Self::CommentsAsc => "comments_asc",
            Self::Filesize => "filesize",
            Self::FilesizeAsc => "filesize_asc",
        }
    }
}

impl FromStr for TorrentSort {
    type Err = ();

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value.trim().to_ascii_lowercase().as_str() {
            "best" => Ok(Self::Best),
            "latest" => Ok(Self::Latest),
            "oldest" => Ok(Self::Oldest),
            "rss" => Ok(Self::Rss),
            "seeders" => Ok(Self::Seeders),
            "seeders_asc" => Ok(Self::SeedersAsc),
            "leechers" => Ok(Self::Leechers),
            "leechers_asc" => Ok(Self::LeechersAsc),
            "downloads" => Ok(Self::Downloads),
            "downloads_asc" => Ok(Self::DownloadsAsc),
            "comments" => Ok(Self::Comments),
            "comments_asc" => Ok(Self::CommentsAsc),
            "filesize" => Ok(Self::Filesize),
            "filesize_asc" => Ok(Self::FilesizeAsc),
            _ => Err(()),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TorrentSearchOptions {
    pub limit: Option<u8>,
    pub offset: Option<u32>,
    pub sort: Option<TorrentSort>,
    pub category: Option<u8>,
    pub media_ids: Vec<String>,
    pub tvdb_ids: Vec<String>,
    pub tmdb_ids: Vec<String>,
    pub episode_ids: Vec<String>,
    pub episode_match_any: Option<bool>,
    pub levels: Vec<i8>,
    pub video_codecs: Vec<u8>,
    pub video_types: Vec<u8>,
    pub audio_languages: Vec<String>,
    pub fansub_languages: Vec<String>,
    pub subtitle_languages: Vec<String>,
    pub hardsub: Option<bool>,
    pub batch: Option<bool>,
    pub original_translation: Option<bool>,
    pub machine_translation: Option<bool>,
    pub upgraded: Option<bool>,
    pub group_ids: Vec<String>,
    pub uploader_ids: Vec<String>,
    pub before: Option<String>,
    pub after: Option<String>,
    pub title_hint: Option<String>,
    pub episode_hint: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TorrentProviderCapabilities {
    pub torrent_details: bool,
    pub detailed_metadata: bool,
    pub screenshots: bool,
    pub mediainfo: bool,
    pub structured_quality: bool,
    pub health: bool,
}

impl TorrentProviderCapabilities {
    pub const fn nekobt() -> Self {
        Self {
            torrent_details: true,
            detailed_metadata: true,
            screenshots: true,
            mediainfo: true,
            structured_quality: true,
            health: true,
        }
    }

    pub const fn nyaa() -> Self {
        Self {
            torrent_details: false,
            detailed_metadata: false,
            screenshots: false,
            mediainfo: false,
            structured_quality: false,
            health: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TorrentMetadataValue {
    pub id: u8,
    pub name: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TorrentQuality {
    pub video_type: Option<TorrentMetadataValue>,
    pub video_codec: Option<TorrentMetadataValue>,
    pub audio_languages: Vec<String>,
    pub subtitle_languages: Vec<String>,
    pub fansub_languages: Vec<String>,
    pub forced_subtitle_languages: Vec<String>,
    pub hardsub: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TorrentUploader {
    pub id: String,
    pub username: Option<String>,
    pub display_name: Option<String>,
    pub picture_hash: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TorrentGroupMember {
    pub id: Option<String>,
    pub username: Option<String>,
    pub display_name: Option<String>,
    pub role: Option<String>,
    pub weight: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TorrentGroup {
    pub id: String,
    pub name: Option<String>,
    pub display_name: Option<String>,
    pub tag: Option<String>,
    pub tagline: Option<String>,
    pub picture_hash: Option<String>,
    pub uploading_group: Option<bool>,
    pub role: Option<String>,
    pub members: Vec<TorrentGroupMember>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TorrentRelease {
    pub batch: Option<bool>,
    pub level: Option<i8>,
    pub original_translation: Option<bool>,
    pub machine_translation: Option<bool>,
    pub uploader: Option<TorrentUploader>,
    pub groups: Vec<TorrentGroup>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TorrentFile {
    pub index: usize,
    pub path: String,
    pub name: String,
    pub length: u64,
    pub offset: Option<u64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TorrentOrigin {
    pub imported_from_nyaa: Option<u64>,
    pub nyaa_uploaded_at: Option<i64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TorrentFallbackMetadata {
    pub name: Option<String>,
    pub quality: Option<String>,
    pub source: Option<String>,
    pub codecs: Vec<String>,
    pub audio: Vec<String>,
    pub episode: Option<u32>,
    pub season: Option<u32>,
    pub uploader: String,
    pub batch: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NekoBtMediaEpisode {
    pub id: String,
    pub title: Option<String>,
    pub season: Option<i64>,
    pub episode: Option<i64>,
    pub absolute: Option<i64>,
    pub overview: Option<String>,
    pub runtime: Option<i64>,
    pub air_date_utc: Option<String>,
    pub tvdb_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NekoBtMedia {
    pub id: String,
    pub title: String,
    pub year: Option<i64>,
    pub genres: Vec<String>,
    pub overview: Option<String>,
    pub status: Option<String>,
    pub banner_url: Option<String>,
    pub runtime: Option<i64>,
    pub tvdb_id: Option<i64>,
    pub tmdb_id: Option<i64>,
    pub imdb_id: Option<String>,
    pub alternate_titles: Vec<String>,
    pub notes: Option<String>,
    pub episodes: Vec<NekoBtMediaEpisode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Torrent {
    pub provider: TorrentProviderId,
    pub id: Option<String>,
    pub title: String,
    pub auto_title: Option<String>,
    pub magnet: String,
    pub infohash: Option<String>,
    pub link: Option<String>,
    pub size_bytes: Option<u64>,
    pub size_label: Option<String>,
    pub uploaded_at: Option<i64>,
    pub seeders: u64,
    pub leechers: u64,
    pub completed: u64,
    pub category: Option<u8>,
    pub media_id: Option<String>,
    pub media_episode_ids: Vec<String>,
    pub quality: TorrentQuality,
    pub release: TorrentRelease,
    pub health: Option<u64>,
    pub activity: Option<u64>,
    pub description: Option<String>,
    pub files: Option<Vec<TorrentFile>>,
    pub mediainfo: Option<String>,
    pub has_mediainfo: Option<bool>,
    pub screenshots: Vec<String>,
    pub animetosho: Option<Value>,
    pub upgraded_to: Option<String>,
    pub origin: TorrentOrigin,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fallback_metadata: Option<TorrentFallbackMetadata>,
    pub capabilities: TorrentProviderCapabilities,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentSearchPage {
    pub provider: TorrentProviderId,
    pub results: Vec<Torrent>,
    pub more: bool,
}

pub fn nekobt_video_codec(id: u8) -> Option<TorrentMetadataValue> {
    let name = match id {
        0 => "Other",
        1 => "H264",
        2 => "H265",
        3 => "AV1",
        4 => "VP9",
        5 => "MPEG-2",
        6 => "MPEG-4",
        7 => "WMV",
        8 => "VC1",
        _ => return None,
    };
    Some(TorrentMetadataValue {
        id,
        name: name.to_string(),
    })
}

pub fn nekobt_video_type(id: u8) -> Option<TorrentMetadataValue> {
    let name = match id {
        0 => "Other",
        1 => "VHS",
        2 => "LaserDisc",
        3 => "TV - Encode",
        4 => "TV - Raw",
        5 => "DVD - Remux",
        6 => "DVD - Encode",
        7 => "WEB - Mini",
        8 => "WEB - Encode",
        9 => "WEB-DL",
        11 => "BD - Disc",
        12 => "BD - Mini",
        13 => "BD - Encode",
        14 => "BD - Remux",
        15 => "Hybrid",
        16 => "DVD - Disc",
        _ => return None,
    };
    Some(TorrentMetadataValue {
        id,
        name: name.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn official_video_mappings_match_documentation() {
        assert_eq!(nekobt_video_codec(2).unwrap().name, "H265");
        assert_eq!(nekobt_video_type(9).unwrap().name, "WEB-DL");
        assert_eq!(nekobt_video_type(16).unwrap().name, "DVD - Disc");
        assert!(nekobt_video_type(10).is_none());
    }
}
