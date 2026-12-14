use std::sync::Arc;
use std::time::Duration;
use tracing::warn;

use crate::domain::enrichment::{enricher, localization};
use crate::domain::models::AnimeSummary;
use crate::error::{AppError, AppResult};
use crate::infra::external::{
    anilist::AnilistClient, tmdb::TmdbClient, AnimeProvider, Pagination, SearchFilters,
};

pub struct AnimeSearchService {
    tmdb: Arc<TmdbClient>,
    anilist: Arc<AnilistClient>,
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
        let tmdb = Arc::new(TmdbClient::new().await);
        let anilist = Arc::new(AnilistClient::new().await);
        Self {
            providers: vec![tmdb.clone(), anilist.clone()],
            tmdb,
            anilist,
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
        self.advanced_search_with_locale(filters, forced_source, pagination, "pt-BR")
            .await
    }

    pub async fn advanced_search_with_locale(
        &self,
        filters: &SearchFilters,
        forced_source: Option<&str>,
        pagination: Pagination,
        locale: &str,
    ) -> AppResult<(Vec<AnimeSummary>, &'static str)> {
        let text_query = filters
            .search
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        if forced_source.is_none()
            && text_query.is_some()
            && localization::is_portuguese_locale(locale)
        {
            let query = text_query.unwrap_or_default();
            let (anilist_res, tmdb_hits_res) = tokio::join!(
                self.anilist.advanced_search(filters, pagination),
                tokio::time::timeout(
                    Duration::from_millis(1800),
                    self.tmdb.search_localized_titles(query, locale),
                )
            );
            let tmdb_hits = tmdb_hits_res.unwrap_or_default();

            let mut resolved_anilist = match anilist_res {
                Ok(results) if !results.is_empty() => Some(results),
                Ok(_) => None,
                Err(err) => {
                    warn!(provider = "anilist", %err, "catalog provider failed");
                    None
                }
            };

            // If user searched using a localized Portuguese title that AniList doesn't index
            // (e.g. "Diários de uma Apotecária"), re-query AniList using TMDB's original_title
            // so all multi-season entries appear and then get localized back to PT-BR.
            if resolved_anilist.is_none() {
                if let Some(orig) = tmdb_hits
                    .iter()
                    .find_map(|hit| hit.original_title.as_deref())
                    .map(str::trim)
                    .filter(|orig| !orig.is_empty() && !orig.eq_ignore_ascii_case(query))
                {
                    let mut mapped_filters = filters.clone();
                    mapped_filters.search = Some(orig.to_string());
                    if let Ok(results) = self.anilist.advanced_search(&mapped_filters, pagination).await
                    {
                        if !results.is_empty() {
                            resolved_anilist = Some(results);
                        }
                    }
                }
            }

            if let Some(mut results) = resolved_anilist {
                enricher::localize_search_summaries(&mut results, &tmdb_hits, locale).await;
                return Ok((results, "anilist"));
            }
        }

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
