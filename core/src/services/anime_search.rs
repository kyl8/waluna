use std::sync::Arc;
use tracing::warn;

use crate::domain::models::AnimeSummary;
use crate::error::{AppError, AppResult};
use crate::infra::external::{
    anilist::AnilistClient, tmdb::TmdbClient, AnimeProvider, Pagination, SearchFilters,
};

pub struct AnimeSearchService {
    providers: Vec<Arc<dyn AnimeProvider>>,
}

pub const PRIMARY_CATALOG_PROVIDER: &str = "tmdb";

macro_rules! run_catalog_operation {
    ($service:expr, $forced:expr, $provider:ident => $operation:expr) => {{
        let candidates = $service.provider_candidates($forced);
        if candidates.is_empty() {
            return Err(AppError::ExternalApi("No anime sources available".into()));
        }
        let mut last_error = None;
        let mut empty_selection = None;
        for $provider in candidates {
            let provider_name = $provider.name();
            match $operation {
                Ok(results) if !results.is_empty() => {
                    if provider_name != PRIMARY_CATALOG_PROVIDER {
                        warn!(
                            provider = provider_name,
                            "primary catalog provider unavailable; fallback selected"
                        );
                    }
                    return Ok((results, provider_name));
                }
                Ok(_) => {
                    if empty_selection.is_none() {
                        empty_selection = Some(provider_name);
                    }
                }
                Err(error) => {
                    warn!(provider = provider_name, %error, "catalog provider failed");
                    last_error = Some(error);
                }
            }
        }
        if let Some(selection) = empty_selection {
            return Ok((Vec::new(), selection));
        }
        return Err(last_error
            .unwrap_or_else(|| AppError::ExternalApi("No anime sources available".into())));
    }};
}

impl AnimeSearchService {
    pub async fn new() -> Self {
        Self {
            providers: vec![
                Arc::new(TmdbClient::new().await),
                Arc::new(AnilistClient::new().await),
            ],
        }
    }

    fn provider_candidates(&self, forced_source: Option<&str>) -> Vec<Arc<dyn AnimeProvider>> {
        match forced_source {
            Some(source) => self
                .providers
                .iter()
                .filter(|provider| provider.name() == source)
                .cloned()
                .collect(),
            None => self.providers.clone(),
        }
    }

    fn provider_candidates_for_search(
        &self,
        filters: &SearchFilters,
        forced_source: Option<&str>,
    ) -> Vec<Arc<dyn AnimeProvider>> {
        let mut candidates = self.provider_candidates(forced_source);
        if forced_source.is_none()
            && filters
                .search
                .as_deref()
                .is_some_and(|s| !s.trim().is_empty())
        {
            // TMDB collapses multi-season anime (e.g. Durarara!! + x2 Shou/Ten/Ketsu,
            // Mushishi) into a single TV show entry. Prefer AniList for text search so
            // all seasons/entries appear, keeping TMDB as fallback and shelf primary.
            candidates.sort_by_key(|provider| if provider.name() == "anilist" { 0 } else { 1 });
        }
        candidates
    }

    pub async fn get_popular(
        &self,
        forced_source: Option<&str>,
        pagination: Pagination,
    ) -> AppResult<(Vec<AnimeSummary>, &'static str)> {
        run_catalog_operation!(
            self,
            forced_source,
            provider => provider.popular(pagination).await
        )
    }

    pub async fn get_trending_now(
        &self,
        forced_source: Option<&str>,
        pagination: Pagination,
    ) -> AppResult<(Vec<AnimeSummary>, &'static str)> {
        run_catalog_operation!(
            self,
            forced_source,
            provider => provider.trending_now(pagination).await
        )
    }

    pub async fn get_popular_this_season(
        &self,
        forced_source: Option<&str>,
        pagination: Pagination,
    ) -> AppResult<(Vec<AnimeSummary>, &'static str)> {
        run_catalog_operation!(
            self,
            forced_source,
            provider => provider.popular_this_season(pagination).await
        )
    }

    pub async fn get_upcoming_next_season(
        &self,
        forced_source: Option<&str>,
        pagination: Pagination,
    ) -> AppResult<(Vec<AnimeSummary>, &'static str)> {
        run_catalog_operation!(
            self,
            forced_source,
            provider => provider.upcoming_next_season(pagination).await
        )
    }

    pub async fn advanced_search(
        &self,
        filters: &SearchFilters,
        forced_source: Option<&str>,
        pagination: Pagination,
    ) -> AppResult<(Vec<AnimeSummary>, &'static str)> {
        let candidates = self.provider_candidates_for_search(filters, forced_source);
        if candidates.is_empty() {
            return Err(AppError::ExternalApi("No anime sources available".into()));
        }
        let mut last_error = None;
        let mut empty_selection = None;
        for provider in candidates {
            let provider_name = provider.name();
            match provider.advanced_search(filters, pagination).await {
                Ok(results) if !results.is_empty() => {
                    return Ok((results, provider_name));
                }
                Ok(_) => {
                    if empty_selection.is_none() {
                        empty_selection = Some(provider_name);
                    }
                }
                Err(error) => {
                    warn!(provider = provider_name, %error, "catalog provider failed");
                    last_error = Some(error);
                }
            }
        }
        if let Some(selection) = empty_selection {
            return Ok((Vec::new(), selection));
        }
        Err(last_error.unwrap_or_else(|| AppError::ExternalApi("No anime sources available".into())))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn tmdb_is_the_default_catalog_provider() {
        let service = AnimeSearchService::new().await;
        let providers = service
            .providers
            .iter()
            .map(|provider| provider.name())
            .collect::<Vec<_>>();

        assert_eq!(providers, vec!["tmdb", "anilist"]);
        assert_eq!(PRIMARY_CATALOG_PROVIDER, "tmdb");
    }

    #[tokio::test]
    async fn text_search_prefers_anilist_to_preserve_multi_season_entries() {
        let service = AnimeSearchService::new().await;
        let text_filters = SearchFilters {
            search: Some("durarara".to_string()),
            ..SearchFilters::default()
        };
        let text_order: Vec<_> = service
            .provider_candidates_for_search(&text_filters, None)
            .into_iter()
            .map(|p| p.name())
            .collect();
        assert_eq!(text_order, vec!["anilist", "tmdb"]);

        let shelf_filters = SearchFilters::default();
        let shelf_order: Vec<_> = service
            .provider_candidates_for_search(&shelf_filters, None)
            .into_iter()
            .map(|p| p.name())
            .collect();
        assert_eq!(shelf_order, vec!["tmdb", "anilist"]);
    }
}
