pub mod anilist;
pub mod anizip;
pub mod fanarttv;
pub mod metadata_cache;
pub mod provider_guard;
pub mod tmdb;
mod user_keys;

use crate::domain::models::AnimeSummary;
use crate::error::AppResult;
use async_trait::async_trait;
use serde::{Deserialize, Serialize};

/// Pagination parameters shared across all provider methods.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Pagination {
    pub page: u32,
    pub per_page: u32,
}

impl Default for Pagination {
    fn default() -> Self {
        Self {
            page: 1,
            per_page: 20,
        }
    }
}

impl Pagination {
    pub fn new(page: Option<u32>, per_page: Option<u32>) -> Self {
        Self {
            page: page.unwrap_or(1).max(1),
            per_page: per_page.unwrap_or(20).clamp(1, 50),
        }
    }
}

/// Advanced search filters mirroring AniList's media query arguments. Every
/// field is optional; `None`/empty values are treated as "no constraint".
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SearchFilters {
    /// Free-text title search.
    pub search: Option<String>,
    /// Genres that must all be present (`genre_in`).
    pub genres: Vec<String>,
    /// Tags that must all be present (`tag_in`).
    pub tags: Vec<String>,
    /// Release year (`seasonYear`).
    pub year: Option<i32>,
    /// AniList `MediaSeason` enum value (WINTER/SPRING/SUMMER/FALL).
    pub season: Option<String>,
    /// AniList `MediaFormat` enum value (TV/MOVIE/OVA/...).
    pub format: Option<String>,
    /// AniList `MediaStatus` enum value (RELEASING/FINISHED/...).
    pub status: Option<String>,
    /// AniList `MediaSource` enum value (ORIGINAL/MANGA/LIGHT_NOVEL/...).
    pub source_material: Option<String>,
    /// AniList `CountryCode` (JP/KR/CN/TW).
    pub country: Option<String>,
    /// Minimum episode count (`episodes_greater`).
    pub episodes_min: Option<i32>,
    /// Maximum episode count (`episodes_lesser`).
    pub episodes_max: Option<i32>,
    /// Minimum episode duration in minutes (`duration_greater`).
    pub duration_min: Option<i32>,
    /// Maximum episode duration in minutes (`duration_lesser`).
    pub duration_max: Option<i32>,
    /// AniList `MediaSort` enum value (POPULARITY_DESC/SCORE_DESC/...).
    pub sort: Option<String>,
}

impl SearchFilters {
    /// True when no constraints are set (a bare popular listing is enough).
    pub fn is_empty(&self) -> bool {
        self.search.as_deref().is_none_or(|s| s.trim().is_empty())
            && self.genres.is_empty()
            && self.tags.is_empty()
            && self.year.is_none()
            && self.season.is_none()
            && self.format.is_none()
            && self.status.is_none()
            && self.source_material.is_none()
            && self.country.is_none()
            && self.episodes_min.is_none()
            && self.episodes_max.is_none()
            && self.duration_min.is_none()
            && self.duration_max.is_none()
            && self.sort.as_deref().is_none_or(|s| s.trim().is_empty())
    }
}

#[async_trait]
pub trait AnimeProvider: Send + Sync {
    fn name(&self) -> &'static str;
    async fn search(&self, query: &str, pagination: Pagination) -> AppResult<Vec<AnimeSummary>>;
    async fn search_by_genre(
        &self,
        genres: &[String],
        pagination: Pagination,
    ) -> AppResult<Vec<AnimeSummary>>;
    /// Flexible AniList-style search combining any subset of filters.
    async fn advanced_search(
        &self,
        filters: &SearchFilters,
        pagination: Pagination,
    ) -> AppResult<Vec<AnimeSummary>>;
    async fn popular(&self, pagination: Pagination) -> AppResult<Vec<AnimeSummary>>;
    async fn trending_now(&self, pagination: Pagination) -> AppResult<Vec<AnimeSummary>>;
    async fn popular_this_season(&self, pagination: Pagination) -> AppResult<Vec<AnimeSummary>>;
    async fn upcoming_next_season(&self, pagination: Pagination) -> AppResult<Vec<AnimeSummary>>;
}
