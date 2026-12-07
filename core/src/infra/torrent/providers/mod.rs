mod error;
mod model;
mod nekobt;
mod nyaa;
pub mod secrets;

pub use error::{TorrentProviderError, TorrentProviderErrorKind};
pub use model::*;
pub use nekobt::{NekoBtConnectionStatus, NekoBtProvider};
pub use nyaa::NyaaProvider;

use async_trait::async_trait;
use serde::Serialize;
use std::sync::Arc;
use tracing::warn;

#[async_trait]
pub trait TorrentProvider: Send + Sync {
    fn id(&self) -> TorrentProviderId;
    fn capabilities(&self) -> TorrentProviderCapabilities;

    async fn search(
        &self,
        query: &str,
        options: &TorrentSearchOptions,
    ) -> Result<TorrentSearchPage, TorrentProviderError>;

    async fn get_torrent_details(&self, id: &str) -> Result<Torrent, TorrentProviderError>;
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentFallbackReport {
    pub used: bool,
    pub provider: Option<TorrentProviderId>,
    pub reason: Option<TorrentProviderErrorKind>,
}

impl TorrentFallbackReport {
    fn unused() -> Self {
        Self {
            used: false,
            provider: None,
            reason: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentSearchOutcome {
    pub requested_provider: TorrentProviderId,
    pub page: TorrentSearchPage,
    pub fallback: TorrentFallbackReport,
}

pub struct TorrentProviderService {
    primary: Arc<dyn TorrentProvider>,
    fallback: Option<Arc<dyn TorrentProvider>>,
}

impl TorrentProviderService {
    pub fn new(
        primary: Arc<dyn TorrentProvider>,
        fallback: Option<Arc<dyn TorrentProvider>>,
    ) -> Self {
        Self { primary, fallback }
    }

    pub async fn search(
        &self,
        query: &str,
        options: &TorrentSearchOptions,
    ) -> Result<TorrentSearchOutcome, TorrentProviderError> {
        let requested_provider = self.primary.id();
        match self.primary.search(query, options).await {
            Ok(page) => Ok(TorrentSearchOutcome {
                requested_provider,
                page,
                fallback: TorrentFallbackReport::unused(),
            }),
            Err(error) => {
                warn!(
                    "[torrent:{}] search failed: {}",
                    requested_provider,
                    error.kind.code()
                );

                let Some(fallback) = self
                    .fallback
                    .as_ref()
                    .filter(|_| error.kind.fallback_eligible())
                else {
                    return Err(error);
                };

                warn!("[torrent] falling back to {}", fallback.id());
                let reason = error.kind;
                let page = fallback.search(query, options).await?;
                Ok(TorrentSearchOutcome {
                    requested_provider,
                    page,
                    fallback: TorrentFallbackReport {
                        used: true,
                        provider: Some(fallback.id()),
                        reason: Some(reason),
                    },
                })
            }
        }
    }

    pub async fn get_torrent_details(&self, id: &str) -> Result<Torrent, TorrentProviderError> {
        self.primary.get_torrent_details(id).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct FakeProvider {
        id: TorrentProviderId,
        result: Result<TorrentSearchPage, TorrentProviderError>,
        calls: Arc<AtomicUsize>,
    }

    #[async_trait]
    impl TorrentProvider for FakeProvider {
        fn id(&self) -> TorrentProviderId {
            self.id
        }

        fn capabilities(&self) -> TorrentProviderCapabilities {
            match self.id {
                TorrentProviderId::NekoBt => TorrentProviderCapabilities::nekobt(),
                TorrentProviderId::Nyaa => TorrentProviderCapabilities::nyaa(),
            }
        }

        async fn search(
            &self,
            _query: &str,
            _options: &TorrentSearchOptions,
        ) -> Result<TorrentSearchPage, TorrentProviderError> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            self.result.clone()
        }

        async fn get_torrent_details(&self, _id: &str) -> Result<Torrent, TorrentProviderError> {
            Err(TorrentProviderError::new(
                TorrentProviderErrorKind::Unsupported,
                "unsupported",
            ))
        }
    }

    fn page(provider: TorrentProviderId) -> TorrentSearchPage {
        TorrentSearchPage {
            provider,
            results: Vec::new(),
            more: false,
        }
    }

    #[tokio::test]
    async fn nekobt_success_does_not_call_nyaa() {
        let neko_calls = Arc::new(AtomicUsize::new(0));
        let nyaa_calls = Arc::new(AtomicUsize::new(0));
        let service = TorrentProviderService::new(
            Arc::new(FakeProvider {
                id: TorrentProviderId::NekoBt,
                result: Ok(page(TorrentProviderId::NekoBt)),
                calls: neko_calls.clone(),
            }),
            Some(Arc::new(FakeProvider {
                id: TorrentProviderId::Nyaa,
                result: Ok(page(TorrentProviderId::Nyaa)),
                calls: nyaa_calls.clone(),
            })),
        );

        let outcome = service
            .search("aria", &TorrentSearchOptions::default())
            .await
            .unwrap();
        assert_eq!(outcome.page.provider, TorrentProviderId::NekoBt);
        assert!(!outcome.fallback.used);
        assert_eq!(neko_calls.load(Ordering::SeqCst), 1);
        assert_eq!(nyaa_calls.load(Ordering::SeqCst), 0);
    }

    #[tokio::test]
    async fn invalid_key_and_temporary_errors_fall_back_to_nyaa() {
        for kind in [
            TorrentProviderErrorKind::InvalidApiKey,
            TorrentProviderErrorKind::Temporary,
            TorrentProviderErrorKind::Network,
            TorrentProviderErrorKind::RateLimited,
        ] {
            let service = TorrentProviderService::new(
                Arc::new(FakeProvider {
                    id: TorrentProviderId::NekoBt,
                    result: Err(TorrentProviderError::new(kind, kind.code())),
                    calls: Arc::new(AtomicUsize::new(0)),
                }),
                Some(Arc::new(FakeProvider {
                    id: TorrentProviderId::Nyaa,
                    result: Ok(page(TorrentProviderId::Nyaa)),
                    calls: Arc::new(AtomicUsize::new(0)),
                })),
            );

            let outcome = service
                .search("aria", &TorrentSearchOptions::default())
                .await
                .unwrap();
            assert_eq!(outcome.page.provider, TorrentProviderId::Nyaa);
            assert_eq!(outcome.fallback.reason, Some(kind));
        }
    }

    #[tokio::test]
    async fn nyaa_selected_directly_never_calls_nekobt() {
        let nyaa_calls = Arc::new(AtomicUsize::new(0));
        let service = TorrentProviderService::new(
            Arc::new(FakeProvider {
                id: TorrentProviderId::Nyaa,
                result: Ok(page(TorrentProviderId::Nyaa)),
                calls: nyaa_calls.clone(),
            }),
            None,
        );

        let outcome = service
            .search("aria", &TorrentSearchOptions::default())
            .await
            .unwrap();
        assert_eq!(outcome.requested_provider, TorrentProviderId::Nyaa);
        assert_eq!(nyaa_calls.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn invalid_request_is_not_hidden_by_fallback() {
        let service = TorrentProviderService::new(
            Arc::new(FakeProvider {
                id: TorrentProviderId::NekoBt,
                result: Err(TorrentProviderError::new(
                    TorrentProviderErrorKind::InvalidRequest,
                    "bad filter",
                )),
                calls: Arc::new(AtomicUsize::new(0)),
            }),
            Some(Arc::new(FakeProvider {
                id: TorrentProviderId::Nyaa,
                result: Ok(page(TorrentProviderId::Nyaa)),
                calls: Arc::new(AtomicUsize::new(0)),
            })),
        );

        let error = service
            .search("aria", &TorrentSearchOptions::default())
            .await
            .unwrap_err();
        assert_eq!(error.kind, TorrentProviderErrorKind::InvalidRequest);
    }
}
