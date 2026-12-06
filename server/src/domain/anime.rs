use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PosterImage {
    #[serde(rename = "coverType")]
    pub cover_type: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AnimeMappings {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub animeplanet_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kitsu_id: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mal_id: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anime_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anilist_id: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anisearch_id: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anidb_id: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notifymoe_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub livechart_id: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thetvdb_id: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub imdb_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub themoviedb_id: Option<String>,
}
