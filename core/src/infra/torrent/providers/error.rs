use serde::Serialize;
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TorrentProviderErrorKind {
    MissingApiKey,
    InvalidApiKey,
    RateLimited,
    Temporary,
    Network,
    InvalidRequest,
    NotFound,
    Unsupported,
    Internal,
}

impl TorrentProviderErrorKind {
    pub const fn code(self) -> &'static str {
        match self {
            Self::MissingApiKey => "missing_api_key",
            Self::InvalidApiKey => "invalid_api_key",
            Self::RateLimited => "rate_limited",
            Self::Temporary => "temporary",
            Self::Network => "network",
            Self::InvalidRequest => "invalid_request",
            Self::NotFound => "not_found",
            Self::Unsupported => "unsupported",
            Self::Internal => "internal",
        }
    }

    pub const fn fallback_eligible(self) -> bool {
        matches!(
            self,
            Self::MissingApiKey
                | Self::InvalidApiKey
                | Self::RateLimited
                | Self::Temporary
                | Self::Network
                | Self::Internal
        )
    }

    pub const fn status_code(self) -> u16 {
        match self {
            Self::MissingApiKey | Self::InvalidApiKey => 401,
            Self::RateLimited => 429,
            Self::InvalidRequest => 400,
            Self::NotFound => 404,
            Self::Unsupported => 501,
            Self::Temporary | Self::Network => 503,
            Self::Internal => 502,
        }
    }
}

#[derive(Debug, Clone)]
pub struct TorrentProviderError {
    pub kind: TorrentProviderErrorKind,
    pub message: String,
    pub retry_after_seconds: Option<f64>,
}

impl TorrentProviderError {
    pub fn new(kind: TorrentProviderErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
            retry_after_seconds: None,
        }
    }

    pub fn with_retry_after(mut self, retry_after_seconds: Option<f64>) -> Self {
        self.retry_after_seconds = retry_after_seconds;
        self
    }

    pub fn safe_message(&self) -> &'static str {
        match self.kind {
            TorrentProviderErrorKind::MissingApiKey => "API key do nekoBT não configurada.",
            TorrentProviderErrorKind::InvalidApiKey => "API key inválida.",
            TorrentProviderErrorKind::RateLimited => "Limite de requisições do nekoBT atingido.",
            TorrentProviderErrorKind::Temporary
            | TorrentProviderErrorKind::Network
            | TorrentProviderErrorKind::Internal => "nekoBT temporariamente indisponível.",
            TorrentProviderErrorKind::InvalidRequest => "Filtros de torrent inválidos.",
            TorrentProviderErrorKind::NotFound => "Torrent não encontrado.",
            TorrentProviderErrorKind::Unsupported => "Provider não oferece detalhes de torrent.",
        }
    }
}

impl fmt::Display for TorrentProviderError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for TorrentProviderError {}

impl From<reqwest::Error> for TorrentProviderError {
    fn from(error: reqwest::Error) -> Self {
        let kind = if error.is_timeout() || error.is_connect() {
            TorrentProviderErrorKind::Network
        } else {
            TorrentProviderErrorKind::Internal
        };
        Self::new(kind, error.to_string())
    }
}
