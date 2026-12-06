use serde::Serialize;
use std::sync::Arc;
use tracing::{info, warn};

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
                    return Ok((results, Self::selection_for($provider.as_ref())));
                }
                Ok(_) => {
                    if empty_selection.is_none() {
                        empty_selection = Some(Self::selection_for($provider.as_ref()));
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

#[derive(Debug, Clone, Serialize)]
pub struct SourceComparison {
    pub anilist: Option<u128>,
    pub tmdb: Option<u128>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SourceSelection {
    pub chosen: String,
    pub comparison: SourceComparison,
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

    /// Resolve provider: forced catalog sources are honored when they exist;
    /// otherwise TMDB is the default catalog provider for localized metadata.
    pub async fn resolve_provider(
        &self,
        query: &str,
        forced_source: Option<&str>,
    ) -> Option<(Arc<dyn AnimeProvider>, SourceSelection)> {
        if let Some(source) = forced_source {
            let provider = self.providers.iter().find(|p| p.name() == source)?.clone();
            let selection = SourceSelection {
                chosen: source.to_string(),
                comparison: SourceComparison {
                    anilist: None,
                    tmdb: None,
                },
            };
            info!("Forced provider: {}", source);
            return Some((provider, selection));
        }

        let provider = self.providers.first()?.clone();
        let selection = SourceSelection {
            chosen: provider.name().to_string(),
            comparison: SourceComparison {
                anilist: None,
                tmdb: None,
            },
        };
        info!(
            "Selected default catalog provider: {} for {}",
            selection.chosen, query
        );

        Some((provider, selection))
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

    fn selection_for(provider: &dyn AnimeProvider) -> SourceSelection {
        SourceSelection {
            chosen: provider.name().to_string(),
            comparison: SourceComparison {
                anilist: None,
                tmdb: None,
            },
        }
    }

    pub async fn search(
        &self,
        query: &str,
        forced_source: Option<&str>,
        pagination: Pagination,
    ) -> AppResult<(Vec<AnimeSummary>, SourceSelection)> {
        run_catalog_operation!(
            self,
            forced_source,
            provider => provider.search(query, pagination).await
        )
    }

    pub async fn get_popular(
        &self,
        forced_source: Option<&str>,
        pagination: Pagination,
    ) -> AppResult<(Vec<AnimeSummary>, SourceSelection)> {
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
    ) -> AppResult<(Vec<AnimeSummary>, SourceSelection)> {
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
    ) -> AppResult<(Vec<AnimeSummary>, SourceSelection)> {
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
    ) -> AppResult<(Vec<AnimeSummary>, SourceSelection)> {
        run_catalog_operation!(
            self,
            forced_source,
            provider => provider.upcoming_next_season(pagination).await
        )
    }

    pub async fn search_by_genre(
        &self,
        genres: &[String],
        forced_source: Option<&str>,
        pagination: Pagination,
    ) -> AppResult<(Vec<AnimeSummary>, SourceSelection)> {
        run_catalog_operation!(
            self,
            forced_source,
            provider => provider.search_by_genre(genres, pagination).await
        )
    }

    /// Flexible search combining the filters supported by the selected provider.
    pub async fn advanced_search(
        &self,
        filters: &SearchFilters,
        forced_source: Option<&str>,
        pagination: Pagination,
    ) -> AppResult<(Vec<AnimeSummary>, SourceSelection)> {
        run_catalog_operation!(
            self,
            forced_source,
            provider => provider.advanced_search(filters, pagination).await
        )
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
}
