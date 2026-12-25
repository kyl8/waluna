use serde::{Deserialize, Serialize};

// ─── Enums ──────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AnimeFormat {
    Tv,
    Movie,
    Ova,
    Ona,
    Special,
    Unknown,
}

impl AnimeFormat {
    pub fn from_str_loose(s: &str) -> Self {
        match s.trim().to_ascii_uppercase().as_str() {
            "TV" | "TV_SHORT" => Self::Tv,
            "MOVIE" => Self::Movie,
            "OVA" => Self::Ova,
            "ONA" => Self::Ona,
            "SPECIAL" => Self::Special,
            "MUSIC" => Self::Special,
            _ => Self::Unknown,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AnimeStatus {
    Finished,
    Releasing,
    NotYetReleased,
    Cancelled,
    Unknown,
}

impl AnimeStatus {
    pub fn from_str_loose(s: &str) -> Self {
        match s.trim().to_ascii_uppercase().as_str() {
            "FINISHED" | "COMPLETE" | "COMPLETED" => Self::Finished,
            "RELEASING" | "CURRENTLY_AIRING" | "AIRING" => Self::Releasing,
            "NOT_YET_RELEASED" | "UPCOMING" => Self::NotYetReleased,
            "CANCELLED" | "CANCELED" => Self::Cancelled,
            _ => Self::Unknown,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AnimeSeason {
    Winter,
    Spring,
    Summer,
    Fall,
}

impl AnimeSeason {
    pub fn from_str_loose(s: &str) -> Option<Self> {
        match s.trim().to_ascii_uppercase().as_str() {
            "WINTER" => Some(Self::Winter),
            "SPRING" => Some(Self::Spring),
            "SUMMER" => Some(Self::Summer),
            "FALL" | "AUTUMN" => Some(Self::Fall),
            _ => None,
        }
    }
}

// ─── Cross-platform IDs ─────────────────────────────────────────────────────────

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnimeIds {
    pub anilist: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mal: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tvdb: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tmdb: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anidb: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kitsu: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anime_planet: Option<String>,
}

// ─── Titles ─────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Titles {
    pub display: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub romaji: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub english: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub native: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub portuguese: Option<String>,
}

// ─── Artwork ────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Artwork {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_small: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_medium: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_large: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub banner: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub poster: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub poster_no_logo: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fanart: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fanart_no_logo: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fanart_no_logo_2: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logo: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

// ─── Trailer ────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Trailer {
    pub site: String,
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumbnail: Option<String>,
}

// ─── Meta ───────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnimeMeta {
    pub source: String,
    pub enriched_from: Vec<String>,
    pub language: String,
    pub translation_validated: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub localized_fields: Vec<String>,
}

impl Default for AnimeMeta {
    fn default() -> Self {
        Self {
            source: "anilist".to_string(),
            enriched_from: Vec::new(),
            language: "en".to_string(),
            translation_validated: false,
            localized_fields: Vec::new(),
        }
    }
}

// ─── AnimeSummary ───────────────────────────────────────────────────────────────

/// Used by all listing endpoints: search, trending, season, alltime, upcoming,
/// recommendations, and any endpoint that returns a list of anime.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnimeSummary {
    pub id: String,

    #[serde(rename = "type")]
    pub kind: String,

    pub ids: AnimeIds,
    pub titles: Titles,

    pub format: AnimeFormat,
    pub format_label: String,

    pub status: AnimeStatus,
    pub status_label: String,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub season: Option<AnimeSeason>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub season_label: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub year: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_date: Option<DateParts>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub episodes: Option<i32>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub score: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub popularity: Option<i32>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub synopsis: Option<String>,

    pub genres: Vec<String>,
    pub artwork: Artwork,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub trailer: Option<Trailer>,

    pub meta: AnimeMeta,
}

// ─── AnimeDetail ────────────────────────────────────────────────────────────────

/// Rich detail model returned by /anime/:id. Superset of AnimeSummary with
/// characters, staff, studios, relations, dates, and full description.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnimeDetail {
    // ── Embedded summary fields ─────────────────────────────────────────────
    pub id: String,

    #[serde(rename = "type")]
    pub kind: String,

    pub ids: AnimeIds,
    pub titles: Titles,

    pub format: AnimeFormat,
    pub format_label: String,

    pub status: AnimeStatus,
    pub status_label: String,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub season: Option<AnimeSeason>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub season_label: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub year: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub episodes: Option<i32>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub score: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub popularity: Option<i32>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub synopsis: Option<String>,

    pub genres: Vec<String>,
    pub artwork: Artwork,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub trailer: Option<Trailer>,

    pub meta: AnimeMeta,

    // ── Detail-only fields ──────────────────────────────────────────────────
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<i32>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_material: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_url: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_title: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub country_of_origin: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_date: Option<DateParts>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_date: Option<DateParts>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_airing_episode: Option<NextAiringEpisode>,

    pub synonyms: Vec<String>,
    pub characters: Vec<CharacterEdge>,
    pub staff: Vec<StaffEdge>,
    pub studios: Vec<Studio>,
    pub relations: Vec<RelationEdge>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub favourites: Option<i32>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub site_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DateParts {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub year: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub month: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub day: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NextAiringEpisode {
    pub episode: i32,
    pub time_until_airing: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CharacterEdge {
    pub role: String,
    pub node: CharacterNode,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CharacterNode {
    pub id: i64,
    pub name: PersonName,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonName {
    pub full: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub native: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StaffEdge {
    pub role: String,
    pub node: StaffNode,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StaffNode {
    pub id: i64,
    pub name: PersonName,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Studio {
    pub id: i64,
    pub name: String,
    pub is_main: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logo: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub country_code: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationEdge {
    pub relation_type: String,
    pub node: AnimeSummary,
}

// ─── Episode ────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Episode {
    pub id: String,

    pub anime_id: EpisodeAnimeId,

    pub number: i32,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub absolute_number: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub season_number: Option<i32>,

    pub titles: EpisodeTitles,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub synopsis: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub air_date: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub runtime: Option<i32>,

    pub aired: bool,

    pub artwork: EpisodeArtwork,

    pub source: EpisodeSource,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EpisodeAnimeId {
    pub anilist: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tvdb: Option<i32>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EpisodeTitles {
    pub display: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub english: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub portuguese: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub native: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EpisodeArtwork {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumbnail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EpisodeSource {
    pub provider: String,
    pub translated: bool,
}

// ─── Response Wrappers ──────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResponseSource {
    pub primary: String,
    pub strategy: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaginatedAnimeResponse {
    pub ok: bool,
    pub cached: bool,

    pub page: u32,
    pub per_page: u32,
    pub count: usize,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub total: Option<usize>,

    pub data: Vec<AnimeSummary>,
    pub source: ResponseSource,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnimeDetailResponse {
    pub ok: bool,
    pub cached: bool,
    pub data: AnimeDetail,
    pub source: ResponseSource,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EpisodesResponse {
    pub ok: bool,
    pub cached: bool,

    pub anime_id: EpisodeAnimeId,
    pub count: usize,

    pub data: Vec<Episode>,
}
