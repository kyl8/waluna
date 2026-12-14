use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

use super::types::{LoadedSource, SourceContext, SourceError};

const ADVERTISING_HOSTS: &[&str] = &[
    "t.dtscout.com",
    "crwdcntrl.net",
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "googletagmanager.com",
    "google-analytics.com",
    "adnxs.com",
    "adsrvr.org",
    "taboola.com",
    "outbrain.com",
    "popads.net",
    "popcash.net",
    "waust.at",
    "21wiz.com",
];

pub fn is_advertising_host(raw_host: &str) -> bool {
    let host = raw_host
        .trim()
        .to_ascii_lowercase()
        .trim_start_matches("www.")
        .to_string();
    if host.is_empty() {
        return true;
    }
    ADVERTISING_HOSTS
        .iter()
        .any(|blocked| host == *blocked || host.ends_with(&format!(".{blocked}")))
}

pub fn is_advertising_url(raw: &str) -> bool {
    match url::Url::parse(raw.trim()) {
        Ok(parsed) => parsed.host_str().is_none_or(is_advertising_host),
        Err(_) => true,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserInspectRequest {
    pub url: String,
    #[serde(default)]
    pub referer: Option<String>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserInspectCandidate {
    pub url: String,
    #[serde(default)]
    pub referrer_policy: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserInspectResult {
    #[serde(default)]
    pub available: bool,
    #[serde(default)]
    pub blocked: bool,
    #[serde(default)]
    pub ad_interstitial: bool,
    #[serde(default)]
    pub urls: Vec<BrowserInspectCandidate>,
    #[serde(default)]
    pub error: Option<String>,
}

#[async_trait]
pub trait SourceBrowserInspector: Send + Sync {
    async fn inspect(&self, req: BrowserInspectRequest) -> Result<BrowserInspectResult, String>;
}

#[async_trait]
pub trait SourceRuntime: Send + Sync {
    async fn call(
        &self,
        source: &LoadedSource,
        method: &str,
        args: Vec<Value>,
        context: SourceContext,
        timeout: Duration,
    ) -> Result<Value, SourceError>;
}
