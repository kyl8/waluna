use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Episode {
    pub uid: String,
    pub number: f64,
    #[serde(rename = "absoluteNumber")]
    pub absolute_number: f64,
    pub title: String,
    pub overview: String,
    #[serde(default)]
    pub summary: String,
    pub image: String,
    #[serde(rename = "airDate")]
    pub air_date: String,
    pub runtime: Option<i32>,
    pub season: i32,
    #[serde(rename = "isAired")]
    pub is_aired: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EpisodeList {
    #[serde(rename = "episodeList")]
    pub episodes: Vec<Episode>,
    #[serde(rename = "episodeCount")]
    pub episode_count: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EpisodeSearchResult {
    pub term: String,
    pub data: EpisodeList,
}
